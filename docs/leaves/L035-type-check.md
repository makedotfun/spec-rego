# L035-type-check

The type checker: every rule body and the query checked against the catalogue's
builtin declarations and the types inferred from the rules themselves, in OPA
v1.23.0's stage order and error wording.

## Stages

- `functions`: calls of undefined functions and wrong-arity calls, reported as
  OPA reports them (`undefined function <name>`, `<name>: arity mismatch`,
  `function <ref> has arity <n>, got <m> arguments` in modules (the singular
  `argument` for one), `<ref>: arity mismatch` in the query). The declarations
  refusals OPA makes first are answered here too: a call inside a rule's
  argument pattern, an assign inside a negated expression, and the locals
  stage's refusals in source order — an assign target that is not a variable
  or a pattern of them (`cannot assign to call`, before any undefined function
  inside the target), a whole target naming a root document in a module's
  rule, and a variable referenced above its assignment. A call carries an
  output argument only as a statement: nested, the extra argument is an arity
  error.
- `safety`: the modules' unsafe variables, judged with OPA's reordering so a
  variable a later literal produces is safe, reported in OPA's order. An eq
  or an assign pattern binds a variable only when the term facing it could
  still match and is safe: a set's elements and an object's keys never bind,
  an object's value binds under a safe key (for an assign target, a plainly
  produced one), and a mismatched shape binds nothing at that node while its
  siblings still bind. A variable a mismatched shape leaves unbound is unsafe
  only while nothing else produces it. An eq call nested in a term is an
  unsafe expression: it binds nothing, and where every variable it would have
  bound is produced elsewhere the expression itself is reported.
- `types`: rule bodies type-checked in safety order, then the query's
  functions, safety, and types, as OPA compiles the modules first. Module
  errors are reported by source position; a call whose argument check fails
  has type any, so outer checks do not cascade.

The locals stage's unused declarations (`declared var <name> unused`) are
reported merged by source position into whichever stage's errors stand: the
stages gate each other, but an unused declaration is always reported, in
position order among the standing stage's errors — an earlier unused
declaration precedes a later stage error, and a later one follows it. In the
query an unused declaration precedes the query's other errors.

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
ref carrying the ref's full text, with keyword segments bracketed. Where the
ref's head is a composite, a call, or a comprehension, OPA's rewrite names
the hoisted head `__local<n>__`: the declared locals (assign targets,
`some`/`some … in`/`every` variables, rule arguments — never eq-bound
variables) are numbered in declaration order per scope, and the locals the
some-in/every rewrites, the ref rewrites, and the calls hoisted out of
composite ref heads and rule head keys and values allocate continue the same
counter, so the number in the message is the one OPA writes. A tree
node without rules is an extent: an object of its children's types whose
dynamic keys are strings.

Literal collection arguments are checked element by element, as OPA's
checker does; anything else unifies. `eq` unifies with binding, `equal`
unifies as a check only (and never match-errors in the query), and the
member builtins unify their element and key against the domain's. A
statement `equal` in a module binds and match-errors; a nested one, one in
the query, and one inside an `every` body only checks. An `every` body is
checked check-only with its key and value variables any-typed: no match or
argument error inside it is reported, while undefined refs and functions
used as references still are, and a comprehension inside it is checked in
full. A rule reached through a ref inside such a scope is still checked in
full. A function is not a value: an extent object holding one directly does
not unify with a collection type, so `count(data.test)` is an invalid
argument where `count(data)` answers.

## The modules stage review

The modules stage runs its own face-evidence call, ref, and safety checks
before these stages. Where its refusal is one this checker would make
differently — an error OPA's order puts elsewhere, a message OPA writes
otherwise, or a program OPA accepts — the review in `type-check.js` answers
with this checker's verdict. Conflicting rules stand, as OPA's earlier stage;
a may-be recursion through a variable segment stands only where the
segment's type could reach the rule.
