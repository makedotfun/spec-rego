// Go's slices.SortFunc (slices/zsortanyfunc.go, generated with sort/zsortfunc.go from one template): pattern-defeating
// quicksort. It is not stable, so of two elements that compare equal but are spelled apart (1 and 1.0) the order it
// leaves is the algorithm's own; this is a step-for-step port, so it leaves the same one. `less(x, y)` is cmp < 0.

// Copyright 2009 The Go Authors. Ported under Go's BSD-style licence, whose full text is in ./go-licence.js.

import './go-licence.js';

const MAX_INSERTION = 12;
const SHORTEST_NINTHER = 50;
const MAX_SWAPS = 4 * 3;
const MAX_STEPS = 5;
const SHORTEST_SHIFTING = 50;
const INCREASING = 1;
const DECREASING = 2;

const bitsLen = (n) => (n === 0 ? 0 : n.toString(2).length);

function makeData(items, less) {
  return {
    less: (i, j) => less(items[i], items[j]),
    swap: (i, j) => {
      const t = items[i];
      items[i] = items[j];
      items[j] = t;
    },
  };
}

function insertionSort(d, a, b) {
  for (let i = a + 1; i < b; i++) {
    for (let j = i; j > a && d.less(j, j - 1); j--) d.swap(j, j - 1);
  }
}

function siftDown(d, lo, hi, first) {
  let root = lo;
  for (;;) {
    let child = 2 * root + 1;
    if (child >= hi) return;
    if (child + 1 < hi && d.less(first + child, first + child + 1)) child++;
    if (!d.less(first + root, first + child)) return;
    d.swap(first + root, first + child);
    root = child;
  }
}

function heapSort(d, a, b) {
  const hi = b - a;
  for (let i = Math.floor((hi - 1) / 2); i >= 0; i--) siftDown(d, i, hi, a);
  for (let i = hi - 1; i >= 0; i--) {
    d.swap(a, a + i);
    siftDown(d, 0, i, a);
  }
}

function partition(d, a, b, pivot) {
  d.swap(a, pivot);
  let i = a + 1;
  let j = b - 1;
  while (i <= j && d.less(i, a)) i++;
  while (i <= j && !d.less(j, a)) j--;
  if (i > j) {
    d.swap(j, a);
    return [j, true];
  }
  d.swap(i++, j--);
  for (;;) {
    while (i <= j && d.less(i, a)) i++;
    while (i <= j && !d.less(j, a)) j--;
    if (i > j) break;
    d.swap(i++, j--);
  }
  d.swap(j, a);
  return [j, false];
}

function partitionEqual(d, a, b, pivot) {
  d.swap(a, pivot);
  let i = a + 1;
  let j = b - 1;
  for (;;) {
    while (i <= j && !d.less(a, i)) i++;
    while (i <= j && d.less(a, j)) j--;
    if (i > j) break;
    d.swap(i++, j--);
  }
  return i;
}

function shiftAround(d, a, b, i) {
  if (i - a >= 2) {
    for (let j = i - 1; j >= 1; j--) {
      if (!d.less(j, j - 1)) break;
      d.swap(j, j - 1);
    }
  }
  if (b - i >= 2) {
    for (let j = i + 1; j < b; j++) {
      if (!d.less(j, j - 1)) break;
      d.swap(j, j - 1);
    }
  }
}

function partialInsertionSort(d, a, b) {
  let i = a + 1;
  for (let step = 0; step < MAX_STEPS; step++) {
    while (i < b && !d.less(i, i - 1)) i++;
    if (i === b) return true;
    if (b - a < SHORTEST_SHIFTING) return false;
    d.swap(i, i - 1);
    shiftAround(d, a, b, i);
  }
  return false;
}

function breakPatterns(d, a, b) {
  const length = b - a;
  if (length < 8) return;
  let random = BigInt(length);
  const mask = BigInt((2 ** bitsLen(length)) - 1);
  // slices' xorshift (13, 7, 17), not package sort's (13, 17, 5).
  const start = a + Math.floor(length / 4) * 2 - 1;
  for (let idx = start; idx <= start + 2; idx++) {
    random = BigInt.asUintN(64, random ^ (random << 13n));
    random ^= random >> 7n;
    random = BigInt.asUintN(64, random ^ (random << 17n));
    let other = Number(random & mask);
    if (other >= length) other -= length;
    d.swap(idx, a + other);
  }
}

// order2 then median: the index of the middle of three, counting the swaps the ordering made.
function median(d, a, b, c, swaps) {
  const order = (p, q) => {
    if (d.less(q, p)) {
      swaps.n++;
      return [q, p];
    }
    return [p, q];
  };
  const [x, y] = order(a, b);
  const [m] = order(y, c);
  return order(x, m)[1];
}

function choosePivot(d, a, b) {
  const l = b - a;
  const swaps = { n: 0 };
  let i = a + Math.floor(l / 4);
  let j = a + Math.floor(l / 4) * 2;
  let k = a + Math.floor(l / 4) * 3;
  if (l >= 8) {
    if (l >= SHORTEST_NINTHER) {
      i = median(d, i - 1, i, i + 1, swaps);
      j = median(d, j - 1, j, j + 1, swaps);
      k = median(d, k - 1, k, k + 1, swaps);
    }
    j = median(d, i, j, k, swaps);
  }
  if (swaps.n === 0) return [j, INCREASING];
  return [j, swaps.n === MAX_SWAPS ? DECREASING : 0];
}

function reverseRange(d, a, b) {
  for (let i = a, j = b - 1; i < j; i++, j--) d.swap(i, j);
}

function pdqsort(d, lo, hi, depth) {
  let [a, b, limit] = [lo, hi, depth];
  let wasBalanced = true;
  let wasPartitioned = true;
  for (;;) {
    const length = b - a;
    if (length <= MAX_INSERTION) return insertionSort(d, a, b);
    if (limit === 0) return heapSort(d, a, b);
    if (!wasBalanced) {
      breakPatterns(d, a, b);
      limit--;
    }
    let [pivot, hint] = choosePivot(d, a, b);
    if (hint === DECREASING) {
      reverseRange(d, a, b);
      pivot = b - 1 - (pivot - a);
      hint = INCREASING;
    }
    if (wasBalanced && wasPartitioned && hint === INCREASING && partialInsertionSort(d, a, b)) return undefined;
    if (a > 0 && !d.less(a - 1, pivot)) {
      a = partitionEqual(d, a, b, pivot);
      continue;
    }
    const [mid, already] = partition(d, a, b, pivot);
    wasPartitioned = already;
    const threshold = Math.floor(length / 8);
    if (mid - a < b - mid) {
      wasBalanced = mid - a >= threshold;
      pdqsort(d, a, mid, limit);
      a = mid + 1;
    } else {
      wasBalanced = b - mid >= threshold;
      pdqsort(d, mid + 1, b, limit);
      b = mid;
    }
  }
}

/** A sorted copy of `items` as slices.SortFunc(items, cmp) leaves them. */
export function sortFunc(items, cmp) {
  const out = [...items];
  pdqsort(makeData(out, (x, y) => cmp(x, y) < 0), 0, out.length, bitsLen(out.length));
  return out;
}
