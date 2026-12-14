// OPA-style printing of terms and references for L035-type-check: how a reference or a call
// reads in an error message (`undefined ref: data.test.f(1)[3]`, `function data.test.f used as
// reference`). An explicit call is rebuilt from its resolved function reference, so an imported
// alias prints as the path it resolves to; an infix call keeps its written form.

import { KEYWORDS } from '../../core/syntax.js';
import { textOf } from '../../core/text.js';

const IDENT_SEG = /^[A-Za-z_][A-Za-z0-9_]*$/;
const KEYWORD_SET = new Set(KEYWORDS);

/** The OPA-style text of a term as it appears inside a reference segment: a string scalar prints
 *  dotted when it is a plain identifier, a number scalar prints as written, other terms print their
 *  source text. */
export function printTerm(term) {
  if (term === null || typeof term !== 'object') return '';
  if (term.kind === 'Scalar') return textOf(term.value);
  if (term.kind === 'Var') return term.name;
  if (term.kind === 'Ref') return printRef(term);
  if (term.kind === 'Call') return callText(term);
  return term.text ?? '';
}

/** The source text of a call. An explicit call is rebuilt from its resolved function reference, so
 *  an imported alias prints as the path it resolves to; an infix call keeps its written form. */
function callText(call) {
  if (call.infix !== null && call.infix !== undefined) return call.text ?? '';
  if (call.fn.kind === 'Ref') return `${printRef(call.fn)}(${call.args.map(printTerm).join(', ')})`;
  return call.text ?? '';
}

/** The OPA-style text of a reference: the head, then each segment dotted when it is a plain
 *  identifier string, otherwise in brackets. */
export function printRef(ref) {
  let out = printHead(ref.head);
  for (const seg of ref.path) {
    if (seg.kind === 'Scalar' && typeof seg.value === 'string' && IDENT_SEG.test(seg.value) && !KEYWORD_SET.has(seg.value)) {
      out += `.${seg.value}`;
    } else {
      out += `[${printTerm(seg)}]`;
    }
  }
  return out;
}

function printHead(head) {
  if (head.kind === 'Var') return head.name;
  if (head.kind === 'Call') return callText(head);
  if (head.kind === 'Ref') return printRef(head);
  return head.text ?? '';
}
