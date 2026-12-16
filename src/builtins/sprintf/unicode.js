// Go fmt's %U verb for sprintf.

export function unicodeValue(value, spec, nativeOf, badNative) {
  const native = nativeOf(value);
  if (native.type !== 'int64') return badNative(spec.verb, value, spec);
  spec.integerPrecision = true; spec.noZero = true;
  let n = native.int;
  if (native.type === 'int64' && n < 0n) n = (n + (1n << 64n)) & ((1n << 64n) - 1n);
  const digits = n.toString(16).toUpperCase().padStart(Math.max(4, spec.precision ?? 0), '0');
  const cp = Number(n);
  const printable = cp <= 0x10ffff && (cp === 32 || /^[\p{L}\p{M}\p{N}\p{P}\p{S}]$/u.test(String.fromCodePoint(cp)));
  return `U+${digits}${spec.flags.sharp && printable ? ` '${String.fromCodePoint(cp)}'` : ''}`;
}
