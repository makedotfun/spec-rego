// A bit vector as OPA's internal/edittree/bitvector keeps it, which json.patch's array edits track insertions and
// eliminations with. Only its observable behaviour matters here (a bit per index, insert and delete shift the bits
// above), so the bits live in a plain array; reading outside the length is the Go code's "attempted to access
// element outside buffer" panic, which no case can record, so it throws an internal error.
//
// Derived from OPA v1.23.0 internal/edittree/bitvector/bitvector.go (Apache-2.0, Copyright 2023 The OPA Authors).

import { InternalError } from '../../core/errors.js';

export class BitVector {
  #bits;

  constructor(length) {
    this.#bits = new Array(Math.max(length, 0)).fill(0);
  }

  get length() {
    return this.#bits.length;
  }

  #check(i) {
    if (!(i >= 0 && i < this.#bits.length)) throw new InternalError('attempted to access element outside buffer');
  }

  element(i) {
    this.#check(i);
    return this.#bits[i];
  }

  set(bit, i) {
    this.#check(i);
    this.#bits[i] = bit;
  }

  append(bit) {
    this.#bits.push(bit);
  }

  insert(bit, i) {
    this.#check(i);
    this.#bits.splice(i, 0, bit);
  }

  delete(i) {
    this.#check(i);
    this.#bits.splice(i, 1);
  }

  /** How many of the first `n` bits are 0. */
  zeroesBelow(n) {
    let zeroes = 0;
    for (let i = 0; i < n; i++) if (this.element(i) === 0) zeroes++;
    return zeroes;
  }

  /** The index of the n-th (1-based) zero bit, or -1. */
  nthZero(n) {
    let seen = 0;
    for (let i = 0; i < this.#bits.length; i++) {
      if (this.#bits[i] === 0) seen++;
      if (seen === n) return i;
    }
    return -1;
  }
}
