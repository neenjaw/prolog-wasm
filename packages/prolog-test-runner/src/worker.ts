import SWIPL from "swipl-wasm";
import type { RunRequest, RunResponse, TestResult, TestStatus } from "./protocol";

const OUTPUT_LIMIT = 12000;

const PLUNIT_HARNESS = String.raw`
:- module(browser_test_runner, [run/2, results/1]).
:- use_module(library(plunit)).
:- multifile prolog:message_action/2.
:- dynamic prolog:message_action/2.
:- dynamic result_order/2, test_result/5, next_order/1.

run(Status, Message) :-
    reset_results,
    catch(
        (   plunit:run_tests
        ->  Status = pass,
            Message = ''
        ;   Status = fail,
            Message = 'One or more PlUnit tests failed'
        ),
        Error,
        (   message_to_string(Error, MessageString),
            atom_string(Message, MessageString),
            Status = error
        )
    ).

reset_results :-
    retractall(result_order(_, _)),
    retractall(test_result(_, _, _, _, _)),
    retractall(next_order(_)).

record_progress(Unit, Test, PrologStatus) :-
    format(atom(Name), "~w:~w", [Unit, Test]),
    status(PrologStatus, NewStatus),
    remember(Name),
    (   retract(test_result(Name, OldStatus, Message, Output, TestCode))
    ->  merge_status(OldStatus, NewStatus, FinalStatus)
    ;   Message = '',
        Output = '',
        test_code_for(Unit, Test, TestCode),
        FinalStatus = NewStatus
    ),
    assertz(test_result(Name, FinalStatus, Message, Output, TestCode)).

record_failure(Unit, Test, Failure, Message, PrologOutput) :-
    format(atom(Name), "~w:~w", [Unit, Test]),
    failure_status(Failure, NewStatus),
    output_text(PrologOutput, Output),
    remember(Name),
    (   retract(test_result(Name, OldStatus, OldMessage, OldOutput, TestCode))
    ->  merge_status(OldStatus, NewStatus, FinalStatus),
        (OldMessage == '' -> FinalMessage = Message ; FinalMessage = OldMessage),
        (OldOutput == '' -> FinalOutput = Output ; FinalOutput = OldOutput)
    ;   FinalStatus = NewStatus,
        FinalMessage = Message,
        FinalOutput = Output,
        test_code_for(Unit, Test, TestCode)
    ),
    assertz(test_result(Name, FinalStatus, FinalMessage, FinalOutput, TestCode)).

output_text(_Messages-Text, Output) :-
    !,
    output_text(Text, Output).
output_text(Text, Output) :-
    string(Text),
    !,
    atom_string(Output, Text).
output_text(Text, Text) :-
    atom(Text),
    !.
output_text(_, '').

 test_code_for(Unit, Test, Code) :-
    plunit:current_test(Unit, Test, _Line, TestBody, _Options),
    !,
    (   clause(TestBody, BodyWithCut)
    ->  strip_test_cut(BodyWithCut, Body)
    ;   Body = TestBody
    ),
    term_string(Body, CodeString, [quoted(true), numbervars(true)]),
    atom_string(Code, CodeString).

strip_test_cut((!, Body), Body) :- !.
strip_test_cut(Body, Body).

set_active_test(Unit, Test) :-
    format(atom(Name), "~w:~w", [Unit, Test]),
    term_string(Name, QuotedName, [quoted(true)]),
    format(atom(Script), "globalThis.__prologRunnerActiveTest = ~w", [QuotedName]),
    js_run_script(Script).

clear_active_test :-
    flush_output(user_output),
    flush_output(user_error),
    js_run_script("globalThis.__prologRunnerActiveTest = null").

failure_status(Failure, error) :-
    nonvar(Failure),
    (   Failure = error(_, _)
    ;   Failure = error(_)
    ;   Failure = exception(_)
    ),
    !.
failure_status(_, fail).

status(passed, pass) :- !.
status(failed, fail) :- !.
status(timeout(_), error) :- !.
status(fixme(passed), pass) :- !.
status(fixme(nondet), pass) :- !.
status(fixme(failed), fail) :- !.
status(forall(_Total, Failed), Status) :-
    !,
    (Failed > 0 -> Status = fail ; Status = pass).
status(_, pass).

merge_status(Old, New, Final) :-
    rank(Old, OldRank),
    rank(New, NewRank),
    (OldRank >= NewRank -> Final = Old ; Final = New).

rank(pass, 1).
rank(fail, 2).
rank(error, 3).

remember(Name) :-
    result_order(_, Name),
    !.
remember(Name) :-
    (   retract(next_order(Previous))
    ->  Index is Previous + 1
    ;   Index = 1
    ),
    assertz(next_order(Index)),
    assertz(result_order(Index, Name)).

results(Results) :-
    findall(Index-row(Name, Status, Message, Output, TestCode),
            (   result_order(Index, Name),
                test_result(Name, Status, Message, Output, TestCode)
            ),
            Rows0),
    keysort(Rows0, Rows),
    result_rows(Rows, Results).

result_rows([], []).
result_rows([_Index-row(Name, Status, Message, Output, TestCode)|Tail],
           [_{name:Name, status:Status, message:Message, output:Output,
              test_code:TestCode}|Results]) :-
    result_rows(Tail, Results).

prolog:message_action(plunit(begin(Unit:Test, _Location, _Progress)), _Kind) :-
    browser_test_runner:set_active_test(Unit, Test).
prolog:message_action(plunit(end(_Unit: _Test, _Location, _Progress)), _Kind) :-
    browser_test_runner:clear_active_test.
prolog:message_action(plunit(progress(Unit:Test, PrologStatus, _Progress, _Time)), _Kind) :-
    browser_test_runner:record_progress(Unit, Test, PrologStatus).
prolog:message_action(plunit(failed(Unit:Test, Progress, Line, Failure, Time, Output)), _Kind) :-
    message_to_string(plunit(failed(Unit:Test, Progress, Line, Failure, Time, Output)),
                      MessageString),
    atom_string(Message, MessageString),
    browser_test_runner:record_failure(Unit, Test, Failure, Message, Output).
prolog:message_action(plunit(timeout(Unit:Test, _Progress, _Line, Limit, Output)), _Kind) :-
    format(atom(Message), "Timed out after ~w seconds", [Limit]),
    browser_test_runner:record_failure(Unit, Test, timeout(Limit), Message, Output).
`;

