import type { RunInput, RunRequest, RunResponse, RunResult } from "./protocol";

export interface RunOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
  onOutput?: (text: string, stream: "stdout" | "stderr") => void;
}

let nextRunId = 0;

export function runInWorker(
  input: RunInput,
  options: RunOptions = {},
): Promise<RunResult> {
  const { promise, resolve, reject } = Promise.withResolvers<RunResult>();
  let worker: Worker;

  try {
    worker = new Worker(new URL("./worker.ts", import.meta.url), {
      type: "module",
    });
  } catch (error) {
    reject(error);
    return promise;
  }

  const runId = ++nextRunId;
  let settled = false;

  const cleanup = () => {
    window.clearTimeout(timeoutId);
    options.signal?.removeEventListener("abort", abort);
    worker.terminate();
  };

  const finish = (callback: () => void) => {
    if (settled) return;
    settled = true;
    cleanup();
    callback();
  };

  const abort = () => {
    finish(() => reject(new DOMException("Run cancelled", "AbortError")));
  };

  const timeoutId = window.setTimeout(() => {
    finish(() =>
      reject(
        new Error(
          `Prolog run exceeded the ${options.timeoutMs ?? 15000} ms time limit`,
        ),
      ),
    );
  }, options.timeoutMs ?? 15000);

  worker.addEventListener("message", (event: MessageEvent<RunResponse>) => {
    const message = event.data;
    if (message.runId !== runId) return;

    if (message.type === "output") {
      options.onOutput?.(message.text, message.stream);
      return;
    }

    finish(() => resolve(message.result));
  });

  worker.addEventListener("error", (event) => {
    finish(() => reject(new Error(event.message || "Prolog Worker failed")));
  });

  if (options.signal?.aborted) {
    abort();
    return promise;
  }
  options.signal?.addEventListener("abort", abort, { once: true });

  const request: RunRequest = { type: "run", runId, input };
  worker.postMessage(request);
  return promise;
}
