:- begin_tests(feedback).

test(correct_answer) :- answer(42).
test(wrong_answer) :- answer(41).

:- end_tests(feedback).
