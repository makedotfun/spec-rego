# L043-count

`count` answers the number of elements of an array, keys of an object, members of a set, or
code points of a string (Go's runes, so an astral character counts once). Any other operand is
`count: operand 1 must be one of {array, object, set, string} but got <type>`. The module also
retires `count` from L005-eval's `SIMPLE_BUILTINS` stopgap, as L015-compare does, so the
builtin-table path (with strict errors) is the one that runs.
