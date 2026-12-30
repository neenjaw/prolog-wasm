import { triangleSolution } from "./worker/prolog/triangle-solution";
import { triangleTest } from "./worker/prolog/triangle-test";

export interface Fixture {
  id: string;
  title: string;
  description: string;
  solution: string;
  tests: string;
}

export const fixtures: Fixture[] = [
  {
    id: "triangle",
    title: "Triangle — all track tests",
    description:
      "The existing triangle sample exercises PlUnit pending conditions and --all handling.",
    solution: triangleSolution,
    tests: triangleTest,
  },
  {
    id: "partial-failure",
    title: "Mixed pass and fail",
    description: "One passing test and one ordinary failed assertion.",
    solution: "answer(42).\n",
    tests: `:- begin_tests(feedback).

test(correct_answer) :- answer(42).
test(wrong_answer) :- answer(41).

:- end_tests(feedback).
`,
  },
  {
    id: "syntax-error",
    title: "Solution syntax error",
    description: "A malformed solution should surface a useful load/test error.",
    solution: "answer(42 :-\n",
    tests: `:- begin_tests(syntax_error).

test(answer_is_loaded) :- answer(42).

:- end_tests(syntax_error).
`,
  },
  {
    id: "non-terminating",
    title: "Non-terminating test",
    description:
      "Run this fixture to exercise the Worker timeout, or cancel it sooner.",
    solution: "loop_forever :- loop_forever.\n",
    tests: `:- begin_tests(timeout).

test(non_terminating) :- loop_forever.

:- end_tests(timeout).
`,
  },
];
