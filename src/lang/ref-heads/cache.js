// The context cache, taught to answer a ref rule set's whole value
// (L018-ref-heads): other leaves read a rule set through `ctx.cache` alone,
// so a miss on a set holding a ref rule evaluates that document once and
// stores it, exactly as the ref evaluator's own whole-value read does.

import { treeNodeAt } from '../../compiler/modules.js';
import { plainOf } from './doc.js';
import { docAtNode } from './evaluate.js';

// Contexts already wrapped: another leaf wraps the same cache for its own
// rule kind, and wrapping again whenever its wrapper is outermost would
// grow the chain without bound. Once wrapped, this layer stays in the chain.
const wrappedContexts = new WeakSet();

const holdsRefRule = (rs) => rs !== null && typeof rs === 'object'
  && rs.rules?.some((rule) => rule.kind === 'ref');

/** Makes the cache of `ctx` answer a ref rule set's whole value, for readers that ask the cache. */
export function ensureRefCache(ctx) {
  if (wrappedContexts.has(ctx)) return;
  wrappedContexts.add(ctx);
  const inner = ctx.cache;
  const cache = {
    has(rs) {
      if (!inner.has(rs) && holdsRefRule(rs)) {
        const node = treeNodeAt(ctx.program.tree, rs.path);
        inner.set(rs, plainOf(docAtNode(node, undefined, null, ctx, false)));
      }
      return inner.has(rs);
    },
    get: (rs) => inner.get(rs),
    set(rs, value) {
      inner.set(rs, value);
      return cache;
    },
    delete: (rs) => inner.delete(rs),
    clear: () => inner.clear(),
    get size() {
      return inner.size;
    },
  };
  ctx.cache = cache;
}
