# L043-count: count

`count(x)` as OPA v1.23.0's `builtinCount`: an array's length (duplicates included), an object's or a set's
number of entries (equal keys or elements are one, as the value representation already holds them), and a
string's rune count — Unicode code points (`utf8.RuneCountInString`), never UTF-16 units or bytes, so an
astral character is one while a combining mark, each half of a flag, and each part of a ZWJ sequence count
apart. Strings are well-formed here (a lone surrogate escape in JSON reads as U+FFFD, one code point); a lone
surrogate, should one ever arrive, counts as one, as Go counts each invalid UTF-8 byte as one rune.

Any other operand (null, a boolean, a number) throws `eval_type_error` in OPA's words,
`count: operand 1 must be one of {array, object, set, string} but got <type>`, built with `operandOf`. The
builtin always throws; the evaluator decides what it does — non-strict, the call is undefined; strict
(`strict: true`), the query answers that error. An undefined operand is undefined in both modes and raises
nothing. The output-argument form `count(x, n)` is the evaluator's matching of the result against `n`.

The evaluator's stopgap for this name (`SIMPLE_BUILTINS` in `src/eval/eval/builtins.js`, which counted UTF-16
units and left a bad operand silently undefined) is retired by this module, as L015-compare and L038-arith
retire theirs, so calls reach the registered builtin.
