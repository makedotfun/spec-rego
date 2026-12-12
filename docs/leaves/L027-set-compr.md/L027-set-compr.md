# L027-set-compr — Set comprehensions `{t | body}`

`{t | body}` is a set of every value the term `t` takes for every env in
which the body holds. Each distinct value appears once; a set has no order.
A body that holds for no env, or a term undefined under every env the body
gives, collects nothing and the comprehension is the empty set.

## Files

- `src/lang/set-compr.js` — the set-comprehension syntax and the `SetCompr`
  node evaluator.

## How it works

The parser registers `{t | body}` in the `comprehension` table under `set`.
The collections parser (src/lang/collections/parse.js) reads the `{`, the
term and the `|`, and hands the rest to this leaf: the parse function reads
the body up to the closing `}` and returns the `SetCompr` node, with the
term and the body and the text spanning from the `{`. When what follows the
`|` is no body but a list (`{a | b, c}`), the parser treats the `|` as the
set-union operator instead, so a parse error here with a comma next falls
back to that.

The evaluator is registered as the `SetCompr` node. For every env the body
gives (the core's `evalBody`), every value the term takes there (the core's
`evaluate`) is collected, and the set of them is yielded under the env the
comprehension was given, unchanged, so nothing bound inside it leaks out.
The body's own locals are renamed apart by the `locals` stage, so a name
bound inside the body never captures a name outside it, and a name bound
outside it is still read inside it (a closure). A term that takes several
values under one body env contributes each of them; a term undefined under
a body env contributes nothing for that env.

## Cases

- `{x | x = data.a[_]; x > 1}` over `[1, 2, 3, 4]` is `{2, 3, 4}`.
- `{y | x = {z | z = data.a[_]}; y = x[_]}` nests: the inner comprehension
  is a term of the outer body and is evaluated the same way.
- `{x | x = data.a[_]}` inside an array, an object or a set embeds the set
  as one value of the enclosing composite.
- `{y | y = 1}` with `y = 1` bound outside it is `{1}`: the outer binding
  is read inside the comprehension.
- `default p := {x | data.a[_] = x}` is the set of the data's members.
- `{1 | input}` with no input document is the empty set: the body does not
  hold, so nothing is collected.
- `{y | y := data.a[b][_]}` with `b` bound to an input value reads the rule
  document `data.a` at that key and collects its members.
