export type TestStatus = "pass" | "fail" | "error";

export interface TestResult {
  name: string;
  status: TestStatus;
  message: string;
}

export interface RunResult {
  status: TestStatus;
  message: string;
  tests: TestResult[];
  output: string;
  durationMs: number;
}

export interface RunInput {
  solution: string;
  tests: string;
}

export interface RunRequest {
  type: "run";
  runId: number;
  input: RunInput;
}

export type RunResponse =
  | {
      type: "output";
      runId: number;
      stream: "stdout" | "stderr";
      text: string;
    }
  | {
      type: "complete";
      runId: number;
      result: RunResult;
    };
