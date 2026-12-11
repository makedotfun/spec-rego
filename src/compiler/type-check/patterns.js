// Pattern binding and refinement (L035-type-check): the types a pattern's vars take from a value's type.
// `bindPattern` sets each var to the matching part of the type (an `=` unification, a `:=` assignment);
// `refinePattern` unifies each var with the matching part (a call argument against its declared type).

import { isNumber, isString } from '../../core/value.js';
import { ANY, isAny, unionOf } from './unify.js';

/** Bind the pattern `pattern` to the type `t` in `env`, refining each var to the matching part of `t`. */
export function bindPattern(pattern, t, env) {
  switch (pattern.kind) {
    case 'Var':
      env.set(pattern.name, t);
      return;
    case 'ArrayTerm':
      if (t.kind === 'array' && t.static !== null) {
        pattern.items.forEach((it, i) => {
          if (i < t.static.length) bindPattern(it, t.static[i], env);
        });
      } else if (t.kind === 'array' && t.dynamic !== null) {
        for (const it of pattern.items) bindPattern(it, t.dynamic, env);
      }
      return;
    case 'ObjectTerm':
      for (const [k, v] of pattern.entries) {
        if (k.kind === 'Scalar' && typeof k.value === 'string' && t.kind === 'object' && t.static !== null) {
          const field = t.static.find((f) => f.key === k.value);
          if (field !== undefined) bindPattern(v, field.value, env);
          else if (t.dynamic !== null) bindPattern(v, t.dynamic.value, env);
        } else if (t.kind === 'object' && t.dynamic !== null) bindPattern(v, t.dynamic.value, env);
      }
      return;
    default:
      return;
  }
}

/** Refine the pattern `pattern` to the type `t` in `env`, unifying each var with the matching part of `t`.
 * A var already bound to a type keeps it: a use checks compatibility against the type its definition gave
 * it (a union stays a union), it does not narrow it — OPA accepts a var used under two members of its
 * union (`x + 1` then `count(x)` with x a number|string), so narrowing it to the first use's member would
 * falsely reject the second. Only a var still `any` (unbound, its type being inferred from its uses) takes
 * the refined type. */
export function refinePattern(pattern, t, env) {
  switch (pattern.kind) {
    case 'Var': {
      const old = env.get(pattern.name) ?? ANY;
      if (isAny(old)) env.set(pattern.name, t);
      return;
    }
    case 'ArrayTerm':
      if (t.kind === 'array' && t.static !== null) {
        pattern.items.forEach((it, i) => {
          if (i < t.static.length) refinePattern(it, t.static[i], env);
        });
      } else if (t.kind === 'array' && t.dynamic !== null) {
        for (const it of pattern.items) refinePattern(it, t.dynamic, env);
      }
      return;
    case 'ObjectTerm':
      for (const [k, v] of pattern.entries) {
        if (k.kind === 'Scalar' && typeof k.value === 'string' && t.kind === 'object' && t.static !== null) {
          const field = t.static.find((f) => f.key === k.value);
          if (field !== undefined) refinePattern(v, field.value, env);
          else if (t.dynamic !== null) refinePattern(v, t.dynamic.value, env);
        } else if (t.kind === 'object' && t.dynamic !== null) refinePattern(v, t.dynamic.value, env);
      }
      return;
    default:
      return;
  }
}

/** The type a pattern `pattern` denotes before binding, from the types its vars already have. */
export function patternType(pattern, env) {
  switch (pattern.kind) {
    case 'Var':
      return env.get(pattern.name) ?? ANY;
    case 'Scalar':
      if (pattern.value === null) return { kind: 'null' };
      if (typeof pattern.value === 'boolean') return { kind: 'boolean' };
      if (isNumber(pattern.value)) return { kind: 'number' };
      if (isString(pattern.value)) return { kind: 'string' };
      return ANY;
    case 'ArrayTerm':
      return { kind: 'array', static: pattern.items.map((it) => patternType(it, env)), dynamic: null };
    case 'SetTerm':
      return { kind: 'set', of: pattern.items.length === 0 ? ANY : unionOf(pattern.items.map((it) => patternType(it, env))) };
    case 'ObjectTerm': {
      const stat = [];
      for (const [k, v] of pattern.entries) {
        if (k.kind === 'Scalar' && typeof k.value === 'string') stat.push({ key: k.value, value: patternType(v, env) });
      }
      return { kind: 'object', static: stat, dynamic: null };
    }
    default:
      return ANY;
  }
}
