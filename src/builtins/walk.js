// L068-walk: walk: every [path, value] of a document, as a relation. Its row is in DESIGN.md "Leaves".
//
// walk(x) is OPA's one relation builtin: it yields one [path, value] pair for x itself (path []) and one
// for every value nested under it, in pre-order — a node before its children, an array's elements in index
// order, an object's values in the compare() order of their keys and a set's elements in compare() order
// (the orders core/value.js iterates those two in, as OPA does). The path is the array of keys from x down
// to the value: an array index as a number, an object key as itself (any value, its spelling kept), and a
// set element as itself, since a set's key for an element is the element. Only values are walked into: an
// object key that is itself composite appears in paths but its own insides get no pairs of their own, while
// a set element is both key and value, so the walk does descend into it. Scalars (null, a boolean, a
// number, a string) and empty collections yield just their own pair. Every occurrence yields, duplicates
// included: walk([1, 1]) yields [[], [1, 1]], [[0], 1] and [[1], 1].
//
// The catalogue declares the operand `any`, so no operand is refused and walk never throws: an undefined
// operand is undefined before the call, as for every builtin, and matching the output — a variable, a
// [path, value] pattern, a partly ground path, a wildcard, a ground pair — is the evaluator's, which
// unifies each yielded pair against it. Each pair and each path is a fresh array, so a path collected
// early is never overwritten by a later step of the walk.
//
// The traversal is an explicit stack of frames rather than recursion, so a document nested deeper than
// the call stack still walks, and it is lazy one child at a time: a frame's next child is only taken once
// the consumer asks past the child before it, so a consumer that stops early (a first match, a negation)
// pays for no more of the document than it read.

import { num } from '../core/number.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isArray, isObject, isSet } from '../core/value.js';

// How many children `value` has: an array's elements, an object's entries, a set's elements, and none
// for a scalar.
function childCount(value) {
  if (isArray(value)) return value.length;
  if (isObject(value) || isSet(value)) return value.size;
  return 0;
}

// The [key, value] of `value`'s child number `i`, in walk order. An object's entries() and a set's
// values() already iterate in compare() order, and both answer the same cached array each time.
function childAt(value, i) {
  if (isArray(value)) return [num(i), value[i]];
  if (isObject(value)) return value.entries()[i];
  const element = value.values()[i];
  return [element, element];
}

// The path of a stack frame: the keys from the root down to it, root first. A frame is {value, parent,
// key, next, entered}, the root's parent null and its key unused; holding the chain rather than a copied
// path per frame keeps the stack small, and the path array is built once, for the pair being yielded.
function pathOf(frame) {
  const keys = [];
  for (let at = frame; at.parent !== null; at = at.parent) keys.push(at.key);
  return arrayOf(keys.reverse());
}

// walk(x): every [path, value] of x, pre-order, as DESIGN.md "Builtins" gives a relation: an iterable of
// results, each matched against the call's output argument by the evaluator. A frame yields its own pair
// when it is first reached (`entered`), then takes its children one at a time (`next`), then is popped.
function* walkRelation([root]) {
  const stack = [{ value: root, parent: null, key: null, next: 0, entered: false }];
  while (stack.length > 0) {
    const frame = stack[stack.length - 1];
    if (!frame.entered) {
      frame.entered = true;
      yield arrayOf([pathOf(frame), frame.value]);
    } else if (frame.next < childCount(frame.value)) {
      const [key, child] = childAt(frame.value, frame.next);
      frame.next += 1;
      stack.push({ value: child, parent: frame, key, next: 0, entered: false });
    } else {
      stack.pop();
    }
  }
}

defineBuiltin('walk', { relation: walkRelation });
