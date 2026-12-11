# L036-interpolation

Template strings `$"…{expr}…"` and `` $`…` ``, and the builtin `internal.template_string`, behaving as
OPA v1.23.0 does.

## Forms and escapes

- The quoted form takes the string escapes (`\"`, `\\`, `\/`, `\b`, `\f`, `\n`, `\r`, `\t`, `\uXXXX`) and one
  more: `\{` is a literal `{` and starts no expression. Any other escape is a parse error, and a literal newline
  ends nothing but the string's legality.
- The raw form is multiline, keeps its text (CRLF included), and has exactly one escape: `\{`. Every other
  backslash is itself, so `` $`\\{42}` `` is the literal text `\{42}`.
- A lone `}` is literal text. A template is no ref head (`$"a"[0]`, `$"a".foo`, `$"a"()` are parse errors) and
  no unary-minus operand.

## Expressions

Each `{expr}` holds one expression: a term, a call, an infix operation, a collection, a nested template string.
Braces nest, and a brace inside a string, a raw string, a comment or a nested template ends nothing. Negation,
assignment, unification, `some` and `every` inside the braces are parse errors, an empty pair of braces is a
parse error, and a wildcard there is undeclared (`rego_compile_error`, `var _ is undeclared`).

## Values as text

An expression part is evaluated as the set of its outputs, as OPA's rewrite has it:

- no output — an undefined ref, an undefined document, a builtin error set aside — is the text `<undefined>`,
  and the template itself stays defined;
- one output is its text: a string as itself, any other value in its Rego text (`42`, `13.37`, `true`, `null`,
  `[42, "foo"]`, `set()`, `{1, 2, 3}`, `{"a": 1}`), numbers keeping their exact text;
- two different outputs are `eval_conflict_error`, `template-strings must not produce multiple outputs`.

Under strict builtin errors, a builtin error inside a part throws instead of becoming `<undefined>`; an
undefined part is `<undefined>` either way.

## Argument patterns

A template in a function's argument pattern binds nothing — `f($"{x}")` does not take `x` out of the argument.
After the compile stages the template is replaced by a fresh variable and an equality appended to the body, so
the body binds the variables the template reads first and the template is then checked against the argument:
`f($"{x} {input.y}") := 42 if { x = "foo" }` answers `42` for `f("foo bar")` and is undefined for `f("zzz bar")`.

## `internal.template_string`

`internal.template_string(parts)` joins the parts as text: a string part is itself, a scalar part its Rego text,
and a set part the outputs of an expression — empty is `<undefined>`, a singleton its element's text, several
the multiple-outputs conflict error. An array or object part is `eval_internal_error`,
`illegal argument type: array` (or `object`).
