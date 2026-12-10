// L005-eval: The evaluation core: scalars, variables, refs into input, base data and rules, calls with their output
// argument, builtin errors strict and not, plain expressions. Its row is in DESIGN.md "Leaves".

import { defineMatch, defineNode } from '../core/registry.js';
import { equal, holds } from '../core/value.js';
import { evaluate } from '../core/eval.js';
import { evalRef } from './eval/refs.js';
import { evalCall } from './eval/calls.js';

export { evalArgs } from './eval/calls.js';
export { dataAt } from './eval/refs.js';

defineNode('Scalar', function* (term, env) { yield [term.value, env]; });
defineNode('Var', function* (term, env) {
  const value = env.lookup(term.name);
  if (value !== undefined) yield [value, env];
});
defineNode('Ref', evalRef);
defineNode('Call', evalCall);
defineNode('Expr', function* (literal, env) {
  for (const [value, e] of evaluate(literal.term, env)) {
    if (holds(value) || literal.captureFalse) {
      yield literal.captureName ? e.bind(literal.captureName, value) : e;
    }
  }
});
defineMatch('Var', function* (term, value, env) {
  const old = env.lookup(term.name);
  if (old === undefined) yield env.bind(term.name, value);
  else if (equal(old, value)) yield env;
});
