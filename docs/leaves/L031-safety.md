# L031-safety: safety reordering

Bodies reordered so every variable is bound before use, as OPA v1.23.0's safety stage does:
repeatedly take the first remaining literal whose required variables are all bound, and add
the variables it binds. A ref with a bound head binds its path variables; `=` binds a side's
pattern variables when the other side is safe, and a variable unified against a groundable
term, transitively (`{"a": x, "b": 2} = {"b": y, "a": 1}` binds both, `x = y` binds none);
`:=` binds its pattern, a call its output argument's pattern, `some … in` its key and value
patterns; a bare `x in xs` binds nothing. Inside `not` nothing binds, so a negated literal
waits for its variables. Nested every/and/or and comprehension bodies reorder the same way,
comprehension locals staying local. A variable no literal can bind is `rego_unsafe_var_error`.
The core's own source-order check in the `modules` stage refuses a body that only needs
reordering before this stage runs, so a review answers for that refusal when the program is
safe once reordered; a truly unsafe program keeps the core's error.
