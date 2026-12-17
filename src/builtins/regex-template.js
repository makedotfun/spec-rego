// L077-regex-template: regex.template_match. Its row is in DESIGN.md "Leaves".
//
// OPA's v1/topdown/regex_template.go (generateRegexTemplate, delimiterIndices) and
// builtinRegexMatchTemplate: the template is split at top-level start/end delimiters; the
// delimiters must be exactly one byte long (Go len), braces must balance, each wildcard pattern
// becomes a capture group and literal parts are QuoteMeta'd, and the whole becomes an anchored
// Go regexp. Nested delimiters are allowed and count depth.

import { builtinError, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { quote } from '../core/text.js';
import { isString } from '../core/value.js';
import { compileFor, compileRegex } from './re2.js';

const META = '\\.+*?()|[]{}^$';

function byteLength(text) {
  let n = 0;
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    n += cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
  }
  return n;
}

function quoteMeta(text) {
  let out = '';
  for (const ch of text) out += META.includes(ch) ? `\\${ch}` : ch;
  return out;
}

function delimiterIndices(chars, start, end) {
  let level = 0;
  let idx = 0;
  const idxs = [];
  for (let i = 0; i < chars.length; i += 1) {
    if (chars[i] === start) {
      level += 1;
      if (level === 1) idx = i;
    } else if (chars[i] === end) {
      level -= 1;
      if (level === 0) idxs.push(idx, i + 1);
      else if (level < 0) return { error: true };
    }
  }
  if (level !== 0) return { error: true };
  return { idxs };
}

function templateRegex(tpl, start, end) {
  const chars = [...tpl];
  const r = delimiterIndices(chars, start, end);
  if (r.error) throw new Error(`unbalanced braces in ${quote(tpl)}`);
  let pattern = '^';
  let at = 0;
  for (let k = 0; k < r.idxs.length; k += 2) {
    const raw = chars.slice(at, r.idxs[k]).join('');
    at = r.idxs[k + 1];
    const patt = chars.slice(r.idxs[k] + 1, at - 1).join('');
    compileRegex(`^${patt}$`);
    pattern += `${quoteMeta(raw)}(${patt})`;
  }
  pattern += `${quoteMeta(chars.slice(at).join(''))}$`;
  return pattern;
}

defineBuiltin('regex.template_match', {
  fn: ([pattern, match, start, end]) => {
    const name = 'regex.template_match';
    if (!isString(pattern)) throw operandTypeError(name, 1, pattern, 'string');
    if (!isString(match)) throw operandTypeError(name, 2, match, 'string');
    if (!isString(start)) throw operandTypeError(name, 3, start, 'string');
    if (!isString(end)) throw operandTypeError(name, 4, end, 'string');
    if (byteLength(start) !== 1) {
      throw builtinError(name, `start delimiter has to be exactly one character long but is ${byteLength(start)} long`);
    }
    if (byteLength(end) !== 1) {
      throw builtinError(name, `end delimiter has to be exactly one character long but is ${byteLength(start)} long`);
    }
    let regex;
    try {
      regex = templateRegex(pattern, start, end);
    } catch (err) {
      throw builtinError(name, err.message);
    }
    return compileFor(name, regex).matchString(match);
  },
});
