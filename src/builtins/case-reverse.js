// L058: OPA uses Go's context-free, single-rune case mappings (Unicode 17).
import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

// Some Node 22 builds ship earlier Unicode data. Supply the new case pairs
// from Unicode 16 and 17, without depending on the host's locale.
const capitals = new Map();
const smalls = new Map();

function pairs(upper, lower, count = 1) {
  for (let i = 0; i < count; i++) {
    const capital = String.fromCodePoint(upper + i);
    const small = String.fromCodePoint(lower + i);
    capitals.set(small, capital);
    smalls.set(capital, small);
  }
}

pairs(0x1c89, 0x1c8a); // Cyrillic Tje
pairs(0xa7cb, 0x0264);
pairs(0xa7dc, 0x019b);
for (let c = 0xa7cc; c <= 0xa7da; c += 2) pairs(c, c + 1);
pairs(0x10d50, 0x10d70, 22); // Garay
pairs(0x16ea0, 0x16ebb, 25); // Beria Erfe

// Full casing expands dotted I and Greek vowels with ypogegrammeni.
// Their simple mappings are one-way; the reverse direction is not implied.
smalls.set('\u0130', 'i');
for (const base of [0x1f80, 0x1f90, 0x1fa0]) {
  for (let c = base; c < base + 8; c++) {
    capitals.set(String.fromCodePoint(c), String.fromCodePoint(c + 8));
  }
}
for (const c of [0x1fb3, 0x1fc3, 0x1ff3]) {
  capitals.set(String.fromCodePoint(c), String.fromCodePoint(c + 9));
}

function simpleUpper(rune) {
  if (capitals.has(rune)) return capitals.get(rune);
  const mapped = rune.toUpperCase();
  // Other expansions (e.g. sharp S and ligatures) have no simple mapping.
  const width = mapped.codePointAt(0) > 0xffff ? 2 : 1;
  return mapped.length === width ? mapped : rune;
}

function simpleLower(rune) {
  return smalls.get(rune) ?? rune.toLowerCase();
}

function transform(name, operation) {
  defineBuiltin(name, {
    fn([text]) {
      operandOf(name, 1, text, 'string');
      return operation(text);
    },
  });
}

transform('lower', text => Array.from(text, simpleLower).join(''));
transform('upper', text => Array.from(text, simpleUpper).join(''));
transform('strings.reverse', text => [...text].reverse().join(''));
