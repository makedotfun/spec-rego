# L035-type-check — the type checker

Two compile stages over the rule tree the `modules` stage built: `functions` reports every call of an
undefined function and every arity mismatch, in source order, with OPA's words; `types` infers every rule
and function signature to a fixpoint and then checks every body against the catalogue's declarations and
those signatures. Both throw `rego_type_error` with OPA's message. Only a clear clash of ground types is
an error — `any`, an input, a data document, or an unknown ref never errors — because a false positive
(rejecting a valid program) breaks the wave-1 regression suite.

## The type lattice

`src/compiler/type-check/types.js`: `any`, `null`, `boolean`, `number`, `string`, `set`, `array`, `object`,
`function`. `any` with no members is every value; `any` with members is one of them (a union, as a builtin
declaration like `count`'s `any<string, array[any], object[any: any], set[any]>` uses). Arrays are
homogeneous for comparison (`array[T]`), but a literal keeps its static per-index types, so `p[0]` of
`[1, "a"]` is a number; objects keep static fields where known and a dynamic key/value pair otherwise.
`join()` is the least upper bound: `any` is the top, so a join with it is `any`; a union joins by set union,
so `join(U, U)` is `U`. `compatible()` is OPA's `unifies`: two types are compatible when a value could have
both, so only a clear clash is an error, and a function type is compatible with no value type at all.
`argCompatible()` is the stricter check a call argument gets: a static array against a declared element type
is checked element by element, so `sum([1, "a"])` is `sum: invalid argument(s)` even though the array's
joined element type is `any`. Unification stays homogeneous — `[1, 2] = [1, 2, 3]` and `[x, [y]] =
[[y], 2]` are runtime failures (the body is undefined), not type errors.

## The fixpoint

`src/compiler/type-check/sigs.js`: `inferSigs` infers every rule set's signature — a function's parameter
types and result, a rule's result — by walking each definition's body and head and joining across
definitions, repeating (at most 8 passes) until nothing changes. A parameter is the join of what its
definitions constrain it to: a definition whose condition mentions the parameter leaves it `any`, one whose
value narrows it does not. A definition that leaves a parameter unconstrained widens it, so an `else` chain
pins a parameter only when every branch does (`f(x) := count(x) if {true} else := 0 if {true}` accepts
`f(1)`; two `count` branches do not). A result is the join of its definitions' values, so a function
returning a number in one branch and a string in another has a union result and `count(f(1))` is fine.

## The check pass

`src/compiler/type-check/infer.js` is the inference engine both the fixpoint and the check pass share: a
variable's type is set by the first constraint it meets — a comparison operand, an assign's right side, a
call's argument — and a later constraint only verifies it, so the order a body is walked in is the order
OPA's checker meets its constraints. `src/compiler/type-check/walk.js` walks a body literal by literal;
`not` shares the body's scope (a condition inside `not` does not pin a parameter); `some`/`every` bind
their variables from the domain's element type; comprehensions fork their env. `src/compiler/type-check/refs.js`
navigates a ref segment by segment into a known document's type: a segment that cannot resolve in a known
value is `undefined ref: <the whole ref>`; a ref that lands on (or steps through) a function is
`function <ref> used as reference, not called`.

## Errors, in OPA's words

- Undefined function: `undefined function <name>`. A call on a local variable is undefined in a rule head,
  a bare body expression, and a query; nested inside a body term (an assign's right side, an array element)
  it is the locals stage's `called function <name> shadowed`, so the checker skips only those.
- Arity: in a rule, `function <path> has arity <n>, got <m> argument` (singular for one); in a query,
  `<path>: arity mismatch`; a builtin is `<name>: arity mismatch` in both. A top-level call may carry one
  extra argument, the output, checked against the result type. A complete, set, or object rule called as a
  function has arity 0 — always in the rule form, even nested in a query assign; only a top-level call stays
  `undefined function`.
- Argument: `<name>: invalid argument(s)` (a builtin) or `<path>: invalid argument(s)` (a user function).
- Unify: `match error` when ground types clearly clash (`1 = "a"`, `x = y` with a number and a string).
  Comparisons are never type errors — Rego has total ordering, so `1 < "a"` and `1 == "a"` are fine.
- Error multiplicity follows OPA: undefined-function and arity errors are all reported; a type error is
  suppressed when one of those is present; a rule's head errors are listed before its body's.

## The modules-stage vetoes

`src/compiler/type-check/veto.js` reviews `modules`-stage errors through `onStageError` and vetoes only
three, so a later stage can report the right error instead: an all-`used as reference` set when a type error
would lead (a function ref as a later operand of a call, or in a rule value — a bare first-operand ref still
leads with `used as reference`); the arity wording `got 1 arguments` (OPA says `argument`); and
`undefined function <path>` when the path is a complete, set, or object rule called outside the output
allowance (nested or in a query assign, where the arity-0 form belongs).

## What this leaf does not do

It checks by declaration, so a valid call to an unlanded builtin (`sum`, `abs`, `is_number`, `sprintf`,
`json.marshal`, `lower`, `min`/`max`, `sort`, `endswith`, `array.concat`, `walk`, `to_number`, set `&`/`|`)
still throws `spec_rego_not_implemented` at eval — the checker only decides whether the call is well-typed.
Two complete rules with different values are `eval_conflict_error`, not a type error. `else`-chain
evaluation returning `[]` where OPA returns the else value, the `not x == 2` eval gap, and the
`var y referenced above` locals gap are pre-existing head issues, not this leaf's. The eval-conflict message
embeds the head's `module-0.rego` path where OPA embeds its temp path; the house normalizes that.

## Verification

- Quality gate (ESLint, dependency-cruiser, duplication): clean, 0 errors, 0 warnings, 0 violations, 0%
  duplicated.
- Differential vs OPA v1.23.0 (`diff.mjs`): G01 regression set 210/219 (the same 9 pre-existing head gaps
  as the bare head — 0 regressions); probe sets 70/94, 55/58, 13/16, 44/46, 23/23, 24/25. The remaining
  failures are unlanded builtins, parser gaps, comprehension leaves, and the pre-existing head eval/locals
  issues above.
- Unit tests `test/L035-type-check.js`: 14 tests; the full suite (L011 4, L012 11, L013 12, L035 14)
  passes 41/41.
