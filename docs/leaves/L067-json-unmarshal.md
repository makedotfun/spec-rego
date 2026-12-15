# L067-json-unmarshal

`json.unmarshal` and `json.is_valid` with OPA v1.23.0 / Go `encoding/json` semantics, built on the
core JSON reader (`src/core/json.js`): numbers keep their text, repeated object keys keep the last
value, lone surrogate escapes read as U+FFFD.

- A bad text throws `eval_builtin_error` with a Go-style syntax message derived from the reader's
  offset (beginning of value / object key string / after top-level value / unexpected end).
- A number whose decimal exponent magnitude exceeds 10000 is refused (OPA's supported range;
  `1e400` parses, `1e40000` and `1e2147483648` do not), in both builtins.
- `json.is_valid` is false for non-strings and bad texts, never an error.
- `json.unmarshal` on a non-string is the operand type error.

Risks: Go's exact syntax wording in deep contexts (after array element, inside literals/escapes)
is approximated from offset context; the exponent bound is inferred from the public examples.
