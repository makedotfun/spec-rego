// L003-parser (terms): terms, operands and refs (DESIGN.md "Parser", "Grammar"). parseTerm(p, minPower) climbs the
// infix precedence; parseOperand(p) takes one scalar, variable, parenthesised term or term-table entry;
// parseRef(p, head) hangs the ref suffixes on a head. A ref suffix (`.`, `[`, `(`) is taken only when it is
// adjacent to the term before it, and a `.` segment only when the segment follows it with no gap; anything
// else ends the ref and the caller answers the rest. The empty set is the three tokens `set ( )`.

import { CODES, regoError } from '../core/errors.js';
import { RegoNumber } from '../core/number.js';
import { INFIX, TERM_POWER } from '../core/syntax.js';
import { syntaxOf } from '../core/registry.js';

function parseFail(message) {
  throw regoError(CODES.parse, message);
}

/** A Ref node with `head` and the path `path`; its text is the head's text plus the suffixes' source. */
export function refOf(head, path, text) {
  return { kind: 'Ref', text, head, path };
}

/** A Call node of builtin `name` over `args`, its text `text`, infix operator `infix` (or null). */
export function callOf(name, args, text, infix, fnText) {
  return {
    kind: 'Call',
    text,
    fn: refOf({ kind: 'Var', text: fnText === undefined ? name : fnText, name }, [], fnText === undefined ? name : fnText),
    args,
    target: null,
    infix: infix === undefined ? null : infix,
  };
}

/** A Scalar node of the value `value` with source text `text`. */
export function scalarOf(value, text) {
  return { kind: 'Scalar', text, value };
}

/** The term `node` with one more ref segment `segment` hung on it, its text extended to `text`. */
function refWith(node, segment, text) {
  if (node.kind === 'Ref') {
    node.path.push(segment);
    node.text = text;
    return node;
  }
  return refOf(node, [segment], text);
}

/** The `.` suffix: a field name hung on `node`, or null when there is none. */
function refDot(p, node) {
  const tok = p.peek();
  if (tok.type !== 'punct' || tok.value !== '.') return null;
  const prev = p.prev();
  if (prev === null || tok.start !== prev.end) return null;
  const seg = p.peek(1);
  if (seg === undefined || seg.start !== tok.end) return null;
  if (seg.type !== 'ident' && seg.type !== 'keyword') parseFail('expected a field name after .');
  p.next();
  p.next();
  return refWith(node, scalarOf(seg.value, seg.text), node.text + p.textFrom(tok.start));
}

/** The `[` suffix: an index hung on `node`, or null when there is none. */
function refBracket(p, node) {
  const tok = p.peek();
  if (tok.type !== 'punct' || tok.value !== '[') return null;
  const prev = p.prev();
  if (prev === null || tok.start !== prev.end) return null;
  p.next();
  const index = parseTerm(p, 0, false);
  const close = p.next();
  if (close.type !== 'punct' || close.value !== ']') parseFail('expected ]');
  return refWith(node, index, node.text + p.textFrom(tok.start));
}

/** The call arguments after `(`, the `)` consumed. */
function callArgs(p) {
  const args = [];
  if (p.at(')')) {
    p.next();
    return args;
  }
  for (;;) {
    args.push(parseTerm(p, 0, false));
    if (p.accept(',')) continue;
    p.expect(')');
    return args;
  }
}

/** The `(` suffix: a call of `node`, or null when there is none (a composite head, or data/input). */
function refCall(p, node) {
  const tok = p.peek();
  if (tok.type !== 'punct' || tok.value !== '(') return null;
  const prev = p.prev();
  if (prev === null || tok.start !== prev.end) return null;
  if (node.kind !== 'Var' && node.kind !== 'Ref') return null;
  if (node.kind === 'Var' && (node.name === 'data' || node.name === 'input')) return null;
  p.next();
  return {
    kind: 'Call',
    text: node.text + p.textFrom(tok.start),
    fn: node.kind === 'Var' ? refOf(node, [], node.text) : node,
    args: callArgs(p),
    target: null,
    infix: null,
  };
}

/** The ref-suffix loop: `.` and `[` hang segments on the head, `(` after a variable or ref head is a call. */
export function parseRef(p, head) {
  let node = head;
  for (;;) {
    const dot = refDot(p, node);
    if (dot !== null) {
      node = dot;
      continue;
    }
    const bracket = refBracket(p, node);
    if (bracket !== null) {
      node = bracket;
      continue;
    }
    const call = refCall(p, node);
    if (call !== null) {
      node = call;
      continue;
    }
    return node;
  }
}

/** A ref suffix (`.`, `[`, `(`) may not follow a scalar or a parenthesised term: fail when the next token is one,
 * adjacent to the token just taken. */
function checkNoSuffix(p) {
  const prev = p.prev();
  const next = p.peek();
  if (prev !== null && next.type === 'punct' && (next.value === '.' || next.value === '[' || next.value === '(')
    && next.start === prev.end) {
    parseFail('illegal ref');
  }
}

