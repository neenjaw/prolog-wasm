pending :-
    current_prolog_flag(argv, ['--all'|_]).
pending :-
    write('\nA TEST IS PENDING!\n'),
    fail.

:- begin_tests(triangle).

test(first_test, condition(true)) :-
    triangle(equilateral).

test(pending_test, condition(pending)) :-
    triangle(equilateral).

:- end_tests(triangle).
