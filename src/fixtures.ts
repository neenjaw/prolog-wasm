import { triangleSolution } from "./worker/prolog/triangle-solution";
import { triangleTest } from "./worker/prolog/triangle-test";

export interface Fixture {
  id: string;
  title: string;
  description: string;
  slug: string;
  solutionPath: string;
  testsPath: string;
  files: Record<string, string>;
  userPaths: string[];
}

function makeFixture(
  fixture: Omit<Fixture, "files" | "userPaths">,
  solution: string,
  tests: string,
): Fixture {
  const files: Record<string, string> = {
    ".meta/config.json": JSON.stringify({
      authors: [],
      contributors: [],
      files: {
        solution: [fixture.solutionPath],
        test: [fixture.testsPath],
        example: [],
      },
      blurb: fixture.description,
    }),
  };
  files[fixture.solutionPath] = solution;
  files[fixture.testsPath] = tests;

  return {
    ...fixture,
    files,
    userPaths: [fixture.solutionPath],
  };
}

export const fixtures: Fixture[] = [
  makeFixture(
    {
      id: "triangle",
      title: "Triangle — all track tests",
      description:
        "The Exercism-style triangle tests exercise pending conditions and --all handling.",
      slug: "triangle",
      solutionPath: "triangle.pl",
      testsPath: "triangle_tests.plt",
    },
    triangleSolution,
    triangleTest,
  ),
  makeFixture(
    {
      id: "partial-failure",
      title: "Mixed pass and fail",
      description: "One passing test and one ordinary failed assertion.",
      slug: "partial-failure",
      solutionPath: "partial_failure.pl",
      testsPath: "partial_failure_tests.plt",
    },
    "answer(42).\n",
    `:- begin_tests(feedback).

test(correct_answer) :- answer(42).
test(wrong_answer) :- answer(41).

:- end_tests(feedback).
`,
  ),
  makeFixture(
    {
      id: "syntax-error",
      title: "Solution syntax error",
      description: "A malformed solution should surface a useful test error.",
      slug: "syntax-error",
      solutionPath: "syntax_error.pl",
      testsPath: "syntax_error_tests.plt",
    },
    "answer(42 :-\n",
    `:- begin_tests(syntax_error).

test(answer_is_loaded) :- answer(42).

:- end_tests(syntax_error).
`,
  ),
  makeFixture(
    {
      id: "user-output",
      title: "Per-test user output",
      description: "Output printed by a passing solution is attached to its test.",
      slug: "user-output",
      solutionPath: "user_output.pl",
      testsPath: "user_output_tests.plt",
    },
    'answer(42) :- writeln("solution says hello").\n',
    `:- begin_tests(user_output).

test(answer) :- answer(42).

:- end_tests(user_output).
`,
  ),
  makeFixture(
    {
      id: "non-terminating",
      title: "Non-terminating test",
      description:
        "Run this fixture to exercise the Worker timeout, or cancel it sooner.",
      slug: "non-terminating",
      solutionPath: "non_terminating.pl",
      testsPath: "non_terminating_tests.plt",
    },
    "loop_forever :- loop_forever.\n",
    `:- begin_tests(timeout).

test(non_terminating) :- loop_forever.

:- end_tests(timeout).
`,
  ),
];
