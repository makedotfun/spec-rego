# L045-min-max

`max` and `min` return the greatest and least element of an array or a set under OPA's total order
of values (`ast.Compare`, here `compare()` in `src/core/value.js`): null < boolean < number <
string < array < object < set, numbers by exact value at any size or spelling, strings by code
point, and composites element by element and then by length or size. Elements of any type may be
mixed, so there is no element type to refuse.

Judgement calls, where the examples do not reach:

- An empty array or set is undefined, not an error, strict or not: the builtin returns `undefined`
  and the evaluator propagates it (an undefined element makes its array or object literal undefined,
  `not max([])` holds). This is the behaviour the leaf's empty-collection examples pin down.
- Among elements equal by value, the first stands and keeps its own spelling, because an element
  only replaces the one kept when it is strictly greater or strictly less: `max([1.0, 1])` is
  `1.0`, `max([1, 1.0])` is `1`, and `max([-0, 0])` is `-0`.
- A non-collection operand is `max: operand 1 must be one of {array, set} but got <type>`
  (likewise `min`), an `eval_type_error`: undefined when not strict, thrown when strict. A
  statically wrong operand or arity is the type checker's `rego_type_error`, as for every builtin.
