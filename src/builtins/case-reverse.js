// L058-case-reverse: lower, upper (Go's per-rune case maps), strings.reverse.
import { defineBuiltin } from '../core/registry.js';
import { operandOf } from '../core/operands.js';

// Go maps one rune to one rune (unicode.ToLower/ToUpper); a JS mapping of a
// character to several code points is a special casing Go does not do.
function mapCase(s, upper) {
  let out = '';
  for (const ch of s) {
    const mapped = upper ? ch.toUpperCase() : ch.toLowerCase();
    out += [...mapped].length === 1 ? mapped : ch;
  }
  return out;
}

defineBuiltin('lower', {
  fn: ([s]) => {
    operandOf('lower', 1, s, 'string');
    return mapCase(s, false);
  },
});
defineBuiltin('upper', {
  fn: ([s]) => {
    operandOf('upper', 1, s, 'string');
    return mapCase(s, true);
  },
});
defineBuiltin('strings.reverse', {
  fn: ([s]) => {
    // OPA's error names this builtin "reverse".
    operandOf('reverse', 1, s, 'string');
    return [...s].reverse().join('');
  },
});
