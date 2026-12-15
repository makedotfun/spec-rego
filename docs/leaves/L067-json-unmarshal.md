# L067-json-unmarshal: json.unmarshal, json.is_valid

`json.unmarshal(x)` is OPA v1.23.0's: a non-string operand is an `eval_type_error`
(`json.unmarshal: operand 1 must be string but got number`); the text is read as Go's
`encoding/json` decoder with `UseNumber` reads it (numbers keep their text exactly, of a repeated
object key the last value stands, a lone surrogate escape reads as U+FFFD, more than 10000 open
containers is `exceeded max depth`), then one trailing `Token` check refuses trailing data as
`error: invalid character '<token>' after top-level value` — a boolean token in Go's `%!s(bool=…)`
form, and a trailing `null` not at all, since `Token` answers nil for it and the rest of the text
is never read (`1 null 2` is 1). A bad text is an `eval_builtin_error` in Go's scanner words
(`invalid character ']' looking for beginning of value`, `… after array element`, `… after object
key`, `… after object key:value pair`, `… looking for beginning of object key string`, `… in
numeric literal`, `… in string`, `invalid escape sequence … in string`, `EOF` for an empty text,
`unexpected EOF` for a cut-off one), with the character quoted as `strconv.QuoteRune` quotes it.
Last, the finished value's numbers are checked as `ast.NumberChecked` checks them: only exponent
forms, a small exponent let through in wrapping int64 arithmetic, otherwise a `math/big.Float`
read whose binary exponent past ±100000 is `invalid number: number too big` and whose refusal
(exponent text past int64, or past the scan's int32 line) is `invalid number: invalid float`; a
zero mantissa and an underflow to zero pass. `json.is_valid(x)` answers `false` for a non-string
operand and otherwise Go's `json.Valid` over the whole text, number range unchecked. The exported
`unmarshal(name, text)` is the same reading under another builtin's name, for L088-jwt-decode.
