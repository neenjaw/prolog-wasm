import { prepareRunInput } from "./input";
import { runInWorker } from "./client";
import type { OutputInterface, OutputTestInterface } from "./protocol";

const MAX_TEST_OUTPUT = 500;
const OUTPUT_TRUNCATION = "... (500 chars max)";

export async function runTests(
  slug: string,
  files: Record<string, string>,
  userPaths: string[],
  signal?: AbortSignal,
): Promise<OutputInterface> {
  try {
    const input = prepareRunInput(slug, files, userPaths);
    const result = await runInWorker(input, { signal });
    const tests = result.tests.map(toOutputTest);
    const status = overallStatus(tests);
    return {
      version: 2,
      status,
      message:
        status === "error"
          ? result.message ||
            (tests.length === 0
              ? result.output.trim() || "No PlUnit tests were executed."
              : "All executed PlUnit tests errored.")
          : null,
      tests,
    };
  } catch (error) {
    return errorResult(error instanceof Error ? error.message : String(error));
  }
}

function toOutputTest(test: {
  name: string;
  status: OutputTestInterface["status"];
  message: string;
  output: string | null;
  testCode: string | null;
}): OutputTestInterface {
  const output = test.output?.trim() ?? "";
  return {
    name: test.name,
    status: test.status,
    message:
      test.status === "pass"
        ? null
        : test.message || "Test failed; see SWI-Prolog output for details.",
    output: output ? truncateOutput(output) : null,
    test_code: test.testCode,
  };
}

function truncateOutput(output: string): string {
  if (output.length <= MAX_TEST_OUTPUT) return output;
  return `${output.slice(0, MAX_TEST_OUTPUT - OUTPUT_TRUNCATION.length)}${OUTPUT_TRUNCATION}`;
}

function overallStatus(tests: OutputTestInterface[]): OutputInterface["status"] {
  if (tests.length === 0 || tests.every((test) => test.status === "error")) {
    return "error";
  }
  return tests.some((test) => test.status !== "pass") ? "fail" : "pass";
}

function errorResult(message: string): OutputInterface {
  return {
    version: 2,
    status: "error",
    message: message || "Unable to run PlUnit tests.",
    tests: [],
  };
}
