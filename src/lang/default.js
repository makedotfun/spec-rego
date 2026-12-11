// L008-default: `default` rules and functions: the value when every definition is undefined. Its row is in DESIGN.md
// "Leaves". A default rule has no body (the parser forbids one) and its value holds no ref, call or var, so its
// value is a ground term: evaluating it reads no rule and calls no builtin, and it answers exactly one value —
// or none, when the term itself is undefined (a set holding a composite). A bare default (`default p`) has no value
// term and answers true. A function default has arguments, so this entry cannot value it: a call supplies the
// arguments, and the function leaf's call path (L011-functions) is the one that may ask for it.

import { evalBody, evaluate } from '../core/eval.js';
import { Env } from '../core/env.js';
import { defineRule } from '../core/registry.js';

/** The value of `ruleSet.default`, or undefined when the rule set has no usable default. */
function defaultValue(rs, ctx) {
  const dflt = rs.default;
  if (dflt === null || dflt === undefined) return undefined;
  if (dflt.args !== null) return undefined;
  for (const env of evalBody(dflt.body, Env.of(ctx))) {
    if (dflt.value === null) return true;
    for (const [v] of evaluate(dflt.value, env)) return v;
  }
  return undefined;
}

defineRule('default', { value: defaultValue });
