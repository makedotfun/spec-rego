// L039-rounding: abs, ceil, floor, round.
import { num, toFloat, decimalOf } from '../core/number.js';
import { defineBuiltin } from '../core/registry.js';
import { operandOf } from '../core/operands.js';

const LEAF = 'L039-rounding';

function abs([n]) {
  operandOf('abs', 1, n, 'number');
  const d = decimalOf(n);
  if (d.sign >= 0) return n;
  return num(n.text.slice(1));
}

function ceil([n]) {
  operandOf('ceil', 1, n, 'number');
  return num(Math.ceil(toFloat(n)));
}

function floor([n]) {
  operandOf('floor', 1, n, 'number');
  return num(Math.floor(toFloat(n)));
}

function round([n]) {
  operandOf('round', 1, n, 'number');
  return num(Math.round(toFloat(n)));
}

defineBuiltin('abs', { fn: abs });
defineBuiltin('ceil', { fn: ceil });
defineBuiltin('floor', { fn: floor });
defineBuiltin('round', { fn: round });
