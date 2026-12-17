// L095-annotations: rewrite rego.metadata.rule()/chain() calls inside rules into the
// literal metadata value computed for that rule, including the output-argument form.

import { termFromRego } from './terms.js';

const NAMES = new Set(['rego.metadata.rule', 'rego.metadata.chain']);
const SKIP = new Set(['annotations', 'metadataValue']);

function pathName(ref) {
  if (ref?.kind !== 'Ref' || ref.head?.kind !== 'Var' || ref.head.name !== 'rego') return null;
  const parts = ref.path.map((seg) => (seg.kind === 'Scalar' && typeof seg.value === 'string' ? seg.value : null));
  if (parts.length !== 2 || parts[0] !== 'metadata') return null;
  if (parts[1] === 'rule') return 'rego.metadata.rule';
  if (parts[1] === 'chain') return 'rego.metadata.chain';
  return null;
}

function metaName(call) {
  if (call?.kind !== 'Call') return null;
  if (call.target?.kind === 'builtin' && NAMES.has(call.target.name)) return call.target.name;
  return pathName(call.fn);
}

function rewriteAny(node, attach, seen) {
  if (node === null || typeof node !== 'object') return node;
  if (seen.has(node)) return node;
  seen.add(node);
  if (Array.isArray(node)) {
    for (let i = 0; i < node.length; i += 1) node[i] = rewriteAny(node[i], attach, seen);
    return node;
  }
  const direct = metaName(node);
  if (direct !== null && node.args?.length === 0) return termFromRego(attach(direct));
  if (node.kind === 'Expr' && metaName(node.term) !== null && node.term.args?.length === 1) {
    const call = node.term;
    const value = termFromRego(attach(metaName(call)));
    node.term = {
      kind: 'Call',
      text: call.text,
      fn: call.fn,
      infix: null,
      target: { kind: 'builtin', name: 'eq' },
      args: [call.args[0], value],
    };
  }
  for (const [key, child] of Object.entries(node)) {
    if (SKIP.has(key)) continue;
    const next = rewriteAny(child, attach, seen);
    if (next !== child) node[key] = next;
  }
  return node;
}

/** rewriteRuleMetadata(rule, attach): replace metadata calls throughout the rule and else chain. */
export function rewriteRuleMetadata(rule, attach) {
  const seen = new WeakSet();
  rewriteAny(rule, attach, seen);
}
