# L046-sort: sort

`sort(xs)` answers a new array of an array's or a set's elements in the total order of values (null <
boolean < number < string < array < object < set, then within the type), as OPA v1.23.0's `builtinSort`:
numbers by exact value (`3.5`, `3.50` and `35e-1` sort as one value, duplicates kept), strings by code
point, arrays element by element and then by length, objects pair by pair over their sorted keys and sets
over their sorted elements, so an object sorts before a set. The frozen operand is never changed, equal
elements keep their input order, and an empty array or set sorts to `[]`. A non-collection operand throws
`eval_type_error` (`sort: operand 1 must be one of {array, set} but got string`); strict mode raises it,
non-strict mode leaves the call undefined.
