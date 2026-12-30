# @exercism/prolog-test-runner

Browser-side Exercism Prolog test runner. SWI-Prolog/WASM runs in a dedicated Web Worker.

```ts
import { runTests } from "@exercism/prolog-test-runner";

const result = await runTests(slug, exerciseFiles, userPaths, abortSignal);
```

The caller provides the exercise file map, including `.meta/config.json`; the package selects solution, test, and configured support files from it. Results follow Exercism's version-3 per-test output format, with version-1 errors for runs that cannot execute tests.

`pnpm build` emits ESM, TypeScript declarations, and the self-contained Worker/WASM bundle under `dist`. `npm pack --dry-run` inspects the exact publishable files without publishing. `swipl-wasm` is a build-time dependency; the generated package has no runtime JS dependencies.

The repository currently has no license file, so a license must be selected before public release.
