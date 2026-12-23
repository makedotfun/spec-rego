// The static half of L024-some-in's match error. OPA rewrites `some pattern in domain` to
// a unification with `domain[key]`: a pattern that can never match the domain's key or
// element type is the type checker's `match error`, while one that merely matches no
// member of a domain of unknown type (input, base data) is only undefined. This check
// runs after the compile stages and refuses only what it can type exactly — collection
// literals, locals, rules and functions with a typed value term, refs into those,
// comprehensions and builtin results; anything else is `any` and left to the evaluator.

import { catalogueEntry } from '../../core/catalogue.js';
import { CODES, regoError } from '../../core/errors.js';
import { keyOf, typeName } from '../../core/value.js';
import {
  ANY, NEVER, elementType, ground, keyType, overlaps, scalar, selectType, unionOf,
} from './types.js';

function termType(term, env, ctx) {
  if (term === null || term === undefined) return ANY;
  switch (term.kind) {
    case 'Scalar': return scalar(typeName(term.value));
    case 'Var': return env.get(term.name) ?? ANY;
    case 'ArrayTerm':
      return { kind: 'array', static: term.items.map((item) => termType(item, env, ctx)), dynamic: null };
    case 'SetTerm':
      return { kind: 'set', of: unionOf(term.items.map((item) => termType(item, env, ctx))) };
    case 'ObjectTerm': return objectTermType(term, env, ctx);
    case 'ArrayCompr': return { kind: 'array', static: null, dynamic: comprTermType(term, env, ctx) };
    case 'SetCompr': return { kind: 'set', of: comprTermType(term, env, ctx) };
    case 'ObjectCompr': {
      const inner = new Map(env);
      checkBody(term.body, inner, ctx);
      return {
        kind: 'object',
        static: null,
        dynamic: { key: termType(term.key, inner, ctx), value: termType(term.value, inner, ctx) },
      };
    }
    case 'Template': return scalar('string');
    case 'Ref': return refType(term, env, ctx);
    case 'Call': return callType(term, ctx);
    default: return ANY;
  }
}

function objectTermType(term, env, ctx) {
  const entries = [];
  for (const [key, value] of term.entries) {
    const k = ground(key);
    if (k === null) {
      const dynamic = {
        key: unionOf(term.entries.map(([k]) => termType(k, env, ctx))),
        value: unionOf(term.entries.map(([, v]) => termType(v, env, ctx))),
      };
      return { kind: 'object', static: null, dynamic };
    }
    entries.push({ key: k.value, value: termType(value, env, ctx) });
  }
  return { kind: 'object', static: entries, dynamic: null };
}

function comprTermType(term, env, ctx) {
  const inner = new Map(env);
  checkBody(term.body, inner, ctx);
  return termType(term.term, inner, ctx);
}

function refType(term, env, ctx) {
  const segments = term.path.map((segment) => ground(segment)?.value ?? null);
  let base;
  let rest = segments;
  if (term.head.kind === 'Var' && term.head.name === 'data') {
    base = ANY;
    for (let i = segments.length; i > 0; i -= 1) {
      if (segments.slice(0, i).some((segment) => segment === null)) continue;
      const found = ctx.rules.get(segments.slice(0, i).map(keyOf).join('\0'));
      if (found !== undefined) {
        base = found;
        rest = segments.slice(i);
        break;
      }
    }
  } else if (term.head.kind === 'Var' && term.head.name === 'input') {
    return ANY;
  } else if (term.head.kind === 'Var') {
    base = env.get(term.head.name) ?? ANY;
  } else {
    base = termType(term.head, env, ctx);
  }
  return rest.reduce((type, segment) => selectType(type, segment), base);
}

function callType(term, ctx) {
  const { target } = term;
  if (target?.kind === 'builtin') return catalogueEntry(target.name)?.decl.result ?? ANY;
  if (target?.kind === 'function') {
    return ctx.functions.get(target.path.map(keyOf).join('\0')) ?? ANY;
  }
  return ANY;
}