/** Whether the token after `p`'s current one is a `.`. */
function isDotAfter(p) {
  const next = p.peek(1);
  return next.type === 'punct' && next.value === '.';
}

/** Whether `tok` starts the empty set, the three tokens `set ( )`. */
function isSetEmpty(p, tok) {
  return tok.type === 'ident' && tok.value === 'set' && p.peek(1).type === 'punct' && p.peek(1).value === '('
    && p.peek(2).type === 'punct' && p.peek(2).value === ')';
}

/** A number operand: its scalar, with no ref suffix after it. */
function numberOperand(p, tok) {
  p.next();
  checkNoSuffix(p);
  return scalarOf(tok.value, tok.text);
}

/** A string operand: its scalar, with no ref suffix after it. */
function stringOperand(p, tok) {
  p.next();
  checkNoSuffix(p);
  return scalarOf(tok.value, tok.text);
}

/** A true/false/null operand: its scalar, with no ref suffix after it. */
function booleanOperand(p, tok) {
  p.next();
  checkNoSuffix(p);
  return scalarOf(tok.value === 'true' ? true : tok.value === 'false' ? false : null, tok.text);
}

/** A `-` operand: a negative number, or the call minus(0, operand). */
function minusOperand(p, tok) {
  p.next();
  const next = p.peek();
  if (next.type === 'number') {
    p.next();
    checkNoSuffix(p);
    return scalarOf(new RegoNumber(`-${next.value.text}`), p.textFrom(tok.start));
  }
  const operand = parseTerm(p, TERM_POWER, false);
  return callOf('minus', [scalarOf(new RegoNumber('0'), '0'), operand], p.textFrom(tok.start), null, '-');
}

/** A parenthesised operand: the term inside, with no ref suffix after it. */
function parenOperand(p, tok) {
  p.next();
  const inner = parseTerm(p, 0, true);
  p.expect(')');
  checkNoSuffix(p);
  inner.text = p.textFrom(tok.start);
  return inner;
}

/** A variable operand: the variable, then its ref suffixes (data and input alone are refs). */
function varOperand(p, tok) {
  p.next();
  const name = tok.type === 'ident' && tok.value === '_' ? p.freshUnderscore() : tok.value;
  const head = { kind: 'Var', text: tok.text, name };
  const term = parseRef(p, head);
  if (term.kind === 'Var' && (term.name === 'data' || term.name === 'input')) return refOf(term, [], term.text);
  return term;
}

/** A term-table operand: the parse function the syntax key `key` names, or the leaf's not-implemented error. */
function tableOperand(p, tok, key) {
  const entry = syntaxOf('term', key);
  if (entry === undefined) parseFail(`term ${key} is not implemented`);
  return entry(p, tok);
}

/** One operand: a scalar, a variable (then its ref suffixes), a parenthesised term, or a term-table entry. */
export function parseOperand(p) {
  const tok = p.peek();
  if (tok.type === 'number') return numberOperand(p, tok);
  if (tok.type === 'string') return stringOperand(p, tok);
  if (tok.type === 'keyword' && (tok.value === 'true' || tok.value === 'false' || tok.value === 'null')
    && !isDotAfter(p)) return booleanOperand(p, tok);
  if (tok.type === 'punct' && tok.value === '-') return minusOperand(p, tok);
  if (tok.type === 'punct' && tok.value === '(') return parenOperand(p, tok);
  if (isSetEmpty(p, tok)) return tableOperand(p, tok, 'set()');
  if (tok.type === 'ident' || (tok.type === 'keyword' && isDotAfter(p))) return varOperand(p, tok);
  if (tok.type === 'punct' && (tok.value === '[' || tok.value === '{')) return tableOperand(p, tok, tok.value);
  if (tok.type === 'template') return tableOperand(p, tok, 'template');
  parseFail('expected a term');
  return null;
}

/** The precedence climber: operands joined by infix operators, and the `k, v in xs` comma form. */
export function parseTerm(p, minPower, commaIn) {
  const start = p.peek();
  let left = parseOperand(p);
  for (;;) {
    const tok = p.peek();
    if (tok.type === 'punct' && tok.value === ',' && minPower === 0 && commaIn) {
      const entry = syntaxOf('infix', 'in');
      if (entry === undefined) return left;
      const out = entry(p, left, tok);
      if (out === null) return left;
      left = out;
      continue;
    }
    if (tok.type !== 'punct' && tok.type !== 'keyword') return left;
    const entry = INFIX[tok.value];
    if (entry === undefined || entry.power <= minPower) return left;
    p.next();
    const infixEntry = syntaxOf('infix', tok.value);
    if (infixEntry !== undefined) {
      const out = infixEntry(p, left, tok);
      if (out === null) return left;
      left = out;
      continue;
    }
    const right = parseTerm(p, entry.power, false);
    left = callOf(entry.builtin, [left, right], p.textFrom(start), tok.value, tok.text);
  }
}
