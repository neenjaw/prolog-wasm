import { runTests, type OutputInterface } from "@exercism/prolog-test-runner";
import { prepareRunInput } from "../../../../packages/prolog-test-runner/src/input";
import { runInWorker } from "../../../../packages/prolog-test-runner/src/client";

interface WorkerCounts {
  started: number;
  terminated: number;
}

interface FixtureInputs {
  slug: string;
  files: Record<string, string>;
  userPaths: string[];
}

declare global {
  interface Window {
    testReady: boolean;
    workerCounts(): WorkerCounts;
    runFixture(input: FixtureInputs): Promise<{
      result: OutputInterface;
      workers: WorkerCounts;
    }>;
    runWithAbort(
      input: FixtureInputs,
      delayMs: number,
    ): Promise<{
      result: OutputInterface;
      workers: WorkerCounts;
    }>;
    runWorkerWithTimeout(
      input: FixtureInputs,
      timeoutMs: number,
    ): Promise<{ error?: string; workers: WorkerCounts }>;
  }
}

let workersStarted = 0;
let workersTerminated = 0;
const NativeWorker = window.Worker;

class CountingWorker extends NativeWorker {
  constructor(scriptURL: string | URL, options?: WorkerOptions) {
    super(scriptURL, options);
    workersStarted += 1;
  }

  override terminate() {
    workersTerminated += 1;
    super.terminate();
  }
}

window.Worker = CountingWorker;
window.workerCounts = () => ({
  started: workersStarted,
  terminated: workersTerminated,
});
window.runFixture = async (input) => ({
  result: await runTests(input.slug, input.files, input.userPaths),
  workers: window.workerCounts(),
});
window.runWithAbort = async (input, delayMs) => {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), delayMs);
  try {
    return {
      result: await runTests(input.slug, input.files, input.userPaths, controller.signal),
      workers: window.workerCounts(),
    };
  } finally {
    window.clearTimeout(timer);
  }
};
window.runWorkerWithTimeout = async (input, timeoutMs) => {
  try {
    await runInWorker(prepareRunInput(input.slug, input.files, input.userPaths), {
      timeoutMs,
    });
    return { workers: window.workerCounts() };
  } catch (error) {
    return {
      error: error instanceof Error ? error.message : String(error),
      workers: window.workerCounts(),
    };
  }
};
window.testReady = true;
