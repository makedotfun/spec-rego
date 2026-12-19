// L064-json-patch: json.patch (RFC 6902 over Rego values, sets included), json.pointer_escape.
// Its row is in DESIGN.md "Leaves".
//
// OPA's json.patch applies patches atomically in order; any failure is a builtin error (undefined
// non-strict). Paths: a string pointer ("" is the root, "/a/b" and OPA's slashless "a/b" both walk
// a then b, "~1"->"/" before "~0"->"~") or an array of segment values of any type. An object step
// looks the segment up by value, an array step takes a digit token (no leading zeros) or an integer
// segment as an index ("-" appends, add only), and a set step names the element itself: adding into
// a set requires the final segment to equal the value, and patching inside an element replaces it
// in the set. Extra patch members are ignored; missing op/path/value/from or an unknown op fails.
// Rebuilds are iterative so a deep path cannot overflow the stack; the input is never mutated.

import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, equal, isArray, isNumber, isObject, isSet, isString, objectOf, setOf } from '../core/value.js';

const fail = (msg) => { throw builtinError('json.patch', msg); };

function parsePath(p) {
  if (isString(p)) {
    if (p === '') return [];
    const parts = p.split('/');
    if (parts[0] === '') parts.shift();
    return parts.map((s) => s.replaceAll('~1', '/').replaceAll('~0', '~'));
  }
  if (isArray(p)) return [...p];
  return fail('path must be a string or an array of segments');
}

function arrayIndex(seg, length, allowEnd) {
  let index;
  if (seg === '-') {
    if (!allowEnd) fail('"-" is only valid for add');
    return length;
  }
  if (isString(seg)) {
    if (!/^(0|[1-9][0-9]*)$/.test(seg)) fail(`invalid array index ${JSON.stringify(seg)}`);
    index = BigInt(seg);
  } else if (isNumber(seg)) {
    const m = /^(-?[0-9]+)(?:\.0+)?$/.exec(seg.text);
    if (m === null) fail('invalid array index');
    index = BigInt(m[1]);
  } else fail('invalid array index');
  if (index < 0n || index > BigInt(length) || (!allowEnd && index === BigInt(length))) {
    fail('array index out of bounds');
  }
  return Number(index);
}

function childOf(parent, seg) {
  if (isObject(parent)) {
    if (!parent.has(seg)) fail('path does not exist');
    return parent.get(seg);
  }
  if (isArray(parent)) return parent[arrayIndex(seg, parent.length, false)];
  if (isSet(parent)) {
    for (const v of parent.values()) if (equal(v, seg)) return v;
    fail('path does not exist');
  }
  return fail('path does not exist');
}

function resolve(root, segs) {
  let cur = root;
  for (const seg of segs) cur = childOf(cur, seg);
  return cur;
}

function withChild(parent, seg, child) {
  if (isObject(parent)) return objectOf([...parent.entries()].filter(([k]) => !equal(k, seg)).concat([[seg, child]]));
  if (isArray(parent)) {
    const items = [...parent];
    items[arrayIndex(seg, parent.length, false)] = child;
    return arrayOf(items);
  }
  return setOf([...parent.values()].filter((v) => !equal(v, seg)).concat([child]));
}

function modify(root, segs, finalFn) {
  const frames = [];
  let cur = root;
  for (let i = 0; i < segs.length - 1; i++) {
    const child = childOf(cur, segs[i]);
    frames.push([cur, segs[i]]);
    cur = child;
  }
  let result = finalFn(cur, segs[segs.length - 1]);
  for (let i = frames.length - 1; i >= 0; i--) result = withChild(frames[i][0], frames[i][1], result);
  return result;
}

function addAt(root, segs, value) {
  if (segs.length === 0) return value;
  return modify(root, segs, (parent, seg) => {
    if (isObject(parent)) return objectOf([...parent.entries()].filter(([k]) => !equal(k, seg)).concat([[seg, value]]));
    if (isArray(parent)) {
      const items = [...parent];
      items.splice(arrayIndex(seg, parent.length, true), 0, value);
      return arrayOf(items);
    }
    if (isSet(parent)) {
      if (!equal(seg, value)) fail('set add: path segment must equal the value');
      return setOf([...parent.values(), value]);
    }
    return fail('path does not exist');
  });
}

function removeAt(root, segs) {
  if (segs.length === 0) fail('cannot remove the root');
  return modify(root, segs, (parent, seg) => {
    if (isObject(parent)) {
      if (!parent.has(seg)) fail('path does not exist');
      return objectOf(parent.entries().filter(([k]) => !equal(k, seg)));
    }
    if (isArray(parent)) {
      const items = [...parent];
      items.splice(arrayIndex(seg, parent.length, false), 1);
      return arrayOf(items);
    }
    if (isSet(parent)) {
      if (!parent.has(seg)) fail('path does not exist');
      return setOf(parent.values().filter((v) => !equal(v, seg)));
    }
    return fail('path does not exist');
  });
}

function replaceAt(root, segs, value) {
  if (segs.length === 0) return value;
  return modify(root, segs, (parent, seg) => {
    if (isObject(parent)) {
      if (!parent.has(seg)) fail('path does not exist');
      return objectOf([...parent.entries()].filter(([k]) => !equal(k, seg)).concat([[seg, value]]));
    }
    if (isArray(parent)) {
      const items = [...parent];
      items[arrayIndex(seg, parent.length, false)] = value;
      return arrayOf(items);
    }
    if (isSet(parent)) {
      if (!parent.has(seg)) fail('path does not exist');
      return setOf([...parent.values()].filter((v) => !equal(v, seg)).concat([value]));
    }
    return fail('path does not exist');
  });
}

const OPS = new Set(['add', 'remove', 'replace', 'move', 'copy', 'test']);

function patch([target, patches]) {
  operandOf('json.patch', 2, patches, 'array');
  let doc = target;
  for (const p of patches) {
    if (!isObject(p)) fail('each patch must be an object');
    const op = p.get('op');
    if (!isString(op) || !OPS.has(op)) fail('unrecognized op');
    if (!p.has('path')) fail("missing 'path' parameter");
    const segs = parsePath(p.get('path'));
    if (op === 'add' || op === 'replace' || op === 'test') {
      if (!p.has('value')) fail("missing 'value' parameter");
      const value = p.get('value');
      if (op === 'add') doc = addAt(doc, segs, value);
      else if (op === 'replace') doc = replaceAt(doc, segs, value);
      else if (!equal(resolve(doc, segs), value)) fail('test operation failed');
    } else if (op === 'remove') {
      doc = removeAt(doc, segs);
    } else {
      if (!p.has('from')) fail("missing 'from' parameter");
      const from = parsePath(p.get('from'));
      const value = resolve(doc, from);
      if (op === 'copy') {
        doc = addAt(doc, segs, value);
      } else {
        const same = from.length === segs.length && from.every((s, i) => equal(s, segs[i]));
        if (same) continue;
        if (from.length < segs.length && from.every((s, i) => equal(s, segs[i]))) {
          fail('cannot move a value into its own child');
        }
        doc = addAt(removeAt(doc, from), segs, value);
      }
    }
  }
  return doc;
}

function pointerEscape([token]) {
  operandOf('json.pointer_escape', 1, token, 'string');
  return token.replaceAll('~', '~0').replaceAll('/', '~1');
}

defineBuiltin('json.patch', { fn: patch });
defineBuiltin('json.pointer_escape', { fn: pointerEscape });
