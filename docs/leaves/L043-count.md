# L043-count: count

`count(x)` over an array (its length), an object or a set (its size) and a string (its code points, as Go
counts runes: a character past the BMP counts once, a combining mark counts apart from its base), as OPA
v1.23.0's `builtinCount`. Any other operand — null, a boolean or a number — throws `eval_type_error`:
`count: operand 1 must be one of {array, object, set, string} but got <type>`; strict mode raises it,
non-strict mode leaves the call undefined. The name is retired from the evaluation core's `SIMPLE_BUILTINS`
stopgap, which counted UTF-16 units and left a wrong operand undefined, so the builtin-table path serves it.
