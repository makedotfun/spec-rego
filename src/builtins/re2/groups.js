// Go's regexp/syntax parsePerlFlags: what follows `(?`. A named capture `(?P<name>` or `(?<name>` (a name is
// [0-9A-Za-z_]+), or flags `(?i)`, `(?i-s:`, `(?U)`, `(?m)`: i folds case, m makes ^ and $ match at lines, s lets .
// match a newline, U swaps greediness; a `-` turns off the flags after it; `:` opens a plain group, `)` just sets
// the flags. Over the parser state p: {s, i, flags, openGroup(name, cap)} (parse.js).

import { syntaxError } from './escape.js';

const PERL_SYNTAX = 'invalid or unsupported Perl syntax';
const NAMED_CAPTURE = 'invalid named capture';
const FLAG_LETTERS = new Set(['i', 'm', 's', 'U']);

const validCaptureName = (name) => /^[0-9A-Za-z_]+$/.test(name);

// namedCapture: `(?P<name>` or `(?<name>` at p.i, opened as a capture; false when it is not one.
function namedCapture(p) {
  const t = p.s.slice(p.i);
  if (!((t.length > 4 && t[2] === 'P' && t[3] === '<') || (t.length > 3 && t[2] === '<'))) return false;
  const end = t.indexOf('>');
  if (end < 0) throw syntaxError(NAMED_CAPTURE, t);
  const name = t.slice(t[2] === '<' ? 3 : 4, end);
  if (!validCaptureName(name)) throw syntaxError(NAMED_CAPTURE, t.slice(0, end + 1));
  p.openGroup(name);
  p.i += end + 1;
  return true;
}

// setFlag: the flag letter `c` set or cleared in `flags` (m is the clearing of oneline).
function setFlag(flags, c, on) {
  if (c === 'i') flags.fold = on;
  else if (c === 'm') flags.oneline = !on;
  else if (c === 's') flags.dotnl = on;
  else flags.nongreedy = on;
}

/** The `(?` at p.i parsed: a named capture opened, or the flags applied (and a plain group opened at a `:`). */
export function parsePerlFlags(p) {
  if (namedCapture(p)) return;
  const { s } = p;
  const start = p.i;
  p.i += 2;
  const flags = { ...p.flags };
  let sign = 1;
  let sawFlag = false;
  while (p.i < s.length) {
    const cp = s.codePointAt(p.i);
    p.i += cp > 0xffff ? 2 : 1;
    const c = String.fromCodePoint(cp);
    if (FLAG_LETTERS.has(c)) {
      setFlag(flags, c, sign > 0);
      sawFlag = true;
    } else if (c === '-' && sign > 0) {
      sign = -1;
      sawFlag = false;
    } else if ((c === ':' || c === ')') && (sign > 0 || sawFlag)) {
      if (c === ':') p.openGroup('', 0);
      p.flags = flags;
      return;
    } else {
      break;
    }
  }
  throw syntaxError(PERL_SYNTAX, s.slice(start, p.i));
}