// A key/value pattern's type: its variables are declared, so they are `any`; any other
// term in the pattern is read as the term it is.
function patternType(term, env, ctx) {
  if (term.kind === 'Var') return ANY;
  if (term.kind === 'ArrayTerm') {
    return { kind: 'array', static: term.items.map((item) => patternType(item, env, ctx)), dynamic: null };
  }
  if (term.kind === 'SetTerm') {
    return { kind: 'set', of: unionOf(term.items.map((item) => patternType(item, env, ctx))) };
  }
  if (term.kind === 'ObjectTerm') {
    const entries = [];
    for (const [key, value] of term.entries) {
      const k = ground(key);
      if (k === null) {
        const dynamic = {
          key: unionOf(term.entries.map(([k]) => termType(k, env, ctx))),
          value: unionOf(term.entries.map(([, v]) => patternType(v, env, ctx))),
        };
        return { kind: 'object', static: null, dynamic };
      }
      entries.push({ key: k.value, value: patternType(value, env, ctx) });
    }
    return { kind: 'object', static: entries, dynamic: null };
  }
  return termType(term, env, ctx);
}

function itemType(t, index) {
  if (t.kind === 'any' && t.of.length > 0) return unionOf(t.of.map((member) => itemType(member, index)));
  if (t.kind === 'array') return t.static !== null ? t.static[index] ?? NEVER : t.dynamic;
  return ANY;
}

// Binds a pattern's variables at the types `t` gives them; a name already bound keeps
// the type it was first bound at, as the type checker keeps it.
function bindPattern(pattern, t, env) {
  if (pattern === null || pattern === undefined) return;
  if (pattern.kind === 'Var') {
    if (!env.has(pattern.name)) env.set(pattern.name, t);
  } else if (pattern.kind === 'ArrayTerm') {
    pattern.items.forEach((item, i) => bindPattern(item, itemType(t, i), env));
  } else if (pattern.kind === 'ObjectTerm') {
    for (const [key, value] of pattern.entries) {
      const k = ground(key);
      bindPattern(value, k === null ? elementType(t) : selectType(t, k.value), env);
    }
  } else if (pattern.kind === 'SetTerm') {
    for (const item of pattern.items) bindPattern(item, elementType(t), env);
  }
}

function checkTerm(term, env, ctx) {
  if (term === null || term === undefined || typeof term !== 'object') return;
  if (term.kind === 'ArrayCompr' || term.kind === 'SetCompr' || term.kind === 'ObjectCompr') {
    const inner = new Map(env);
    checkBody(term.body, inner, ctx);
    checkTerm(term.term, inner, ctx);
    checkTerm(term.key, inner, ctx);
    checkTerm(term.value, inner, ctx);
    return;
  }
  for (const field of ['items', 'args', 'path']) {
    if (Array.isArray(term[field])) for (const child of term[field]) checkTerm(child, env, ctx);
  }
  if (Array.isArray(term.entries)) {
    for (const [key, value] of term.entries) {
      checkTerm(key, env, ctx);
      checkTerm(value, env, ctx);
    }
  }
  if (term.head !== undefined && term.head.kind !== 'Var') checkTerm(term.head, env, ctx);
  if (Array.isArray(term.parts)) {
    for (const part of term.parts) if (typeof part !== 'string') checkTerm(part, env, ctx);
  }
}

function checkSomeIn(literal, env, ctx) {
  checkTerm(literal.domain, env, ctx);
  const domain = termType(literal.domain, env, ctx);
  const keys = keyType(domain);
  const groundKey = literal.key === null ? null : ground(literal.key);
  const values = groundKey === null ? elementType(domain) : selectType(domain, groundKey.value);
  // A `with` may replace the documents or functions the domain reads, so the type
  // above is not the type the literal runs over.
  if ((literal.with ?? []).length === 0) {
    const keyMismatch = literal.key !== null && !overlaps(patternType(literal.key, env, ctx), keys);
    const valueMismatch = !overlaps(patternType(literal.value, env, ctx), values);
    if (keyMismatch || valueMismatch) throw regoError(CODES.type, 'match error');
  }
  bindPattern(literal.key, keys, env);
  bindPattern(literal.value, values, env);
}

