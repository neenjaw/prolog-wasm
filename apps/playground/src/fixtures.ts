export interface Fixture {
  id: string;
  title: string;
  description: string;
  slug: string;
  solutionPath: string;
  testsPath: string;
  userPaths: string[];
  files: Record<string, string>;
  runMode?: "lifecycle";
  serverStatus?: "pass" | "fail" | "error";
}

type FixtureManifest = Omit<Fixture, "files">;

const manifestModules = import.meta.glob<string>(
  "../../../test/fixtures/*/fixture.json",
  { eager: true, query: "?raw", import: "default" },
);
const configModules = import.meta.glob<string>(
  "../../../test/fixtures/*/.meta/config.json",
  { eager: true, query: "?raw", import: "default" },
);
const sourceModules = import.meta.glob<string>(
  "../../../test/fixtures/*/*.{pl,plt}",
  { eager: true, query: "?raw", import: "default" },
);

const fixtureOrder = [
  "triangle",
  "partial-failure",
  "syntax-error",
  "user-output",
  "long-output",
  "zero-tests",
  "non-terminating",
];

export const fixtures: Fixture[] = Object.values(manifestModules)
  .map((contents) => {
    const manifest = JSON.parse(contents) as FixtureManifest;
    const fixtureRoot = `../../../test/fixtures/${manifest.id}/`;
    const files: Record<string, string> = {
      ".meta/config.json": configModules[`${fixtureRoot}.meta/config.json`]!,
    };

    for (const [path, source] of Object.entries(sourceModules)) {
      if (path.startsWith(fixtureRoot)) {
        files[path.slice(fixtureRoot.length)] = source;
      }
    }

    return { ...manifest, files };
  })
  .sort((left, right) => fixtureOrder.indexOf(left.id) - fixtureOrder.indexOf(right.id));
