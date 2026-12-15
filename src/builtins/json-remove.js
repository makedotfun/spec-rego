// L063-json-remove: json.remove. Its row is in DESIGN.md "Leaves".
//
// OPA's topdown/json.go: the paths operand is a set or array whose elements are slash-separated string
// paths or arrays of path segments (strings, or numbers for array indices / numeric keys). The paths
// form a tree; walking the value against it drops every subtree a path ends at. A segment that names an array element is its index, and the
// surviving elements close ranks. A path that does not resolve changes nothing. The input value is never mutated: kept
// subtrees are shared, rebuilt containers are fresh.

import { operandError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isArray, isNumber, isObject, objectOf, typeName } from '../core/value.js';

const NAME = 'json.remove';

// A path tree node: `end` when a path stops here, children by segment. String and number spellings of
// the same segment ("1" from a slash path, 1 from a segment array) share one child.
function node() {
  return { end: false, children: new Map() };
}

function parsePaths(paths) {
  operandOf(NAME, 2, paths, 'set', 'array');
  const root = node();
  for (const path of paths) {
    let segments;
    if (typeof path === 'string') {
      segments = path.split('/');
    } else if (isArray(path)) {
      segments = path;
      for (const seg of segments) {
        if (typeof seg !== 'string' && !isNumber(seg)) {
          throw operandError(NAME, 2, `must be one of {set, array} containing string paths or array of path segments but got ${typeName(seg)}`);
        }
      }
    } else {
      throw operandError(NAME, 2, `must be one of {set, array} containing string paths or array of path segments but got ${typeName(path)}`);
    }
    let cur = root;
    for (const seg of segments) {
      const key = typeof seg === 'string' ? seg : seg.text;
      if (!cur.children.has(key)) cur.children.set(key, node());
      cur = cur.children.get(key);
    }
    cur.end = true;
  }
  return root;
}

// The child of `tree` naming object key `key`, or undefined. A string segment also names a number key
// with that spelling, and a number segment a string key.
function childForKey(tree, key) {
  if (typeof key === 'string') return tree.children.get(key);
  if (isNumber(key)) return tree.children.get(key.text);
  return undefined;
}

// The child of `tree` naming array index `i`, or undefined.
function childForIndex(tree, i) {
  return tree.children.get(String(i));
}

const DROP = Symbol('drop');

// The value with every path in `tree` removed, or DROP when a path ends at this value.
function remove(value, tree) {
  if (tree.end) return DROP;
  if (tree.children.size === 0) return value;
  if (isObject(value)) {
    const pairs = [];
    for (const [key, val] of value.entries()) {
      const child = childForKey(tree, key);
      if (child === undefined) {
        pairs.push([key, val]);
      } else {
        const kept = remove(val, child);
        if (kept !== DROP) pairs.push([key, kept]);
      }
    }
    return objectOf(pairs);
  }
  if (isArray(value)) {
    const items = [];
    value.forEach((val, i) => {
      const child = childForIndex(tree, i);
      if (child === undefined) {
        items.push(val);
      } else {
        const kept = remove(val, child);
        if (kept !== DROP) items.push(kept);
      }
    });
    return arrayOf(items);
  }
  return value;
}

defineBuiltin(NAME, {
  fn: ([value, paths]) => {
    operandOf(NAME, 1, value, 'object');
    const tree = parsePaths(paths);
    const kept = remove(value, tree);
    return kept === DROP ? objectOf() : kept;
  },
});

