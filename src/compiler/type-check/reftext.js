// The OPA text of a ref (L035-type-check): what OPA's ast.Ref String() writes, the form the "undefined ref"
// and "undefined function" messages use: `data.test.p`, `x["a-b"]`, `x[0]`, `x[i]`, `data.test[x]`.

import { KEYWORDS } from '../../core/syntax.js';
import { textOf } from '../../core/text.js';

const IDENT_SEG = /^[a-zA-Z_][a-zA-Z0-9_]*$/;
const KEYWORD_SET = new Set(KEYWORDS);

/** The OPA text of the ref `ref` (head + path), a string segment that is an identifier as `.seg`, the rest bracketed. */
export function refTextOf(ref) {
  let out = ref.head.kind === 'Var' ? ref.head.name : (ref.head.text ?? '');
  for (const seg of ref.path) {
    if (seg.kind === 'Scalar' && typeof seg.value === 'string' && IDENT_SEG.test(seg.value) && !KEYWORD_SET.has(seg.value)) {
      out += `.${seg.value}`;
    } else if (seg.kind === 'Scalar') {
      out += `[${textOf(seg.value)}]`;
    } else if (seg.kind === 'Var') {
      out += `[${seg.name}]`;
    } else {
      out += `[${seg.text ?? ''}]`;
    }
  }
  return out;
}

/** The dotted name of the ref `ref` when every path segment is a string scalar, or null. */
export function dottedNameOf(ref) {
  if (ref.kind !== 'Ref' || ref.head.kind !== 'Var') return null;
  const parts = [ref.head.name];
  for (const seg of ref.path) {
    if (seg.kind !== 'Scalar' || typeof seg.value !== 'string') return null;
    parts.push(seg.value);
  }
  return parts.join('.');
}
