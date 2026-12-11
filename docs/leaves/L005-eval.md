# L005-eval — The evaluation core

`evaluate(term, env)` returns a lazy iterable of `[value, env]` pairs (undefined is no pair; backtracking is
iteration; a consumer may stop early). `match(term, value, env)` returns envs under which term equals value.
`evalLiteral(literal, env)` returns envs under which a body literal holds. `evalBody(body, env)` returns envs
under which every literal holds, left to right. `first(term, env)` is the first pair or undefined.

## Node evaluators

`src/eval/eval.js` holds the node evaluators Scalar, Var, Ref, Call, Expr, the Var match, `evalArgs`, and
`dataAt`. An `Expr` holds for each value of its term that is not `false`.

## Calls

A special builtin (`eq`, `assign`, `internal.member_2`, `internal.member_3`) gets the call itself and yields
envs. A builtin is called once per tuple of argument values; with one argument more than the catalogue's arity,
the last argument is an **output** and is matched against the result, not evaluated as an input (an unbound output
variable has no values to evaluate). A function goes to the `function` rule entry, its output matched alike.

## Refs and the two lookups

`src/eval/refs.js` holds `valueGet` and `storeGet`, `storeLookup`, `keysOf`, `extentOf`, `walkValue`, `walkStore`,
`walkData`, `evalDataRef`, `evalInputRef`.

- **Value.Get** (program values: input, rule values, locals): an array index is a number of integer value
  written with no exponent, never a string; a set's member is the key it was asked by.
- **The store** (the base document under `data`): an array index may be a string decimal integer (`"1"`, `"01"`,
  `"00"`, `"1.0"`, `"+1"`), a number finds the object key of its text, a boolean, null, or composite key finds
  nothing.
- A ref into `data` walks the rule tree and the base document together: a node with rules gives the rule set's
  value and the rest walks in it by Value.Get; a ground segment descends to a child node or reads the base
  document (and the rest of the ref continues as a store walk); an unbound variable iterates the node's extent.
  A subtree with no rules has its extent built here; a subtree holding rules goes to the extent/merge hooks
  (other leaves').

## Builtin errors

A builtin error (`eval_type_error`, `eval_builtin_error`) is set aside in `ctx.builtinErrors` when not strict,
and the call is undefined; in strict mode the query's answer is the first error set aside. Any other error
propagates at once.

## Files

- `src/eval/eval.js` — node evaluators, `evalArgs(terms, env)`, `dataAt(path, env)`.
- `src/eval/refs.js` — the two lookups and the ref walks.
- `test/L005-eval.js`.
