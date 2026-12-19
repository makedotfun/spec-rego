# L043-count: count

`count` over arrays, objects, sets and strings, as OPA v1.23.0's `builtinCount`: an array's length, an
object's or a set's size, and a string's code points. Anything else is `eval_type_error`:
`count: operand 1 must be one of {array, object, set, string} but got <type>`. The evaluator's stopgap
count, which counted UTF-16 units and left a bad operand undefined, is retired from `SIMPLE_BUILTINS` so
the builtin table answers.
