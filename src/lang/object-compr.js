// L028-object-compr: Object comprehensions `{k: v | body}` and their key conflict (DESIGN.md "Leaves").

import { patternVars } from '../compiler/modules/safety.js';
import { CODES, regoError } from '../core/errors.js';
import { evalBody, evaluate } from '../core/eval.js';
import { defineNode, defineSyntax } from '../core/registry.js';
import { equal, keyOf, objectOf } from '../core/value.js';
import './object-compr/safety.js';

const CONFLICT_MSG = 'object keys must be unique';

function parseObjectCompr(p, pair, open) {
  const [key, value] = pair;
  const body = p.parseBody('}');
  if (body.length === 0) p.fail('unexpected } token');
  return { kind: 'ObjectCompr', text: p.text(open), key, value, body };
}

function renamePattern(term, map) {
  if (!term || typeof term !== 'object') return term;
  if (term.kind === 'Var') return map.has(term.name) ? { ...term, name: map.get(term.name) } : term;
  if (term.kind === 'ArrayTerm') return { ...term, items: term.items.map((x) => renamePattern(x, map)) };
  if (term.kind === 'ObjectTerm') return { ...term, entries: term.entries.map(([k, v]) => [k, renamePattern(v, map)]) };
  return term;
}

function renameTerm(term, map) {
  if (!term || typeof term !== 'object' || map.size === 0) return term;
  switch (term.kind) {
    case 'Var':
      return map.has(term.name) ? { ...term, name: map.get(term.name) } : term;
    case 'Ref':
      return { ...term, head: renameTerm(term.head, map), path: term.path.map((s) => renameTerm(s, map)) };
    case 'Call':
      return { ...term, args: term.args.map((a) => renameTerm(a, map)) };
    case 'ArrayTerm':
    case 'SetTerm':
      return { ...term, items: term.items.map((x) => renameTerm(x, map)) };
    case 'ObjectTerm':
      return { ...term, entries: term.entries.map(([k, v]) => [renameTerm(k, map), renameTerm(v, map)]) };
    case 'Template':
      return { ...term, parts: term.parts.map((p) => (typeof p === 'string' ? p : renameTerm(p, map))) };
    case 'ArrayCompr':
    case 'SetCompr': {
      const inner = shadowScope(term.body, map, [term.term]);
      return { ...term, term: inner.heads[0], body: inner.body };
    }
    case 'ObjectCompr': {
      const inner = shadowScope(term.body, map, [term.key, term.value]);
      return { ...term, key: inner.heads[0], value: inner.heads[1], body: inner.body };
    }
    default:
      return term;
  }
}

let seq = 0;

function shadowScope(body, outerMap, heads = [], outerBound = new Set()) {
  const map = new Map(outerMap);
  const decl = (v) => {
    if (outerBound.has(v) || map.has(v)) {
      seq += 1;
      map.set(v, `__oc_${seq}_${v}`);
    }
  };
  const outBody = [];
  for (const lit of body) {
    if (lit.kind === 'Expr' && lit.term.kind === 'Call' && lit.term.target?.name === 'assign') {
      const rhs = renameTerm(lit.term.args[1], map);
      const vars = [];
      patternVars(lit.term.args[0], vars);
      for (const v of vars) decl(v);
      const lhs = renamePattern(lit.term.args[0], map);
      outBody.push({ ...lit, term: { ...lit.term, args: [lhs, rhs] } });
    } else if (lit.kind === 'Some') {
      for (const v of lit.vars) decl(v.name);
      outBody.push({ ...lit, vars: lit.vars.map((v) => renamePattern(v, map)) });
    } else if (lit.kind === 'SomeIn') {
      const dom = renameTerm(lit.domain, map);
      const vars = [];
      if (lit.key) patternVars(lit.key, vars);
      patternVars(lit.value, vars);
      for (const v of vars) decl(v);
      outBody.push({
        ...lit,
        domain: dom,
        key: lit.key ? renamePattern(lit.key, map) : null,
        value: renamePattern(lit.value, map),
      });
    } else {
      outBody.push(lit.kind === 'Expr' ? { ...lit, term: renameTerm(lit.term, map) } : lit);
    }
  }
  return { body: outBody, heads: heads.map((h) => renameTerm(h, map)) };
}

function* evalObjectCompr(node, env) {
  const outer = new Set(env.names());
  let scoped = node;
  if (outer.size > 0) {
    const res = shadowScope(node.body, new Map(), [node.key, node.value], outer);
    scoped = { ...node, key: res.heads[0], value: res.heads[1], body: res.body };
  }
  const pairs = [];
  const seen = new Map();
  for (const bodyEnv of evalBody(scoped.body, env)) {
    for (const [k, kEnv] of evaluate(scoped.key, bodyEnv)) {
      for (const [v] of evaluate(scoped.value, kEnv)) {
        const id = keyOf(k);
        if (seen.has(id) && !equal(seen.get(id), v)) {
          throw regoError(CODES.evalConflict, CONFLICT_MSG);
        }
        seen.set(id, v);
        pairs.push([k, v]);
      }
    }
  }
  yield [objectOf(pairs), env];
}

defineSyntax('comprehension', 'object', parseObjectCompr);
defineNode('ObjectCompr', evalObjectCompr);
