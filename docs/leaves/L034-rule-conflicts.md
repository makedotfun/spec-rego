# L034-rule-conflicts

The `conflicts` compile stage: OPA v1.23.0's `checkRuleConflicts`, in
`src/compiler/rule-conflicts.js`. A conflicting rule set is refused with
`rego_type_error` and the message `conflicting rules <ref> found`, where the
ref is the rule set's path — for a partial object, with its first object
definition's variable key, as in `conflicting rules data.test.p[k] found`.

Four shapes conflict:

- rule kinds mixed on one path (complete, `contains` set, partial object,
  function; a `default` counts as its own kind, so a default beside a set or
  an object conflicts);
- several `default` definitions of one rule or function, even with the same
  value, in one module or across modules;
- function definitions of differing arity, the default's arity included;
- a complete, set or function rule set with rules below it (`p := 1` beside
  `p.q := 2`, or beside `package test.p` with rules in it).

Near-identical programs that compile: several definitions of one kind (a
complete rule defined twice by `:=` conflicts only at evaluation, with
`eval_conflict_error`, when both give values), one default beside definitions
of its own kind and arity, and ground entries below a partial object
(`p[k] := 1` beside `p.q := 2` merge into one object).

Conflicts are reported in the order their first definition (or the first
definition below them) appears, modules in file-name order. Because the core
runs later checks (undefined functions, safety, recursion, types) inside the
modules stage, a refusal from one of those is reviewed by this stage first,
so a program with both a conflict and such an error reports the conflict, as
OPA does. Mixed kinds are already reported by the modules stage while it
builds the rule tree; this stage's own check covers them too, so the stage
stands alone.
