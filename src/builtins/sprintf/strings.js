// Go fmt string and rune conversions. String precision counts runes except for x/X, where it
// limits the UTF-8 bytes, even in the middle of a multi-byte rune.
// Adapted from Go (BSD-3-Clause, Copyright The Go Authors).
import { quote } from '../../core/text.js';

function quoted(s, ascii) {
  const str = quote(s);
  if (!ascii) return str;
  return str.replace(/[^\x00-\x7f]/gu, ch => {
    const cp = ch.codePointAt(0);
    const hex = cp.toString(16);
    return cp > 65535 ? '\\U' + hex.padStart(8, '0') : '\\u' + hex.padStart(4, '0');
  });
}

function bytes(s, { prec, sharp, space }) {
  let out = '';
  let left = prec ?? Infinity;
  for (const ch of s) {
    if (left <= 0) break;
    const code = encodeURIComponent(ch);
    const raw = code[0] === '%' ? code.replaceAll('%', '').toLowerCase() : ch.charCodeAt(0).toString(16);
    for (let i = 0; i < raw.length && left > 0; i += 2, left--) {
      if (space && out) out += ' ';
      if (sharp && (space || !out)) out += '0x';
      out += raw.slice(i, i + 2);
    }
  }
  return out;
}

export function stringText(s, verb, flags) {
  if (verb === 'x' || verb === 'X') {
    const text = bytes(s, flags);
    return verb === 'X' ? text.toUpperCase() : text;
  }
  const part = flags.prec === undefined ? s : [...s].slice(0, flags.prec).join('');
  if (verb === 'q') {
    if (flags.sharp && !/[\x00-\x08\x0a-\x1f\x60\x7f\ufeff]/u.test(part)) return '`' + part + '`';
    return quoted(part, flags.plus);
  }
  return flags.sharpV && verb === 'v' ? quote(part) : part;
}

export function rune(n, verb, flags) {
  const valid = n >= 0n && n <= 0x10ffffn && (n < 0xd800n || n > 0xdfffn);
  const ch = valid ? String.fromCodePoint(Number(n)) : '\ufffd';
  if (verb === 'c') return ch;
  if (verb === 'q') {
    const body = quoted(ch, flags.plus).slice(1, -1);
    return "'" + (ch === "'" ? "\\'" : ch === '"' ? ch : body) + "'";
  }
  const code = BigInt.asUintN(64, n).toString(16).toUpperCase().padStart(Math.max(4, flags.prec ?? 0), '0');
  const show = flags.sharp && valid && /[ \p{L}\p{M}\p{N}\p{P}\p{S}]/u.test(ch);
  return 'U+' + code + (show ? " '" + ch + "'" : '');
}
