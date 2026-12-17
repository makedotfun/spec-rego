// L064-json-patch: json.patch (RFC 6902 over Rego values, sets included), json.pointer_escape. Its row is in
// DESIGN.md "Leaves".
//
// OPA's topdown json.patch applies each operation in turn to the document the previous one left, atomically: any
// failure is a builtin error and the call is undefined (or, strict, the query's error). A path is either a string
// or an array of tokens. A string path is split on "/" (a leading "/" contributes no token, so "" is the whole
// document, "/" the empty-string key, and "foo/bar" and "/foo/bar" are the same path), and each segment is
// unescaped as a JSON Pointer reference token ("~1" is "/", then "~0" is "~"; any other "~" stands). The
// segments stay strings: "1" is the object key "1", and only against an array is a segment read as an index.
// An array path's elements are the tokens themselves, of any type, which is how a set element or a non-string
// object key is addressed; against an array a number token is the index.
//
// Against an object a token is a key: add sets it (replacing any value there), remove/replace/test need it
// present. Against an array a token is an index -- a string of digits with no leading zero, or an integer
// number -- add inserts at it (the length itself, or "-", appends), the others need the element present.
// Against a set a token is an element: remove/replace/test need it present, replace swaps it for the value, and
// add needs the value to be the token itself, the set then holding it. A token against a scalar, a missing
// intermediate token, and removing the whole document all fail; add/replace/test at the empty path act on the
// whole document. move is remove then add (so moving within an array shifts as the removal leaves it, and a
// value cannot move into its own child), copy is add of the value at "from". Extra members of an operation
// object are ignored.
//
// json.pointer_escape is the inverse of the segment unescaping: "~" becomes "~0" and "/" becomes "~1".

import { toBigInt } from '../core/number.js';
import { builtinError, operandElementError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { textOf } from '../core/text.js';
import { arrayOf, equal, isArray, isNumber, isObject, isSet, objectOf, setOf } from '../core/value.js';

const NAME = 'json.patch';

function fail(message) {
  throw builtinError(NAME, message);
}

// The tokens of a "path" or "from" value: a string split and unescaped, an array taken as it stands.
function parsePath(value, field) {
  if (typeof value === 'string') {
    if (value === '') return [];
    const segments = value.split('/');
    if (segments[0] === '') segments.shift();
    return segments.map((s) => s.replaceAll('~1', '/').replaceAll('~0', '~'));
  }
  if (isArray(value)) return [...value];
  return fail(`'${field}' must be a string or an array`);
}

// The array index a token names in an array of `length`, or a failure. `append` (add's last token) also allows
// the length itself and "-".
function arrayIndex(token, length, append) {
  if (token === '-' && append) return length;
  let index = null;
  if (typeof token === 'string' && /^(?:0|[1-9][0-9]*)$/.test(token)) index = BigInt(token);
  else if (isNumber(token)) index = toBigInt(token);
  if (index === null || index < 0n) fail(`invalid array index: ${textOf(token)}`);
  if (index > BigInt(append ? length : length - 1)) fail('array index out of bounds');
  return Number(index);
}

// The value a token selects in `node`, or a failure when there is none: an object's value under the key, an
// array's element, a set's element itself.
function childOf(node, token) {
  if (isObject(node)) {
    if (!node.has(token)) fail('path does not exist');
    return node.get(token);
  }
  if (isArray(node)) return node[arrayIndex(token, node.length, false)];
  if (isSet(node)) {
    const found = node.values().find((v) => equal(v, token));
    if (found === undefined) fail('path does not exist');
    return found;
  }
  return fail('path does not exist');
}

function valueAt(doc, tokens) {
  return tokens.reduce(childOf, doc);
}

// `node` with its `token` child replaced by `child` (the child is known to exist).
function withChild(node, token, child) {
  if (isObject(node)) return objectOf(node.entries().map(([k, v]) => [k, equal(k, token) ? child : v]));
  if (isArray(node)) {
    const index = arrayIndex(token, node.length, false);
    return arrayOf(node.map((v, i) => (i === index ? child : v)));
  }
  return setOf(node.values().map((v) => (equal(v, token) ? child : v)));
}

// One operation at the last token: `action` is add, remove or replace, on `node` as the parent.
function atLast(node, token, action, value) {
  if (isObject(node)) {
    if (action === 'add') return objectOf([...node.entries(), [token, value]]);
    if (!node.has(token)) fail('path does not exist');
    if (action === 'remove') return objectOf(node.entries().filter(([k]) => !equal(k, token)));
    return withChild(node, token, value);
  }
  if (isArray(node)) {
    const index = arrayIndex(token, node.length, action === 'add');
    const items = [...node];
    if (action === 'add') items.splice(index, 0, value);
    else if (action === 'remove') items.splice(index, 1);
    else items[index] = value;
    return arrayOf(items);
  }
  if (isSet(node)) {
    if (action === 'add') {
      if (!equal(token, value)) fail('value does not match the set element named by the path');
      return setOf([...node.values(), value]);
    }
    if (!node.has(token)) fail('path does not exist');
    if (action === 'remove') return setOf(node.values().filter((v) => !equal(v, token)));
    return withChild(node, token, value);
  }
  return fail('path does not exist');
}

// `doc` with add/remove/replace of `value` at `tokens` applied, or a failure.
function modify(doc, tokens, action, value) {
  if (tokens.length === 0) {
    if (action === 'remove') fail('cannot remove the whole document');
    return value;
  }
  const [token, ...rest] = tokens;
  if (rest.length === 0) return atLast(doc, token, action, value);
  return withChild(doc, token, modify(childOf(doc, token), rest, action, value));
}

const sameTokens = (a, b) => a.length === b.length && a.every((t, i) => equal(t, b[i]));
const isPrefix = (a, b) => a.length < b.length && a.every((t, i) => equal(t, b[i]));

// The member `field` of an operation object, or a failure when it is absent.
function member(patch, field) {
  if (!patch.has(field)) fail(`missing '${field}' field`);
  return patch.get(field);
}

// `doc` with one operation object applied, or a failure.
function applyOne(doc, patches, patch) {
  if (!isObject(patch)) throw operandElementError(NAME, 2, patches, patch, 'object');
  const op = member(patch, 'op');
  if (typeof op !== 'string') fail("'op' field must be a string");
  const path = parsePath(member(patch, 'path'), 'path');
  if (op === 'add' || op === 'replace') return modify(doc, path, op, member(patch, 'value'));
  if (op === 'remove') return modify(doc, path, op, null);
  if (op === 'test') {
    const value = member(patch, 'value');
    if (!equal(valueAt(doc, path), value)) fail('test operation failed');
    return doc;
  }
  if (op === 'copy' || op === 'move') {
    const from = parsePath(member(patch, 'from'), 'from');
    const value = valueAt(doc, from);
    if (op === 'copy') return modify(doc, path, 'add', value);
    if (sameTokens(from, path)) return doc;
    if (isPrefix(from, path)) fail('cannot move a value into its own child');
    return modify(modify(doc, from, 'remove', null), path, 'add', value);
  }
  return fail(`unknown op: ${op}`);
}

function jsonPatch([doc, patches]) {
  operandOf(NAME, 2, patches, 'array');
  return patches.reduce((current, patch) => applyOne(current, patches, patch), doc);
}

function pointerEscape([token]) {
  operandOf('json.pointer_escape', 1, token, 'string');
  return token.replaceAll('~', '~0').replaceAll('/', '~1');
}

defineBuiltin('json.patch', { fn: jsonPatch });
defineBuiltin('json.pointer_escape', { fn: pointerEscape });
