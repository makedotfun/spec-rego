# L021-not: Negation: `not expr`, undefined as true

Weight 2, layer `lang`, parent L012-assign. Owns `src/lang/not.js`, `test/L021-not.js` and this note.

## What it registers

- Syntax `literal` / `not`: the parse function for a negated literal.
- Node `Not`: the evaluator of a negated literal, answering the environment around it once when the literal
  without its negation has no solution under it, and no environment when it has one.

## Semantics

A negated literal holds, once and binding nothing, exactly when its expression is false or undefined under the
bindings around it. Every other defined value (`null`, `0`, `""`, `[]`) makes it fail.

What OPA's compiler takes out of the expression before the negation runs — nested calls, the refs inside a
composite, a call's ref arguments, the segments of a ref that is a side of `=` or the whole expression — is
evaluated first, outside the negation, so an undefined part there leaves the whole literal undefined
(`not input.missing == 1` in a query, `not count(input.missing) == 1`, `not 1 in input.missing`), while a part
left inside makes it hold (`not input.missing = 1`, and `not input.missing == 1` in a module, where `==` is
read as `=` first). In a module that imports the keyword (`future.keywords.not`, all of `future.keywords`, or
`rego.v2`) all of the expression is evaluated inside the negation instead, so an undefined part makes it hold.
That reading of a negated expression is the core's (`src/core/negation.js` over `src/core/negation-lift.js`),
standing in front of the evaluator's answer for a negated literal; this leaf's `Not` evaluator is the plain
form behind it, and registering it as a real node is what the `with` leaves check (`landedNode('Not')`) before
routing a negated literal with modifiers through `evalLiteral` under the replacement.

Variables of a negated expression are bound around it, never by it: a variable only it would bind is the safety
stage's `rego_unsafe_var_error`, and `:=` inside it is the locals stage's
`cannot assign vars inside negated expression`. A body may still be reordered so a variable is bound before the
negation that reads it (`not x = 1; x = 2` holds, `not x = 2; x = 2` does not). An error inside a negation is
the literal's own: a rule conflict stops the query, and a builtin error leaves the literal undefined unless
strict, when it is reported.

## Parsing

A plain negated expression is read as the parser core reads a plain expression literal — a term, the comma form
of `in` included (`not "a", 1 in {"a": 1}`), then optionally `=` or `:=` and a second term — with `negated`
set on it. A `with` after it is kept on the literal by the parser core, and an `and`/`or` after it binds
looser than the `not`.

`not { … }` and `not (…)` are handed to the `logic` table's `not` entry (L037-logic-ops): under the keyword
imports they are a negated explicit body or group, an `And`/`Or` with `negated` set, whose bindings do not
escape it (`not { x := 1 }` fails because its body succeeds; `not { x := input.missing }` holds). Without
those imports the same entry reads them plainly, as a negated set or object term and a negated parenthesised
term, so `not {1, 2}` fails and `not (1 == 2)` holds; with the import, `not {1, 2}` is an explicit body and a
parse error. A `with` after either form belongs to the whole negated literal, and a following `and`/`or` chain
is read there too.

`some` and `every` cannot be negated, and neither can a second `not`: none of them is a term, so
`not some x in [1]`, `not every x in [1] { x == 1 }` and `not not input.a` are parse errors. Inside an explicit
body they stand as usual (`not { some x in [1, 2]; x == 3 }` holds).

## Checks

`examples/L021-not.json`: 13/14 at the head this lands over (the explicit-body case did not parse), 14/14 with
this leaf. `test/L021-not.js` covers the examples plus the readings above.
