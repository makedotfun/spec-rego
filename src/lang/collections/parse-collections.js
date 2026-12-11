// L014-collections: the term syntax of collections, as DESIGN.md "The parser" gives it to the `term` table: `[` starts
// an array term or an array comprehension, `{` an object (or set) term or its comprehension, and `set()` the empty set.
// A `|` after the first element is handed with that first element and the opening token to the comprehension table's
// `array`, `set` or `object` entry. Since `|` is an infix operator too, the first element is read once stopping before
// it and, with no `|` there, read again whole: OPA gives a comprehension priority over an `or` call. Set elements and
// object entries are kept in `compareTerms` order, the order evaluation must use; an array keeps its source order.

import { INFIX } from '../../core/syntax.js';
import { syntaxOf } from '../../core/registry.js';
import { compareTerms, sortTerms } from './term-order.js';

const HEAD_POWER = INFIX['|'].power + 1;

function comprehension(p, kind, first, tok) {
  const fn = syntaxOf('comprehension', kind);
  if (fn === undefined) p.fail('comprehensions are not supported here');
  return fn(p, first, tok);
}

/** The first element of a collection: the comprehension head if a `|` follows, else the whole term. */
function firstElement(p) {
  const mark = p.mark();
  const head = p.parseTerm(HEAD_POWER);
  if (p.at('|')) {
    p.next();
    return { head, comprehension: true };
  }
  p.reset(mark);
  return { head: p.parseTerm(0), comprehension: false };
}

/** `[` … `]`: an array term, or `[term | body]` when a `|` follows the first term. */
export function parseArray(p, tok) {
  if (p.accept(']')) return { kind: 'ArrayTerm', text: p.text(tok), items: [] };
  const first = firstElement(p);
  if (first.comprehension) return comprehension(p, 'array', first.head, tok);
  const items = [first.head];
  while (p.accept(',')) {
    if (p.accept(']')) return { kind: 'ArrayTerm', text: p.text(tok), items };
    items.push(p.parseTerm(0));
  }
  p.expect(']');
  return { kind: 'ArrayTerm', text: p.text(tok), items };
}

function setTerm(p, tok, items) {
  const text = p.text(tok);
  return { kind: 'SetTerm', text, items: sortTerms(items) };
}

function objectTerm(p, tok, entries) {
  const text = p.text(tok);
  // OPA dedupes entries whose key terms compare equal while parsing: the first key stands, the last
  // value stands, and a losing entry's value is never evaluated.
  const deduped = [];
  for (const [key, value] of entries) {
    const at = deduped.findIndex(([k]) => compareTerms(k, key) === 0);
    if (at === -1) deduped.push([key, value]);
    else deduped[at] = [deduped[at][0], value];
  }
  const sorted = deduped.sort((a, b) => compareTerms(a[0], b[0]));
  return { kind: 'ObjectTerm', text, entries: sorted };
}

function objectEntry(p, key) {
  const mark = p.mark();
  const head = p.parseTerm(HEAD_POWER);
  if (p.at('|')) {
    p.next();
    return { pair: [key, head], comprehension: true };
  }
  p.reset(mark);
  return { pair: [key, p.parseTerm(0)], comprehension: false };
}

/** `{` … `}`: `{}` is the empty object, `{k: v, …}` an object term, `{a, b, …}` a set term, and a `|` a comprehension. */
export function parseBrace(p, tok) {
  if (p.accept('}')) return { kind: 'ObjectTerm', text: p.text(tok), entries: [] };
  const first = firstElement(p);
  if (p.accept(':')) {
    const entry = objectEntry(p, first.head);
    if (entry.comprehension || first.comprehension) return comprehension(p, 'object', entry.pair, tok);
    const entries = [entry.pair];
    while (p.accept(',')) {
      if (p.accept('}')) return objectTerm(p, tok, entries);
      const key = p.parseTerm(0);
      p.expect(':');
      entries.push([key, p.parseTerm(0)]);
    }
    p.expect('}');
    return objectTerm(p, tok, entries);
  }
  if (first.comprehension) return comprehension(p, 'set', first.head, tok);
  const items = [first.head];
  while (p.accept(',')) {
    if (p.accept('}')) return setTerm(p, tok, items);
    items.push(p.parseTerm(0));
  }
  p.expect('}');
  return setTerm(p, tok, items);
}

/** `set()`: the empty set. The `set` token is already consumed. */
export function parseSetCall(p, tok) {
  p.expect('(');
  p.expect(')');
  return { kind: 'SetTerm', text: p.text(tok), items: [] };
}
