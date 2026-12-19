# L043-count: Count

`count(x)` over an array, an object, a set or a string, as OPA v1.23.0's `count`: an array's length, an
object's number of keys, a set's size, and a string's length in runes (Unicode code points, so an astral
character counts once and a combining mark counts apart from its base). Any other type is refused with
OPA's operand error, `count: operand 1 must be one of {array, object, set, string} but got <type>`, which
the evaluator leaves undefined unless strict builtin errors are on. An undefined argument makes the call
undefined and never reaches the builtin.
