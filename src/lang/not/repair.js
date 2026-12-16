// Repairs for negations safety split apart (L021-not): safety schedules a negated expression's
// calls as body literals of their own, binding an existential variable in the body around the
// negation, where OPA captures it inside. A split run binding a variable by a virtual ref is
// read back as the explicit body it is; a negated expression binding a variable only inside
// itself any other way fails with safety's unsafe-variable error, as OPA judges it.

import { CODES, compileErrors } from '../../core/errors.js';
import { COMPREHENSIONS, boundByLiteral, boundWalk, freeVars, virtualBoundVars, walkScoped, wrapExplicitBody } from './capture.js';

const HOIST = /^__local_h\d+__$/;

// The variables a negated expression reads that nothing around it bound and no virtual ref
// inside it binds: unsafe there, as OPA's safety judges them.
function existentialUnsafeVars(term, bound, tree) {
  const captured = virtualBoundVars(term, tree);
  const out = new Set();
  for (const name of freeVars(term)) {
    if (!bound.has(name) && !captured.has(name) && name !== 'input' && name !== 'data') out.add(name);
  }
  return out;
}

// Safety's message for one unsafe variable.
function unsafeMessage(name) {
  const shown = name === '_' || name.startsWith('_$') ? '_' : name;
  if (shown === 'and' || shown === 'or') {
    return `var ${shown} is unsafe (hint: \`import future.keywords.${shown}\` to import a future keyword)`;
  }
  return `var ${shown} is unsafe`;
}


// A literal safety materialized from one unit of a split entry: no source text of its own.
const isSplitLiteral = (lit) => lit.kind === 'Expr' && lit.text === '';

function hoistVarsOf(lit) {
  const out = new Set();
  for (const name of freeVars(lit.term)) if (HOIST.test(name)) out.add(name);
  return out;
}

// The variables a split group binds that nothing before it bound: its existential variables.
function groupNewVars(group, bound) {
  const out = new Set();
  for (const lit of group) {
    for (const name of freeVars(lit.term)) {
      if (!bound.has(name) && !HOIST.test(name) && name !== 'input' && name !== 'data') out.add(name);
    }
  }
  return out;
}

// The run of split literals starting at `i` that share their hoist variables: one entry safety
// took apart. Returns the run and the index after it.
function collectGroup(body, i) {
  const group = [body[i]];
  const hoists = hoistVarsOf(body[i]);
  let j = i + 1;
  while (j < body.length && isSplitLiteral(body[j])
    && [...hoistVarsOf(body[j])].some((name) => hoists.has(name))) {
    group.push(body[j]);
    for (const name of hoistVarsOf(body[j])) hoists.add(name);
    j += 1;
  }
  return { group, next: j };
}

// One split run placed into `out`: read back as its explicit body where it is negated and binds
// a variable by a virtual ref, refused into `ctx.unsafe` where it binds one any other way, and
// otherwise kept, its positive members binding for what follows. Returns whether it wrapped.
function placeGroup(group, bound, ctx, out) {
  const negated = group.find((g) => g.negated === true);
  const fresh = negated ? groupNewVars(group, bound) : new Set();
  const captured = new Set();
  if (negated) for (const g of group) virtualBoundVars(g.term, ctx.tree, captured);
  const unsafeFresh = [...fresh].filter((name) => !captured.has(name));
  if (negated && unsafeFresh.length > 0) {
    for (const name of unsafeFresh) ctx.unsafe.add(name);
    out.push(...group);
    return false;
  }
  if (negated && fresh.size > 0) {
    const text = negated.term?.text ?? negated.text ?? '';
    out.push(wrapExplicitBody(group.map((g) => ({ ...g, negated: false })), text));
    return true;
  }
  out.push(...group);
  for (const g of group) if (!g.negated) for (const name of boundByLiteral(g)) bound.add(name);
  return false;
}

