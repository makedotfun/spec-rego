// The checking context of L035-type-check: what the walker carries. A context is plain data — the
// signatures the fixpoint inferred, the error sink, the `with` shadows, the rule tree, the set of
// terms already reported, and whether the body being walked is the query — so a buffered walk (a
// call's arguments, typed before the call's own error) shares everything but the error list.

/** A checking context: the signatures, the error sink, the `with` shadows, the rule tree. */
export function newCtx(sigs, tree) {
  return { sigs, errors: [], shadow: new Set(), tree, checked: new Set(), query: false };
}

/** The context of `ctx` with `shadow` (dotted paths a `with` replaces) added. */
export function withShadow(ctx, shadow) {
  return { sigs: ctx.sigs, errors: ctx.errors, shadow, tree: ctx.tree, checked: ctx.checked, query: ctx.query };
}

/** A fresh scope over `env`: bindings inside never leak out. */
export function fork(env) {
  return new Map(env);
}

/** The context of `ctx` whose errors go to a fresh list, for a call-first argument walk. */
export function buffered(ctx) {
  return { sigs: ctx.sigs, errors: [], shadow: ctx.shadow, tree: ctx.tree, checked: ctx.checked, query: ctx.query };
}
