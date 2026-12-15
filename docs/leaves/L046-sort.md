# L046-sort

`sort` answers the elements of an array or a set as an array in OPA's total order of values
(`ast.Compare`, here `compare()` in `src/core/value.js`): null < boolean < number < string <
array < object < set, numbers by exact value at any size or spelling, strings by code point,
and composites element by element and then by length or size. An object therefore sorts
before a set, and a set element of the result stays a set.

Judgement calls, where the examples do not reach:

- Duplicates in an array are kept (`sort([2, 1, 2])` is [1, 2, 2]); a set input has none to
  keep, and already iterates in this order.
- The sort is stable, so among elements equal by value the input order stands and each keeps
  its own spelling: `sort([1.0, 1])` is [1.0, 1] and `sort([1, 1.0])` is [1, 1.0].
- A non-collection operand is `sort: operand 1 must be one of {array, set} but got <type>`,
  an `eval_type_error`: undefined when not strict, thrown when strict. A statically wrong
  operand or arity is the type checker's `rego_type_error`, as for every builtin.
