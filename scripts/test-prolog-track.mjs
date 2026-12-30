import assert from "node:assert/strict";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { serveBuiltDirectory } from "../test/helpers/serve-built.mjs";

const workspaceRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outputDirectory = path.join(workspaceRoot, ".test-dist");
const TEXT_EXTENSIONS = new Set([".pl", ".plt", ".json", ".txt", ".csv"]);

function parseArguments(argv) {
  const options = {
    trackDir: process.env.EXERCISM_PROLOG_TRACK,
    section: "all",
    slug: undefined,
    sequentialThreadCompat: false,
    output: path.join(outputDirectory, "prolog-track-results.jsonl"),
  };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--") continue;
    if (argument === "--sequential-thread-compat") {
      options.sequentialThreadCompat = true;
      continue;
    }
    if (argument === "--help" || argument === "-h") {
      return { help: true };
    }
    if (argument === "--track-dir" || argument === "--section" || argument === "--slug" || argument === "--output") {
      const value = argv[index + 1];
      if (!value || value.startsWith("--")) throw new Error(`Missing value for ${argument}.`);
      index += 1;
      if (argument === "--track-dir") options.trackDir = value;
      if (argument === "--section") options.section = value;
      if (argument === "--slug") options.slug = value;
      if (argument === "--output") options.output = path.resolve(value);
      continue;
    }
    throw new Error(`Unknown option: ${argument}`);
  }
  if (!options.trackDir) throw new Error("Pass --track-dir <path> or set EXERCISM_PROLOG_TRACK.");
  if (!["all", "practice", "concept"].includes(options.section)) {
    throw new Error("--section must be all, practice, or concept.");
  }
  return options;
}

function globToRegExp(glob) {
  let expression = "^";
  for (let index = 0; index < glob.length; index += 1) {
    const character = glob[index];
    if (character === "*" && glob[index + 1] === "*") {
      if (glob[index + 2] === "/") {
        expression += "(?:.*/)?";
        index += 2;
      } else {
        expression += ".*";
        index += 1;
      }
    } else if (character === "*") {
      expression += "[^/]*";
    } else {
      expression += character.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    }
  }
  return new RegExp(`${expression}$`);
}

function readPatterns(fileConfig, key, required = false) {
  const value = fileConfig[key];
  if (value === undefined && !required) return [];
  if (!Array.isArray(value) || !value.every((pattern) => typeof pattern === "string")) {
    throw new Error(`.meta/config.json files.${key} must be an array of path patterns.`);
  }
  return value;
}

function matchesAny(filePath, patterns) {
  return patterns.some((pattern) => globToRegExp(pattern).test(filePath));
}

function walkExercise(directory, current = directory, files = {}) {
  for (const entry of readdirSync(current, { withFileTypes: true })) {
    if (entry.name === ".git" || entry.name === ".docs") continue;
    const absolutePath = path.join(current, entry.name);
    if (entry.isDirectory()) {
      walkExercise(directory, absolutePath, files);
      continue;
    }
    if (!TEXT_EXTENSIONS.has(path.extname(entry.name))) continue;
    const relativePath = path.relative(directory, absolutePath).split(path.sep).join("/");
    files[relativePath] = readFileSync(absolutePath, "utf8");
  }
  return files;
}

function findConfiguredPaths(files, patterns, excluded = new Set()) {
  return [...new Set(Object.keys(files).filter((filePath) =>
    !excluded.has(filePath) && matchesAny(filePath, patterns),
  ))].sort();
}

function solutionTargetForExample(examplePath) {
  const directory = path.posix.dirname(examplePath);
  const fileName = path.posix.basename(examplePath).replace(/\.example(?=\.[^.]+$)/, "");
  return directory === ".meta" ? fileName : path.posix.join(directory, fileName);
}

