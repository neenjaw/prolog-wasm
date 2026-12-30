# Exercism Prolog browser runner workspace

This workspace contains the importable Prolog client-side test runner and a local playground that dogfoods it.

## Packages

- `packages/prolog-test-runner` — `@exercism/prolog-test-runner`, the Worker-backed `runTests(slug, files, userPaths, signal?)` API.
- `apps/playground` — a Vite/React UI that imports the workspace package and runs the shared fixtures locally.

The caller supplies each exercise's file map. The runner resolves `.meta/config.json`; it does not fetch or bundle the full Prolog track.

## Run the playground

```sh
pnpm install
pnpm dev
```

## Checks

```sh
pnpm build
pnpm lint
pnpm exec playwright install chromium
pnpm test
```

`pnpm test` builds the playground and browser harness, then runs the Worker/WASM integration fixtures in headless Chromium. `pnpm test:update` regenerates expected result snapshots after an intentional contract change.

## Run all canonical track solutions

Clone or check out `exercism/prolog` locally, then run:

```sh
pnpm test:track -- --track-dir /path/to/prolog
```

The sweep enumerates available concept and practice exercises, maps each configured canonical `.meta` example onto the configured solution path, and runs the untouched `.plt` tests through the public runner API in Chromium. It writes one JSONL result per exercise to `.test-dist/prolog-track-results.jsonl` and exits nonzero for missing/ambiguous examples, runner errors, or non-passing canonical solutions. Use `--section practice`, `--section concept`, `--slug <slug>`, or `--output <path>` to narrow or debug a run.

For WASM builds without native Prolog threads, `--sequential-thread-compat` opts the full-track sweep into a sequential `concurrent_maplist/3` compatibility clause. It is injected only into the in-memory canonical solution after the runner reports that exact missing predicate, and the JSONL record marks the compatibility mode. It does not change `runTests` or normal playground runs, and it does not provide parallel execution.
