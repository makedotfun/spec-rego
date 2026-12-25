// L077-regex-template: regex.template_match. A template is plain text but for the regular expressions it holds between
// the two delimiters, and it matches the whole of a text. Its row is in DESIGN.md "Leaves".
//
// OPA counts bytes: a delimiter is one byte long, and when the closing one is longer the message gives the length of
// the opening one.

import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { compileRegex } from './re2.js';
import { quoteString } from './sprintf/quote.js';

const NAME = 'regex.template_match';

function byteLength(text) {
  let bytes = 0;
  for (const ch of text) {
    const c = ch.codePointAt(0);
    bytes += 1 + (c > 0x7f) + (c > 0x7ff) + (c > 0xffff);
  }
  return bytes;
}

/** The outermost delimited stretches, as the indexes of their delimiters. */
function stretches(template, open, close) {
  const found = [];
  let level = 0;
  let start = 0;
  for (let i = 0; i < template.length && level >= 0; i += 1) {
    if (template[i] === open) {
      level += 1;
      if (level === 1) start = i;
    } else if (template[i] === close) {
      level -= 1;
      if (level === 0) found.push([start, i]);
    }
  }
  if (level !== 0) throw builtinError(NAME, `unbalanced braces in ${quoteString(template, false)}`);
  return found;
}

const literal = (text) => text.replace(/[\\.+*?()|[\]{}^$]/g, '\\$&');

/** The compiled `source`, by the engine's exec alone; Go's refusal of it is given in this builtin's name. */
function sound(source) {
  try {
    return compileRegex(source);
  } catch (error) {
    const refusal = /error parsing regexp[^]*/.exec(error.message);
    throw refusal === null ? error : builtinError(NAME, refusal[0]);
  }
}

/** The regular expression of the template; each expression in it has to be sound by itself. */
function patternOf(template, open, close) {
  let pattern = '^';
  let from = 0;
  for (const [start, end] of stretches(template, open, close)) {
    const inner = template.slice(start + 1, end);
    sound(`^${inner}$`);
    pattern += `${literal(template.slice(from, start))}(${inner})`;
    from = end + 1;
  }
  return `${pattern}${literal(template.slice(from))}$`;
}

function match(operands) {
  operands.forEach((operand, i) => operandOf(NAME, i + 1, operand, 'string'));
  const [template, text, open, close] = operands;
  const length = byteLength(open);
  const refusal = (which) => builtinError(NAME, `${which} delimiter has to be exactly one character long but is ${length} long`);
  if (length !== 1) throw refusal('start');
  if (byteLength(close) !== 1) throw refusal('end');
  return sound(patternOf(template, open, close)).exec(text, 0) !== null;
}

defineBuiltin(NAME, { fn: match });
