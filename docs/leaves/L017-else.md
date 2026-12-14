# L017-else

`else` chains on complete rules and functions.

A definition answers with the first branch that gives a value: the definition itself,
then each `else` branch in order. A branch is silent when its body never holds, when
its head is undefined under every answer of its body, or (not strict) when a builtin
error stops it; strict, a builtin error is the answer. Several definitions of one rule
must still agree, and a conflict names the branch each value came from, at the line
that branch starts. A `default` answers only when the whole chain is silent.

Functions reach the chain through `core/definitions.js` (`values`/`entries` here).
Complete rule sets holding a chain are computed here through the context's cache, the
way L008-default puts a default there; a set with no chain stays L007-complete's.

A keyword that starts a ref (`some.foo`, `false.foo`) is a rule name, not the keyword:
the literal syntax here answers that ref form and hands the ordinary `some`/`not`/
`every` and scalar forms back to their own readings. `default.foo`, `else.foo` and
`import.foo` heads likewise: core/syntax.js keys those spellings as `ident` when a `.`
stands against the word, noted while the source tokenizes through this leaf's lexemes
for the punctuation beside them, so the genuine `default`/`else`/`import` forms keep
their keyword reading.
