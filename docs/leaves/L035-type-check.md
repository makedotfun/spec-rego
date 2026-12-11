# L035-type-check

The type checker: every rule body and the query checked against the catalogue's
builtin declarations and the types inferred from the rules themselves, in OPA
v1.23.0's stage order and error wording.

## Stages

- `functions`: calls of undefined functions and wrong-arity calls, reported as
  OPA reports them (`undefined function <name>`, `<name>: arity mismatch`,
  `function <ref> has arity <n>, got <m> arguments` in modules,
  `<ref>: arity mismatch` in the query). The declarations refusals OPA makes
  first are answered here too: a call inside a rule's argument pattern, a
  variable referenced above its assignment, and an assign inside a negated
  expression.
- `safety`: the modules' unsafe variables, judged with OPA's reordering so a
  variable a later literal produces is safe, reported in OPA's order.
- `types`: rule bodies type-checked in safety order, then the query's
  functions, safety, and types, as OPA compiles the modules first. Module
  errors are reported by source position; a call whose argument check fails
  has type any, so outer checks do not cascade.

## Types

Types are structural: scalars, unions, static and dynamic arrays, sets,
objects with static fields and an optional dynamic part, function types, and
type variables. An empty set's element type is a placeholder that unifies
without binding. Rule result types are inferred per rule set: a complete
rule's is the union of its values (default and else chain included), a set
rule's a set of its keys, an object rule's a dynamic object, a ref-headed
rule's nested under its head segments. A function's argument types are the
unions of its rules' inferred argument types. A ref into the rule tree
resolves against these types; a segment that cannot resolve is an undefined
ref carrying the ref's full text, with keyword segments bracketed. A tree
node without rules is an extent: an object of its children's types whose
dynamic keys are strings.

Literal collection arguments are checked element by element, as OPA's
checker does; anything else unifies. `eq` unifies with binding, `equal`
unifies as a check only (and never match-errors in the query), and the
member builtins unify their element and key against the domain's.

## The modules stage review

The modules stage runs its own face-evidence call, ref, and safety checks
before these stages. Where its refusal is one this checker would make
differently — an error OPA's order puts elsewhere, a message OPA writes
otherwise, or a program OPA accepts — the review in `type-check.js` answers
with this checker's verdict. Conflicting rules stand, as OPA's earlier stage;
a may-be recursion through a variable segment stands only where the
segment's type could reach the rule.
