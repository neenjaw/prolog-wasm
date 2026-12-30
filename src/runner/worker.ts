import SWIPL from "swipl-wasm";
import type { RunRequest, RunResponse, TestResult, TestStatus } from "./protocol";

const OUTPUT_LIMIT = 12000;

const PLUNIT_HARNESS = String.raw`
:- module(browser_test_runner, [run/2, results/1]).
:- use_module(library(plunit)).
:- multifile prolog:message_action/2.
:- dynamic prolog:message_action/2.
:- dynamic result_order/2, test_result/3, next_order/1.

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
    retractall(test_result(_, _, _)),
    retractall(next_order(_)).

record_progress(Unit, Test, PrologStatus) :-
    format(atom(Name), "~w:~w", [Unit, Test]),
    status(PrologStatus, NewStatus),
    remember(Name),
    (   retract(test_result(Name, OldStatus, Message))
    ->  merge_status(OldStatus, NewStatus, FinalStatus)
    ;           Message = '',
        FinalStatus = NewStatus
    ),
    assertz(test_result(Name, FinalStatus, Message)).

record_failure(Unit, Test, Failure, Message) :-
    format(atom(Name), "~w:~w", [Unit, Test]),
    failure_status(Failure, NewStatus),
    remember(Name),
    (   retract(test_result(Name, OldStatus, OldMessage))
    ->  merge_status(OldStatus, NewStatus, FinalStatus),
        (   OldMessage = ""
        ->  FinalMessage = Message
        ;   FinalMessage = OldMessage
        )
    ;   FinalStatus = NewStatus,
        FinalMessage = Message
    ),
    assertz(test_result(Name, FinalStatus, FinalMessage)).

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
    findall(Index-row(Name, Status, Message),
            (   result_order(Index, Name),
                test_result(Name, Status, Message)
            ),
            Rows0),
    keysort(Rows0, Rows),
    result_rows(Rows, Results).

result_rows([], []).
result_rows([_Index-row(Name, Status, Message)|Tail],
           [_{name:Name, status:Status, message:Message}|Results]) :-
    result_rows(Tail, Results).

prolog:message_action(plunit(progress(Unit:Test, PrologStatus, _Progress, _Time)), _Kind) :-
    browser_test_runner:record_progress(Unit, Test, PrologStatus).
prolog:message_action(plunit(failed(Unit:Test, Progress, Line, Failure, Time, Output)), _Kind) :-
    message_to_string(plunit(failed(Unit:Test, Progress, Line, Failure, Time, Output)),
                      MessageString),
    atom_string(Message, MessageString),
    browser_test_runner:record_failure(Unit, Test, Failure, Message).
prolog:message_action(plunit(timeout(Unit:Test, _Progress, _Line, Limit, _Output)), _Kind) :-
    format(atom(Message), "Timed out after ~w seconds", [Limit]),
    browser_test_runner:record_failure(Unit, Test, timeout(Limit), Message).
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
}

const initializeSWIPL = SWIPL as unknown as (
  options: WasmOptions,
) => Promise<WasmModule>;

const workerScope = self as unknown as {
  onmessage: ((event: MessageEvent<RunRequest>) => void) | null;
  postMessage(message: RunResponse): void;
};

workerScope.onmessage = async (event) => {
  const request = event.data;
  if (request.type !== "run") return;

  const startedAt = performance.now();
  const output: string[] = [];
  let outputLength = 0;
  let outputTruncated = false;

  const captureOutput = (text: string, stream: "stdout" | "stderr") => {
    const remaining = OUTPUT_LIMIT - outputLength;
    const visibleText = text.slice(0, Math.max(remaining, 0));
    if (visibleText) {
      output.push(visibleText);
      outputLength += visibleText.length;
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
    assertQuery(prolog.query("plunit:set_test_options([format(log), output(on_failure), jobs(1)])").once());
    await prolog.load_string(request.input.solution, "solution.pl");
    await prolog.load_string(request.input.tests, "solution_tests.plt");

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
      };
    });
    const runMessage = typeof runAnswer.Message === "string" ? runAnswer.Message : "";

    let status: TestStatus;
    let message: string;
    if (tests.length === 0) {
      status = "error";
      message = runMessage || outputText.trim() || "No PlUnit tests were discovered or executed.";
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
      },
    ];
  });
}
