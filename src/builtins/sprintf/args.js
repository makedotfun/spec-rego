// Argument indexing and star width/precision for sprintf.

import { isInteger, toBigInt } from '../../core/number.js';
import { isNumber } from '../../core/value.js';

function bracket(format, i) {
  if (format[i] !== '[') return null;
  const close = format.indexOf(']', i + 1);
  if (close < 0) return { index: -1, end: i + 1, ok: false };
  const text = format.slice(i + 1, close);
  return /^[0-9]+$/.test(text)
    ? { index: Number(text) - 1, end: close + 1, ok: true }
    : { index: -1, end: close + 1, ok: false };
}

function integerArg(value) {
  if (!isNumber(value) || !isInteger(value)) return null;
  const n = toBigInt(value);
  return n === null || n < -1000000n || n > 1000000n ? null : Number(n);
}

function consumeInteger(args, at, spec, width) {
  if (at.index >= args.length) {
    spec[width ? 'badWidth' : 'badPrec'] = true;
    return at.index;
  }
  const value = integerArg(args[at.index]);
  if (value === null) spec[width ? 'badWidth' : 'badPrec'] = true;
  else if (width) {
    spec.width = Math.abs(value);
    if (value < 0) {
      spec.flags.minus = true;
      spec.flags.zero = false;
    }
  } else if (value < 0) spec.badPrec = true;
  else spec.precision = value;
  return at.index + 1;
}

function consumesArgument(spec) {
  return !(spec.missing || spec.explicitBad || spec.verb === undefined || spec.verb === '');
}

export function prepareSpec(format, at, args, initialIndex) {
  let i = at + 1;
  const spec = {
    flags: { minus: false, plus: false, sharp: false, zero: false, space: false },
    width: null,
    precision: null,
    widthStar: false,
    precisionStar: false,
    badWidth: false,
    badPrec: false,
    reordered: false,
  };
  while ('+-#0 '.includes(format[i])) {
    spec.flags[{ '-': 'minus', '+': 'plus', '#': 'sharp', 0: 'zero', ' ': 'space' }[format[i]]] = true;
    i += 1;
  }
  let argIndex = initialIndex;
  let afterIndex = false;
  let goodArg = true;
  const argumentIndex = () => {
    const found = bracket(format, i);
    if (found === null) return;
    spec.reordered = true;
    i = found.end;
    if (found.ok && found.index >= 0 && found.index < args.length) argIndex = found.index;
    else goodArg = false;
    afterIndex = found.ok;
  };
  argumentIndex();
  if (format[i] === '*') {
    spec.widthStar = true;
    i += 1;
    argIndex = consumeInteger(args, { index: argIndex }, spec, true);
    afterIndex = false;
  } else {
    const start = i;
    let width = 0;
    while (/[0-9]/.test(format[i]) && width <= 1000000) {
      width = width * 10 + Number(format[i]);
      i += 1;
    }
    if (i > start && width <= 1000000) {
      spec.width = width;
      if (afterIndex) goodArg = false;
    }
  }
  if (format[i] === '.') {
    i += 1;
    spec.precision = 0;
    if (afterIndex) goodArg = false;
    argumentIndex();
    if (format[i] === '*') {
      spec.precisionStar = true;
      spec.precision = null;
      i += 1;
      argIndex = consumeInteger(args, { index: argIndex }, spec, false);
      afterIndex = false;
    } else {
      const start = i;
      let precision = 0;
      while (/[0-9]/.test(format[i]) && precision <= 1000000) {
        precision = precision * 10 + Number(format[i]);
        i += 1;
      }
      if (i > start && precision <= 1000000) spec.precision = precision;
    }
  }
  if (!afterIndex) argumentIndex();
  spec.verb = format[i];
  spec.end = i + 1;
  spec.inputIndex = argIndex;
  spec.explicitBad = !goodArg;
  spec.missing = goodArg && argIndex >= args.length;
  spec.nextIndex = consumesArgument(spec) ? argIndex + 1 : argIndex;
  return spec;
}