// One plain literal read: a negated expression's unbound, uncaptured variables are gathered
// into `ctx.unsafe`; a positive literal binds for what follows.
function scanPlain(lit, bound, ctx) {
  if (lit.kind === 'Expr' && lit.negated) {
    for (const name of existentialUnsafeVars(lit.term, bound, ctx.tree)) ctx.unsafe.add(name);
  } else if (!lit.negated) {
    for (const name of boundByLiteral(lit)) bound.add(name);
  }
}

// One body read for split negations: a run of split literals sharing their hoist variables is one
// entry safety took apart; where the entry is negated and binds a variable nothing before it
// bound, the run is read back as the explicit body it is, capturing the variable inside. A plain
// negated expression is read for variables nothing around it bound and no virtual ref inside it
// binds: unsafe there, gathered into `ctx.unsafe` for the caller to refuse.
function scanBody(body, bound, ctx) {
  const out = [];
  const snapshots = [];
  let changed = false;
  let i = 0;
  while (i < body.length) {
    const lit = body[i];
    snapshots.push([lit, new Set(bound)]);
    if (!isSplitLiteral(lit)) {
      out.push(lit);
      scanPlain(lit, bound, ctx);
      i += 1;
      continue;
    }
    const { group, next } = collectGroup(body, i);
    changed = placeGroup(group, bound, ctx, out) || changed;
    i = next;
  }
  if (changed) body.splice(0, body.length, ...out);
  for (const [lit, at] of snapshots) changed = scanNested(lit, at, ctx) || changed;
  return { changed, bound };
}

// The bodies nested in one literal: an `every` body, an `and`/`or` operand, a comprehension body.
function scanNested(lit, bound, ctx) {
  let changed = false;
  if (lit.kind === 'Every') {
    const inner = new Set(bound);
    for (const term of [lit.key, lit.value]) if (term) boundWalk(term, false, new Set(), inner);
    changed = scanBody(lit.body, inner, ctx).changed || changed;
  }
  if (lit.kind === 'And' || lit.kind === 'Or') {
    changed = scanBody(lit.left, new Set(bound), ctx).changed || changed;
    changed = scanBody(lit.right, new Set(bound), ctx).changed || changed;
  }
  walkScoped(lit, new Set(), (node) => {
    if (!COMPREHENSIONS.has(node.kind)) return;
    const inner = new Set(bound);
    for (const term of [node.key, node.value]) if (term) boundWalk(term, false, new Set(), inner);
    changed = scanBody(node.body, inner, ctx).changed || changed;
  });
  return changed;
}

/**
 * Reads every body of `program` for negations safety split apart and puts their existential
 * variables back inside, as OPA's capture does. A negated expression binding a variable only
 * inside itself other than by a virtual ref fails with safety's unsafe-variable error, as OPA
 * judges it. Returns whether anything was repaired; the caller lets safety judge the repaired
 * program again, so a variable read after its negation still fails with safety's own error.
 */
export function repairSplitNegations(program) {
  const ctx = { tree: program.tree, unsafe: new Set() };
  let changed = false;
  for (const mod of program.modules) {
    for (const first of mod.rules) {
      for (let rule = first; rule; rule = rule.else) {
        const bound = new Set();
        for (const arg of rule.args ?? []) boundWalk(arg, false, new Set(), bound);
        const done = scanBody(rule.body, bound, ctx);
        changed = done.changed || changed;
        for (const head of [rule.ref, rule.key, rule.value]) {
          if (!head) continue;
          walkScoped(head, new Set(), (node) => {
            if (!COMPREHENSIONS.has(node.kind)) return;
            changed = scanBody(node.body, new Set(done.bound), ctx).changed || changed;
          });
        }
      }
    }
  }
  changed = scanBody(program.query, new Set(), ctx).changed || changed;
  if (ctx.unsafe.size > 0) {
    const errors = [...ctx.unsafe].sort()
      .map((name) => ({ code: CODES.unsafeVar, message: unsafeMessage(name) }));
    throw compileErrors(errors);
  }
  return changed;
}
