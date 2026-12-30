answer :- write_chars(600).

write_chars(0) :- !.
write_chars(N) :-
    N > 0,
    write(x),
    Next is N - 1,
    write_chars(Next).
