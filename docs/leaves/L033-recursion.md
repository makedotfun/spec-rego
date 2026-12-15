# L033-recursion

The `recursion` compile stage: a dependency graph over every rule (an else clause a rule of its
own), built from the data refs in each body, in source order, and then its head. A ref selects
the rules OPA's dynamic lookup selects — a constant part looks its child up, a dynamic part
tries every child, the end of the ref collects everything under it, and a general ref head is
compared past its ground prefix. A variable bound ahead of a ref to finite constant values
narrows the ref first, within OPA's expansion bound, so a ref that cannot reach a rule makes
no edge to it.

Every rule on a cycle gets a `rego_recursion_error`, the errors ordered by location. A cycle
through a dynamic ref part reads "may be recursive" unless a static cycle stands too, and names
the first dynamic ref, up to two term conditions, and where a term gets its value (input, a rule,
a collection, a builtin, a head key or an argument); past that, or where a condition cannot
hold, it says the ref could refer to the rule. A variable a ref itself enumerates is a wildcard,
not a dynamic part. The reduced short-cycle check in the `modules` stage is superseded, so
conflicts, undefined functions and safety are still reported first, in OPA's stage order.

The algorithm and messages are adapted from OPA v1.23.0, `v1/ast/compile.go`
(`checkRecursion`, `Graph`, `GetRulesDynamicWithOpts`) and `v1/util/graph.go`, changed to this
design's AST and registry. Open Policy Agent is Copyright 2016 The OPA Authors and is
distributed under the Apache License, Version 2.0 (http://www.apache.org/licenses/LICENSE-2.0);
its full text is in this repository's `NOTICE.md`.
