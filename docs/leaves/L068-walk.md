# L068-walk

`walk`: every `[path, value]` of a document, as a relation.

The document itself comes first, at the empty path, then every node under it depth-first: an array's
elements by index, an object's members by key in the total order, a set's elements in the total order.
The path grows by the index, the key, or — for a set — the element itself.

Registered in the relation form: each `[path, value]` is a result the output term unifies with, so
`walk(x, [path, v])`, `walk(x, [_, v])` and a partially ground path all read off the same stream.
The traversal is an explicit stack, so a deep document walks without the call stack's limit.
