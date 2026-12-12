# L017-else: `else` chains on complete rules and functions

An `else` chain is tried only when the definition before it gives nothing: its body never holds, its head
is undefined under every env of the body, or a builtin in either fails unstrictly (strict, that failure
stops the query as itself). Each link then gives its own values through the same definition walk, in the
env the definition started from -- for a function, the env its argument patterns matched in, so a branch
reads the arguments the head bound -- and the first link that gives anything settles the chain, however
long it is. A value travels with the branch that gives it, so a conflict error names the branch's own
place in its module, not the head rule's; the branch's line is recovered from its source text once the
compile stages have passed, the parser leaving it unplaced. A complete rule set holding a chain is
answered through the same agreed-value walk a function takes, an assigned default still answering when
no definition does and the default leaf's cache substitution covering the rest; a set without a chain
keeps the complete leaf's evaluator untouched, and a chain that reads its own rule again is the
recursion error.

A keyword heading a ref (`else.foo`, `default.foo`, `true.foo`) is no keyword at a rule head or a
literal's head, as OPA reads it: the `.` is lexed by this leaf so the head is noted before the parser
asks, and `tokenKey` answers `ident` for it. In term position (`x := true.foo`) OPA refuses the ref,
and so does the operand parser still.
