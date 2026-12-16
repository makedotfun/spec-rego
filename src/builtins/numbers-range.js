// L040-numbers-range: numbers.range, numbers.range_step.
import { num, isInteger } from '../core/number.js';
import { add, subtract } from './arith.js';
import { defineBuiltin } from '../core/registry.js';
import { operandOf, operandError } from '../core/operands.js';
import { compare, arrayOf } from '../core/value.js';

const LEAF = 'L040-numbers-range';

function range([start, stop]) {
  operandOf('numbers.range', 1, start, 'number');
  operandOf('numbers.range', 2, stop, 'number');
  if (!isInteger(start)) throw operandError('numbers.range', 1, 'must be integer');
  if (!isInteger(stop)) throw operandError('numbers.range', 2, 'must be integer');

  const res = [];
  let curr = start;
  const cmp = compare(start, stop);
  if (cmp <= 0) {
    while (compare(curr, stop) <= 0) {
      res.push(curr);
      curr = add(curr, num(1));
    }
  } else {
    while (compare(curr, stop) >= 0) {
      res.push(curr);
      curr = subtract(curr, num(1));
    }
  }
  return arrayOf(res);
}

function rangeStep([start, stop, step]) {
  operandOf('numbers.range_step', 1, start, 'number');
  operandOf('numbers.range_step', 2, stop, 'number');
  operandOf('numbers.range_step', 3, step, 'number');
  if (!isInteger(start)) throw operandError('numbers.range_step', 1, 'must be integer');
  if (!isInteger(stop)) throw operandError('numbers.range_step', 2, 'must be integer');
  if (!isInteger(step)) throw operandError('numbers.range_step', 3, 'must be integer');

  const s = compare(step, num(0));
  if (s === 0) throw operandError('numbers.range_step', 3, 'step must not be zero');

  const res = [];
  let curr = start;
  if (s > 0) {
    while (compare(curr, stop) <= 0) {
      res.push(curr);
      curr = add(curr, step);
    }
  } else {
    while (compare(curr, stop) >= 0) {
      res.push(curr);
      curr = add(curr, step);
    }
  }
  return arrayOf(res);
}

defineBuiltin('numbers.range', { fn: range });
defineBuiltin('numbers.range_step', { fn: rangeStep });
