# L033-recursion: Recursion

The `recursion` compile stage, as OPA v1.23.0's checkRuleRecursion over its rule graph. The
graph's nodes are the rule tree's rule sets; a set depends on every set a `data` ref in its rules
(head, arguments, key, value, body, `else` chains and the default rule) may read — the set at the
ref's path, every set under it, and the set the ref extends past — and on the set of each function
it calls. A ref segment that is no constant makes the edge a may-be edge, explained as OPA
explains it (`data.test.p[x] refers to data.test.q if x is "p"`); a `with` target is replaced,
not read, so it makes no edge, while its replacement value does. A cycle through a complete rule
or a function is `rego_recursion_error` (`rule data.test.p is recursive: data.test.p ->
data.test.q -> data.test.p`, or `may be recursive` when a cycle edge is a may-be edge), reported
for each complete or function set on a cycle in file-name and source order, called or not. A
cycle of partial rules alone (sets, objects, ref heads) compiles, as OPA permits recursive
partial rules; a cycle reaching a complete rule or function through partial rules is that rule's
recursion. The stage supersedes the core's modules-stage recursion check, which refuses every
short cycle: when that check fails, this stage's verdict stands in its place.
