# L067-json-unmarshal

`json.unmarshal(text)` and `json.is_valid(text)`, as OPA v1.23.0 has them (v1/topdown/encoding.go), and the shared
export `unmarshal(name, text)`. Every rule below was checked with `opa eval --format json` of OPA v1.23.0, strict
(`--strict-builtin-errors`) and not.

## Files

| file | holds |
|---|---|
| `src/builtins/json-unmarshal.js` | the two builtins and `unmarshal(name, text)` |
| `src/builtins/json-unmarshal/scan.js` | the syntax of a text, with Go's messages; what may follow the first value; json.Valid |
| `src/builtins/json-unmarshal/quote.js` | characters and escape sequences written as Go writes them in those messages |
| `src/builtins/json-unmarshal/numbers.js` | the numbers OPA refuses (ast.NumberChecked) |

## json.unmarshal

OPA reads the text with one Go `json.Decoder.Decode`, then one `Decoder.Token`, then turns the result into a value.
Each failure is the eval_builtin_error `json.unmarshal: <message>` (undefined when not strict):

- a text of blanks: `EOF`; a text that stops inside a value: `unexpected EOF`;
- the first character that cannot follow: `invalid character 'c' looking for beginning of value`, `... after array
  element`, `... after object key`, `... after object key:value pair`, `... looking for beginning of object key
  string`, `... in numeric literal`, `... in string`, `... in literal true (expecting 'r')`. The character is quoted as
  Go quotes it: `'\''`, `'"'`, `'\t'`, `'\x00'`, `' '`, a printable character as itself;
- a bad escape: ``invalid escape sequence `\x` in string``, for `\u` the four bytes after it (`` `\u12g4` ``), as a Go
  quoted string when they do not print plainly (`"\\\xc3"`); a `\u` cut short by the end of the text is `unexpected
  EOF`;
- more than 10000 nested arrays and objects: `exceeded max depth`;
- a second value: `error: invalid character '<token>' after top-level value`, the token as Go's `%s` prints it: a
  string's text, a number's text, `[` or `{`, `%!s(bool=true)`. A second `null` is no token, so `1 null` is 1. A
  second value that is itself bad fails with its own message, and a closing `]`, `}`, `,` or `:` is `looking for
  beginning of value`;
- then the numbers: one written with an exponent whose position plus magnitude passes 25000 is read as Go's big.Float:
  `invalid number: invalid float` when its binary exponent leaves the int32 range (`1e2147483647`), `invalid number:
  number too big` when the value's binary exponent is beyond +-100000 (`1e30103`, `1e-30104`); a value that underflows
  big.Float is zero and passes (`1e-2147483648`). Only the value a repeated key keeps is looked at.

Numbers keep their text (`1.50`, `-0`, `1e400`), a repeated key keeps its last value, a `\u` lone surrogate reads as
U+FFFD (core/json.js reads the values). An operand that is no string is the eval_type_error `json.unmarshal: operand 1
must be string but got <type>`.

## json.is_valid

Go's `json.Valid`: one value and only blanks (space, tab, newline, carriage return) around it; numbers are never
looked at, and `1 null` is not valid. An operand that is no string is `false`, never an error.

## Known gaps

- The order in which an object's numbers are checked is by key; OPA's is Go's map order, which is random, so a text with
  two refused numbers under two keys may name either.
- A raw U+FEFF inside a Rego string literal is OPA's parser's `rego_parse_error`, the parser leaf's business.
