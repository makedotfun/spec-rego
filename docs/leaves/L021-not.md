# L021-not

Negation: `not expr`, undefined as true, and the explicit body
`not { … }` a module enables with `import future.keywords.not`,
`import future.keywords` or `import rego.v2`.

A negated expression holds exactly when the expression itself does not:
it is false, or undefined. Every other value, `0`, `""` and `null`
included, makes the negation fail. Bindings made inside the negation
never escape it, and a variable the negation names must be bound by the
rest of its body: `not a = f(1); a = f(2)` runs the second literal first,
as OPA's safety reordering does, while a variable bound nowhere else is
`var <x> is unsafe`, one declared by `:=`, `some` or `some … in` after
the negation is `var <x> referenced above`, and an assignment inside a
negated expression is `cannot assign vars inside negated expression`.
Negating `some`, `every` or another `not` is a parse error.

Two refinements are OPA's. A builtin error raised while the negated
expression itself runs makes the negation undefined too, strict or not:
`not 1/0 == 1` has no answer, it is not true, and in strict mode the
error stops the query. An error inside a rule the expression reads, a
comprehension, an `every` body or an explicit body is that scope's own:
the rule is undefined, the comprehension empty, the body without a
solution, and the negation of that holds. Likewise a call undefined
through an undefined argument, `not count(input.b)`, `not f(input.b)`,
`not input.b == 1`, and a composite term of an `=` that is undefined,
`not [input.b] = [1]`, make the negation undefined, where the negation
of a plain undefined ref, `not input.b = 1`, or of an undefined rule
holds. A conflict error inside a negation stops the query as anywhere.

Inside `not { … }` a variable the outer body also names is captured and
read under its outer binding, reordered after the literal that binds it
if need be; a variable named nowhere else is the body's own, bound or
declared inside it, and a declaration inside shadows an outer local of
the same name. Without the import the braces after `not` are a set term,
so `not {false}` negates the set and a body written in them is a parse
error. Where a module enables `and` and `or`, a chain after a negated
literal belongs to the whole literal, `not a and b` being
`(not a) and b`, and `not (a or b)` negates the group. `with` modifiers
apply to the negated expression as to any literal.
