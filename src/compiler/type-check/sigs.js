// The signature fixpoint of L035-type-check: the type of every rule and function, inferred from
// its definitions. A function's parameter type is the join of what its definitions constrain it
// to — a definition whose condition mentions the parameter leaves it `any`, one that does not lets
// its value narrow it — and its result the join of its definitions' values. A rule's value joins
// across its definitions and its default. The pass repeats until no signature changes, so a
// function that calls another sees the callee's inferred type.

import { newCtx } from './ctx.js';
import { typeOfTerm } from './infer.js';
import { dotted } from '../modules/safety.js';
import { ANY, join, sameType } from './types.js';
import { walkBody } from './walk.js';

const MAX_PASSES = 8;

/** Every definition of a rule set: its rules, each with its `else` chain, and its default. */
function defsOf(rs) {
  const out = [];
  for (const rule of rs.rules ?? []) {
    let def = rule;
    while (def !== null && def !== undefined) {
      out.push(def);
      def = def.else;
    }
  }
  if (rs.default !== null && rs.default !== undefined) out.push(rs.default);
  return out;
}

/** The per-definition types of `rule`: its parameters (a function) and its result. */
function defTypes(rule, sigs, tree) {
  const ctx = newCtx(sigs, tree);
  const env = new Map();
  walkBody(rule.body, env, ctx, typeOfTerm);
  const value = rule.value !== null && rule.value !== undefined
    ? typeOfTerm(rule.value, env, ctx) : { kind: 'boolean' };
  if (rule.args !== null && rule.args !== undefined) {
    return { params: rule.args.map((a) => env.get(a.name) ?? ANY), result: value };
  }
  if (rule.kind === 'set') {
    const key = rule.key !== null && rule.key !== undefined ? typeOfTerm(rule.key, env, ctx) : ANY;
    return { result: { kind: 'set', of: key } };
  }
  if (rule.kind === 'object') {
    const key = rule.key !== null && rule.key !== undefined ? typeOfTerm(rule.key, env, ctx) : ANY;
    if (rule.key !== null && rule.key !== undefined && rule.key.kind === 'Scalar'
      && typeof rule.key.value === 'string') {
      return { result: { kind: 'object', static: [{ key: rule.key.value, value }], dynamic: null } };
    }
    return { result: { kind: 'object', static: null, dynamic: { key, value } } };
  }
  return { result: value };
}

/** The signature of rule set `rs` from its definitions, against the current `sigs`.
 * The accumulators start as null (no definition seen yet), not `any`: `join` treats `any` as the
 * top, so seeding with it would swallow every definition's constraint. */
function inferRuleSet(rs, sigs, tree) {
  const defs = defsOf(rs);
  if (rs.kind === 'function') {
    const arity = rs.rules[0]?.args?.length ?? rs.default?.args?.length ?? 0;
    let params = null;
    let result = null;
    for (const def of defs) {
      const t = defTypes(def, sigs, tree);
      if (t.params !== undefined) {
        params = params === null
          ? [...t.params]
          : params.map((p, i) => join(p, t.params[i]));
      }
      result = result === null ? t.result : join(result, t.result);
    }
    return { params: params ?? Array.from({ length: arity }, () => ANY), result: result ?? ANY, arity };
  }
  let result = null;
  for (const def of defs) {
    const t = defTypes(def, sigs, tree).result;
    result = result === null ? t : join(result, t);
  }
  return { result: result ?? ANY };
}

/** True when two signatures are the same type. */
function sameSig(a, b) {
  if (a === undefined || b === undefined) return a === b;
  if ((a.params === undefined) !== (b.params === undefined)) return false;
  if (a.params !== undefined) {
    if (a.params.length !== b.params.length) return false;
    for (let i = 0; i < a.params.length; i++) if (!sameType(a.params[i], b.params[i])) return false;
  }
  return sameType(a.result, b.result);
}

/** The rule sets of the tree, in tree order, as [dotted path, rule set]. */
function ruleSetsOf(tree) {
  const out = [];
  const visit = (node) => {
    if (node.rules !== null) out.push([dotted(node.path), node.rules]);
    for (const child of node.children.values()) visit(child);
  };
  visit(tree);
  return out;
}

/** One fixpoint pass: recompute every signature; true when any changed. */
function inferPass(sigs, tree) {
  let changed = false;
  for (const [path, rs] of ruleSetsOf(tree)) {
    const next = inferRuleSet(rs, sigs, tree);
    if (!sameSig(sigs.get(path), next)) {
      sigs.set(path, next);
      changed = true;
    }
  }
  return changed;
}

/** The inferred signature of every rule set of `tree`, to a fixpoint. */
export function inferSigs(tree) {
  const sigs = new Map();
  for (const [path, rs] of ruleSetsOf(tree)) {
    if (rs.kind === 'function') {
      const arity = rs.rules[0]?.args?.length ?? rs.default?.args?.length ?? 0;
      sigs.set(path, { params: Array.from({ length: arity }, () => ANY), result: ANY, arity });
    } else {
      sigs.set(path, { result: ANY });
    }
  }
  let pass = 0;
  while (pass < MAX_PASSES && inferPass(sigs, tree)) pass += 1;
  return sigs;
}
