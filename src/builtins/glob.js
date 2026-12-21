// L079-glob: glob.match with delimiters (gobwas/glob semantics), glob.quote_meta. Its row is in DESIGN.md "Leaves".
//
// glob.match(pattern, delimiters, match) compiles `pattern` with the given separator runes and matches `match`
// against it. `delimiters` is null for no separators, or an array of one-rune strings; an empty array means the
// default separator ".", as OPA's builtinGlobMatch reads it. The syntax is gobwas/glob's:
//
//   *      any run of non-separator characters        **  any run of characters
//   ?      exactly one non-separator character        [abc] [!abc] [a-c]  a character class
//   {a,b}  alternatives                              \c  the character c, literally
//
// A class is either a set of characters or one range, never both; `!` right after `[` negates it. Alternatives
// nest and may be empty (`{a,}`). `*` runs match the empty string, and a run of wildcards collapses to one
// (a `**` anywhere in the run makes it a `**`). Matching walks the parsed pattern over code points, backtracking
// over wildcards and alternatives.
//
// glob.quote_meta(s) escapes the meta characters `* ? \ [ ] { }` with a backslash, as gobwas/glob's QuoteMeta.
//
// Operand errors are OPA's (`operand 2 must be one of {array, null} but got ...`), and a malformed pattern is an
// eval_builtin_error `glob.match: glob: syntax error at <offset>: <reason>`.

import { builtinError, operandElementError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isString } from '../core/value.js';

const META = new Set(['*', '?', '\\', '[', ']', '{', '}']);

function syntaxError(at, reason) {
  return builtinError('glob.match', `glob: syntax error at ${at}: ${reason}`);
}

// ---- parsing: a pattern of code points into a list of nodes ----
// Nodes: {kind: 'text', text: [runes]} {kind: 'any'} {kind: 'super'} {kind: 'single'}
// {kind: 'class', negated, chars: Set, lo, hi} {kind: 'alt', alts: [[nodes], ...]}

function pushText(nodes, rune) {
  const last = nodes[nodes.length - 1];
  if (last !== undefined && last.kind === 'text') last.text.push(rune);
  else nodes.push({ kind: 'text', text: [rune] });
}

function pushWild(nodes, kind) {
  const last = nodes[nodes.length - 1];
  if (last !== undefined && (last.kind === 'any' || last.kind === 'super')) {
    if (kind === 'super' || last.kind === 'super') last.kind = 'super';
    return;
  }
  nodes.push({ kind });
}

function parseClass(chars, start) {
  let i = start + 1;
  const negated = chars[i] === '!';
  if (negated) i += 1;
  const chars_ = new Set();
  let lo = null;
  let hi = null;
  for (;;) {
    if (i >= chars.length) throw syntaxError(i, 'unexpected end of input');
    const c = chars[i];
    if (c === ']') {
      i += 1;
      break;
    }
    if (c === '\\') {
      if (i + 1 >= chars.length) throw syntaxError(i, 'trailing backslash');
      chars_.add(chars[i + 1]);
      i += 2;
    } else if (chars[i + 1] === '-' && i + 2 < chars.length && chars[i + 2] !== ']') {
      lo = c;
      hi = chars[i + 2];
      i += 3;
    } else {
      chars_.add(c);
      i += 1;
    }
  }
  if ((chars_.size > 0) === (lo !== null)) throw syntaxError(i, 'could not parse range');
  if (lo !== null && hi < lo) throw syntaxError(i, 'range hi character is less than lo');
  return { node: { kind: 'class', negated, chars: chars_, lo, hi }, next: i };
}

