# L077-regex-template: Template matching

`regex.template_match(template, value, delimiter_start, delimiter_end)`, as OPA v1.23.0's builtin: it
matches a string against a pattern where the pattern may be glob-like. The template contains `0..n`
regular expressions, each enclosed by the start and end delimiters; the text outside a delimiter pair is
literal, and the whole value must match, anchored at both ends. So
`regex.template_match("urn:foo:{.*}", "urn:foo:bar:baz", "{", "}")` is `true`, the same call with value
`"xurn:foo:bar"` is `false`, and a `.` outside the delimiters matches only a dot:
`regex.template_match("a.c:{.*}", "abc:x", "{", "}")` is `false` while `"a.c:x"` is `true`. A template
with no enclosed segment matches only itself.

A segment ends at the first closing delimiter — delimiters do not nest — so in `"{a{b}c}"` the segment is
`a{b` (where `{b` is literal text in the pattern) and `c}` is literal template text. A closing delimiter
with no segment open is literal, and an opening delimiter with no closing delimiter after it makes the
rest of the template literal: `"a{.*"` matches `"a{.*"` and not `"axyz"`. The delimiters may be several
characters (`"<<"` and `">>"`), and they may be the same string, in which case occurrences alternate
between opening and closing a segment. An empty delimiter is a builtin error,
`regex.template_match: empty delimiter`. An empty segment, `"a{}b"`, matches the empty string.

Each enclosed segment is a Go (RE2) regular expression. Because the parent leaf L073-re2 has not landed
in this tree, the segments are compiled by a self-contained translation in
`src/builtins/regex-template/` rather than by `compileRegex`: alternation, capturing, non-capturing and
named groups (`(?P<name>...)`, `(?<name>...)` — captures are dropped, only the boolean matters), the
flags `i`, `m`, `s`, `U` and `x` in both `(?flags)` and `(?flags:...)` forms, greedy and lazy repetition
including `{n}`, `{n,}` and `{n,m}` (counts over 1000 are an error, as in Go), character classes with
ranges and negation, the POSIX classes `[[:alpha:]]` and their negations `[[:^alpha:]]`, `\d`, `\D`,
`\s`, `\S`, `\w` and `\W` with Go's ASCII meanings (so `\S` matches a non-breaking space), `\p` and `\P`
Unicode categories and scripts, `\A`, `\z`, `\b`, `\B`, and `^` and `$` as line anchors only under the
`m` flag, `\Q...\E` literal quoting, and the `\a`, `\f`, `\t`, `\n`, `\r`, `\v`, `\xHH`, `\x{...}` and
octal escapes. Matching is over code points. Note that a segment cannot contain the closing delimiter,
so with `"{"` and `"}"` a `{n,m}` repetition or a `\p{...}` class inside a segment ends the segment
early; other delimiters avoid that.

Errors are OPA's. A wrong operand type is `eval_type_error` in operand order
(`regex.template_match: operand 1 must be string but got number`). A segment Go's `regexp/syntax` would
reject is `eval_builtin_error` in Go's words — for example a template `"<[>"` with delimiters `"<"` and
`">"` fails with ``regex.template_match: error parsing regexp: missing closing ]: `[` ``, and likewise
`missing closing )`, `missing argument to repetition operator`, `invalid nested repetition operator`,
`invalid repeat count`, `invalid escape sequence`, `invalid character class range`, `unexpected )` and
`invalid or unsupported Perl syntax` for lookaround such as `(?=...)`, which RE2 does not have (nor
backreferences: `\1` is an octal escape). Without strict builtin errors every one of these calls is
simply undefined.
