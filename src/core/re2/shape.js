// L073. Size and depth are checked on Go's factored tree, before expanding repetitions.
// Prefix rules from regexp/syntax/parse.go, Copyright 2011 The Go Authors. BSD-3-Clause.

export const leaf = fields => ({ height: 1, copies: 1, size: 1, ...fields });

export function checked(s, node) {
  if (node.size > Math.floor(2 ** 27 / 40) || s.runes > 2 ** 25) s.fail('ErrLarge');
  if (node.height > 1000) s.fail('ErrNestingDepth');
  return node;
}

// Go joins runs of same-mode literals and merges adjacent one-rune alternatives into one
// class. Their depth and instruction counts matter at the size limits, even before compilation.
function mergeChoices(nodes) {
  const result = [];
  for (let i = 0; i < nodes.length;) {
    const start = i;
    while (i < nodes.length && nodes[i].test) i++;
    if (i - start > 1) {
      const tests = nodes.slice(start, i).map(node => node.test);
      result.push(leaf({ op: 'rune', test: c => tests.some(check => check(c)) }));
    } else if (i > start) result.push(nodes[start]);
    else {
      const node = nodes[i++];
      if (node.op !== 'empty' || result.at(-1)?.op !== 'empty') result.push(node);
    }
  }
  return result;
}

export function combine(s, op, nodes, depth = 0) {
  if (!nodes.length) return leaf({ op: 'empty' });
  if (nodes.length === 1) return nodes[0];
  const flat = [];
  for (const node of nodes) {
    if (node.op !== op) flat.push(node);
    else for (const part of node.children) flat.push(part);
  }
  const children = op === 'seq' ? flat : factor(s, mergeChoices(flat), depth);
  if (children.length === 1) return children[0];
  let size = op === 'seq' ? 0 : children.length - 1;
  let height = 1;
  let copies = 1;
  for (const node of children) {
    size += node.size;
    height = Math.max(height, node.height + 1);
    copies = Math.max(copies, node.copies);
  }
  if (op === 'seq' && children.every(n => n.op === 'literal' && n.fold === children[0].fold)) height = 1;
  return checked(s, { op, children, size, height, copies });
}

// Go compares bracketed classes by their ranges, so [ab] and [ba] are one, yet . and [^\n] are two. Sharing them shows
// only in the depth of the tree, which takes a source of about a thousand characters to reach its limit: the classes of
// a shorter one are compared by spelling alone.
function sameSet(a, b) {
  for (let i = 0; i <= 0x10ffff; i++) {
    const ch = String.fromCodePoint(i);
    if (a(ch) !== b(ch)) return false;
  }
  return true;
}

// Only literals, character classes and exact counts of a single character can be shared.
// Factoring a variable-length expression could change which capture wins a priority tie.
function sameAtom(s, a, b) {
  if (!a || !b || a.op !== b.op) return false;
  if (a.op === 'repeat') {
    return a.min === a.max && b.min === b.max && a.min === b.min && a.lazy === b.lazy && a.sub.test && sameAtom(s, a.sub, b.sub);
  }
  if (a.key === undefined || b.key === undefined) return false;
  return (a.key === b.key && a.fold === b.fold) || (a.ranges && b.ranges && s.source.length >= 900 && sameSet(a.test, b.test));
}

const partsOf = node => node.op === 'seq' ? node.children : [node];

function sharedLength(s, first, other, limit) {
  if (!sameAtom(s, first[0], other[0])) return 0;
  if (first[0].op !== 'literal') return 1;
  let n = 1;
  while (n < limit && first[n].op === 'literal' && first[n].fold === first[0].fold && sameAtom(s, first[n], other[n])) n++;
  return n;
}

function factor(s, nodes, depth) {
  if (nodes.length < 2) return nodes;
  if (depth >= 1000) s.fail('ErrNestingDepth');
  const result = [];
  for (let i = 0; i < nodes.length;) {
    const first = partsOf(nodes[i]);
    let length = first.length;
    let end = i + 1;
    for (; end < nodes.length; end++) {
      const n = sharedLength(s, first, partsOf(nodes[end]), length);
      if (!n) break;
      length = n;
    }
    if (end === i + 1) {
      result.push(nodes[i++]);
      continue;
    }
    const prefix = combine(s, 'seq', first.slice(0, length));
    const tails = nodes.slice(i, end).map(node => combine(s, 'seq', partsOf(node).slice(length)));
    const suffix = combine(s, 'alt', tails, depth + 1);
    result.push(checked(s, {
      op: 'seq', children: [prefix, suffix], height: 1 + Math.max(prefix.height, suffix.height),
      size: prefix.size + suffix.size, copies: Math.max(prefix.copies, suffix.copies),
    }));
    i = end;
  }
  return result;
}
