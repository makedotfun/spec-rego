// L066-json-marshal-options: json.marshal_with_options: prefix, indent, pretty. Its row is in
// DESIGN.md "Leaves".
//
// OPA's v1/topdown/encoding.go (builtinJSONMarshalWithOpts), copyright The OPA Authors, Apache
// License 2.0 (NOTICE.md). Operand 2 is an object whose keys, read in compare() order with a
// counter idx from 0, are prefix (string), indent (string) and pretty (boolean). Naming prefix
// or indent asks for pretty output unless pretty itself is given; pretty false wins. Option
// errors quote the key in Go style and report the operand position idx (0 for the first key).
// A pretty result is json.MarshalIndent's text with the prefix also before its first line.

import { operandError, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { quote, textOf } from '../core/text.js';
import { isBoolean, isObject, isString, typeName } from '../core/value.js';
import { marshal } from './json-marshal.js';
import { formatJson } from './json-marshal-options/format.js';

function castString(key, value, idx) {
  if (!isString(value)) {
    throw operandError(
      'json.marshal_with_options',
      2,
      `key ${quote(key)} failed cast to string: operand ${idx} must be string but got ${typeName(value)}`,
    );
  }
  return value;
}

function readOptions(options) {
  const settings = { prefix: '', indent: '\t', implicit: false, explicit: false, pretty: false };
  let idx = 0;
  for (const [keyValue, value] of options.entries()) {
    if (!isString(keyValue)) {
      const inner = `operand ${idx} must be string but got ${typeName(keyValue)}`;
      throw operandError('json.marshal_with_options', 2, `failed to stringify key ${textOf(keyValue)} at index ${idx}: ${inner}`);
    }
    const key = keyValue;
    if (key === 'prefix') {
      settings.prefix = castString(key, value, idx);
      settings.implicit = true;
    } else if (key === 'indent') {
      settings.indent = castString(key, value, idx);
      settings.implicit = true;
    } else if (key === 'pretty') {
      settings.explicit = true;
      if (!isBoolean(value)) throw operandError('json.marshal_with_options', 2, `key ${quote(key)} failed cast to bool`);
      settings.pretty = value;
    } else {
      throw operandError('json.marshal_with_options', 2, `object contained unknown key ${quote(key)}`);
    }
    idx += 1;
  }
  if (!settings.explicit) settings.pretty = settings.implicit;
  return settings;
}

defineBuiltin('json.marshal_with_options', {
  fn: ([value, options]) => {
    if (!isObject(options)) throw operandTypeError('json.marshal_with_options', 2, options, 'object');
    const text = marshal(value);
    const settings = readOptions(options);
    if (!settings.pretty) return text;
    return settings.prefix + formatJson(text, settings.prefix, settings.indent);
  },
});