// One alternative's nodes, up to `,` or `}` (consumed by the caller) when `inGroup`.
function parseList(chars, start, inGroup) {
  const nodes = [];
  let i = start;
  while (i < chars.length) {
    const c = chars[i];
    if (inGroup && (c === ',' || c === '}')) break;
    if (c === '\\') {
      if (i + 1 >= chars.length) throw syntaxError(i, 'trailing backslash');
      pushText(nodes, chars[i + 1]);
      i += 2;
    } else if (c === '*') {
      if (chars[i + 1] === '*') {
        pushWild(nodes, 'super');
        i += 2;
      } else {
        pushWild(nodes, 'any');
        i += 1;
      }
    } else if (c === '?') {
      nodes.push({ kind: 'single' });
      i += 1;
    } else if (c === '[') {
      const { node, next } = parseClass(chars, i);
      nodes.push(node);
      i = next;
    } else if (c === '{') {
      const alts = [];
      let j = i + 1;
      for (;;) {
        const parsed = parseList(chars, j, true);
        alts.push(parsed.nodes);
        j = parsed.next;
        if (chars[j] === ',') {
          j += 1;
        } else if (chars[j] === '}') {
          j += 1;
          break;
        } else {
          throw syntaxError(j, 'unclosed `{`');
        }
      }
      nodes.push({ kind: 'alt', alts });
      i = j;
    } else {
      pushText(nodes, c);
      i += 1;
    }
  }
  if (inGroup && i >= chars.length) throw syntaxError(i, 'unclosed `{`');
  return { nodes, next: i };
}

function compile(pattern) {
  return parseList([...pattern], 0, false).nodes;
}

// ---- matching ----

function classHolds(node, c) {
  const hit = node.lo !== null ? c >= node.lo && c <= node.hi : node.chars.has(c);
  return node.negated ? !hit : hit;
}

function matchText(node, s, pos, next) {
  const text = node.text;
  if (pos + text.length > s.length) return false;
  for (let k = 0; k < text.length; k += 1) if (s[pos + k] !== text[k]) return false;
  return next(pos + text.length);
}

function matchAny(s, pos, sep, next) {
  for (let k = pos; ; k += 1) {
    if (k > pos && sep.has(s[k - 1])) return false;
    if (next(k)) return true;
    if (k === s.length) return false;
  }
}

function matchSuper(s, pos, next) {
  for (let k = s.length; k >= pos; k -= 1) if (next(k)) return true;
  return false;
}

// Matches `nodes` from index `i` at `pos`, then `cont` with the position after them.
function matchSeq(nodes, i, s, pos, sep, cont) {
  if (i === nodes.length) return cont(pos);
  const node = nodes[i];
  const next = (at) => matchSeq(nodes, i + 1, s, at, sep, cont);
  if (node.kind === 'text') return matchText(node, s, pos, next);
  if (node.kind === 'single') return pos < s.length && !sep.has(s[pos]) && next(pos + 1);
  if (node.kind === 'class') return pos < s.length && classHolds(node, s[pos]) && next(pos + 1);
  if (node.kind === 'any') return matchAny(s, pos, sep, next);
  if (node.kind === 'super') return matchSuper(s, pos, next);
  for (const alt of node.alts) if (matchSeq(alt, 0, s, pos, sep, (at) => next(at))) return true;
  return false;
}

function separatorsOf(raw) {
  if (raw === null) return new Set();
  const sep = new Set();
  for (const item of raw) {
    if (!isString(item)) throw operandElementError('glob.match', 2, raw, item, 'string');
    const runes = [...item];
    if (runes.length !== 1) throw operandElementError('glob.match', 2, raw, item, 'rune');
    sep.add(runes[0]);
  }
  if (sep.size === 0) sep.add('.');
  return sep;
}

function globMatch([rawPattern, rawDelimiters, rawMatch]) {
  const pattern = operandOf('glob.match', 1, rawPattern, 'string');
  const delimiters = operandOf('glob.match', 2, rawDelimiters, 'array', 'null');
  const text = operandOf('glob.match', 3, rawMatch, 'string');
  const sep = separatorsOf(delimiters);
  const match = [...text];
  return matchSeq(compile(pattern), 0, match, 0, sep, (end) => end === match.length);
}

function quoteMeta([rawPattern]) {
  const pattern = operandOf('glob.quote_meta', 1, rawPattern, 'string');
  let out = '';
  for (const c of pattern) out += META.has(c) ? `\\${c}` : c;
  return out;
}

defineBuiltin('glob.match', { fn: globMatch });
defineBuiltin('glob.quote_meta', { fn: quoteMeta });
