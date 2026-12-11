# L035-type-check

The type checker (compiler layer, weight 8). It registers two stages, `functions` and `types`, in
`src/compiler/type-check.js`, with the work split across `src/compiler/type-check/` so no file exceeds
the 300-line gate.

## The two stages

**`functions`** — a call of an undefined function. It reports, in OPA's order (modules in file-name
order, rules in order, head then body, query last):

- `undefined function <name>` (`rego_type_error`) for a call whose target is null: a bare call, a
  `data.*` / `input.*` call, or a call with a var segment (`data.test[x](1)`). The modules stage
  already reports most of these; this stage covers what it misses, chiefly calls in a rule head
  whose fn head the locals stage left with `target = null`, and non-dotted calls.
- `called function <name> shadowed` (`rego_compile_error`) when a call in a rule head's **ref path**
  is shadowed by a local of that rule. A shadowed call elsewhere in the head (key, value) is
  `undefined function <name>` instead — OPA distinguishes the two by position.
- A call in a rule head is checked against the rule's locals (source names, from `text`, since the
  locals stage renames vars but keeps the source name). The same Call object can appear in both
  `ref.path` and `key`, so calls are deduped by object identity.

It also registers an `onStageError` review: when the `modules` stage fails with an unsafe-var or
recursion error, OPA would have reported an undefined function first (it runs its undefined-function
check before safety and recursion), so the review runs the same detection and throws the
undefined-function error when one exists.

**`types`** — the type checker over the catalogue's declarations and the rules' inferred types.
It reports only the first error OPA reports (a case compares the first error), but collects all
errors in OPA's order so the first is right:

- Builtin calls: arity first (`<name>: arity mismatch` — the output arg counts only at the top
  level of a literal), then argument types against the catalogue declaration
  (`<name>: invalid argument(s)`). An argument may name a subset of a declared object's fields;
  a field it does name must match. The output arg must match the result type.
- User-function calls: arity (`function <path> has arity N, got M arguments` in rules,
  `<path>: arity mismatch` in queries), then argument and output types
  (`<path>: invalid argument(s)`).
- `eq` / `equal` (`=` / `==`): the two sides must unify (overlap), else `match error`. `neq`
  (`!=`) is a separate builtin and is not checked this way. `in` (`internal.member_2`) unifies
  the element with the collection's element type, else `match error`.
- Undefined refs: `undefined ref: <ref>` (`rego_type_error`), with OPA's ref text (dot notation
  for identifier-like string keys, brackets otherwise; the full resolved path for rule refs).
  An unresolvable ref inside a call argument is deferred: if the call's argument check then fails,
  the call error is reported and the pending ref is discarded; if it passes, the pending ref is
  flushed at the end of the literal.
- A ref that resolves to a function rule set used as a value:
  `function <path> used as reference, not called`.
- A rule head is checked before its body, and the head reads the vars the body binds.
- `every` bodies are not checked (OPA does not check them), but their domain is. `not`, `some`,
  `some ... in`, and `with` expressions are checked (for `with`, the values only, never the
  targets). The query is checked too.

## Inference

Types are `src/core/types.js` objects: `any` (with `of` for a union), `null`, `boolean`, `number`,
`string`, `array` (static tuple or dynamic element), `set` (element), `object` (static fields
and/or a dynamic key/value part). Unification is overlap-based, not subtyping: `any` unifies with
anything; a union unifies member-wise; static arrays and objects are exact (same length, same
keys) unless a dynamic part is present. A function-argument check is a compatibility check, not
unification: an object argument may name a subset of the declared fields.

`src/compiler/type-check/fixpoint.js` infers every rule set's and function's type by iterating
until nothing changes (cap 12 rounds): a complete rule's type is the union of its definitions'
value types; a set rule's is `set[union of element types]`; an object rule's is its static fields
from ground string keys plus a dynamic part from var keys; a function's argument types come from
its patterns refined by how the body uses them, and its result is the union across definitions
(including `else` chains and `default` rules, which contribute `any`). Ref-head rules (`ref`
kind, L018, unlanded) are typed `any`: their nested document shape is the ref-head leaf's to
define, and a wrong specific type would report refs that do exist.

## Files

| File | What it holds |
| --- | --- |
| `src/compiler/type-check.js` | Stage registration, the `functions` stage, the `onStageError` review, the `types` stage. |
| `src/compiler/type-check/unify.js` | Type unification (`unify`, `unionOf`, `sameType`) and the argument-compatibility check (`checkArg`). |
| `src/compiler/type-check/reftext.js` | OPA ref text for messages, and `dottedNameOf`. |
| `src/compiler/type-check/engine.js` | The checking context, `inferTerm`, `inferRef`, `indexType`, undefined-ref deferral. |
| `src/compiler/type-check/calls.js` | `checkCall`: builtin and user-function calls (arity, argument, output, `eq`, `in`). |
| `src/compiler/type-check/patterns.js` | `bindPattern`, `refinePattern`, `patternType`. |
| `src/compiler/type-check/body.js` | `checkBody` / `checkLiteral`: exprs, `some`, `some ... in`, `every`, `and`/`or`, `with`, negation. |
| `src/compiler/type-check/fixpoint.js` | The type fixpoint (`computeTypes`, `ruleSets`). |

## Tests

`test/L035-type-check.js` and `test/L035-type-check-2.js` (63 cases total,
`node --test test/L035-type-check.js test/L035-type-check-2.js`), sharing helpers from
`test/L035-type-check-harness.js`: undefined functions and head shadowing, builtin and
user-function argument/output/arity errors, `eq`/`in` match errors, undefined refs and their
deferral, unification and overlap, multi-definition unions, query and `with`/`not`/`every`
handling. Every error case is the first error OPA v1.23.0 reports for the same program
(`opa check` / `opa eval --format json`).

## Known limits

- Comprehensions are an unlanded stub (L026): the parser reads `[x | body]` as an `or` call, so
  the checker flags the `or` call where OPA accepts the comprehension. Cases that use
  comprehensions (L026, and L043/L044 cases built on them) therefore error here. This is the
  parser's, not the checker's, to fix.
- Ref-head rules are typed `any` (see above); a type error inside one is not caught.
- `internal.member_3` (`k, v in x`) is checked best-effort: OPA v1.23.0 reports a safety error
  for it before type checking, so its type errors are rarely reachable.
