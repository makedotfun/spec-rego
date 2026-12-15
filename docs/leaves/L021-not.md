# L021-not

Negation: `not expr` and the explicit-body form `not { body }`. A negated literal holds exactly when its inner
literal or body has no env — undefined and false both make it hold, any success makes it fail, and it binds
nothing. Errors from inside propagate; a non-strict builtin error is undefined inside, so the negation holds.
A negated literal runs after the literals of its body that bind the variables it mentions, as OPA's safety pass
reorders, and a variable mentioned inside `not { … }` must be bound outside it or declared inside it.

Re-checked against the wave-2 case store; the implementation is unchanged from the first submission.
