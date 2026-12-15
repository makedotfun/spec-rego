# L033-recursion

The `recursion` compile stage: OPA v1.23.0's checkRuleRecursion. The graph's nodes are the rules
themselves, in file-name then rule order; an edge runs from a rule to every rule a data ref or a
function call in its head, body or else chain may read. A ref that meets a rule only through a
variable segment makes a may-be edge, explained as OPA explains it. Every rule a cycle returns to
is reported with `rego_recursion_error`, in rule order, named by its ref.

The stage runs after safety and before types, so a recursive program is refused even when the
cycle is never queried, and before any type error elsewhere in the program.
