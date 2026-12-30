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
