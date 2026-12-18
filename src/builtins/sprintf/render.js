// Go 1.27.4 fmt/print.go, fmt/format.go and math/big/intconv.go semantics.
// Copyright 2009, 2015 The Go Authors. BSD-3-Clause, see scan.js.
// Standard integer zero padding excludes the prefix. big.Int.Format includes the prefix,
// accepts %s, sees the original flags for %v and supplies its own bad-verb diagnostics.
import { magnitude } from './float.js';
import { rune, stringText } from './strings.js';

function pad(text, flags, zero = flags.zero) {
  if (!flags.width) return text;
  const n = flags.width - [...text].length;
  if (n <= 0) return text;
  if (flags.left) return text + ' '.repeat(n);
  return (zero ? '0' : ' ').repeat(n) + text;
}

function sign(negative, f) {
  if (negative) return '-';
  return f.plus ? '+' : f.space ? ' ' : '';
}

function prefix(verb, sharp, big, digits) {
  if (verb === 'O') return sharp && !big && digits[0] !== '0' ? '0o0' : '0o';
  if (!sharp) return '';
  if (verb === 'o') return big || digits[0] !== '0' ? '0' : '';
  return 'bxX'.includes(verb) ? '0' + verb : '';
}

function integer(n, verb, f, big = false) {
  if (n === 0n && f.prec === 0) return big ? '' : ' '.repeat(f.width);
  const polarity = sign(n < 0n, f);
  const base = { b: 2, o: 8, O: 8, x: 16, X: 16 }[verb] ?? 10;
  let digits = (n < 0n ? -n : n).toString(base);
  if (verb === 'X') digits = digits.toUpperCase();
  let count = f.prec ?? 0;
  if (f.prec === undefined && f.zero && !f.left) {
    count = f.width - polarity.length - (big ? prefix(verb, f.sharp, true, digits).length : 0);
  }
  digits = digits.padStart(count, '0');
  return pad(polarity + prefix(verb, f.sharp, big, digits) + digits, f, false);
}

function floating(n, verb, f) {
  const polarity = sign(n < 0 || Object.is(n, -0), f);
  const body = magnitude(Math.abs(n), verb, f);
  if (f.zero && !f.left) return polarity + body.padStart(f.width - polarity.length, '0');
  return pad(polarity + body, f);
}

// %w bypasses Format during error reporting. fmt then reflects the sign and little-endian
// machine words, applying padding to individual fields.
function reflected(n, f) {
  const words = [];
  const opts = { ...f, sharp: f.sharpV };
  for (let a = n < 0n ? -n : n; a; a >>= 64n) {
    words.push(integer(BigInt.asUintN(64, a), f.sharpV ? 'x' : 'd', opts));
  }
  const neg = pad(String(n < 0n), f);
  if (f.sharpV) return `&big.Int{neg:${neg}, abs:big.nat{${words.join(', ')}}}`;
  const abs = '[' + words.join(' ') + ']';
  return f.plusV ? `&{neg:${neg} abs:${abs}}` : `&{${neg} ${abs}}`;
}

function standard({ type, value }, verb, f) {
  if (type === 'string') {
    if ('vsqxX'.includes(verb)) return pad(stringText(value, verb, f), f);
  } else if (type === 'float64') {
    if ('vbgefxGEFX'.includes(verb)) return floating(value, verb, f);
  } else if (type === 'int64') {
    if ('vdboOxX'.includes(verb)) return integer(value, verb, f);
    if ('cqU'.includes(verb)) return pad(rune(value, verb, f), f, verb !== 'U' && f.zero);
  } else if (verb === 'v') return reflected(value, f);
}

export function render(arg, verb, flags) {
  if (verb === 'T') return pad(stringText(arg.type, 's', flags), flags);
  if (arg.type === '*big.Int' && verb !== 'w') {
    if (verb === 'p') {
      // Native addresses vary between evaluations. Use an opaque per-argument identity so
      // repeated indexed references agree and the normal %p prefix and width rules apply.
      return integer(arg.identity, 'x', { ...flags, sharp: !flags.sharp });
    }
    if ('vdsboOxX'.includes(verb)) return integer(arg.value, verb, flags, true);
    return `%!${verb}(big.Int=${arg.value})`;
  }
  const f = verb === 'v' || verb === 'w'
    ? { ...flags, plusV: flags.plus, sharpV: flags.sharp, plus: false, sharp: false }
    : flags;
  const result = standard(arg, verb, f);
  return result ?? `%!${verb}(${arg.type}=${standard(arg, 'v', f)})`;
}
