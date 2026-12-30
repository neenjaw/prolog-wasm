# Exercism Prolog client-side test runner — plan

## Goal

Build a browser package that runs official Exercism Prolog exercise tests against learner code and presents the same caller-facing API and result contract as `exercism/js-test-runner-clientside`, using SWI-Prolog/WASM inside a Worker.

The compatibility target is the **runner API**, not bundling or downloading the `exercism/prolog` repository. The Exercism host (or local dogfood harness) supplies one exercise's file contents and the paths the learner submitted. The package resolves the solution and trusted tests from the exercise metadata in that input.

## Reference repositories

### `exercism/prolog` — exercise source of truth

[Repository](https://github.com/exercism/prolog) contains practice and concept exercises, instructions, solution examples, tests, and per-exercise `.meta/config.json`. Metadata declares solution/test/example file patterns. Practice exercises conventionally use `<slug_with_underscores>.pl` and `<slug_with_underscores>_tests.plt`; tests use SWI-Prolog PlUnit. Later tests often have `condition(pending)`. The track's test instructions use `-- --all` to run pending tests. Use the repository to build compatibility fixtures and validate file-selection rules; do not ship the whole corpus as a runtime dependency.

### `exercism/prolog-test-runner` — behavioral oracle

[Repository](https://github.com/exercism/prolog-test-runner) is the existing Docker/CLI runner. Its `bin/run.sh` accepts an exercise slug, input directory, and output directory; converts slug hyphens to underscores; loads the corresponding solution and `.plt` tests; and runs PlUnit with pending tests enabled. The Docker image installs SWI-Prolog `10.1.21` and the `date_time` pack.

It currently emits Exercism result-format v1: overall `pass`, or `fail` with combined console output. It does not report individual tests. Its golden fixtures cover success, partial failure, syntax error, empty input, bonus, and `date_time`. Use its outcomes and test invocation semantics as references, not its v1 output limitation or exact image version.

### `exercism/js-test-runner-clientside` — API and result contract

[Repository](https://github.com/exercism/js-test-runner-clientside) exposes a runner function around `(slug, files, userPaths, signal?)` and returns an Exercism-shaped result. `files` maps relative paths to contents; `userPaths` identifies learner-submitted files. The runner reads `.meta/config.json` to select solution, test, and shared files. The package does not fetch the track repository; its caller provides the files.

Normal test results use version 3 and contain ordered per-test results (`name`, `status`, `message`, `output`, `test_code`, optional `task_id`). Runner/setup errors use version 1 with a top-level error message and no tests. Per-test output is capped at 500 characters. It rejects missing/empty tests, supports abort and a bounded run, and tests both Worker and main-thread implementations. The Prolog package should match the API/result behavior, but deliberately **must not** fall back to main-thread Prolog execution: arbitrary Prolog can block indefinitely, so Worker creation/runtime failure must be an explicit error.

The governing output details are in [Exercism's test-runner interface](https://github.com/exercism/docs/blob/main/building/tooling/test-runners/interface.md). `task_id` is appropriate only when a test maps unambiguously to one task; Concept Exercises require `test_code`.

## Exact compatibility surface

### Public API

Provide a library entry point with this primary call shape:

```ts
runTests(
  slug: string,
  files: Record<string, string>,
  userPaths: string[],
  signal?: AbortSignal,
): Promise<OutputInterface>
```

`OutputInterface` should match the JS package's public result shape: `version: 1 | 3`, top-level `status: "pass" | "fail" | "error"`, `message`, and `tests`. Normal runs use version 3; pre-test/runtime failures use version 1. Each version-3 test entry has `name`, `status: "pass" | "fail" | "error"`, `message`, `output: string | null`, and `test_code: string | null`, plus optional `task_id`.

JavaScript-specific `transpile` hooks are not needed for Prolog. Keep any generic output callback only if a real host integration needs it; do not add no-op compatibility shims.

### File selection and trust boundary

- Require `.meta/config.json` in `files`; use its declared solution and test patterns rather than inferring paths solely from slug naming.
- Resolve all configured learner solution files from `userPaths`; `userPaths` must not overlap configured test or read-only files.
- Resolve the exercise's `.plt` test files from the provided map, not from learner-submitted contents. Support any configured read-only/shared Prolog sources that the track actually uses.
- Fail clearly for missing config, no submitted solution, missing tests, ambiguous/unsupported file layouts, or malformed config. Never report success when zero tests were run.
- The package receives file contents from its caller. The local harness should model that input with small fixture maps; it must not bundle the full track repository or fetch GitHub at runtime.

## Current implementation state

The code is split into two workspace packages: `packages/prolog-test-runner` owns the `@exercism/prolog-test-runner` API, config/file selection, SWI-Prolog Worker, and result conversion; `apps/playground` owns the Vite/React dogfood UI and consumes the runner through its workspace export. The runner uses `swipl-wasm` `8.3.1`, requires caller-supplied files, and does not fetch or bundle the full Prolog track. Both the app and browser integration tests use Exercism-shaped fixtures under `test/fixtures`.

The runner package now builds ESM JavaScript, TypeScript declarations, and its self-contained Worker bundle into `packages/prolog-test-runner/dist`; package exports point to those build artifacts and `prepack` builds them automatically. `npm pack --dry-run` confirmed the tarball contents, and a temporary clean npm consumer installed the tarball and imported `runTests`. The Playwright suite also executes the built package through Vite. No package was published. The repository has no license file, so a license decision remains before public release.

## Automated browser test structure

The workspace now implements the portable parts of `exercism/js-test-runner-clientside`'s Playwright harness, with Prolog-specific expectations:

- Use Node's `node:test` and Playwright headless Chromium. Add a `pnpm test` command that builds the browser package/app, serves the built Worker and WASM assets over HTTP, then runs the browser tests. Test the built artifacts so Worker URL resolution and WASM loading are exercised.
- Store small Exercism-shaped fixtures under `test/fixtures/<case>/`: `.meta/config.json`, solution/test files, and an expected v3 `OutputInterface` snapshot. Each fixture invocation calls the public `runTests(slug, files, userPaths, signal)` API from the page; use a fresh page per run to prevent global leakage. Keep one short UI smoke test for the local playground; test most behavior through the runner API.
- Assert full structured snapshots (version, overall status, ordered tests, per-test `test_code` and `output`) and compare overall statuses to the Prolog Docker runner's golden fixtures. Normalize paths and other environment-dependent text. Since the Docker runner only provides v1 aggregate output, the browser snapshots are authoritative for per-test details.
- Instrument Worker construction/termination in the test page: a valid run starts the dedicated Worker; invalid config/input that fails before execution starts none; abort and timeout terminate the active Worker. There is **no main-thread mode** to test and no Service Worker—the execution context is a dedicated Web Worker.
- Cover configuration/user-path validation, nested globs, zero tests, pass, partial failure, syntax/load errors, pending `--all` behavior, per-test output and the 500-character cap, test-code extraction, abort, timeout, and a successful run after cancellation to detect state/output leakage. Add bonus and pack-dependent corpus cases only when the server runner's semantics and WASM support are established.

Do not port JS-only cases for Jest mocks, JavaScript transpilation, browser console monkey-patching, or main-thread fallback. The Prolog analogue of console cleanup is isolation of PlUnit reporting, output capture, and WASM state between fresh Worker runs.

## Architecture constraints

- Worker owns and initializes SWI-Prolog/WASM; it performs all Prolog loading and test execution. Main thread owns the caller/UI and communicates through typed messages.
- Use one fresh Worker/runtime per run unless later evidence shows a reliable clean reset. Never execute Prolog on the main thread as a fallback.
- Enforce a bounded run (target the JS runner's 30-second ceiling unless the host contract sets a stricter limit) and accept `AbortSignal`; termination must actually stop WASM execution.
- Keep WASM capabilities constrained. A Worker protects UI responsiveness, not a complete security boundary.
- Preserve the track's invocation semantics, including pending tests via `--all`; do not inadvertently enable bonus tests unless the runner's actual invocation does so.

## Implementation sequence

### Implemented foundation

- The public `runTests(slug, files, userPaths, signal?)` API and config-driven file selection.
- Worker-only SWI-Prolog execution, structured PlUnit results, Exercism v3 test output, and v1 runner errors.
- Config-backed local fixtures, including per-test output, failure/error, and cancellation cases.

### Remaining

1. Compare the fixture results with the Prolog Docker runner's golden outcomes; add representative corpus/pack cases and address compatibility gaps found there, especially `date_time` support.
2. Resolve the project's license and add the corresponding license file/metadata before public release. The packed package import was smoke-tested; a separate external-bundler Worker-asset test is optional beyond the current Vite workspace integration.
3. Keep the fixture harness small and file-map based. Do not fetch or bundle the full Prolog track as part of this test infrastructure.

## Acceptance criteria

- The public call shape is compatible with the JS client-side runner: `(slug, files, userPaths, signal?) -> Promise<OutputInterface>`.
- The caller supplies file contents; config-driven selection runs the submitted solution against trusted tests and does not include learner changes to tests/read-only files.
- Normal output conforms to version 3 with ordered per-test names/status/messages and appropriate `output`, `test_code`, and optional `task_id`; runner/setup errors conform to version 1.
- Browser pass/fail outcomes match the Docker runner's golden fixtures, with richer per-test output.
- Abort/timeout/worker failure are explicit and stop execution without blocking the main thread; no main-thread Prolog fallback.
- A small local fixture harness can exercise the exact public API without bundling or fetching the entire Exercism track.
- A Playwright suite runs the built Worker/WASM path in headless Chromium, proves Prolog executes only in a dedicated Worker, and catches result/lifecycle regressions through fixture snapshots.

## Risks to resolve

- `date_time` and any other track packs/libraries may not be present in the selected WASM distribution; establish support or an appropriate package/build strategy.
- PlUnit provides structured progress through message actions, but failure-detail formatting, per-test user output attribution, and source-faithful `test_code` extraction must be verified across golden fixtures.
- Concept test-to-task mapping may require additional metadata beyond `.meta/config.json`; omit `task_id` until a precise mapping exists.
- WASM memory exhaustion and Worker termination behavior under adversarial input need explicit limits/testing. Do not equate Worker isolation with sandboxing.
