// Go's regexp syntax, parsed to an AST (DESIGN.md "L073-re2"). Errors are Go's regexp/syntax messages,
// letter for letter (probed on OPA v1.23.0). A node is {k, ...}: empty, lit {cp, fold}, cls {cls, fold},
// dot {s}, bot/eot/bol/eol/wb/nwb, cat/alt {items}, cap {idx, node}, rep {node, min, max, greedy}.

import { parseEscape, regexpError } from './escapes.js';
import { parseClass, perlClass, unicodeClass } from './classes.js';
import { cpAt } from './runes.js';

const FLAGS = ['i', 'm', 's', 'U'];
const isNameChar = (c) => (c >= '0' && c <= '9') || (c >= 'A' && c <= 'Z') || c === '_' || (c >= 'a' && c <= 'z');
const isDigit = (c) => c >= '0' && c <= '9';

/** The repeat form at `i` ({n}, {n,}, {n,m}), or null when `{` is no repeat. Counts are validated. */
function readRepeat(p, i) {
  const { text } = p;
  let j = i + 1;
  let min = '';
  while (j < text.length && isDigit(text[j])) {
    min += text[j];
    j += 1;
  }
  if (min === '') return null;
  let max = min;
  if (text[j] === ',') {
    j += 1;
    max = '';
    while (j < text.length && isDigit(text[j])) {
      max += text[j];
      j += 1;
    }
    if (max === '') max = null;
  }
  if (text[j] !== '}') return null;
  const n = Number(min);
  const m = max === null ? Infinity : Number(max);
  if (n > 1000 || (m !== Infinity && m > 1000) || n > m) throw regexpError('invalid repeat count', text.slice(i, j + 1));
  return { min: n, max: m, text: text.slice(i, j + 1), next: j + 1 };
}

/** A repeat after `node`, or Go's nested-repetition error. A (?flags) directive is no atom. */
function parseRepeats(p, node) {
  let cur = node;
  let prev = null;
  while (true) {
    const { text } = p;
    if (p.i >= text.length) return cur;
    const c = text[p.i];
    let rep;
    if (c === '*' || c === '+' || c === '?') {
      rep = { min: c === '+' ? 1 : 0, max: c === '?' ? 1 : Infinity, text: c, next: p.i + 1 };
    } else if (c === '{') {
      rep = readRepeat(p, p.i);
      if (rep === null) return cur;
    } else {
      return cur;
    }
    if (prev !== null) throw regexpError('invalid nested repetition operator', prev + rep.text);
    if (node.directive === true) throw regexpError('missing argument to repetition operator', rep.text);
    p.i = rep.next;
    let greedy = !p.flags.U;
    if (text[p.i] === '?') {
      greedy = !greedy;
      p.i += 1;
      prev = `${rep.text}?`;
    } else {
      prev = rep.text;
    }
    cur = { k: 'rep', node: cur, min: rep.min, max: rep.max, greedy };
  }
}

/** The \Q...\E text at p.i: its literal nodes (each a concat item, so a repeat hits only the last). */
function parseQuoted(p) {
  const { text } = p;
  p.i += 2;
  const items = [];
  while (p.i < text.length && !(text[p.i] === '\\' && text[p.i + 1] === 'E')) {
    const [cp, w] = cpAt(text, p.i);
    p.i += w;
    items.push({ k: 'lit', cp, fold: p.flags.i });
  }
  if (p.i < text.length) p.i += 2;
  return items;
}

function parseAtom(p) {
  return parseRepeats(p, parseSingle(p));
}

function parseConcat(p) {
  const items = [];
  while (p.i < p.text.length && p.text[p.i] !== '|' && p.text[p.i] !== ')') {
    if (p.text[p.i] === '\\' && p.text[p.i + 1] === 'Q') {
      const lits = parseQuoted(p);
      if (lits.length > 0) items.push(...lits.slice(0, -1), parseRepeats(p, lits[lits.length - 1]));
    } else {
      items.push(parseAtom(p));
    }
  }
  if (items.length === 0) return { k: 'empty' };
  return items.length === 1 ? items[0] : { k: 'cat', items };
}

function parseAlt(p) {
  const items = [parseConcat(p)];
  while (p.text[p.i] === '|') {
    p.i += 1;
    items.push(parseConcat(p));
  }
  return items.length === 1 ? items[0] : { k: 'alt', items };
}

