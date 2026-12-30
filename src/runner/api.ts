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
    if (result.status === "error" || result.tests.length === 0) {
      return errorResult(
        result.message || result.output.trim() || "No PlUnit tests were executed.",
      );
    }

    const tests = result.tests.map(toOutputTest);
    return {
      version: 3,
      status: tests.some((test) => test.status !== "pass") ? "fail" : "pass",
      message: "",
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
    message: test.message,
    output: output ? truncateOutput(output) : null,
    test_code: test.testCode,
  };
}

function truncateOutput(output: string): string {
  if (output.length <= MAX_TEST_OUTPUT) return output;
  return `${output.slice(0, MAX_TEST_OUTPUT - OUTPUT_TRUNCATION.length)}${OUTPUT_TRUNCATION}`;
}

function errorResult(message: string): OutputInterface {
  return {
    version: 1,
    status: "error",
    message,
    tests: [],
  };
}
