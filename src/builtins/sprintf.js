// L061. Convert once so that indexed verbs and the extra-argument diagnostic
// agree on the type OPA exposes to the formatter.
import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isNumber } from '../core/value.js';
import { textOf } from '../core/text.js';
import { format } from './sprintf/format.js';

function argument(value) {
  if (typeof value === 'string') return { type: 'string', value };
  if (!isNumber(value)) return { type: 'string', value: textOf(value) };
  const { text } = value;
  if (/[.eE]/.test(text)) {
    const n = Number(text);
    return Number.isFinite(n) ? { type: 'float64', value: n } : { type: 'string', value: text };
  }
  const n = BigInt(text);
  return { type: BigInt.asIntN(64, n) === n ? 'int64' : '*big.Int', value: n };
}

function sprintf([pattern, values], { name }) {
  operandOf(name, 1, pattern, 'string');
  operandOf(name, 2, values, 'array');
  return format(pattern, values.map(argument));
}

defineBuiltin('sprintf', { fn: sprintf });
