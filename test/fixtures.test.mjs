import assert from "node:assert/strict";
import { createServer } from "node:http";
import { extname, join, relative, resolve, sep } from "node:path";
import { after, before, test } from "node:test";
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const testDirectory = fileURLToPath(new URL(".", import.meta.url));
const rootDirectory = resolve(testDirectory, "..");
const fixturesDirectory = join(testDirectory, "fixtures");
const outputDirectory = join(rootDirectory, ".test-dist");
const updateSnapshots = process.argv.includes("--update") || process.env.UPDATE_SNAPSHOTS === "1";

const fixtureDirectories = readdirSync(fixturesDirectory, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => join(fixturesDirectory, entry.name))
  .filter((directory) => existsSync(join(directory, "fixture.json")));

function readFixture(directory) {
  const manifest = JSON.parse(readFileSync(join(directory, "fixture.json"), "utf8"));
  const files = {};
  const collect = (currentDirectory) => {
    for (const entry of readdirSync(currentDirectory, { withFileTypes: true })) {
      const absolutePath = join(currentDirectory, entry.name);
      if (entry.isDirectory()) {
        collect(absolutePath);
      } else if (entry.name !== "fixture.json" && entry.name !== "expected_browser_result.json") {
        const path = relative(directory, absolutePath).split(sep).join("/");
        files[path] = readFileSync(absolutePath, "utf8");
      }
    }
  };
  collect(directory);
  return { ...manifest, directory, files };
}

const fixtures = fixtureDirectories.map(readFixture);
const snapshotFixtures = fixtures.filter((fixture) => fixture.runMode !== "lifecycle");
const lifecycleFixture = fixtures.find((fixture) => fixture.runMode === "lifecycle");

function contentType(path) {
  const types = {
    ".css": "text/css",
    ".html": "text/html",
    ".js": "text/javascript",
    ".json": "application/json",
    ".wasm": "application/wasm",
  };
  return types[extname(path)] ?? "application/octet-stream";
}

async function startServer() {
  const server = createServer((request, response) => {
    const pathname = decodeURIComponent(new URL(request.url ?? "/", "http://localhost").pathname);
    const requestedPath = pathname === "/" ? "/index.html" : pathname;
    let file = resolve(outputDirectory, `.${requestedPath}`);
    if (!file.startsWith(`${outputDirectory}${sep}`)) {
      response.writeHead(400).end();
      return;
    }
    if (existsSync(file) && statSync(file).isDirectory()) file = join(file, "index.html");
    if (!existsSync(file)) {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, { "content-type": contentType(file) });
    response.end(readFileSync(file));
  });

  await new Promise((resolveListen, rejectListen) => {
    server.once("error", rejectListen);
    server.listen(0, "127.0.0.1", resolveListen);
  });
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  return { server, origin: `http://127.0.0.1:${address.port}` };
}

let server;
let browser;
let origin;

before(async () => {
  assert.ok(
    existsSync(join(outputDirectory, "test/browser/index.html")),
    "Run `pnpm test:build` before the browser tests.",
  );
  ({ server, origin } = await startServer());
  browser = await chromium.launch();
});

after(async () => {
  await browser?.close();
  server?.close();
});

async function openTestPage() {
  const page = await browser.newPage();
  await page.goto(`${origin}/test/browser/index.html`);
  await page.waitForFunction(() => window.testReady === true);
  return page;
}

function fixtureInput(fixture) {
  return {
    slug: fixture.slug,
    files: fixture.files,
    userPaths: fixture.userPaths,
  };
}

for (const fixture of snapshotFixtures) {
  test(`${fixture.id}: Worker result snapshot`, { timeout: 60000 }, async () => {
    const page = await openTestPage();
    try {
      const actual = await page.evaluate(
        (input) => window.runFixture(input),
        fixtureInput(fixture),
      );
      const snapshotPath = join(fixture.directory, "expected_browser_result.json");

      if (updateSnapshots) {
        writeFileSync(snapshotPath, `${JSON.stringify(actual, null, 2)}\n`);
      }
      assert.ok(existsSync(snapshotPath), `Missing snapshot: ${snapshotPath}`);
      assert.deepEqual(actual, JSON.parse(readFileSync(snapshotPath, "utf8")));
      assert.equal(actual.workers.started, 1, "A valid run must start a dedicated Worker");
      assert.equal(actual.workers.terminated, 1, "The Worker must terminate after a run");
      if (fixture.serverStatus) assert.equal(actual.result.status, fixture.serverStatus);
    } finally {
      await page.close();
    }
  });
}

