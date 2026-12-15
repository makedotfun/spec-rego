// L096-metadata: rego.metadata.rule, rego.metadata.chain. Its row is in DESIGN.md "Leaves".
//
// Both answer for the active rule: the rule whose body, head or else chain the call sits in, a function's own
// rule when the call is inside a function, and no rule in a query. rego.metadata.rule() is that rule's closest
// rule-scope METADATA block as an annotation object, or {} when it has none (or in a query);
// rego.metadata.chain() is the annotation chain from the rule outward through document, package and
// subpackages scopes, each entry {path, annotations} with annotations absent on the bare rule entry, or []
// in a query. The blocks themselves are read in metadata/annotations.js, their YAML in metadata/yaml.js.
//
// A builtin's bctx carries no active rule, so this module intercepts Call evaluation: a metadata call records
// its lexically enclosing rule on the context for exactly the pulls of its own evaluation, and the builtin
// functions below read it back. Every other call is handed on untouched.

import { intercept } from '../core/eval.js';
import { defineBuiltin } from '../core/registry.js';
import { chainMetadata, metadataIndex, ruleMetadata } from './metadata/annotations.js';

const NAMES = new Set(['rego.metadata.rule', 'rego.metadata.chain']);
const ACTIVE = Symbol('rego.metadata active rule');

function* withActiveRule(call, env, next) {
  const index = metadataIndex(env.ctx.program);
  const info = index.calls.get(call) ?? null;
  const iterator = next()[Symbol.iterator]();
  let finished = false;
  try {
    for (;;) {
      const previous = env.ctx[ACTIVE];
      env.ctx[ACTIVE] = { index, info };
      let step;
      try {
        step = iterator.next();
      } finally {
        env.ctx[ACTIVE] = previous;
      }
      if (step.done) {
        finished = true;
        return;
      }
      yield step.value;
    }
  } finally {
    if (!finished) iterator.return?.();
  }
}

intercept('node', 'Call', (call, env, next) => (
  NAMES.has(call.target?.name) ? withActiveRule(call, env, next) : next()
));

function answer(bctx, read) {
  const active = bctx.ctx[ACTIVE];
  if (active !== undefined) return read(active.index, active.info);
  return read(metadataIndex(bctx.ctx.program), null);
}

defineBuiltin('rego.metadata.rule', { fn: (_args, bctx) => answer(bctx, ruleMetadata) });
defineBuiltin('rego.metadata.chain', { fn: (_args, bctx) => answer(bctx, chainMetadata) });
