// L066-json-marshal-options: json.marshal_with_options (DESIGN.md "Leaves"): the JSON text of a value with OPA
// v1.23.0's formatting options. The compact text is the parent leaf's json.marshal; this leaf reads the options
// object exactly as OPA's builtinJSONMarshalWithOpts does (prefix and indent each imply pretty, an explicit pretty
// decides either way, an unknown key is an operand error) and lays the compact text out the way Go's
// json.MarshalIndent does: a newline, the prefix and one indent per level after an opener, before a closer and
// after a comma, ": " after a colon, empty containers left whole, and the prefix once more before the first line.

import { operandError, operandOf } from '../core/operands.js';
import { builtinOf, defineBuiltin } from '../core/registry.js';
import { quote, textOf } from '../core/text.js';
import { isString, typeName } from '../core/value.js';

const NAME = 'json.marshal_with_options';

/** The options, read in key order as OPA reads them, with OPA's operand errors in OPA's words. */
function readOptions(opts) {
  operandOf(NAME, 2, opts, 'object');
  const read = { prefix: '', indent: '\t', implicit: false, explicit: null };
  let idx = 0;
  for (const [key, val] of opts.entries()) {
    if (!isString(key)) {
      const why = `operand ${idx} must be string but got ${typeName(key)}`;
      throw operandError(NAME, 2, `failed to stringify key ${textOf(key)} at index ${idx}: ${why}`);
    }
    if (key === 'prefix' || key === 'indent') {
      if (!isString(val)) {
        const why = `operand ${idx} must be string but got ${typeName(val)}`;
        throw operandError(NAME, 2, `key ${quote(key)} failed cast to string: ${why}`);
      }
      read[key] = val;
      read.implicit = true;
    } else if (key === 'pretty') {
      if (val !== true && val !== false) {
        throw operandError(NAME, 2, `key ${quote(key)} failed cast to bool`);
      }
      read.explicit = val;
    } else {
      throw operandError(NAME, 2, `object contained unknown key ${quote(key)}`);
    }
    idx += 1;
  }
  return read;
}

/** Go's MarshalIndent layout over a compact JSON text: strings pass through, structure gains its lines. */
function indented(compact, prefix, indent) {
  let out = prefix;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = 0; i < compact.length; i += 1) {
    const ch = compact[i];
    if (inString) {
      out += ch;
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
    } else if (ch === '"') {
      inString = true;
      out += ch;
    } else if (ch === '{' || ch === '[') {
      const closer = ch === '{' ? '}' : ']';
      if (compact[i + 1] === closer) {
        out += ch + closer;
        i += 1;
      } else {
        depth += 1;
        out += `${ch}\n${prefix}${indent.repeat(depth)}`;
      }
    } else if (ch === '}' || ch === ']') {
      depth -= 1;
      out += `\n${prefix}${indent.repeat(depth)}${ch}`;
    } else if (ch === ',') {
      out += `,\n${prefix}${indent.repeat(depth)}`;
    } else {
      out += ch === ':' ? ': ' : ch;
    }
  }
  return out;
}

function marshalWithOptions([value, opts]) {
  const { prefix, indent, implicit, explicit } = readOptions(opts);
  const compact = builtinOf('json.marshal').fn([value]);
  const pretty = explicit === null ? implicit : explicit;
  return pretty ? indented(compact, prefix, indent) : compact;
}

defineBuiltin(NAME, { fn: marshalWithOptions });
