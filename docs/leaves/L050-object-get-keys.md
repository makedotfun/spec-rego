# L050-object-get-keys

`object.get(obj, key, default)` answers the value under `key`, or `default` when there is none; a stored
`false` or `null` is found, not defaulted. An array second operand is a path, never an array key (an array
key is reached as `[[...]]`), and the empty path answers `obj` whole. `object.keys(obj)` is the set of
`obj`'s keys as stored. Both refuse a non-object first operand with `eval_type_error`
`<name>: operand 1 must be object but got <type>`, checked before any lookup — even for the empty path —
and fatal only under strict builtin errors.

Judgement calls, where the examples do not reach:

- Each path step is OPA's generic value lookup, the step a ref takes: an object steps by key of any type,
  matched by value; a set steps by membership and answers the element as written in the path (so a path can
  continue into a composite element); a scalar never steps. Any miss answers the default whole.
- An array steps only on an integer number written without an exponent and in range: `1` and `1.0` index,
  `1e0`, `1.5`, `-1`, `"0"` and a huge integer all miss to the default.
