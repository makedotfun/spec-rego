# L043-count

`count` answers the number of elements of an array, object or set, and the number of code points (OPA's runes)
of a string, so an astral character counts once and a combining mark counts separately from its base. Any other
operand throws the `eval_type_error` naming the four accepted types in the order array, object, set, string; the
evaluator decides whether that stops the query or leaves the call undefined, as with every builtin.
