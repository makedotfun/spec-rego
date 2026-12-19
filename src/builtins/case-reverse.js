// L058-case-reverse: lower, upper (Go's per-rune case maps), strings.reverse. Its row is in DESIGN.md "Leaves".
//
// lower and upper are Go's strings.ToLower and strings.ToUpper: each code point is mapped on its own through
// Go's simple case map (unicode.ToLower, unicode.ToUpper), one code point to one code point, with no regard to
// its neighbours. That parts from JavaScript's whole-string case conversion in two places, and both are kept
// Go's way here by mapping code point by code point: a final sigma lowercases to σ, never ς, because no context
// is read; and a character whose full case mapping is several code points, which Go's simple map leaves as it is,
// stands unchanged, so upper("ß") is "ß" (not "SS"), lower("İ") is "İ" (not "i̇") and upper("ﬀ") is "ﬀ". Every
// other character takes the single code point JavaScript's mapping gives it, which is Go's map for the
// characters the two Unicode tables agree on (DESIGN.md "Out of scope").
//
// strings.reverse is the string's code points in reverse order, Go's runes: a surrogate pair stays whole and a
// combining mark moves apart from its base, so reversing "2️⃣" (a digit, a variation selector and a combining
// enclosing keycap) gives the keycap, the selector and the digit. Its operand error names it `reverse`, as OPA
// writes it, not `strings.reverse`. A non-string operand of any of the three is refused with eval_type_error;
// whether that stops the query or only leaves the call undefined is the evaluator's business (DESIGN.md "Builtin
// errors").

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

// `s` with each code point mapped by `map` (a one-code-point case conversion); a mapping to several code
// points is Go's simple map leaving the character as it is, so the character stands.
function mapCase(name, map, [s]) {
  operandOf(name, 1, s, 'string');
  let out = '';
  for (const ch of s) {
    const mapped = map(ch);
    out += [...mapped].length === 1 ? mapped : ch;
  }
  return out;
}

function reverse([s]) {
  operandOf('reverse', 1, s, 'string');
  return [...s].reverse().join('');
}

defineBuiltin('lower', { fn: (args) => mapCase('lower', (ch) => ch.toLowerCase(), args) });
defineBuiltin('upper', { fn: (args) => mapCase('upper', (ch) => ch.toUpperCase(), args) });
defineBuiltin('strings.reverse', { fn: reverse });
