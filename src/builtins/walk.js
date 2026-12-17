// L068-walk: walk. Its row is in DESIGN.md "Leaves".
//
// OPA's topdown/walk.go (evalWalk, walk): walk(input) yields [path, value] for every node of the document, the
// document itself first with the empty path [], then depth first the children of each composite: an array by index
// (a number), an object by key and a set by element, each in compare() order. The relation yields one value an
// iteration; the call's output term, an array [path, value], matches each in turn (L005-eval's output argument).

import { num } from '../core/number.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isArray, isObject, isSet } from '../core/value.js';

const EMPTY_PATH = arrayOf([]);

/** The [path, value] pairs under `path`, the node itself first. */
function* walkFrom(value, path) {
  yield arrayOf([path, value]);
  if (isArray(value)) {
    for (let i = 0; i < value.length; i += 1) yield* walkFrom(value[i], arrayOf([...path, num(BigInt(i))]));
    return;
  }
  if (isObject(value)) {
    for (const [key, child] of value.entries()) yield* walkFrom(child, arrayOf([...path, key]));
    return;
  }
  if (isSet(value)) {
    for (const element of value.values()) yield* walkFrom(element, arrayOf([...path, element]));
  }
}

defineBuiltin('walk', { relation: ([value]) => walkFrom(value, EMPTY_PATH) });
