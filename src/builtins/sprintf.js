// L061-sprintf: sprintf(format, values) (DESIGN.md "Leaves"), as OPA v1.23.0's topdown/strings.go builtinSprintf
// has it: each value becomes a Go argument, then Go's fmt.Sprintf writes the text (sprintf/printf.js). A number
// whose text has a point or an exponent is a float64 (its text as a string when no float64 holds it); any other
// number is an int64, or a *big.Int past int64; a string stays a string; any other value is its Rego text, a string.
// So 1.0 is a float64 and prints as 1 under %v, and [1.0] is the string "[1.0]".

import { RegoNumber } from '../core/number.js';
import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { textOf } from '../core/text.js';
import { sprintfGo } from './sprintf/printf.js';

const NAME = 'sprintf';
const INT64_MIN = -(2n ** 63n);
const INT64_MAX = 2n ** 63n - 1n;

/** The Go argument OPA makes of the Rego value `v`. */
function goArg(v) {
  if (v instanceof RegoNumber) {
    const text = v.text;
    if (/[.eE]/.test(text)) {
      const x = Number(text);
      return Number.isFinite(x) ? { type: 'float64', v: x } : { type: 'string', v: text };
    }
    const n = BigInt(text);
    return { type: n >= INT64_MIN && n <= INT64_MAX ? 'int64' : '*big.Int', v: n };
  }
  if (typeof v === 'string') return { type: 'string', v };
  return { type: 'string', v: textOf(v) };
}

defineBuiltin(NAME, {
  fn: ([format, values]) => {
    const s = operandOf(NAME, 1, format, 'string');
    const a = operandOf(NAME, 2, values, 'array');
    return sprintfGo(s, a.map(goArg));
  },
});
