// L058. OPA v1.23.0 v1/topdown/strings.go. Copyright 2016 The OPA Authors.
// Apache-2.0, see NOTICE.md.
import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

// Node 22.18 has Unicode 16. OPA v1.23.0 also maps the three Latin pairs
// and the Beria Erfe alphabet introduced in Unicode 17.
function latinPair(n) {
  return n === 0xa7ce || n === 0xa7d2 || n === 0xa7d4;
}

// Go maps each rune independently. JS full case conversion expands some
// runes. Only U+0130 has a multi-code-point lowercase form.
function lower(ch) {
  const n = ch.codePointAt(0);
  if (latinPair(n)) return String.fromCodePoint(n + 1);
  if (n >= 0x16ea0 && n <= 0x16eb8) return String.fromCodePoint(n + 27);
  return ch === '\u0130' ? 'i' : ch.toLowerCase();
}

function upper(ch) {
  const n = ch.codePointAt(0);
  if (latinPair(n - 1)) return String.fromCodePoint(n - 1);
  if (n >= 0x16ebb && n <= 0x16ed3) return String.fromCodePoint(n - 27);
  const s = ch.toUpperCase();
  if (s.length === 1 || [...s].length === 1) return s;
  // Greek vowels with iota subscript have a single capital counterpart
  // even though full uppercasing writes a separate capital iota.
  if (n >= 0x1f80 && n <= 0x1faf) return String.fromCodePoint(n | 8);
  if (n === 0x1fb3 || n === 0x1fc3 || n === 0x1ff3) return String.fromCodePoint(n + 9);
  return ch;
}

const reverse = (s) => [...s].reverse().join('');
const mapCase = (f) => (s) => Array.from(s, f).join('');

for (const [name, transform] of [['strings.reverse', reverse], ['lower', mapCase(lower)], ['upper', mapCase(upper)]]) {
  defineBuiltin(name, { fn: ([s]) => transform(operandOf(name, 1, s, 'string')) });
}
