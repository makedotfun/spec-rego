// Behavior checked against Open Policy Agent v1.23.0.
// OPA copyright The OPA Authors, Apache-2.0. See NOTICE.md.
// L066. Format the exact representation supplied by L065: reparsing
// through native numbers would change both decimal spelling and precision.
import { builtinOf, defineBuiltin } from '../core/registry.js';
import { operandError, operandOf } from '../core/operands.js';
import { quote, textOf } from '../core/text.js';
import { typeName } from '../core/value.js';

const NAME = 'json.marshal_with_options';

function settings(options) {
  operandOf(NAME, 2, options, 'object');
  let index = 0;
  for (const [key, val] of options) {
    const cast = 'operand ' + index + ' must be string but got ';
    if (typeof key !== 'string') {
      const reason = 'failed to stringify key ' + textOf(key) + ' at index ' + index;
      throw operandError(NAME, 2, reason + ': ' + cast + typeName(key));
    }
    const label = 'key ' + quote(key) + ' failed cast to ';
    if (key === 'pretty') {
      if (typeof val !== 'boolean') throw operandError(NAME, 2, label + 'bool');
    } else if (key === 'prefix' || key === 'indent') {
      if (typeof val !== 'string') throw operandError(NAME, 2, label + 'string: ' + cast + typeName(val));
    } else {
      throw operandError(NAME, 2, 'object contained unknown key ' + quote(key));
    }
    index++;
  }
  return {
    pretty: options.get('pretty') ?? (options.has('prefix') || options.has('indent')),
    prefix: options.get('prefix') ?? '',
    indent: options.get('indent') ?? '\t',
  };
}

// Skip over whole strings (including escaped quotes). Only punctuation
// outside them changes indentation. The first line also has a prefix.
export function formatCompact(json, { prefix, indent }) {
  const chunks = [prefix];
  let level = 0;
  const newline = () => chunks.push('\n', prefix, indent.repeat(level));
  let start = 0;
  for (let i = 0; i < json.length; ++i) {
    const ch = json[i];
    if (ch === '"') {
      while (++i < json.length && json[i] !== '"') {
        if (json[i] === '\\') ++i;
      }
      continue;
    }
    if (!'[]{}:,'.includes(ch)) continue;
    chunks.push(json.slice(start, i));
    if (ch === '[' || ch === '{') {
      chunks.push(ch);
      if (json[i + 1] === ']' || json[i + 1] === '}') chunks.push(json[++i]);
      else {
        level++;
        newline();
      }
    } else if (ch === ']' || ch === '}') {
      level--;
      newline();
      chunks.push(ch);
    } else if (ch === ':') chunks.push(': ');
    else {
      chunks.push(',');
      newline();
    }
    start = i + 1;
  }
  chunks.push(json.slice(start));
  return chunks.join('');
}

defineBuiltin(NAME, { fn: ([value, options]) => {
  const config = settings(options);
  const text = builtinOf('json.marshal').fn([value]);
  return config.pretty ? formatCompact(text, config) : text;
} });
