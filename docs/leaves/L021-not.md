# L021-not: Negation: `not expr`, undefined as true

A negated literal holds, once and binding nothing of its own, exactly when the expression after
`not` has no solution under the bindings around it, as OPA v1.23.0 evaluates it: a `false`
value, and an undefined ref, call or rule, all make it hold, while every other value — `0`,
`""`, `null`, an empty collection — makes it fail. The expression is a plain body expression, a
term (the comma form `not k, v in xs` included) with an optional `=` or `:=` and a second term;
`not` before `some`, `every` or another `not` is a parse error, an assignment inside the
negation is `cannot assign vars inside negated expression`, and a variable nothing around the
negation binds is unsafe (`var x is unsafe` for `not x = 1`).

What OPA's compiler takes out of the expression before the negation runs — a nested call, a ref
among a composite's elements or a call's arguments, the segments of a ref — is evaluated
outside it, so an undefined part there leaves the literal itself undefined: in a query
`not input.missing == 1` fails while `not input.missing = 1` holds, and `not 1 in
input.missing` fails. In a module `==` is read as `=` first, so `not input.missing == 1` holds
there. The variables of the refs taken out are bound in the body around the negation. A builtin
error in a lifted call is likewise outside: `not 1/0 == 1` is undefined, and strict it answers
`div: divide by zero`; a conflict error inside the negation stops the query as anywhere else.

In a module that imports the keyword — `import future.keywords.not`, all of
`import future.keywords`, or `import rego.v2` — all of the expression is evaluated inside the
negation instead, so an undefined part makes it hold, and `not { … }` negates the whole
explicit body in braces while `not (…)` negates the grouped literal in parentheses, `and`/`or`
chains included where those words are enabled. That reading is L037-logic-ops', registered
under the `logic` table's `not` key; this leaf's parse function hands those two forms over to
it, and marks the negated body or group as a scope of its own, so a local it declares shadows
the surrounding body's (`a = 2; not { a := 1; a == 3 }; a == 2` holds) and binds nothing
outside it. Without the import, `not {1, 2}` negates a set term and `not (input.a)` a
parenthesised term; a query, which imports nothing, reads them so too. A `with` after the
expression belongs to the negated literal as a whole.

The evaluation itself is the core's (`src/core/negation.js`, in front of the evaluation core by
intercept, with a negated group or body answered by L037-logic-ops and a negated membership
call by L023-in); `src/lang/not.js` reads the literal and registers the `Not` evaluator, which
hands the literal to that path.

Tests: `test/L021-not.js` (expected outcomes are OPA v1.23.0's).
