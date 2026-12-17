# L046-sort

`sort` takes an array or a set and answers an array of its elements in OPA's total order
(`core/value.js`'s `compare`): null, boolean, number, string, array, object, set, then within
the type. The sort is stable, so equal elements keep their written order. Any other operand is
`sort: operand 1 must be one of {array, set} but got <type>`.