function prepareCanonicalExercise(trackDir, section, slug) {
  const exerciseDir = path.join(trackDir, "exercises", section, slug);
  const files = walkExercise(exerciseDir);
  const configSource = files[".meta/config.json"];
  if (!configSource) throw new Error("Missing .meta/config.json.");

  const config = JSON.parse(configSource);
  if (!config.files || typeof config.files !== "object") {
    throw new Error("Invalid .meta/config.json: expected files object.");
  }
  const solutionPatterns = readPatterns(config.files, "solution", true);
  const testPatterns = readPatterns(config.files, "test", true);
  const examplePatterns = readPatterns(config.files, "example", true);
  const testPaths = findConfiguredPaths(files, testPatterns);
  const examplePaths = findConfiguredPaths(files, examplePatterns);
  const exampleSet = new Set(examplePaths);
  const testSet = new Set(testPaths);
  const solutionPaths = findConfiguredPaths(files, solutionPatterns, new Set([...exampleSet, ...testSet]));

  if (testPaths.length === 0) throw new Error("No configured .plt test files were found.");
  if (examplePaths.length === 0) throw new Error("No configured canonical example files were found.");
  if (solutionPaths.length === 0) {
    const exactPaths = solutionPatterns.filter((pattern) => !pattern.includes("*") && !exampleSet.has(pattern));
    solutionPaths.push(...exactPaths);
  }
  if (solutionPaths.length === 0) throw new Error("No configured solution path could be resolved.");

  const exampleBySolution = new Map();
  for (const examplePath of examplePaths) {
    const target = solutionTargetForExample(examplePath);
    const matchingSolutions = solutionPaths.filter((solutionPath) =>
      solutionPath === target || path.posix.basename(solutionPath) === path.posix.basename(target),
    );
    if (matchingSolutions.length === 1) exampleBySolution.set(matchingSolutions[0], examplePath);
  }
  if (solutionPaths.length === 1 && examplePaths.length === 1 && exampleBySolution.size === 0) {
    exampleBySolution.set(solutionPaths[0], examplePaths[0]);
  }
  if (exampleBySolution.size !== solutionPaths.length) {
    throw new Error(
      `Could not unambiguously map canonical examples (${examplePaths.join(", ")}) to solution paths (${solutionPaths.join(", ")}).`,
    );
  }

  for (const [solutionPath, examplePath] of exampleBySolution) {
    files[solutionPath] = files[examplePath];
  }

  return {
    slug,
    files,
    userPaths: solutionPaths,
  };
}

function needsSequentialThreadCompat(result) {
  return result.tests?.some(
    (test) =>
      test.status === "error" &&
      /Unknown procedure: concurrent_maplist\/3/.test(test.message),
  );
}

