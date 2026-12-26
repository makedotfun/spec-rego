// L076-regex-replace: regex.replace. Every match gives way to the value, in which `$1`, `$name` and `${name}` stand for
// what a group matched, `$$` for a dollar sign, and a dollar sign before anything else for itself. An unknown group, or
// one that took no part, is empty. Its row is in DESIGN.md "Leaves".

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { matchesOf, programOf } from './regex-split/walk.js';

const NAME = 'regex.replace';
const REFERENCE = /^(?:([\p{L}\p{Nd}_]+)|\{([\p{L}\p{Nd}_]+)\})/u;
const MAX_DIGITS = 9;

// The parts of a sound pattern in which a parenthesis may stand: quoted text, an escape, a class, and what opens a group.
// In a class, `A-[` is a range before `[:alpha:]` can begin.
const MEMBER = String.raw`(?:\\x(?:\{[^}]*\}|[^]{2})|\\[0-7]{1,3}|\\[^]|[^\]\\])`;
const MEMBERS = String.raw`(?:\[:\^?\w+:\]|\\[dswDSW]|\\[pP](?:\{[^}]*\}|[^])|${MEMBER}(?:-${MEMBER})?)*`;
const PARTS = new RegExp(String.raw`\\Q[^]*?(?:\\E|$)|\\[^]|\[\^?(?:\](?:-${MEMBER})?)?${MEMBERS}\]|\((?:(?!\?)|\?P?<([^>]*)>)`, 'gu');

/** The groups of each name, the leftmost first, read off the pattern itself. */
function namedGroups(pattern) {
  const groups = new Map();
  let count = 0;
  for (const [part, name = ''] of pattern.matchAll(PARTS)) {
    if (part.startsWith('(')) {
      count += 1;
      if (!groups.has(name)) groups.set(name, []);
      groups.get(name).push(count);
    }
  }
  return groups;
}

/** The groups a reference may mean: the one of that number, or those of that name. */
function meant(reference, groups) {
  if (/^(?:0|[1-9][0-9]*)$/.test(reference) && reference.length <= MAX_DIGITS) return [Number(reference)];
  return groups.get(reference) ?? [];
}

/** The value as pieces: text, and references as the lists of groups they may mean. */
function template(value, groups) {
  const pieces = [];
  let rest = value;
  for (let dollar = rest.indexOf('$'); dollar >= 0; dollar = rest.indexOf('$')) {
    pieces.push(rest.slice(0, dollar));
    rest = rest.slice(dollar + 1);
    const reference = REFERENCE.exec(rest);
    if (reference !== null) {
      pieces.push(meant(reference[1] ?? reference[2], groups));
      rest = rest.slice(reference[0].length);
    } else {
      pieces.push('$');
      if (rest.startsWith('$')) rest = rest.slice(1);
    }
  }
  pieces.push(rest);
  return pieces;
}

function expand(pieces, text, match) {
  const held = (group) => (match[2 * group] ?? -1) >= 0;
  return pieces.map((piece) => {
    if (typeof piece === 'string') return piece;
    const group = piece.find(held);
    return group === undefined ? '' : text.slice(match[2 * group], match[2 * group + 1]);
  }).join('');
}

/** The text with every match replaced, after Go's ReplaceAll. */
function replaceAll(regex, text, pieces) {
  const out = [];
  let copied = 0;
  for (const match of matchesOf(regex, text)) {
    out.push(text.slice(copied, match[0]), expand(pieces, text, match));
    copied = match[1];
  }
  out.push(text.slice(copied));
  return out.join('');
}

function replace([base, pattern, value]) {
  operandOf(NAME, 1, base, 'string');
  operandOf(NAME, 2, pattern, 'string');
  operandOf(NAME, 3, value, 'string');
  const regex = programOf(NAME, pattern);
  return replaceAll(regex, base, template(value, namedGroups(pattern)));
}

defineBuiltin(NAME, { fn: replace });
