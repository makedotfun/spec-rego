// L073. Emit a Thompson program backwards, giving each node its continuation. Branch order
// encodes both leftmost-first alternation and greediness. Like Go's regexp/syntax/compile.go
// (Copyright 2011 The Go Authors, BSD-3-Clause), a nullable x* needs separate entry and loop
// splits so the first empty iteration of (x+)? can set captures.

function split(code, first, second, reverse = false) {
  const next = reverse ? second : first;
  return code.push({ op: 'split', next, other: reverse ? first : second }) - 1;
}

function nullable(node) {
  switch (node.op) {
    case 'seq': return node.children.every(nullable);
    case 'alt': return node.children.some(nullable);
    case 'cap': return nullable(node.sub);
    case 'repeat': return node.min === 0 || nullable(node.sub);
    default: return node.op === 'empty' || node.op === 'assert';
  }
}

function repetition(code, node, end) {
  const { sub, min, max, lazy } = node;
  let next = end;
  let count = min;
  if (max === Infinity) {
    const loop = split(code, -1, end, lazy);
    const entry = emit(code, sub, loop);
    code[loop][lazy ? 'other' : 'next'] = entry;
    // For a consuming body, reuse the loop at entry. Re-entering it in the same
    // position through a surrounding nullable loop must not restart the body.
    if (!min) return nullable(sub) ? split(code, entry, end, lazy) : loop;
    next = entry;
    count--;
  } else {
    // x{2,5} becomes xx(x(x(x)?)?)?. Skipping a copy skips the rest of the suffix.
    for (let i = max; i > min; i--) next = split(code, emit(code, sub, next), end, lazy);
  }
  while (count-- > 0) next = emit(code, sub, next);
  return next;
}

function emit(code, node, end) {
  let next = end;
  switch (node.op) {
    case 'empty': return end;
    case 'cap': {
      const leave = code.push({ op: 'save', slot: 2 * node.index + 1, next }) - 1;
      next = emit(code, node.sub, leave);
      return code.push({ op: 'save', slot: 2 * node.index, next }) - 1;
    }
    case 'repeat': return repetition(code, node, end);
    case 'seq':
      for (let i = node.children.length - 1; i >= 0; i--) next = emit(code, node.children[i], next);
      return next;
    case 'alt':
      for (let i = node.children.length - 1; i >= 0; i--) {
        const branch = emit(code, node.children[i], end);
        next = i === node.children.length - 1 ? branch : split(code, branch, next);
      }
      return next;
    case 'assert': return code.push({ op: 'assert', kind: node.kind, next }) - 1;
    default: return code.push({ op: 'consume', test: node.test, next }) - 1;
  }
}

export function compile(root) {
  const code = [{ op: 'accept' }];
  const start = emit(code, root, 0);
  return { code, start };
}
