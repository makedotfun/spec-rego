// L014-collections: array, object and set terms (DESIGN.md "The parser"). `[…]`, `{k: v}`, `{a, b}` and the empty
// set `set()`; any value may be a key. A `|` after the first element hands the term to that comprehension's leaf
// through the registry's comprehension table, with the first element read. Evaluation is in collections/evaluate.js.

import { RegoNumber } from '../core/number.js';
import { defineNode, defineSyntax, syntaxOf } from '../core/registry.js';
import { evalArrayTerm, evalObjectTerm, evalSetTerm } from './collections/evaluate.js';

function node(kind, p, open, fields) {
  return { kind, text: p.text(open), start: open.start, end: p.lastEnd(), ...fields };
}

function comprehension(p, kind, first, open) {
  return syntaxOf('comprehension', kind)(p, first, open);
}

// One element term. A leading `.` before a number is that number's fraction alone (`.0`), which the lexer reads
// as two tokens; the value's text gains the zero OPA writes it with.
function parseItem(p, minPower = 0) {
  if (p.at('.') && p.peek(1).type === 'number') {
    const open = p.next();
    const digits = p.next();
    const scalar = { kind: 'Scalar', text: p.text(open), start: open.start, end: p.lastEnd(), value: new RegoNumber(`0.${digits.text}`) };
    return p.parseRef(scalar);
  }
  return p.parseTerm(minPower);
}

// The first element, read short of a `|` (binding power 30): a `|` there is a comprehension's separator, handed
// to that leaf; anything else is read again as a whole term, relations and set union included.
function firstElement(p) {
  const mark = p.mark();
  const first = parseItem(p, 30);
  if (p.at('|')) return { first, separator: true };
  p.reset(mark);
  return { first: parseItem(p, 0), separator: false };
}

// The items after the first, up to `close`: comma-separated terms, a trailing comma allowed.
function restItems(p, first, close) {
  const items = [first];
  while (p.accept(',')) {
    if (p.at(close)) break;
    items.push(parseItem(p, 0));
  }
  p.expect(close);
  return items;
}

function parseArray(p, open) {
  p.next();
  if (p.accept(']')) return node('ArrayTerm', p, open, { items: [] });
  const { first, separator } = firstElement(p);
  if (separator) return comprehension(p, 'array', first, open);
  return node('ArrayTerm', p, open, { items: restItems(p, first, ']') });
}

function parseObjectRest(p, open, firstKey, firstValue) {
  const entries = [[firstKey, firstValue]];
  while (p.accept(',')) {
    if (p.at('}')) break;
    const key = parseItem(p, 0);
    p.expect(':');
    entries.push([key, parseItem(p, 0)]);
  }
  p.expect('}');
  return node('ObjectTerm', p, open, { entries });
}

function parseBraces(p, open) {
  p.next();
  if (p.accept('}')) return node('ObjectTerm', p, open, { entries: [] });
  // A braced body, `{ a := 1; a > 0 } and …`, is the logic-ops leaf's operand, not a set or an object.
  const { first, separator } = firstElement(p);
  if (p.at(';') || p.at(':=') || p.at('=')) p.fail('unexpected ' + p.peek().value + ' in braces');
  if (separator) return comprehension(p, 'set', first, open);
  if (p.accept(':')) {
    const read = firstElement(p);
    if (read.separator) return comprehension(p, 'object', [first, read.first], open);
    return parseObjectRest(p, open, first, read.first);
  }
  return node('SetTerm', p, open, { items: restItems(p, first, '}') });
}

function parseEmptySet(p, open) {
  // The parser core has consumed `set` and spotted the `()`; the current token is `(`.
  p.expect('(');
  p.expect(')');
  return node('SetTerm', p, open, { items: [] });
}

defineSyntax('term', '[', parseArray);
defineSyntax('term', '{', parseBraces);
defineSyntax('term', 'set()', parseEmptySet);
defineNode('ArrayTerm', evalArrayTerm);
defineNode('ObjectTerm', evalObjectTerm);
defineNode('SetTerm', evalSetTerm);