function checkLiteral(literal, env, ctx) {
  for (const modifier of literal.with ?? []) checkTerm(modifier.value, env, ctx);
  if (literal.kind === 'SomeIn') {
    checkSomeIn(literal, env, ctx);
  } else if (literal.kind === 'Some') {
    for (const v of literal.vars) bindPattern(v, ANY, env);
  } else if (literal.kind === 'Every') {
    checkTerm(literal.domain, env, ctx);
    const domain = termType(literal.domain, env, ctx);
    const inner = new Map(env);
    bindPattern(literal.key, keyType(domain), inner);
    bindPattern(literal.value, elementType(domain), inner);
    checkBody(literal.body, inner, ctx);
  } else if (literal.kind === 'And' || literal.kind === 'Or') {
    checkBody(literal.left, new Map(env), ctx);
    checkBody(literal.right, new Map(env), ctx);
  } else if (Array.isArray(literal.body)) {
    checkBody(literal.body, new Map(env), ctx);
  } else if (literal.kind === 'Expr') {
    checkExpr(literal.term, env, ctx);
  }
}

function checkExpr(term, env, ctx) {
  checkTerm(term, env, ctx);
  if (term.kind !== 'Call' || term.args.length !== 2) return;
  const name = term.target?.kind === 'builtin' ? term.target.name : null;
  if (name !== 'assign' && name !== 'eq') return;
  const [left, right] = term.args;
  const leftType = termType(left, env, ctx);
  const rightType = termType(right, env, ctx);
  bindPattern(left, rightType, env);
  if (name === 'eq') bindPattern(right, leftType, env);
}

function checkBody(body, env, ctx) {
  for (const literal of body ?? []) checkLiteral(literal, env, ctx);
}

function rulePath(module, rule) {
  const segments = module.package.path.map((segment) => ground(segment)?.value ?? null);
  segments.push(rule.ref.head.name);
  for (const segment of rule.ref.path) segments.push(ground(segment)?.value ?? null);
  return segments.some((segment) => segment === null) ? null : segments.map(keyOf).join('\0');
}

function ruleType(rule, ctx) {
  const env = new Map();
  const value = rule.value === null || rule.value === undefined
    ? scalar('boolean')
    : termType(rule.value, env, ctx);
  if (rule.kind === 'complete' || rule.kind === 'function') return value;
  if (rule.kind === 'set') return { kind: 'set', of: termType(rule.key, env, ctx) };
  if (rule.kind === 'object') {
    return { kind: 'object', static: null, dynamic: { key: termType(rule.key, env, ctx), value } };
  }
  return ANY;
}

// Every rule's and function's value type, by path; two passes so a rule whose value
// reads another rule is typed by that rule's first-pass type.
function collectRules(program) {
  const ctx = { rules: new Map(), functions: new Map() };
  for (let pass = 0; pass < 2; pass += 1) {
    const rules = new Map();
    const functions = new Map();
    for (const module of program.modules) {
      for (const rule of module.rules) {
        for (let link = rule; link !== null && link !== undefined; link = link.else) {
          const path = rulePath(module, link);
          if (path === null) continue;
          const map = link.kind === 'function' ? functions : rules;
          const type = ruleType(link, ctx);
          map.set(path, map.has(path) ? unionOf([map.get(path), type]) : type);
        }
      }
    }
    ctx.rules = rules;
    ctx.functions = functions;
  }
  return ctx;
}

function checkRule(rule, ctx) {
  for (let link = rule; link !== null && link !== undefined; link = link.else) {
    const env = new Map();
    for (const arg of link.args ?? []) bindPattern(arg, ANY, env);
    checkBody(link.body, env, ctx);
    checkTerm(link.key, env, ctx);
    checkTerm(link.value, env, ctx);
    if (Array.isArray(link.ref?.path)) {
      for (const segment of link.ref.path) checkTerm(segment, env, ctx);
    }
  }
}

/** Throws OPA's `match error` for a `some … in` pattern no member of its domain can match. */
export function checkSomeInMatches(program) {
  const ctx = collectRules(program);
  for (const module of program.modules) {
    for (const rule of module.rules) checkRule(rule, ctx);
  }
  checkBody(program.query, new Map(), ctx);
}
