# L022-some: `some x, y`

`some x, y` declares locals of the enclosing body, as OPA v1.23.0's `parseSome` reads it. It
first tries the `some … in` reading: a term read tighter than `in` (a second after a comma)
followed by `in` is handed to the `some in` entry (L024-some-in), patterns and all
(`some {"foo": x} in xs`, `some "foo", x in obj`), and a parenthesised member call
(`some (x in xs)`) is that reading already. A call that is no membership (`some f(x)`,
`some x == 1`) is a parse error. Anything else is backed out of and read as a declaration:
identifiers only, comma-separated (`some [x]`, `some (x)`, `some 1` are parse errors). A `_`
declares nothing anything can use, so it is dropped: `some _` holds and `some _, _` declares
nothing twice, as OPA's unused-declaration check passes over the generated wildcard.

The declaration itself always holds and binds nothing. Its scope is the locals stage's
(L012-assign): each declared name is renamed apart from every other, a nested body
(a comprehension's, an `every`'s) may declare the same name again and shadow the outer one,
and a rule's head sees its body's declarations. The declaration errors are the declarations
stage's (L032-declarations), in OPA's words: `var x declared above`, `var x assigned above`,
`var x referenced above`, `arg x redeclared`, and `declared var x unused` for a declared
variable nothing uses.

A declared variable may be bound by a ref that mentions it, the fixpoint of the examples:
`some foo; foo == input.foos[foo]` binds `foo` by iterating the ref, then compares. OPA's
safety stage expands each term into a support assignment and orders those by dependency, so
the term that binds is evaluated before the term that reads, whatever the source order.
`src/lang/some/reorder.js` stands in front of the evaluation core for that shape alone — an
unbound variable mentioned plainly in one term of a call or collection and in a ref's path
in another — evaluating arguments and items in dependency order and handing the call back to
its own evaluator with the values bound, so builtin errors and output arguments keep their
own handling.

`input` and `data` are identifiers here, so `some input` declares that name. In a module it
is OPA's `variables must not shadow input (use a different variable name)`, checked before
the locals are rewritten; in a query it is allowed, and a later bare `input` is the declared
variable, not the document (`some input; input = 1` binds it, `some input; input == 1` is
`var input is unsafe`). The query's declaration and its mentions are renamed apart for the
compile, so safety and the type checker judge the variable, and renamed back before
evaluation, so bindings show the name as written. A `some … in` pattern declaring either
name is treated the same way.

Tests: `test/L022-some.js` (expected outcomes are OPA v1.23.0's).
