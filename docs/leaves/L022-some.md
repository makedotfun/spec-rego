# L022-some

`some x, y` declares locals without binding them. The parser tries the
membership entry first, so patterns and ground terms in `some … in …` keep
their own leaf's reading, and backs out to a list of variables when no
membership declaration stands there. The `Some` literal holds once under its
environment; renaming, shadowing, unused declarations and safety are the
compile stages' work.

A ref with a variable among its keys is run before the call around it, through
`src/core/iteration.js`, as composites already do. That binds the variable
for the whole call, including an argument written before the ref, so
`some foo; foo == input.foos[foo]` keeps only the fixpoint keys. Unification
and assignment keep their own pattern handling. The shared intercept chain
now lets `next` continue under arguments an intercept supplies, which is how
the bound environment reaches the call evaluator.
