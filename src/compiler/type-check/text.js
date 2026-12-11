// The text of a term as OPA's error messages write it (L035-type-check): a ref's segments
// dotted when they are plain identifiers and not keywords, bracketed otherwise, as OPA's
// ast.Ref String() and ast.Term String() write them.

import { KEYWORDS } from '../../core/syntax.js';
import { textOf } from '../../core/text.js';

const IDENT_SEG = /^[a-zA-Z_][a-zA-Z0-9_]*$/;
const KEYWORD_SET = new Set(KEYWORDS);

/** The text of the term `term`. */
export function termText(term) {
  switch (term.kind) {
    case 'Scalar':
      return textOf(term.value);
    case 'Var':
      return term.name;
    case 'ArrayTerm':
      return `[${term.items.map(termText).join(', ')}]`;
    case 'SetTerm':
      return term.items.length === 0 ? 'set()' : `{${term.items.map(termText).join(', ')}}`;
    case 'ObjectTerm':
      return `{${term.entries.map(([k, v]) => `${termText(k)}: ${termText(v)}`).join(', ')}}`;
    case 'Ref':
      return refText(term);
    case 'Call':
      return `${termText(term.fn)}(${term.args.map(termText).join(', ')})`;
    case 'Template':
      return term.text;
    default:
      return term.text ?? term.kind;
  }
}

function segText(seg) {
  if (seg.kind === 'Scalar' && typeof seg.value === 'string' && IDENT_SEG.test(seg.value) && !KEYWORD_SET.has(seg.value)) {
    return `.${seg.value}`;
  }
  return `[${termText(seg)}]`;
}

/** The text of the ref `term`: its head, then each segment. */
export function refText(term) {
  let out = termText(term.head);
  for (const seg of term.path) out += segText(seg);
  return out;
}