interface PrologApi {
  load_string(source: string, id?: string): Promise<void>;
  query(goal: string): { once(): unknown };
}

interface WasmModule {
  prolog: PrologApi;
}

interface WasmOptions {
  arguments: string[];
  on_output: (text: string, stream: "stdout" | "stderr") => void;
}

interface QueryAnswer {
  Status?: unknown;
  Message?: unknown;
  Results?: unknown;
  success?: boolean;
  error?: boolean;
  message?: string;
}

interface RawTestResult {
  name?: unknown;
  status?: unknown;
  message?: unknown;
  output?: unknown;
  test_code?: unknown;
}

const initializeSWIPL = SWIPL as unknown as (
  options: WasmOptions,
) => Promise<WasmModule>;

const workerGlobals = globalThis as typeof globalThis & {
  __prologRunnerActiveTest?: string | null;
};

const workerScope = self as unknown as {
  onmessage: ((event: MessageEvent<RunRequest>) => void) | null;
  postMessage(message: RunResponse): void;
};

workerScope.onmessage = async (event) => {
  const request = event.data;
  if (request.type !== "run") return;

  const startedAt = performance.now();
  workerGlobals.__prologRunnerActiveTest = null;
  const output: string[] = [];
  const testOutput = new Map<string, string[]>();
  let outputLength = 0;
  let outputTruncated = false;

  const captureOutput = (text: string, stream: "stdout" | "stderr") => {
    const remaining = OUTPUT_LIMIT - outputLength;
    const visibleText = text.slice(0, Math.max(remaining, 0));
    if (visibleText) {
      output.push(visibleText);
      outputLength += visibleText.length;
      const activeTest = workerGlobals.__prologRunnerActiveTest;
      const isProgressLine = /^%?\s*\[\d+\/\d+\]\s/.test(visibleText.trimStart());
      if (activeTest && !isProgressLine) {
        const chunks = testOutput.get(activeTest) ?? [];
        chunks.push(visibleText);
        testOutput.set(activeTest, chunks);
      }
      workerScope.postMessage({
        type: "output",
        runId: request.runId,
        stream,
        text: visibleText,
      });
    }
    if (visibleText.length < text.length && !outputTruncated) {
      const marker = "\n[Output truncated at 12,000 characters]\n";
      output.push(marker);
      outputTruncated = true;
      workerScope.postMessage({
        type: "output",
        runId: request.runId,
        stream,
        text: marker,
      });
    }
  };

  try {
    const module = await initializeSWIPL({
      arguments: ["-q", "--", "--all"],
      on_output: captureOutput,
    });
    const { prolog } = module;

    await prolog.load_string(PLUNIT_HARNESS, "browser-test-runner.pl");
    assertQuery(prolog.query("plunit:set_test_options([format(log), output(always), jobs(1), silent(true)])").once());
    for (const file of request.input.support) {
      await prolog.load_string(file.source, file.path);
    }
    for (const file of request.input.solutions) {
      await prolog.load_string(file.source, file.path);
    }
    for (const file of request.input.tests) {
      await prolog.load_string(file.source, file.path);
    }

    const runAnswer = assertQuery(
      prolog.query("browser_test_runner:run(Status, Message)").once(),
    );
    const resultAnswer = assertQuery(
      prolog.query("browser_test_runner:results(Results)").once(),
    );
    const outputText = output.join("");
    const tests = readTests(resultAnswer.Results).map((test) => {
      const marker = `test ${test.name}:`;
      const diagnosticLine = outputText
        .split(/\r?\n/)
        .find((line) => line.includes(marker));
      const diagnostic = diagnosticLine
        ? diagnosticLine.slice(diagnosticLine.indexOf(marker) + marker.length).trim()
        : "";
      const status =
        diagnostic.includes("received error:") || diagnostic.includes("raised error:")
          ? "error"
          : test.status;
      return {
        ...test,
        status,
        message:
          test.message ||
          diagnostic ||
          (status === "pass" ? "" : "Test failed; see SWI-Prolog output for details."),
        output: testOutput.get(test.name)?.join("") || test.output,
      };
    });
    const runMessage = typeof runAnswer.Message === "string" ? runAnswer.Message : "";

    let status: TestStatus;
    let message: string;
    if (tests.length === 0) {
      status = "error";
      message = runMessage || outputText.trim() || "No PlUnit tests were discovered or executed.";
    } else if (tests.every((test) => test.status === "error")) {
      status = "error";
      message = "All executed PlUnit tests errored.";
    } else {
      status = tests.some((test) => test.status !== "pass") ? "fail" : "pass";
      message = status === "pass" ? "" : runMessage || "Some tests did not pass.";
    }

    workerScope.postMessage({
      type: "complete",
      runId: request.runId,
      result: {
        status,
        message,
        tests,
        output: outputText,
        durationMs: Math.round(performance.now() - startedAt),
      },
    });
  } catch (error) {
    workerScope.postMessage({
      type: "complete",
      runId: request.runId,
      result: {
        status: "error",
        message: error instanceof Error ? error.message : String(error),
        tests: [],
        output: output.join(""),
        durationMs: Math.round(performance.now() - startedAt),
      },
    });
  }
};

function assertQuery(value: unknown): QueryAnswer {
  if (!value || typeof value !== "object") {
    throw new Error("SWI-Prolog returned an invalid query result");
  }
  const answer = value as QueryAnswer;
  if (answer.error) {
    throw new Error(answer.message || "SWI-Prolog query failed");
  }
  if (answer.success === false) {
    throw new Error("SWI-Prolog query did not succeed");
  }
  return answer;
}

function readTests(value: unknown): TestResult[] {
  if (!Array.isArray(value)) return [];

  return value.flatMap((entry: unknown) => {
    if (!entry || typeof entry !== "object") return [];
    const row = entry as RawTestResult;
    if (typeof row.name !== "string") return [];

    const status =
      row.status === "pass" || row.status === "fail" || row.status === "error"
        ? row.status
        : "error";
    return [
      {
        name: row.name,
        status,
        message: typeof row.message === "string" ? row.message : "",
        output: typeof row.output === "string" && row.output ? row.output : null,
        testCode:
          typeof row.test_code === "string" && row.test_code
            ? row.test_code
            : null,
      },
    ];
  });
}
