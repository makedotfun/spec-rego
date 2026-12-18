// L061-sprintf. OPA v1.23.0 v1/topdown/strings.go, builtinSprintf, adapted to JS.
// Copyright 2016 The OPA Authors. Apache License 2.0 (see NOTICE.md).
// A dot or exponent selects float64 even for an integral value. ParseFloat overflow falls back to
// the original text. The only other numeric types exposed by the variadic call are int64 and *big.Int.
import { toFloat } from '../core/number.js';
import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { textOf } from '../core/text.js';
import { isNumber } from '../core/value.js';
import { format } from './sprintf/scan.js';

// JavaScript has no native Go pointer. Allocate opaque identities per evaluation, one per
// converted big.Int. Repeated indexes reuse the same argument, separate calls allocate anew.
const identities = new WeakMap();

function argument(value, ctx) {
  if (typeof value === 'string') return { type: 'string', value };
  if (!isNumber(value)) return { type: 'string', value: textOf(value) };
  if (/[.eE]/.test(value.text)) {
    const f = toFloat(value);
    return Number.isFinite(f) ? { type: 'float64', value: f } : { type: 'string', value: value.text };
  }
  // An annotation's .nan or .inf: no integer reads it, so its text is the argument.
  if (!/\d/.test(value.text)) return { type: 'string', value: value.text };
  const n = BigInt(value.text);
  if (BigInt.asIntN(64, n) === n) return { type: 'int64', value: n };
  const identity = (identities.get(ctx) ?? 0n) + 1n;
  identities.set(ctx, identity);
  return { type: '*big.Int', value: n, identity };
}

function sprintf([pattern, values], { ctx }) {
  operandOf('sprintf', 1, pattern, 'string');
  operandOf('sprintf', 2, values, 'array');
  const args = values.map(v => argument(v, ctx));
  if (pattern === '%d' && args.length === 1 && args[0].type === 'int64') return String(args[0].value);
  return format(pattern, args);
}

defineBuiltin('sprintf', { fn: sprintf });
