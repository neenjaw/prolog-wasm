# Exercism Prolog browser test runner

A local playground for running Prolog exercise tests with SWI-Prolog compiled to WebAssembly. SWI-Prolog and PlUnit execute only in a dedicated browser Worker; the main thread sends the source and displays results/output.

## Run locally

```sh
pnpm install
pnpm dev
```

Open the Vite URL and choose a fixture. The editors start with its solution and PlUnit tests; edit either source, then select **Run tests**. **Reset fixture** restores the selected preset. The fixture list includes an all-tests triangle example, mixed pass/fail cases, a syntax error, and a non-terminating test for cancel/timeout behavior.

Each run gets a fresh Worker. The main-thread timeout terminates the Worker, and Prolog does not fall back to running on the UI thread.

## Current scope

This playground is the first dogfood surface for the runner module. It runs the provided source strings with pending PlUnit tests enabled and captures PlUnit progress messages into ordered per-test results. It does not yet load the full Exercism track repository or resolve `.meta/config.json` inputs.
