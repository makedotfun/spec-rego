// L066-json-marshal-options: json.marshal_with_options: prefix, indent, pretty. Its row is in DESIGN.md
// "Leaves".
//
// The value is encoded by L065's marshal(value) (Go's compact encoding, exactly as json.marshal writes it),
// and this leaf only lays that text out: with no options, or with "pretty": false, the compact text stands
// as it is; otherwise it is re-indented as Go's json.Indent lays it out -- a newline, the prefix and one
// indent per level after every opening bracket and comma, ": " after a colon, empty arrays and objects
// left on one line, string literals copied letter for letter -- with the prefix also before the first
// line, as OPA writes it. Giving "indent" or "prefix" without "pretty" turns pretty on (the indent then
// defaults to a tab and the prefix to nothing); an explicit "pretty": false turns it back off however
// the other two are set. Any other key in the options object is an operand error in OPA's words.

import { operandError, operandOf, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { textOf } from '../core/text.js';
import { isBoolean, isString } from '../core/value.js';
import { marshal } from './json-marshal.js';

function parseOptions(name, options) {
  operandOf(name, 2, options, 'object');
  let pretty = false;
  let prefix = '';
  let indent = '\t';
  for (const [key, value] of options.entries()) {
    if (key === 'pretty') {
      if (!isBoolean(value)) throw operandTypeError(name, 2, value, 'boolean');
      pretty = value;
    } else if (key === 'prefix' || key === 'indent') {
      if (!isString(value)) throw operandTypeError(name, 2, value, 'string');
      if (key === 'prefix') prefix = value;
      else indent = value;
      pretty = true;
    } else {
      throw operandError(name, 2, `object contained unknown key ${textOf(key)}`);
    }
  }
  // "pretty" sorts after "indent" and "prefix" in an object's key order, so an explicit
  // "pretty": false above has already had the last word over either of them.
  return { pretty, prefix, indent };
}

// Go's json.Indent over compact JSON text, with `prefix` before every line, the first included.
function layOut(text, prefix, indent) {
  let out = prefix;
  let depth = 0;
  let inString = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      out += ch;
      if (ch === '\\') out += text[++i];
      else if (ch === '"') inString = false;
    } else if (ch === '"') {
      inString = true;
      out += ch;
    } else if (ch === '{' || ch === '[') {
      const close = ch === '{' ? '}' : ']';
      if (text[i + 1] === close) {
        out += ch + close;
        i++;
      } else {
        depth++;
        out += `${ch}\n${prefix}${indent.repeat(depth)}`;
      }
    } else if (ch === '}' || ch === ']') {
      depth--;
      out += `\n${prefix}${indent.repeat(depth)}${ch}`;
    } else if (ch === ',') {
      out += `,\n${prefix}${indent.repeat(depth)}`;
    } else if (ch === ':') {
      out += ': ';
    } else {
      out += ch;
    }
  }
  return out;
}

function marshalWithOptions([value, options], { name }) {
  const { pretty, prefix, indent } = parseOptions(name, options);
  const text = marshal(value);
  return pretty ? layOut(text, prefix, indent) : text;
}

defineBuiltin('json.marshal_with_options', { fn: marshalWithOptions });
