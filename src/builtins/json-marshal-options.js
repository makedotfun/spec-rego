// L066-json-marshal-options: json.marshal_with_options: prefix, indent, pretty. Its row is in
// DESIGN.md "Leaves". Options: pretty (default: on when prefix or indent is given), prefix
// (default ""), indent (default "\t"); an unknown key is a type error. Pretty output is Go's
// MarshalIndent: prefix before the first line and after every newline, indent per depth, ": "
// after a key colon, empty containers left compact.

import { marshal } from './json-marshal.js';
import { operandError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isString } from '../core/value.js';

function indentJSON(compact, prefix, indent) {
  let out = prefix;
  let depth = 0;
  let inString = false;
  for (let i = 0; i < compact.length; i++) {
    const ch = compact[i];
    if (inString) {
      out += ch;
      if (ch === '\\') out += compact[++i];
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') { inString = true; out += ch; } else if (ch === '{' || ch === '[') {
      const close = ch === '{' ? '}' : ']';
      if (compact[i + 1] === close) { out += ch + close; i++; } else {
        depth++;
        out += `${ch}\n${prefix}${indent.repeat(depth)}`;
      }
    } else if (ch === '}' || ch === ']') {
      depth--;
      out += `\n${prefix}${indent.repeat(depth)}${ch}`;
    } else if (ch === ',') out += `,\n${prefix}${indent.repeat(depth)}`;
    else if (ch === ':') out += ': ';
    else out += ch;
  }
  return out;
}

function marshalWithOptions([value, options]) {
  const name = 'json.marshal_with_options';
  operandOf(name, 2, options, 'object');
  let pretty = null;
  let prefix = '';
  let indent = '\t';
  let given = false;
  for (const [k, v] of options.entries()) {
    if (k === 'pretty') { operandOf(name, 2, v, 'boolean'); pretty = v; } else if (k === 'prefix' || k === 'indent') {
      if (!isString(v)) throw operandError(name, 2, `object key "${k}" must be string`);
      if (k === 'prefix') prefix = v; else indent = v;
      given = true;
    } else throw operandError(name, 2, `object contained unknown key ${JSON.stringify(String(k?.text ?? k))}`);
  }
  if (pretty === null) pretty = given;
  const compact = marshal(value);
  return pretty ? indentJSON(compact, prefix, indent) : compact;
}

defineBuiltin('json.marshal_with_options', { fn: marshalWithOptions });
