import type { PrologSourceFile, RunInput } from "./protocol";

const CONFIG_PATH = ".meta/config.json";

type FileMap = Record<string, string>;

interface FilePatterns {
  solution: string[];
  test: string[];
  extra: string[];
  editor: string[];
}

export function prepareRunInput(
  slug: string,
  files: FileMap,
  userPaths: string[],
): RunInput {
  if (!slug.trim()) throw new Error("An exercise slug is required.");

  const configSource = files[CONFIG_PATH];
  if (typeof configSource !== "string") {
    throw new Error(`Expected '${CONFIG_PATH}' in the exercise files.`);
  }

  const patterns = readFilePatterns(configSource);
  const solutionMatchers = patterns.solution.map(globToRegExp);
  const testMatchers = patterns.test.map(globToRegExp);
  const extraMatchers = patterns.extra.map(globToRegExp);
  const editorMatchers = patterns.editor.map(globToRegExp);

  const testPathSet = new Set(
    Object.keys(files).filter((path) => matchesAny(path, testMatchers)),
  );
  if (userPaths.some((path) => testPathSet.has(path))) {
    throw new Error("Submitted paths must not include configured test files.");
  }

  const solutionPaths = [...new Set(userPaths)].filter((path) =>
    matchesAny(path, solutionMatchers),
  );
  if (solutionPaths.length === 0) {
    throw new Error(
      `Expected at least one submitted solution file matching ${patterns.solution.join(", ")}.`,
    );
  }
  if (solutionPaths.some((path) => typeof files[path] !== "string")) {
    throw new Error("A submitted solution file is missing from the exercise files.");
  }
  if (testPathSet.size === 0) {
    throw new Error(
      `Expected at least one test file matching ${patterns.test.join(", ")}.`,
    );
  }

  const editorPathSet = new Set(
    Object.keys(files).filter((path) => matchesAny(path, editorMatchers)),
  );
  if (userPaths.some((path) => editorPathSet.has(path))) {
    throw new Error("Submitted paths must not modify configured read-only files.");
  }

  const solutionSet = new Set(solutionPaths);
  const tests = [...testPathSet].map((path) => sourceFile(files, path));
  const solutions = solutionPaths.map((path) => sourceFile(files, path));
  const supportPaths = Object.keys(files).filter(
    (path) =>
      (matchesAny(path, extraMatchers) || editorPathSet.has(path)) &&
      !solutionSet.has(path) &&
      !testPathSet.has(path),
  );

  return {
    slug,
    solutions,
    tests,
    support: supportPaths.map((path) => sourceFile(files, path)),
  };
}

function readFilePatterns(configSource: string): FilePatterns {
  let parsed: unknown;
  try {
    parsed = JSON.parse(configSource);
  } catch {
    throw new Error(`'${CONFIG_PATH}' is not valid JSON.`);
  }

  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error(`'${CONFIG_PATH}' must be an object.`);
  }
  if (!("files" in parsed)) {
    throw new Error(`'${CONFIG_PATH}' must declare a files object.`);
  }
  const configFiles = parsed.files;
  if (
    typeof configFiles !== "object" ||
    configFiles === null ||
    Array.isArray(configFiles)
  ) {
    throw new Error(`'${CONFIG_PATH}' must declare a files object.`);
  }
  const filePatterns: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(configFiles)) {
    filePatterns[key] = value;
  }

  return {
    solution: readPatterns(filePatterns, "solution", true),
    test: readPatterns(filePatterns, "test", true),
    extra: readPatterns(filePatterns, "extra", false),
    editor: readPatterns(filePatterns, "editor", false),
  };
}

function readPatterns(
  files: Record<string, unknown>,
  key: string,
  required: boolean,
): string[] {
  const value = files[key];
  if (value === undefined && !required) return [];
  if (!Array.isArray(value) || !value.every((pattern) => typeof pattern === "string")) {
    throw new Error(`'${CONFIG_PATH}' files.${key} must be an array of path patterns.`);
  }
  return value;
}

function matchesAny(path: string, matchers: RegExp[]): boolean {
  return matchers.some((matcher) => matcher.test(path));
}

function globToRegExp(glob: string): RegExp {
  let expression = "^";
  for (let index = 0; index < glob.length; index += 1) {
    const character = glob[index]!;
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

function sourceFile(files: FileMap, path: string): PrologSourceFile {
  const source = files[path];
  if (typeof source !== "string") {
    throw new Error(`Configured file '${path}' is missing from the exercise files.`);
  }
  return { path, source };
}

