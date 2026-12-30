# @exercism/prolog-test-runner

Browser-side Exercism Prolog test runner. SWI-Prolog/WASM runs in a dedicated Web Worker.

```ts
import { runTests } from "@exercism/prolog-test-runner";

const result = await runTests(slug, exerciseFiles, userPaths, abortSignal);
```

The caller provides the exercise file map, including `.meta/config.json`; the package selects solution, test, and configured support files from it. Successful and error results use version 2. Each test record includes its name, pass/fail/error status, readable test code when available, a useful message for failures and errors, and user output capped at 500 characters. Test records retain PLUnit order. The overall status is `error` when no tests run or every executed test errors, `fail` when a test fails or errors are mixed with passing tests, and `pass` when all tests pass. Passing messages are null, and no task ID is emitted.

`pnpm build` emits ESM, TypeScript declarations, and the self-contained Worker/WASM bundle under `dist`. `npm pack --dry-run` inspects the exact publishable files without publishing. `swipl-wasm` is a build-time dependency; the generated package has no runtime JS dependencies.

The repository currently has no license file, so a license must be selected before public release.
