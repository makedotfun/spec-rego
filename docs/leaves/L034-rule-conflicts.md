# L034-rule-conflicts

The `conflicts` compile stage, OPA v1.23.0's `checkRuleConflicts` (`ast/compile.go`).

## What it refuses

Every error is a `rego_type_error`.

- **Rules inside a ground rule:** `rule data.p.q.r conflicts with:` and then one line per rule inside it,
  `  rule data.p.q.r.s at module-1.rego:2`. A rule is left out when one listed rule is a prefix of it. The lines are
  sorted by ref.
- **Functions inside a rule with a variable:** the same message, listing only functions.
- **Mixed rules on one path:** `conflicting rules NAME found`. This covers a single-value and a multi-value rule that
  can define one document, arities that differ, complete and partial rules, and a set beside an object of sets.
- **Several defaults:** `multiple default rules NAME found at LOC, LOC`.
- **A package inside a ground rule:** `package PKG conflicts with rule REF defined at LOC`.

`NAME` is the ref of the last rule on the path, variables included, as in `data.t.p[r]`.

## Order

The rules on a path are taken in file-name order, then source order. The errors are recorded up to OPA's limit of
ten and reported sorted by location, then by text. A package's location sorts before its module's rules.

## With the modules stage

The modules stage checks undefined functions, unsafe variables, recursion and types. OPA only runs those checks
after its conflict check passes. So when that stage fails and this leaf finds a conflict, the conflict is the
error. A guess by that stage of a conflict that OPA does not find is dropped.
