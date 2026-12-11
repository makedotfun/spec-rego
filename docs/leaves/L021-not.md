# L021-not: Negation — `not expr`, undefined as true

Weight 2, wave 2. Parent: L012-assign (landed). Files: `src/lang/not.js`,
`src/lang/not/safety.js`, `src/lang/not/blocks.js`. Tests: `test/L021-not.js`.

## What it is

`not` holds exactly when the thing after it has no result. The inner literal is
evaluated as usual and its bindings are dropped: nothing under a negation binds.

```
p if { not f(1) }        # true when f(1) is undefined, false when it holds
p if { not false }       # true
p if { not count([1], 2) }  # true
p if { not x = 1 }       # true when x is not 1 (x must be bound outside)
```

The seed core refused every negated call and `not false`; this leaf takes the
evaluation of negated literals over (`intercept('literal', 'Not', …)`) and
evaluates the inner literal plainly.

## The three shapes after `not`

- **One expression** — `not input.a`, `not a = f(1)`, `not q`. A single literal,
  read by the parser core.
- **Parenthesised logic** — `not (input.a or input.b)`, `not (a and b)`. `and`
  binds tighter than `or`; nested parens work. The words `and`/`or` are only
  words in a module that turns them on (`import future.keywords` bare,
  `import future.keywords.and` / `.or`, or `import rego.v2`); without one,
  OPA refuses the program with a parse error, and so does this leaf.
  `import future.keywords.not` alone does **not** turn them on. The logic is
  joined by this leaf (an `And`/`Or` node), with a disjunction evaluator that
  yields the left side's results, then the right side's — the core's `Or`
  only yielded the left. Only `not (…)` can build these nodes while
  L037-logic-ops is unlanded, so no L037 case passes on its own.
- **A braced body** — `not { input.a; input.b }`. The body holds when it has
  no result. It is only a body when the module turns the keyword on (`import
  future.keywords` bare, `import future.keywords.not`, or `import rego.v2`).
  Without that, `{…}` after `not` is a set or object term, as OPA reads it.
  With the import, a brace holding a comma, a colon or a `|` at its own level
  is that term, not a body, and is refused as a parse error (`not {1, 2}`,
  `not {a: 1}`, `not {x | input.a[x]}`). `=` and `:=` do not make it a term:
  `not { z = 1 }` is a body. A query has no imports, so `not {a; b}` in a
  query is a parse error.

`not` never negates `not`, `some` or `every`: each is a parse error, with
OPA's wording (`unexpected not keyword`, `unexpected some keyword: illegal
negation of 'some'`, `unexpected every keyword: illegal negation of 'every'`).

## A composite term after `not`

OPA hoists a set, object, array, comprehension or template after `not` into
an assignment first, so when the term has no value the rule fails instead of
the negation holding: `not {q}` with `q` undefined is undefined, while
`not q` is true; `not [input.missing]` is undefined. A ref, a call or a
scalar is not hoisted: `not input.missing` and `not f(1)` (for a function
that returns nothing) are true.

## Safety

OPA reorders a body so every variable is bound before it is used. The seed's
check reads a body once from the top, so it calls a variable unsafe when a
negated literal needs it and a later literal binds it. This leaf's spelling
(`src/lang/not/safety.js`) moves such a literal after its binders before the
check runs, and the same move is applied to the program itself once the
stages have passed, so evaluation sees the binders first too:
`not a = f(1); a = f(2)` evaluates with `a = 2`.

Two checks the seed's safety does not know are run by this leaf's finisher
(`afterStages`):

- **A negated `and`/`or`**: its variables must be bound outside the
  negation. It is spelled as its sides negated one by one for the check
  alone, so `not (x = 1 or x = 2)` is refused as `var x is unsafe`, while
  the same with `x := 1` first evaluates.
- **A `not { … }` block**: a block is a body of its own. It is checked alone,
  with the variables the enclosing body has already bound as its starting
  set, so `not { z }` is refused but `not { input.y[z] }` — where the block
  binds `z` by iteration — is safe.

A refusal is only OPA's when it survives every leaf's spelling (a head's
refs moved into the body, a unification of two patterns as its pairs): the
finisher asks the full respell, and throws the respelled check's own error,
so it names the variable OPA names.

The modules stage's resolver never looks inside a `not` block, so a call
there keeps `target: null` and evaluates to nothing. The finisher resolves
each block's body with the same resolver and the rule's own context
(`src/lang/not/blocks.js`), so `not { 1 = 1 }` and `not { count(xs, n) }`
evaluate like the same literals outside the block.

## Boundaries

- `{x | …}` after `not` without the import parses as a set with an `or`
  call, not a comprehension: set comprehensions belong to L049-sets, so
  `not {x | input.a[x]}` without the import is out of this leaf's scope.
- An unknown function inside a `not { … }` block is not refused by the
  compile checks (their walkers do not look inside blocks); it evaluates to
  nothing, so the negation holds.
