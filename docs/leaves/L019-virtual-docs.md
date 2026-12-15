# L019-virtual-docs

Virtual documents: a ref that stops above rules reads the package (or intermediate rule
head) as an object of its children's documents — nested packages included, undefined
rules and functions left out, an all-undefined package still `{}`. Children are read in
key order, as OPA reads a package, so the first of several errors in an extent is OPA's.
A variable segment over such a node binds each child key in turn (`data.a[x]`,
`data.test.p[x]` over `p.q.r := 1`, `data[x]`), evaluating only the branch the rest of
the ref reads — one ground key of a partial object alone, so a conflict on another key
raises nothing — and a computed prefix segment (`data[input.k][x]`) dispatches the same
way. Base data standing under the same path is walked beside the rule tree and merged
key by key, so a variable binds base keys and virtual keys alike and a ref that stops
above rules reads the merged document. A local named `data` shadows the document root.
