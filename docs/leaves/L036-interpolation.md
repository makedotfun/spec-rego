# L036-interpolation

Template strings `$"..."` and $`...`: values as text, escapes, undefined parts. Registers
the `$` lexeme, the `template` term syntax, the `Template` node evaluator and matcher, the
builtin `internal.template_string`, and the compile checks OPA runs for templates, in
`src/lang/interpolation.js` with the scanner in `src/lang/interpolation/lex.js`, the
expression reader in `src/lang/interpolation/parse.js`, evaluation in
`src/lang/interpolation/eval.js`, matching in `src/lang/interpolation/match.js`,
unification and function arguments in `src/lang/interpolation/unify.js`, and the compile
checks in `src/lang/interpolation/checks.js` with their argument safety in
`src/lang/interpolation/safety.js`, argument resolution in
`src/lang/interpolation/resolve-args.js`, and shared walks in
`src/lang/interpolation/walk.js`.

## Semantics (OPA v1.23.0)

- A template string is literal parts and `{expr}` parts. An expression is a term (the
  `k, v in xs` form included) followed by any `with` modifiers; `=`, `:=`, a bare
  `assign(...)` or `eq(...)` call, an empty expression, a ref suffix on the template
  itself, and a unary minus before it are parse errors. Braces nest, and strings, raw
  strings, comments and nested templates inside an expression are read whole.
- Literal parts of the `"..."` form take the string escapes plus `\{` for a literal brace;
  a raw newline and a NUL are parse errors, other control characters stand. The raw form
  takes no escape but `\{`; a backslash before anything else is literal. `\uXXXX` reads as
  in a plain string, a lone surrogate becoming U+FFFD.
- Evaluation threads the environment through the parts left to right. A string part stands
  as it is; a term part contributes its value as text — a string raw, any other value in
  its Rego text (a number as written, a collection in compare order) — one result per
  combination of part values. A part with no value, a builtin's failure among them when
  errors are not strict, contributes `<undefined>` and binds nothing; strict, the error
  stops the query as itself. A part with `with` modifiers is evaluated as an `eq` literal
  under those modifiers, so the `with` evaluator decides what they mean.
- Matching a template against a string decomposes the string over the parts: a variable
  part stands over the substring its value's text is, a ground scalar or collection whose
  Rego text that substring is among its candidates, and every other part must produce the
  text it stands over. Unification holding a template is solved with templates open like
  the patterns they are, and a function argument holding a template is matched after the
  body, as OPA's rewrite of a template in a head moves it there.
- `internal.template_string` called directly reads its array's elements as OPA's builtin
  does: a string raw, a scalar in its text, a set by its one element (an empty set is
  `<undefined>`, several elements the conflict `template-strings must not produce multiple
  outputs`), an array or object element the internal error `illegal argument type: <type>`.
- The compile checks answer as OPA's do: an assignment to a template string is refused
  (`cannot assign to templatestring`); a part variable inside a part term must be declared
  in the scope the template stands in, a bare variable part declaring itself; a call in an
  argument's template part is no call in a rule argument, but a bare package function
  there is `undefined function`, as is a qualified one no rule set defines; an argument
  template's part variables are inputs the body must bind — by an eq or assign pattern, a
  some-in, a ref segment, or a call's output — or the variable is unsafe; a `with` carrier
  in an argument must not shadow the `input` or `data` root; and a call in a part stands
  in term position, where an output argument is an arity mismatch.

## Verification

- Public examples: every L036 case whose needs are landed at head `4bfe3ab` passes
  (35/54; the rest need L024/L026/L027/L028 comprehensions or L029 multi-`with`, not yet
  landed — the same cases fail at head for those leaves' constructs alone).
- No regression against head `4bfe3ab` over the full public suite with only this leaf's
  files laid over it (0 regressions, 37 gains: the 35 L036 cases and two L038 cases whose
  arithmetic error a template part now carries as OPA does).
- Targeted fuzz against the OPA oracle, 5,209 cases in four rounds mirroring the
  string-interpolation testdata (values of every type, escapes at the edges, undefined and
  error parts, nested templates, templates as patterns and in rule arguments, direct
  `internal.template_string` calls, parse errors, declaredness and safety edges, Unicode
  text), record-exact but for the cases named below.
- `test/L036-interpolation.js` covers the same ground in the tree's test form.

The fuzz cases that still differ need a leaf that has not landed: comprehensions and
`some … in` pattern terms (L024/L026/L027/L028), several `with` modifiers, `with` on a
function, and `with` replacing a rule's document (L029/L030), set operators (L049),
arithmetic errors in their exact words (L038), negation of a call (L021), rule arguments
redeclared by an assignment or some-in and `some` after a use (L012), an else chain
through a template head (L011), a template in a second ref-head segment (L018), and
safety reordering of a body whose template variables a later literal binds (L031; head's
safety already leaves the non-template forms of those bodies unordered). A few error
orderings are the type-check leaf's to finish: where its modules-stage safety refuses a
program first, its refusal stands ahead of this leaf's assign and declaredness errors, and
its wildcard respelling and term-position arity checks leave the plain forms of those
cases differing at head already. Each passes when its leaf lands: the template parts
already evaluate, match, and carry `with` modifiers through the landed mechanisms.
