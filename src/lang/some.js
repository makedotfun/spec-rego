// L022-some: `some x, y`: declared locals and their scope (DESIGN.md "Leaves"). The declaration itself binds
// nothing: it names the variables a body may bind, and the locals stage (L012-assign) holds its scope errors.
// What this leaf adds beyond the declaration is the reading of `some`'s terms: the key and value of a
// `some … in …` are terms, not only variables, read tighter than `in`, and handed to L024-some-in's entry when
// `in` follows; a plain `some` takes variables only.
//
// A variable a `some` declares is bound by the body around it, and a comparison may be where it binds: in
// `some foo; foo == input.foos[foo]` the ref binds `foo` and the comparison reads it. The core's simple
// builtins read their arguments left to right, so the unbound variable answers nothing and the comparison
// never runs. The comparisons here first evaluate the refs and calls standing in either side — what OPA's
// compiler takes out of an expression and reorders for safety — and only then read the two sides, so a
// variable one side binds is bound when the other side reads it. Ground comparisons read as before.

import { evaluate, intercept, match } from '../core/eval.js';
import { defineNode, defineSyntax, syntaxOf } from '../core/registry.js';
import { compare, holds } from '../core/value.js';

// The `some` literal: one term, then `in` (L024's), a second term and `in` (L024's), or a variable list.
function parseSome(p, token) {
  const first = p.parseTerm(11);
  if (p.at('in')) return syntaxOf('literal', 'some in')(p, token, [first]);
  if (!p.at(',')) return someNode(p, token, [first]);
  p.next();
  const second = p.parseTerm(11);
  if (p.at('in')) return syntaxOf('literal', 'some in')(p, token, [first, second]);
  const vars = [first, second];
  while (p.accept(',')) vars.push(p.parseTerm(11));
  return someNode(p, token, vars);
}

function someNode(p, token, vars) {
  for (const v of vars) if (v.kind !== 'Var') p.fail('expected variable');
  return { kind: 'Some', text: p.text(token), vars, negated: false, with: [] };
}

defineSyntax('literal', 'some', parseSome);

defineNode('Some', function* evalSome(node, env) {
  yield env;
});

// ---- comparisons whose sides bind each other's variables ----

const COMPARE_NAMES = ['equal', 'neq', 'gt', 'gte', 'lt', 'lte'];

const isCompare = (term) => term?.kind === 'Call' && term.target?.kind === 'builtin'
  && COMPARE_NAMES.includes(term.target.name);

// Whether comparison `name` holds of compare()'s ordering `c`.
function compareHolds(name, c) {
  if (name === 'equal') return c === 0;
  if (name === 'neq') return c !== 0;
  if (name.startsWith('g')) return name === 'gt' ? c > 0 : c >= 0;
  return name === 'lt' ? c < 0 : c <= 0;
}

// The terms directly under `term` that may hold further terms.
function childTerms(term) {
  switch (term.kind) {
    case 'Ref': return [term.head, ...term.path];
    case 'Call': return term.args;
    case 'ArrayTerm':
    case 'SetTerm': return term.items;
    case 'ObjectTerm': return term.entries.flat();
    case 'Template': return term.parts.filter((part) => typeof part !== 'string');
    case 'ArrayCompr':
    case 'SetCompr': return [term.term];
    case 'ObjectCompr': return [term.key, term.value];
    default: return [];
  }
}

// The refs, calls and comprehensions standing in `term`, outermost first: what evaluation of the term
// reads before the term itself can answer, and what may bind the term's variables.
function dynamicParts(term, out = []) {
  if (term.kind === 'Ref' || term.kind === 'Call' || term.kind.endsWith('Compr')) {
    out.push(term);
    return out;
  }
  for (const child of childTerms(term)) dynamicParts(child, out);
  return out;
}

// The envs of evaluating each of `parts` once, in an order each part can answer in: a part that answers
// nothing yet waits for a part behind it that binds its variables. A part no order answers ends the branch.
function* evalParts(parts, env) {
  if (parts.length === 0) {
    yield env;
    return;
  }
  for (let i = 0; i < parts.length; i += 1) {
    const pairs = [...evaluate(parts[i], env)];
    if (pairs.length === 0) continue;
    const rest = parts.filter((_, j) => j !== i);
    for (const [, e] of pairs) yield* evalParts(rest, e);
    return;
  }
}

// The [boolean, env] pairs of a comparison call, its output argument matched when it has one.
function* comparePairs(call, env) {
  if (call.args.length !== 2 && call.args.length !== 3) return;
  const [a, b] = call.args;
  const output = call.args.length === 3 ? call.args[2] : null;
  const parts = [...dynamicParts(a), ...dynamicParts(b)];
  for (const e0 of evalParts(parts, env)) {
    for (const [x, e1] of evaluate(a, e0)) {
      for (const [y, e2] of evaluate(b, e1)) {
        const result = compareHolds(call.target.name, compare(x, y));
        if (output === null) yield [result, e2];
        else for (const e3 of match(output, result, e2)) yield [true, e3];
      }
    }
  }
}

intercept('node', 'Call', (call, env, next) => (isCompare(call) ? comparePairs(call, env) : next()));

intercept('literal', 'Expr', function* compareLiteral(literal, env, next) {
  if (!isCompare(literal.term)) {
    yield* next();
    return;
  }
  for (const [value, e] of comparePairs(literal.term, env)) if (holds(value)) yield e;
});
