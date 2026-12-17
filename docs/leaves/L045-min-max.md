# L045-min-max

`max` and `min` take an array or a set and answer its extreme element in OPA's total order
(`core/value.js`'s `compare`); a tie keeps the element seen first. An empty operand is
undefined. Any other operand is `<name>: operand 1 must be one of {array, set} but got <type>`.
