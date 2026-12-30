# Exercism Prolog browser test runner

A local dogfood playground for a client-side Exercism Prolog runner. SWI-Prolog/WASM and PlUnit execute only in a dedicated browser Worker; the main thread sends the exercise inputs and displays the structured result.

## Run locally

```sh
pnpm install
pnpm dev
```

Open the Vite URL, select a fixture, edit its solution or `.plt` tests, and choose **Run tests**. Each fixture supplies an Exercism-style `.meta/config.json`, a file-content map, and learner `userPaths`. **Reset fixture** restores the selected inputs. Fixtures cover pending triangle tests, mixed pass/fail, a solution syntax error, and cancellation/timeout.

## Runner API

`src/runner` exports:

```ts
runTests(slug, files, userPaths, signal?)
```

The caller provides the exercise file map; the runner uses `.meta/config.json` to select learner solutions, trusted tests, and configured support files. It returns an Exercism-compatible version-3 result for executed tests or a version-1 error result when a run cannot start/produce tests. The playground does not download or bundle the full Prolog track.

## Browser integration tests

Install Playwright's Chromium once, then run the test suite:

```sh
pnpm exec playwright install chromium
pnpm test
```

The suite builds the test page and the app, serves the built Worker/WASM assets over HTTP, and runs fixture snapshots in headless Chromium. `pnpm test:update` rewrites the browser result snapshots after an intentional output change. The tests exercise only the dedicated Worker path; Prolog never runs on the page thread.
