// The parser's refs (L003-parser): a ref's suffixes after its head term. A
// `.` takes a name (an identifier or a keyword: `data.foo.if.bar`), a `[` a
// term, and a `(` makes the ref the function of a call. Each must be glued to
// what came before it: a `.`, `[` or `(` after a space or a newline ends the
// ref, and the `[` or `(` there starts a new literal instead. With no suffix
// the head itself is returned, so a bare name stays a Var and a bare scalar a
// Scalar.

import { callOf, refOf, scalar } from './terms.js';

/** Whether `token` starts at once after the last consumed token. */
function glued(p, token) {
  const prev = p.last();
  return prev !== null && token.start === prev.end;
}

/** The ref (or call) of `head` and its suffixes. */
export function parseRef(p, head) {
  let path = [];
  let text = head.text;
  for (;;) {
    const token = p.peek();
    if (token.type === 'punct' && token.value === '.' && glued(p, token)) {
      const seg = p.peek(1);
      if (seg.start !== token.end) return p.fail('a ref segment must follow . at once');
      if (seg.type !== 'ident' && seg.type !== 'keyword') return p.fail('a ref segment after . is a name');
      p.next();
      const segToken = p.next();
      path.push(scalar(segToken.value, segToken.text));
      text += p.text(token);
      continue;
    }
    if (token.type === 'punct' && token.value === '[' && glued(p, token)) {
      p.next();
      path.push(p.parseTerm(0));
      p.expect(']');
      text += p.text(token);
      continue;
    }
    if (token.type === 'punct' && token.value === '(' && glued(p, token)) {
      const fn = refOf(head, path, text);
      p.next();
      const args = parseCallArgs(p);
      head = callOf(fn, args, null, text + p.text(token));
      path = [];
      text = head.text;
      continue;
    }
    break;
  }
  if (path.length === 0) return head;
  return refOf(head, path, text);
}

/** A call's arguments, between `(` (consumed) and `)`. */
export function parseCallArgs(p) {
  const args = [];
  if (p.at(')')) {
    p.next();
    return args;
  }
  for (;;) {
    args.push(p.parseTerm(0));
    if (p.accept(',')) continue;
    p.expect(')');
    return args;
  }
}
