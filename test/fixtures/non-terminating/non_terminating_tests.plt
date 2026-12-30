:- begin_tests(timeout).

test(non_terminating) :- loop_forever.

:- end_tests(timeout).
