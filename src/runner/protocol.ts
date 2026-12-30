export type TestStatus = "pass" | "fail" | "error";

export interface PrologSourceFile {
  path: string;
  source: string;
}

export interface TestResult {
  name: string;
  status: TestStatus;
  message: string;
  output: string | null;
  testCode: string | null;
}

export interface RunResult {
  status: TestStatus;
  message: string;
  tests: TestResult[];
  output: string;
  durationMs: number;
}

export interface RunInput {
  slug: string;
  solutions: PrologSourceFile[];
  tests: PrologSourceFile[];
  support: PrologSourceFile[];
}

export interface OutputTestInterface {
  name: string;
  status: TestStatus;
  message: string;
  output: string | null;
  test_code: string | null;
  task_id?: number;
}

export interface OutputInterface {
  version: 1 | 3;
  status: TestStatus;
  message: string;
  tests: OutputTestInterface[];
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