test("invalid config returns a v1 error without starting a Worker", async () => {
  const page = await openTestPage();
  try {
    const result = await page.evaluate(() =>
      window.runFixture({ slug: "missing-config", files: {}, userPaths: [] }),
    );
    assert.deepEqual(result.result, {
      version: 1,
      status: "error",
      message: "Expected '.meta/config.json' in the exercise files.",
      tests: [],
    });
    assert.deepEqual(result.workers, { started: 0, terminated: 0 });
  } finally {
    await page.close();
  }
});

test("a submitted test path is rejected before Worker creation", async () => {
  const fixture = fixtures.find((item) => item.id === "partial-failure");
  assert.ok(fixture);
  const page = await openTestPage();
  try {
    const result = await page.evaluate(
      (input) =>
        window.runFixture({ ...input, userPaths: [...input.userPaths, "partial_failure_tests.plt"] }),
      fixtureInput(fixture),
    );
    assert.equal(result.result.version, 1);
    assert.equal(result.result.status, "error");
    assert.match(result.result.message, /must not include configured test files/);
    assert.deepEqual(result.workers, { started: 0, terminated: 0 });
  } finally {
    await page.close();
  }
});

test("nested config globs select files and return ordered v3 tests", async () => {
  const page = await openTestPage();
  try {
    const result = await page.evaluate(() =>
      window.runFixture({
        slug: "nested-glob",
        userPaths: ["nested/answer.pl"],
        files: {
          ".meta/config.json": JSON.stringify({
            files: { solution: ["**/*.pl"], test: ["**/*_tests.plt"] },
          }),
          "nested/answer.pl": "answer(42).",
          "nested/answer_tests.plt":
            ":- begin_tests(api).\ntest(works) :- answer(42).\n:- end_tests(api).",
        },
      }),
    );
    assert.equal(result.result.version, 3);
    assert.equal(result.result.status, "pass");
    assert.deepEqual(result.result.tests.map(({ name, status }) => ({ name, status })), [
      { name: "api:works", status: "pass" },
    ]);
    assert.deepEqual(result.workers, { started: 1, terminated: 1 });
  } finally {
    await page.close();
  }
});

test("abort terminates the Worker and a following run is clean", { timeout: 60000 }, async () => {
  assert.ok(lifecycleFixture);
  const triangle = fixtures.find((item) => item.id === "triangle");
  assert.ok(triangle);
  const page = await openTestPage();
  try {
    const result = await page.evaluate(async ({ nonTerminating, passing }) => {
      const aborted = await window.runWithAbort(nonTerminating, 150);
      const next = await window.runFixture(passing);
      return { aborted, next, workers: window.workerCounts() };
    }, { nonTerminating: fixtureInput(lifecycleFixture), passing: fixtureInput(triangle) });
    assert.equal(result.aborted.result.version, 1);
    assert.equal(result.aborted.result.message, "Run cancelled");
    assert.equal(result.next.result.status, "pass");
    assert.deepEqual(result.workers, { started: 2, terminated: 2 });
  } finally {
    await page.close();
  }
});

test("the Worker client timeout terminates a non-terminating query", { timeout: 15000 }, async () => {
  assert.ok(lifecycleFixture);
  const page = await openTestPage();
  try {
    const result = await page.evaluate(
      ({ input, timeoutMs }) => window.runWorkerWithTimeout(input, timeoutMs),
      { input: fixtureInput(lifecycleFixture), timeoutMs: 1500 },
    );
    assert.match(result.error ?? "", /time limit/);
    assert.deepEqual(result.workers, { started: 1, terminated: 1 });
  } finally {
    await page.close();
  }
});

test("the local playground loads and runs the fixture API", { timeout: 60000 }, async () => {
  const page = await browser.newPage();
  try {
    await page.goto(`${origin}/index.html`);
    await page.getByRole("heading", { name: "Exercism Prolog test runner" }).waitFor();
    await page.getByRole("button", { name: "Run tests" }).click();
    await page.getByText("2 passed, 0 failed, 0 errored", { exact: true }).waitFor();
  } finally {
    await page.close();
  }
});
