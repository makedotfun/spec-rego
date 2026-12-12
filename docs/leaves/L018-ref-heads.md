# L018-ref-heads

General ref heads: `p.q[x].r := v`, `a.b contains x`, variables anywhere in a head.

A ref rule set sits at its head's ground prefix. Its value is the nested structure its
definitions build under that place: each body answer evaluates the remaining head segments
and the head's value, or its `contains` element, which makes the leaf a set, and puts that
leaf at the end of the segment path. The documents of the tree nodes under the rule set merge
into the same structure at their keys, so a ground rule overlapping the dynamic paths stands
when it agrees, a set rule unions with a `contains` leaf, and a disagreement -- two different
whole values at one place, a whole value against a partial structure, an object against a
set -- is `eval_conflict_error`: `object keys must be unique`. No contribution at all is
undefined, not an empty object.

The structure is built in `src/lang/ref-heads/structure.js`; `src/lang/ref-heads.js` collects
the definitions and the child documents, keeps the structure per context so an enclosing
document merges it with its whole and partial parts intact, and puts the value in the
context's rule cache, wrapping that cache when a ref is first read under the context.
