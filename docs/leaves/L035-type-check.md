# L035-type-check

The type checker: arguments against builtin declarations, rule and function result types,
undefined functions, `rego_type_error`. Weight 8. Parents: L011 (functions), L014 (collections),
L015 (compare). It registers two compile stages, `functions` and `types`, and a review of the
modules stage's failures.

## The two stages

**`functions`** (`checkFunctions`, modules only) reports calls of undefined functions the modules
stage misses:

- a call in a rule head (ref segment, key, value) whose function name is a body local or a
  function argument — the modules stage only checks bodies;
- a call whose function reference has a variable segment (`data.test[x](1)`), which the modules
  stage cannot name.

A call is `called function <name> shadowed` (`rego_compile_error`) when its function head, or any
variable segment of its function reference, is bound by `:=` or `some` in the enclosing body; it
is `undefined function <name>` (`rego_type_error`) when the variable is a function argument, bound
by `=`, bound by a builtin output argument, a rule-head variable, unbound, or a ground reference
to no function. In a rule head, only a ref segment is shadowed — a key or value call is
undefined. In a body, a shadowed function head is the locals stage's job; a shadowed variable
segment is this stage's.

**`types`** (`checkTypes`) reports type errors and undefined references, in the order OPA does:
module errors, then query functions, then query errors. Each scope is one merged pass in
traversal order — a type error and an undefined reference in the same scope are reported in
source order, whichever comes first. Within one call, the call's own invalid-argument error comes
before an undefined reference in its arguments (for both explicit and infix calls); an infix
call's left argument's *type* errors still come before the call's error, as OPA reports them.

## Types

Scalars, `any` (sticky — it never refines and never errors; it comes from `input`, `data` refs,
unknown refs, and builtin results typed `any`), fresh type variables (function parameters and
unbound locals — bound on first constraint, aliased when unified with another variable), unions,
static tuples, dynamic `array[T]` and `set[T]`, and objects with static fields and/or a dynamic
`{key, value}` part. A function type overlaps nothing, not even `any`.

Argument compatibility is overlap, not subset: an argument fits a parameter when they can share a
value. Object compatibility: two purely static objects need identical key sets with overlapping
field types; a static field against a dynamic side needs its key and value to overlap the dynamic
key/value; a static field missing on the parameter's side is excused when the parameter has a
dynamic part (its static fields are known fields, not required ones). Scalar keys (number,
boolean, null — read by value, so `1` and `1.0` share a key) are static fields.

## Inference

Rule-set types are inferred by a fixed point (`infer.js`, capped at 20 rounds): all types start
as `any`; each round re-checks every definition silently with the current table and recomputes
its type, until no type changes. A complete rule is the union of its definitions' value types
(including the default's); a partial set is `set[<element union>]`; a partial object is a purely
dynamic object; a function keeps per-definition parameter types (combined with `any` winning)
and the union of its return types.

A reference into a type variable fixes that variable to `any` — later constraints on it do not
refine it — while constraints *before* the reference still bind (`f(x) := y if { y := x; z := x + 1 }`
called with `f("a")` compiles; `f(x) := y if { z := x + 1; y := x }` does not). A call with a bad
argument has result type `any`, so no error cascades out of it. A reference into a function, or
past one, is `function <ref> used as reference, not called`.

## Undefined references

Only ground segments are value-checked; variable segments are checked by type. An object literal
with a dynamic key admits no ground reference (even when the key variable is bound to that very
key); a literal with both static and dynamic keys admits its static fields only; a partial-object
rule and a package admit any ground reference (a package is an open object). An empty set
(`set()`) admits no scalar segment and any variable segment. A reference into a union is valid
when at least one member has the field.

## Match errors

`=` / `==` (by callee `eq`/`equal`, explicit or infix) unifies its operands — a `match error` on
failure — only when it is a body literal's own term (including in a comprehension, `not`, or an
else body). As a rule value, a nested term, or inside a `not {...}` block it is a regular call
with declaration `(any, any)`. `!=`, `<`, `>` and the other comparisons never unify.

## The modules-stage review

OPA runs its functions pass before its types pass, and its types pass in traversal order, while
the modules stage reports its families in its own order — so a modules-stage type error can hide
an undefined function, an arity error, or a module error that OPA reports first. When the
modules stage fails with a type error, the review (`type-check.js`, `onStageError`, Case B only):

1. throws the full undefined-function list when the modules error starts with an undefined
   function (a later locals review would otherwise pre-empt it) or when the modules stage missed
   one; when the modules error starts with another error — an arity error in an earlier rule —
   its error stands;
2. lets a module arity error stand (it is a functions-pass error);
3. swallows the error when the merged module pass (type errors and undefined references) finds
   anything, so the types stage reports it.

A failure of the review itself leaves the modules error alone.

## Files

- `src/compiler/type-check.js` — the entry: registers the `functions` and `types` stages and the
  modules-stage review.
- `src/compiler/type-check/ty.js` — type operations: fresh variables, resolution, unification,
  overlap, union, closing.
- `src/compiler/type-check/terms.js` — pure type computation: `typeOf`, reference resolution
  (`resolveRef`, `indexStep`), call declarations and argument fitting.
- `src/compiler/type-check/packages.js` — the object type of a program-tree node (`packageType`):
  a package node is an open object, a rule-set prefix node a purely dynamic object.
- `src/compiler/type-check/print.js` — OPA-style printing of terms and references.
- `src/compiler/type-check/term-helpers.js` — groundness, scalar keys and types, variable types,
  rule-set types, checking contexts, and the shared object-literal typer (`objectType`).
- `src/compiler/type-check/check-term.js` — the reporting term checker: `checkTerm`, `checkRef`,
  `checkCall` (ordered error reporting).
- `src/compiler/type-check/bodies.js` — environments, `checkBody`, `checkLiteral`, `checkRule`.
- `src/compiler/type-check/infer.js` — the rule-type table and its fixed point.
- `src/compiler/type-check/check.js` — `checkFunctions`, `checkTypes`, and the pure walkers the
  review shares.

## Known gaps (not this leaf's)

- Evaluation conflicts (two rules or function definitions with different values for the same
  inputs) are `eval_conflict_error` at runtime, not compile errors.
- The modules stage's recursion check fires first for variable-segment calls in a module body in
  the same package (`data.test[x](1)` in package `test`); the functions stage never sees them.
- Module unsafe/recursion errors pre-empt query undefined functions in the modules stage's
  family order; the locals stage's unused-variable error can pre-empt a shadowed call in the
  query. L031 safety, L032 declarations, and L033 recursion are not ancestors.
- A `some`/`every`-declared variable used only as a shadowed call's function name is wrongly
  reported `declared var <x> unused` by the locals stage (L012).
- Unary minus on a string is a parse error in OPA but a type error here (a parser gap).
- Comprehensions and unlanded builtins are stub-skips: they are not this leaf's constructs.
