// The text of a term as OPA's error messages write it (L035-type-check): a ref's segments
// dotted when they are plain identifiers and not keywords, bracketed otherwise, as OPA's
// ast.Ref String() and ast.Term String() write them.

import { KEYWORDS } from '../../core/syntax.js';
import { textOf } from '../../core/text.js';

const IDENT_SEG = /^[a-zA-Z_][a-zA-Z0-9_]*$/;
const KEYWORD_SET = new Set(KEYWORDS);

/** The text of the term `term`. With `hoist`, a call OPA hoisted out of a composite
 * ref head writes as its local (`__local3__`). */
export function termText(term, cx = null, hoist = false) {
  switch (term.kind) {
    case 'Scalar':
      return textOf(term.value);
    case 'Var':
      return term.name;
    case 'ArrayTerm':
      return `[${term.items.map((t) => termText(t, cx, hoist)).join(', ')}]`;
    case 'SetTerm':
      return term.items.length === 0 ? 'set()' : `{${term.items.map((t) => termText(t, cx, hoist)).join(', ')}}`;
    case 'ObjectTerm':
      return `{${term.entries.map(([k, v]) => `${termText(k, cx, hoist)}: ${termText(v, cx, hoist)}`).join(', ')}}`;
    case 'Ref':
      return refText(term, cx);
    case 'Call': {
      const index = cx === null ? undefined : (cx.inQuery ? cx.queryCallIndex : cx.callIndex)?.get(term);
      if (hoist && index !== undefined) return `__local${cx.inQuery ? 'q' : ''}${index}__`;
      return `${termText(term.fn, cx)}(${term.args.map((t) => termText(t, cx, hoist)).join(', ')})`;
    }
    case 'Template':
      return term.text;
    default:
      return term.text ?? term.kind;
  }
}

function segText(seg, cx) {
  if (seg.kind === 'Scalar' && typeof seg.value === 'string' && IDENT_SEG.test(seg.value) && !KEYWORD_SET.has(seg.value)) {
    return `.${seg.value}`;
  }
  return `[${termText(seg, cx)}]`;
}

/** The text of the ref `term`: its head, then each segment. */
export function refText(term, cx = null) {
  const head = term.head;
  const hoist = head.kind === 'ArrayTerm' || head.kind === 'ObjectTerm' || head.kind === 'SetTerm';
  let out = termText(head, cx, hoist);
  for (const seg of term.path) out += segText(seg, cx);
  return out;
}