function addSequentialThreadShim(input) {
  const files = { ...input.files };
  const patchedPaths = input.userPaths.filter((path) => {
    const source = files[path];
    if (typeof source !== "string" || !/\bconcurrent_maplist\s*\(/.test(source)) {
      return false;
    }
    files[path] = `${source}\n\n% Opt-in full-track compatibility: WASM has no native thread library.\nconcurrent_maplist(Goal, Inputs, Outputs) :- maplist(Goal, Inputs, Outputs).\n`;
    return true;
  });

  return patchedPaths.length > 0 ? { ...input, files } : null;
}

function summarize(result) {
  const tests = result.tests ?? [];
  return {
    version: result.version,
    status: result.status,
    message: result.message,
    total: tests.length,
    passed: tests.filter((test) => test.status === "pass").length,
    failed: tests.filter((test) => test.status === "fail").length,
    errored: tests.filter((test) => test.status === "error").length,
    failures: tests
      .filter((test) => test.status !== "pass")
      .map(({ name, status, message }) => ({ name, status, message })),
  };
}

function exerciseDirectories(trackDir, section, filterSlug) {
  const requestedSections = section === "all" ? ["concept", "practice"] : [section];
  const sections = requestedSections.filter((name) => {
    const sectionPath = path.join(trackDir, "exercises", name);
    if (existsSync(sectionPath) && statSync(sectionPath).isDirectory()) return true;
    if (section !== "all") throw new Error(`Missing exercise section: ${sectionPath}`);
    return false;
  });
  if (sections.length === 0) {
    throw new Error(`No concept or practice exercise sections found under ${trackDir}/exercises.`);
  }
  return sections.flatMap((name) => {
    const sectionPath = path.join(trackDir, "exercises", name);
    return readdirSync(sectionPath, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => ({ section: name, slug: entry.name }))
      .filter((exercise) => !filterSlug || exercise.slug === filterSlug);
  });
}

function printUsage() {
  console.log(
    "Usage: pnpm test:track -- --track-dir <path> [--section all|practice|concept] [--slug <slug>] [--sequential-thread-compat] [--output <jsonl-path>]",
  );
}

async function main() {
  const options = parseArguments(process.argv.slice(2));
  if (options.help) {
    printUsage();
    return;
  }
  const trackDir = path.resolve(options.trackDir);
  if (!existsSync(path.join(trackDir, "exercises"))) {
    throw new Error(`No exercises/ directory found under ${trackDir}.`);
  }

  const exercises = exerciseDirectories(trackDir, options.section, options.slug);
  if (exercises.length === 0) throw new Error("No exercises matched the requested filters.");
  const outputPath = path.resolve(options.output);
  mkdirSync(path.dirname(outputPath), { recursive: true });

  const { server, origin } = await serveBuiltDirectory(outputDirectory);
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const records = [];
  const execute = async (input) => {
    const before = await page.evaluate(() => window.workerCounts());
    const outcome = await page.evaluate(
      (fixture) => window.runFixture(fixture),
      input,
    );
    const after = await page.evaluate(() => window.workerCounts());
    return {
      outcome,
      workerDelta: {
        started: after.started - before.started,
        terminated: after.terminated - before.terminated,
      },
    };
  };

  try {
    await page.goto(`${origin}/test/browser/index.html`);
    await page.waitForFunction(() => window.testReady === true);

    for (const exercise of exercises) {
      const started = performance.now();
      let summary;
      let compatibilityMode;
      try {
        const input = prepareCanonicalExercise(trackDir, exercise.section, exercise.slug);
        let { outcome, workerDelta } = await execute(input);
        if (options.sequentialThreadCompat && needsSequentialThreadCompat(outcome.result)) {
          const compatibleInput = addSequentialThreadShim(input);
          if (compatibleInput) {
            const retry = await execute(compatibleInput);
            outcome = retry.outcome;
            workerDelta = {
              started: workerDelta.started + retry.workerDelta.started,
              terminated: workerDelta.terminated + retry.workerDelta.terminated,
            };
            compatibilityMode = "concurrent_maplist=>sequential maplist";
          }
        }
        summary = summarize(outcome.result);
        if (
          workerDelta.started !== (compatibilityMode ? 2 : 1) ||
          workerDelta.terminated !== (compatibilityMode ? 2 : 1)
        ) {
          summary.workerError = `Unexpected Worker lifecycle counts: ${workerDelta.started} started, ${workerDelta.terminated} terminated.`;
        }
        if (compatibilityMode) summary.compatibilityMode = compatibilityMode;
      } catch (error) {
        summary = {
          version: 1,
          status: "error",
          message: error instanceof Error ? error.message : String(error),
          total: 0,
          passed: 0,
          failed: 0,
          errored: 0,
          failures: [],
        };
      }

      const record = {
        section: exercise.section,
        slug: exercise.slug,
        ...summary,
        durationMs: Math.round(performance.now() - started),
      };
      records.push(record);
      const modeLabel = record.compatibilityMode ? ` [${record.compatibilityMode}]` : "";
      console.log(
        `${record.section}/${record.slug}: ${record.status} (${record.passed}/${record.total} passed)${modeLabel}`,
      );
    }
  } finally {
    await page.close();
    await browser.close();
    server.close();
  }

  const output = `${records.map((record) => JSON.stringify(record)).join("\n")}\n`;
  writeFileSync(outputPath, output);
  const failures = records.filter((record) => record.status !== "pass" || record.workerError);
  console.log(`\n${records.length} exercises; ${failures.length} non-passing. Results: ${outputPath}`);
  if (failures.length > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  printUsage();
  process.exitCode = 2;
});
