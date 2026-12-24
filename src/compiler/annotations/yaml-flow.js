// L095-annotations: YAML's flow collections, `[a, b]` and `{k: v}`, over any number of lines, with the single-pair
// mappings a flow sequence may hold (`[k: v]`).

import { alias, emptyNode, readProperties, withProperties } from './yaml-props.js';
import { isBlankz, isFlowIndicator, skipComment } from './yaml-reader.js';
import { canStartPlain, plainScalar, quotedScalar } from './yaml-scalars.js';

/** Moves over blanks, line breaks and comments inside a flow collection. */
function skipFlowSpace(r) {
  for (;;) {
    const c = r.ch();
    if (c === ' ' || c === '\t' || c === '\n') r.pos += 1;
    else if (c === '#') skipComment(r);
    else return;
  }
}

/** Whether the position ends a flow entry's node: a flow indicator or a value indicator. */
const endsNode = (r) => isFlowIndicator(r.ch()) || r.ch() === ':';

/** One node inside a flow collection. */
function flowNode(r) {
  const props = readProperties(r, true);
  skipFlowSpace(r);
  const c = r.ch();
  let node;
  if (c === '[' || c === '{') node = flowCollection(r);
  else if (c === '"' || c === '\'') node = quotedScalar(r);
  else if (c === '*') return alias(r);
  else if (canStartPlain(r, true)) node = plainScalar(r, -1, true);
  else if (endsNode(r) && c !== '[' && c !== '{') node = emptyNode(r);
  else r.fail(c === '' ? 'did not find expected node content' : 'found character that cannot start any token');
  return withProperties(r, node, props);
}

/** Whether the position holds this entry's value indicator: `:` and a blank or an indicator, or `:` right after a
 *  quoted or collection key (JSON-like). */
function atValue(r, key) {
  if (r.ch() !== ':') return false;
  const jsonLike = key.kind !== 'scalar' || key.style === 'single' || key.style === 'double';
  return jsonLike || isBlankz(r.ch(1)) || isFlowIndicator(r.ch(1));
}

/** One entry of a flow collection: a node, or a `key: value` pair ({key, value}). */
function flowEntry(r) {
  if (r.ch() === ',' || r.ch() === ':') r.fail('did not find expected node content');
  const explicit = r.ch() === '?';
  if (explicit) {
    r.pos += 1;
    skipFlowSpace(r);
  }
  const start = r.pos;
  const key = flowNode(r);
  skipFlowSpace(r);
  if (!atValue(r, key)) return explicit ? { key, value: emptyNode(r) } : { node: key };
  if (!explicit && r.text.slice(start, r.pos).includes('\n')) r.fail('did not find expected \',\' or \'}\'');
  r.pos += 1;
  skipFlowSpace(r);
  const value = ',]}'.includes(r.ch()) && !r.eof() ? emptyNode(r) : flowNode(r);
  return { key, value };
}

/** Adds an entry to a flow sequence (a pair becomes a single-pair mapping) or a flow mapping. */
function addEntry(r, node, entry) {
  if (node.kind === 'seq') {
    node.items.push(entry.node ?? { kind: 'map', pairs: [entry], tag: null, line: entry.key.line });
  } else {
    node.pairs.push(entry.node === undefined ? entry : { key: entry.node, value: emptyNode(r) });
  }
}

/** A flow sequence or mapping, from its `[` or `{` to its closing bracket. */
export function flowCollection(r) {
  const line = r.line();
  const open = r.ch();
  const close = open === '[' ? ']' : '}';
  const node = open === '[' ? { kind: 'seq', items: [], tag: null, line } : { kind: 'map', pairs: [], tag: null, line };
  r.pos += 1;
  for (;;) {
    skipFlowSpace(r);
    if (r.ch() === close) break;
    if (r.eof()) r.fail(`line ${line}: did not find expected ',' or '${close}'`);
    addEntry(r, node, flowEntry(r));
    skipFlowSpace(r);
    if (r.ch() === close) break;
    if (r.ch() !== ',') r.fail(`line ${line}: did not find expected ',' or '${close}'`);
    r.pos += 1;
  }
  r.pos += 1;
  return node;
}
