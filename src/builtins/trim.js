// L057 w2: trim, trim_left, trim_right, trim_prefix, trim_suffix, trim_space.
import { defineBuiltin } from '../core/registry.js';
import { operandOf } from '../core/operands.js';

// Code points that Go unicode.IsSpace reports as space: the Latin-1 set
// plus the Unicode space category and the line/paragraph separators.
function isGoSpace(codePoint) {
  if (codePoint >= 0x09 && codePoint <= 0x0d) {
    return true;
  }
  if (codePoint >= 0x2000 && codePoint <= 0x200a) {
    return true;
  }
  return (
    codePoint === 0x20 ||
    codePoint === 0x85 ||
    codePoint === 0xa0 ||
    codePoint === 0x1680 ||
    codePoint === 0x2028 ||
    codePoint === 0x2029 ||
    codePoint === 0x202f ||
    codePoint === 0x205f ||
    codePoint === 0x3000
  );
}

// Trim runes (code points, not UTF-16 units) from the requested sides.
// A predicate decides whether a code point is removed.
function trimRunes(text, left, right, shouldTrim) {
  const runes = Array.from(text);
  let start = 0;
  let end = runes.length;
  if (left) {
    while (start < end && shouldTrim(runes[start])) {
      start += 1;
    }
  }
  if (right) {
    while (end > start && shouldTrim(runes[end - 1])) {
      end -= 1;
    }
  }
  return runes.slice(start, end).join('');
}

function trimCutset(name, text, cutset, left, right) {
  operandOf(name, 1, text, 'string');
  operandOf(name, 2, cutset, 'string');
  if (cutset === '') {
    return text;
  }
  const cut = new Set(Array.from(cutset));
  return trimRunes(text, left, right, (rune) => cut.has(rune));
}

defineBuiltin('trim', {
  fn: ([s, cutset]) => trimCutset('trim', s, cutset, true, true),
});

defineBuiltin('trim_left', {
  fn: ([s, cutset]) => trimCutset('trim_left', s, cutset, true, false),
});

defineBuiltin('trim_right', {
  fn: ([s, cutset]) => trimCutset('trim_right', s, cutset, false, true),
});

defineBuiltin('trim_prefix', {
  fn: ([s, prefix]) => {
    operandOf('trim_prefix', 1, s, 'string');
    operandOf('trim_prefix', 2, prefix, 'string');
    return s.startsWith(prefix) ? s.slice(prefix.length) : s;
  },
});

defineBuiltin('trim_suffix', {
  fn: ([s, suffix]) => {
    operandOf('trim_suffix', 1, s, 'string');
    operandOf('trim_suffix', 2, suffix, 'string');
    return suffix !== '' && s.endsWith(suffix)
      ? s.slice(0, s.length - suffix.length)
      : s;
  },
});

defineBuiltin('trim_space', {
  fn: ([s]) => {
    operandOf('trim_space', 1, s, 'string');
    return trimRunes(s, true, true, (rune) => isGoSpace(rune.codePointAt(0)));
  },
});
