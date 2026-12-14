// L022-some: `some x, y`: declared locals and their scope.
//
// Parse: delegate to the core's `some` / `some-in` fallback: parseLiteralImpl catches our
// notImplemented, resets, and calls parseKeywordLiteral, which already parses both forms.
// Evaluation of a `some` literal is a no-op (evalLiteralNode already returns [env] for Some);
// the leaf's work is the comparison retry below and the `some _` fix in assign/scopes.js.
//
// OPA hoists an expression term so a comparison can bind through its other side: `some foo;
// foo == input.foos[foo]` finds foo by reading the ref first. This head evaluates a comparison
// strictly left to right, so an unbound left side yields nothing before the right side can bind
// it. When the comparison yields nothing, retry it with its two input args swapped: the ref side
// then binds the variable, and the comparison reads it. Swapping an ordered comparison flips it
// (`a < b` is `b > a`). The first attempt's results stand untouched, so landed behaviour and
// laziness are preserved; a comparison that yields anything is never retried.

import { notImplemented } from '../core/errors.js';
import { intercept } from '../core/eval.js';
import { builtinOf, defineNode, defineSyntax } from '../core/registry.js';
import { emitResult, evalArgs } from '../eval/eval/builtins.js';

const LEAF = 'L022-some';
const COMPARE = new Set(['equal', 'neq', 'lt', 'lte', 'gt', 'gte']);
const FLIPPED = { equal: 'equal', neq: 'neq', lt: 'gt', lte: 'gte', gt: 'lt', gte: 'lte' };

function parseSome(_p, _token) {
  throw notImplemented(LEAF);
}

defineSyntax('literal', 'some', parseSome);
defineNode('Some', function* (node, env) {
  yield env;
});

intercept('node', 'Call', function* (node, env, next) {
  const name = node.target?.kind === 'builtin' ? node.target.name : null;
  if (name === null || !COMPARE.has(name) || node.args.length < 2 || node.args.length > 3) {
    yield* next();
    return;
  }
  const it = next()[Symbol.iterator]();
  const first = it.next();
  if (!first.done) {
    yield first.value;
    yield* it;
    return;
  }
  const impl = builtinOf(FLIPPED[name]);
  if (impl?.fn === undefined) return;
  const [a, b] = node.args;
  const outputTerm = node.args.length === 3 ? node.args[2] : null;
  for (const [vals, e] of evalArgs([b, a], env)) {
    yield* emitResult(impl.fn(vals, { name: FLIPPED[name], ctx: e.ctx }), outputTerm, e);
  }
});