/** One atom without its repeats: a group, a class, a dot, an anchor, an escape, a literal. */
function parseSingle(p) {
  const { text } = p;
  const c = text[p.i];
  if (c === '(') return parseGroup(p);
  if (c === '[') {
    const { cls, next } = parseClass(text, p.i);
    p.i = next;
    return { k: 'cls', cls, fold: p.flags.i };
  }
  if (c === '.') {
    p.i += 1;
    return { k: 'dot', s: p.flags.s };
  }
  if (c === '^') {
    p.i += 1;
    return { k: p.flags.m ? 'bol' : 'bot' };
  }
  if (c === '$') {
    p.i += 1;
    return { k: p.flags.m ? 'eol' : 'eot' };
  }
  if (c === '\\') {
    const esc = parseEscape(text, p.i, false);
    p.i = esc.next;
    if (esc.kind === 'lit') return { k: 'lit', cp: esc.cp, fold: p.flags.i };
    if (esc.kind === 'anchor') return { k: esc.name };
    const cls = esc.kind === 'perl' ? perlClass(esc.name, esc.neg) : unicodeClass(esc.name, esc.neg, esc.src);
    return { k: 'cls', cls, fold: p.flags.i };
  }
  if (c === '*' || c === '+' || c === '?') throw regexpError('missing argument to repetition operator', c);
  if (c === '{') {
    const rep = readRepeat(p, p.i);
    if (rep !== null) throw regexpError('missing argument to repetition operator', rep.text);
    p.i += 1;
    return { k: 'lit', cp: 123, fold: p.flags.i };
  }
  const [cp, w] = cpAt(text, p.i);
  p.i += w;
  return { k: 'lit', cp, fold: p.flags.i };
}

function nextGroup(p) {
  p.groups += 1;
  return p.groups;
}

/** A group body parsed with `flags`, `idx` -1 for non-capturing: the group node, or Go's error. */
function parseScoped(p, start, flags, idx) {
  const saved = p.flags;
  p.flags = { ...flags };
  const node = parseAlt(p);
  p.flags = saved;
  if (p.i >= p.text.length) throw regexpError('missing closing )', p.text);
  p.i += 1;
  return idx < 0 ? node : { k: 'cap', idx, node };
}

/** A named group: (?P<name>...) or (?<name>...); p.i is at the '<'. */
function parseNamed(p, start) {
  const { text } = p;
  p.i += 1;
  let j = p.i;
  while (j < text.length && text[j] !== '>') j += 1;
  if (j >= text.length) throw regexpError('invalid named capture', text.slice(start, j));
  const name = text.slice(p.i, j);
  const valid = name !== '' && [...name].every((c) => isNameChar(c));
  if (!valid) {
    // An empty name takes the '>' into the fragment; any other bad name stops before it.
    const end = name === '' ? j + 1 : j;
    throw regexpError('invalid named capture', text.slice(start, end));
  }
  p.i = j + 1;
  return parseScoped(p, start, p.flags, nextGroup(p));
}

/** One flag letter, or '-' to unset, applied to `set` / `unset`. */
function applyTo(flags, set, unset) {
  for (const f of FLAGS) {
    if (set[f]) flags[f] = true;
    if (unset[f]) flags[f] = false;
  }
}

/** A (?flags) / (?flags:...) group; p.i is at the first flag character. */
function parseFlagGroup(p, start) {
  const { text } = p;
  const set = { i: false, m: false, s: false, U: false };
  const unset = { i: false, m: false, s: false, U: false };
  let negated = false;
  while (true) {
    if (p.i >= text.length) throw regexpError('invalid or unsupported Perl syntax', text.slice(start, p.i));
    const c = text[p.i];
    if (c === ')') {
      p.i += 1;
      applyTo(p.flags, set, unset);
      return { k: 'empty', directive: true };
    }
    if (c === ':') {
      p.i += 1;
      const flags = { ...p.flags };
      applyTo(flags, set, unset);
      return parseScoped(p, start, flags, -1);
    }
    if (c === '-') {
      if (negated) throw regexpError('invalid or unsupported Perl syntax', text.slice(start, p.i + 1));
      negated = true;
      p.i += 1;
      continue;
    }
    if (FLAGS.includes(c)) {
      if (negated) unset[c] = true;
      else set[c] = true;
      p.i += 1;
      continue;
    }
    throw regexpError('invalid or unsupported Perl syntax', text.slice(start, p.i + 1));
  }
}

/** A group: p.i is at the '('. */
function parseGroup(p) {
  const { text } = p;
  const start = p.i;
  p.i += 1;
  if (text[p.i] === '?') {
    p.i += 1;
    const c = text[p.i];
    if (c === ':') {
      p.i += 1;
      return parseScoped(p, start, p.flags, -1);
    }
    if (c === 'P') {
      if (text[p.i + 1] === '<') {
        p.i += 1;
        return parseNamed(p, start);
      }
      throw regexpError('invalid or unsupported Perl syntax', text.slice(start, p.i + 1));
    }
    if (c === '<') {
      if (text[p.i + 1] !== undefined && isNameChar(text[p.i + 1])) return parseNamed(p, start);
      throw regexpError('invalid or unsupported Perl syntax', text.slice(start, p.i + 1));
    }
    return parseFlagGroup(p, start);
  }
  return parseScoped(p, start, p.flags, nextGroup(p));
}

/** The AST of `text` and its capture count: {node, groups}. */
export function parsePattern(text) {
  const p = { text, i: 0, flags: { i: false, m: false, s: false, U: false }, groups: 0 };
  const node = parseAlt(p);
  if (p.i < text.length) throw regexpError('unexpected )', text);
  return { node, groups: p.groups };
}
