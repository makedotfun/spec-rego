# L003-parser — The parser

`parseModule(text, index)` and `parseQuery(text)` produce the AST DESIGN.md specifies. The Parser class is the
`p` interface: `peek(n)`, `next()`, `at(key)`, `accept(key)`, `expect(key)`, `fail(message)`, `parseTerm(minPower)`,
`parseLiteral()`, `parseBody(close)`, `parseRef(head)`, `text(fromToken)`, `mark()`, `reset(mark)`.

## Modules

`package <ref>`, imports, rules. `logic` is the set of `and`/`or` the imports enable (`import rego.v2` both,
`import future.keywords.and`/`or` one each, plain `import future.keywords` neither). Rules may follow on the same
line.

## Rules

`[default] <ref>[(<args>)] [contains <term> | := <term> | = <term>] [if] [{ <body> } | <literal>] [else...]...`

- A rule with a body needs `if`; a body-less rule needs a value, `contains`, or function args; a bare ref is a
  parse error.
- Kinds, in order: args → `function`; a non-ground segment before the last → `ref`; `contains` → `set`; only the
  last segment not ground → `object`; else `complete`. Ground is a `Scalar`.
- An `else` is only allowed when the main rule has a body and the head has no key and no non-ground segment; each
  else is a Rule node sharing the main rule's ref and kind, hung off `else`.
- `p if {"a": 1}` (an object literal as a single-literal body) is a known deviation: this parser gives a parse
  error where OPA accepts it. It is an L014-only case.

## Bodies and literals

- A query's literals need no separator (and may not end in `;`); a rule body's literals are separated by `;` or
  a newline (`nl` on the next token). An empty body parses to no literals.
- A literal is a keyword literal (`not`, `some`, `every` — the `literal` table, other leaves' stubs) or an
  expression: a term, optionally `=`/`:=` and a second term (a Call of `eq`/`assign`), then `with <ref> as <term>`
  modifiers, then `and`/`or` when the module enables them.
- Every literal gets `negated` and `with`.

## Terms and refs

- Precedence climbing over INFIX (`in` 10, relations 20, `|` 30, `&` 40, `+ -` 50, `* / %` 60, TERM_POWER 70),
  all left-associative. `x in xs` / `k, v in xs` are the `infix` table's `in` entry (L023's stub).
- A ref suffix (`.`, `[`, `(`) continues only when it directly follows the previous token with no whitespace.
  After `.`, a keyword is a field name (`data.foo.if.bar`, `input.default`); a keyword directly followed by `(`
  is a function name (`contains("a", "b")`, `and(a, b)`). After a call, only `.` and `[` continue the ref.
- `-` before a number is a negative `Scalar` (text kept, so `-0` stays `-0`); `-` before a name is
  `minus(0, <ref>)`; `-` before `(`, a string, `true`/`false`/`null`, or `[` is a parse error.
- Each `_` gets its own name `_$<n>`. `set()` (three tokens, adjacent) is the empty set via the `term` table.
- `01` lexes as two numbers; the parser does not reject them as a pair — the lexer rejects a malformed number
  (see L002), so `01` is a parse error before the parser sees it.

## Files

- `src/parser/parser.js` — the Parser class, `parseModule`, `parseQuery`.
- `src/parser/term.js` — `parseTerm`, `parseOperand`, `parseRef`, `varOf`, `isGround`, `refOf`, `callOf`.
- `src/parser/body.js` — `parseBody`, `parseQueryBody`, `parseLiteral`.
- `src/parser/rule.js` — `parseModuleBody`, `parseRule`, `parseElse`, `parseHead`, `parsePackageRef`, `parseImport`.
- `test/L003-parser.js`.
