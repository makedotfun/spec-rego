// L066-json-marshal-options: json.marshal_with_options (DESIGN.md "Leaves"): json.marshal's JSON text, laid out as
// OPA v1.23.0 lays it out for the options object. "pretty" (a boolean) turns the layout on or off; "prefix" and
// "indent" (strings) are what Go's json.MarshalIndent puts before every line and repeats per nesting level, the
// indent defaulting to a tab. Giving a prefix or an indent without "pretty" turns pretty on; "pretty": false writes
// the compact text and ignores both. An options object OPA refuses (not an object, a non-string key, an unknown key,
// a value of the wrong type) is refused here with OPA's own eval_type_error, keys taken in OPA's order.

import { CODES, regoError } from '../core/errors.js';
import { defineBuiltin } from '../core/registry.js';
import { quote as goQuote, textOf } from '../core/text.js';
import { compareStrings, isArray, isBoolean, isObject, isSet, isString, typeName } from '../core/value.js';

const NAME = 'json.marshal_with_options';
const fail = (message) => {
  throw regoError(CODES.evalType, `${NAME}: ${message}`);
};

// The options read off `options`, OPA's refusals in OPA's order: entries in compare() order, so a non-string key or
// an unknown key is reported where it sorts, before any later key is looked at.
function readOptions(options) {
  if (!isObject(options)) fail(`operand 2 must be object but got ${typeName(options)}`);
  let pretty;
  let prefix = '';
  let indent = '\t';
  let laidOut = false;
  options.entries().forEach(([key, value], index) => {
    if (!isString(key)) {
      fail(`operand 2 failed to stringify key ${textOf(key)} at index ${index}: `
        + `operand 0 must be string but got ${typeName(key)}`);
    }
    if (key === 'pretty') {
      if (!isBoolean(value)) fail('operand 2 key "pretty" failed cast to bool');
      pretty = value;
    } else if (key === 'prefix' || key === 'indent') {
      if (!isString(value)) {
        fail(`operand 2 key "${key}" failed cast to string: operand 0 must be string but got ${typeName(value)}`);
      }
      if (key === 'prefix') prefix = value;
      else indent = value;
      laidOut = true;
    } else {
      fail(`operand 2 object contained unknown key ${goQuote(key)}`);
    }
  });
  return { pretty: pretty ?? laidOut, prefix, indent };
}

// A string as Go's HTML-safe JSON encoder quotes it: JSON's own escapes, and <, >, &, U+2028, U+2029 as \uXXXX.
const HTML_ESCAPES = { '<': '\\u003c', '>': '\\u003e', '&': '\\u0026', '\u2028': '\\u2028', '\u2029': '\\u2029' };
const quoted = (s) => JSON.stringify(s).replace(/[<>&\u2028\u2029]/g, (ch) => HTML_ESCAPES[ch]);

// An object's [name, value] pairs in written order: a string key is itself, any other key its compact JSON text,
// and the names sort by code point.
function namedEntries(obj) {
  const named = obj.entries().map(([k, v]) => [isString(k) ? k : write(k, null), v]);
  named.sort((a, b) => compareStrings(a[0], b[0]));
  return named;
}

// The JSON text of `root`: compact when `layout` is null, else laid out with its prefix and indent the way Go's
// MarshalIndent writes it (empty arrays and objects stay inline, a member sits on its own line one indent deeper
// than its brackets, an object's name and value are split by ": "). An explicit stack, so a value nested thousands
// of levels deep writes without running out of call stack.
function write(root, layout) {
  const parts = [];
  const stack = [{ value: root, depth: 0 }];
  const line = (depth) => `\n${layout.prefix}${layout.indent.repeat(depth)}`;
  while (stack.length > 0) {
    const item = stack.pop();
    if (typeof item === 'string') {
      parts.push(item);
      continue;
    }
    const { value, depth } = item;
    if (isString(value)) parts.push(quoted(value));
    else if (value === null || isBoolean(value)) parts.push(String(value));
    else if (!isArray(value) && !isSet(value) && !isObject(value)) parts.push(value.text);
    else {
      const object = isObject(value);
      const members = object ? namedEntries(value) : (isSet(value) ? value.values() : value);
      const [open, close] = object ? ['{', '}'] : ['[', ']'];
      if (members.length === 0) {
        parts.push(open + close);
        continue;
      }
      // Pushed so they pop in written order: the closing bracket (on its own line when laid out) first.
      stack.push(layout === null ? close : line(depth) + close);
      for (let i = members.length - 1; i >= 0; i -= 1) {
        const member = object ? members[i][1] : members[i];
        stack.push({ value: member, depth: depth + 1 });
        if (object) stack.push(`${quoted(members[i][0])}${layout === null ? ':' : ': '}`);
        if (layout !== null) stack.push(line(depth + 1));
        if (i > 0) stack.push(',');
      }
      stack.push(open);
    }
  }
  return parts.join('');
}

defineBuiltin(NAME, {
  fn: ([value, options]) => {
    const { pretty, prefix, indent } = readOptions(options);
    return pretty ? prefix + write(value, { prefix, indent }) : write(value, null);
  },
});
