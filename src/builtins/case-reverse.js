// L058-case-reverse: lower, upper (Go's per-rune case maps), strings.reverse.
// Matches OPA v1.23.0 (v1/topdown/strings.go: builtinLower, builtinUpper, builtinReverse).

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

function isSingleRune(s) {
  if (s.length === 1) return true;
  return s.length === 2 && s.codePointAt(0) > 0xffff;
}

function mapRunes(text, transform) {
  let out = '';
  for (const ch of text) out += transform(ch);
  return out;
}

function lowerRune(ch) {
  if (ch === '\u0130') return 'i';
  const mapped = ch.toLowerCase();
  return isSingleRune(mapped) ? mapped : ch;
}

function upperRune(ch) {
  const mapped = ch.toUpperCase();
  return isSingleRune(mapped) ? mapped : ch;
}

function builtinLower([s]) {
  const text = operandOf('lower', 1, s, 'string');
  return mapRunes(text, lowerRune);
}

function builtinUpper([s]) {
  const text = operandOf('upper', 1, s, 'string');
  return mapRunes(text, upperRune);
}

function builtinReverse([s]) {
  const text = operandOf('strings.reverse', 1, s, 'string');
  return Array.from(text).reverse().join('');
}

defineBuiltin('lower', { fn: builtinLower });
defineBuiltin('upper', { fn: builtinUpper });
defineBuiltin('strings.reverse', { fn: builtinReverse });
