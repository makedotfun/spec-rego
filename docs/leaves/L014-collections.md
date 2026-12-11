# L014-collections

Array, object and set terms: `[a, b]`, `{k: v}`, `{a, b}`, `{}` and `set()`. Any value may be an object key
or a set element, composites included; every element is evaluated, threading bindings left to right, and a
term is undefined when an element is.

Set elements and object entries are kept and evaluated in OPA's term order (`ast.Compare`: null < boolean <
number < string < var < ref < array < object < set < comprehensions < call), not source order. A repeated
element or key term is one entry (a set keeps the first; an object the first key term with the last value
term), and of equal values from different terms the first evaluated stands in a set while an object keeps the
first key's spelling with the last value — `{1.0: "a", 1: "b"}` is `{1.0: "b"}`. Duplicate keys are no
conflict. Arrays keep source order and duplicates.

The first element of a bracketed term is read up to a top-level `|`, handed to the comprehension leaves
(L026–L028); `in` and the relations in that element are still read. Later elements may be unions.
