// L077-regex-template: regex.template_match. Its row is in DESIGN.md "Leaves".
//
// Matches OPA v1.23.0 (v1/topdown/regex.go builtinRegexMatchTemplate and v1/topdown/regex_template.go,
// itself forked from gorilla/mux): the template is literal text with delimited regular expressions inside it.
// The generated pattern anchors the whole string: '^' + QuoteMeta(literal) + '(' + placeholder + ')' + ... +
// QuoteMeta(tail) + '$', and the value must match it. Delimiters nest by level, so a placeholder may itself
// contain balanced delimiter pairs (e.g. {[0-9]{2,10}}); unbalanced delimiters are an error. Each placeholder
// must also parse on its own as '^' + placeholder + '$' before the full pattern is compiled, which decides
// which parse error a bad placeholder reports. The placeholder and full-pattern compilations are L073's
// compileRegex (Go RE2 syntax and parse messages).

import { CODES } from '../core/errors.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { quote } from '../core/text.js';
import { compileRegex } from './re2.js';

const NAME = 'regex.template_match';

// Go's regexp.QuoteMeta: exactly these bytes take a backslash.
const META = '\\.+*?()|[]{}^$';

function quoteMeta(s) {
  let out = '';
  for (const ch of s) out += META.includes(ch) ? `\\${ch}` : ch;
  return out;
}

// The UTF-8 byte length of a string, as Go's len() counts it: OPA requires each delimiter to be one byte,
// so a non-ASCII delimiter is refused with its byte length in the message.
function byteLength(s) {
  let n = 0;
  for (const ch of s) {
    const cp = ch.codePointAt(0);
    n += cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
  }
  return n;
}

// compileRegex throws a RegoError carrying Go's parse message whole; a builtin reports it under its own name.
// Anything else (a stub parent, a wiring bug) passes through untouched.
function compile(pattern) {
  try {
    return compileRegex(pattern);
  } catch (err) {
    if (err !== null && typeof err === 'object' && err.name === 'RegoError' && err.code === CODES.evalBuiltin) {
      throw builtinError(NAME, err.message);
    }
    throw err;
  }
}

// The first-level delimiter spans of the template, as [start, end) index pairs (OPA's delimiterIndices).
// The delimiters are single ASCII bytes, so scanning UTF-16 units finds the same spans Go's byte scan does.
function delimiterSpans(tpl, start, end) {
  const spans = [];
  let level = 0;
  let open = 0;
  for (let i = 0; i < tpl.length; i += 1) {
    if (tpl[i] === start) {
      level += 1;
      if (level === 1) open = i;
    } else if (tpl[i] === end) {
      level -= 1;
      if (level === 0) spans.push([open, i + 1]);
      else if (level < 0) throw builtinError(NAME, `unbalanced braces in ${quote(tpl)}`);
    }
  }
  if (level !== 0) throw builtinError(NAME, `unbalanced braces in ${quote(tpl)}`);
  return spans;
}

// The anchored pattern a template generates (OPA's generateRegexTemplate), validating each placeholder
// on its own first so a bad one reports the '^...$' parse error, as OPA's does.
function generatePattern(tpl, start, end) {
  let pattern = '^';
  let rest = 0;
  for (const [open, close] of delimiterSpans(tpl, start, end)) {
    const placeholder = tpl.slice(open + 1, close - 1);
    compile(`^${placeholder}$`);
    pattern += `${quoteMeta(tpl.slice(rest, open))}(${placeholder})`;
    rest = close;
  }
  return `${pattern}${quoteMeta(tpl.slice(rest))}$`;
}

function templateMatch([rawTpl, rawValue, rawStart, rawEnd]) {
  const tpl = operandOf(NAME, 1, rawTpl, 'string');
  const value = operandOf(NAME, 2, rawValue, 'string');
  const start = operandOf(NAME, 3, rawStart, 'string');
  const end = operandOf(NAME, 4, rawEnd, 'string');
  if (byteLength(start) !== 1) {
    throw builtinError(NAME, `start delimiter has to be exactly one character long but is ${byteLength(start)} long`);
  }
  if (byteLength(end) !== 1) {
    // OPA's message names the start delimiter's length here too; by now that is always 1.
    throw builtinError(NAME, `end delimiter has to be exactly one character long but is ${byteLength(start)} long`);
  }
  return compile(generatePattern(tpl, start, end)).exec(value, 0) !== null;
}

defineBuiltin(NAME, { fn: templateMatch });
