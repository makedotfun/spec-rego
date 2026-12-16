// Width and flag padding for sprintf output.

function plainPad(text, width, fill, minus) {
  const padding = fill.repeat(width - [...text].length);
  return minus ? text + padding : padding + text;
}

function zeroPadNumber(text, width) {
  const parts = /^([+\- ]?)(0[xXo])?(.*)$/.exec(text);
  if (parts === null) return plainPad(text, width, '0', false);
  const prefixLength = (parts[2] ?? '').length;
  const padding = '0'.repeat(Math.max(0, width - [...text].length + prefixLength));
  if (parts[1] !== '' || parts[2] !== undefined) return `${parts[1]}${parts[2] ?? ''}${padding}${parts[3]}`;
  return padding + text;
}

function zeroPadFloat(text, width) {
  const sign = /^[+\- ]/.test(text[0]) ? text[0] : '';
  const padding = '0'.repeat(width - [...text].length);
  return `${sign}${padding}${text.slice(sign.length)}`;
}

export function pad(text, spec) {
  if (text.startsWith('%!') || spec.width === null) return text;
  const integerText = /^[+\- ]?(?:0[xXob])?[0-9a-fA-F]+$/.test(text);
  const precisionBlocksZero = spec.precision !== null && integerText && spec.integerPrecision;
  const zero = spec.flags.zero && !spec.flags.minus && !spec.noZero && !precisionBlocksZero;
  const prefixLength = zero && spec.numericPad && /^[+\- ]?0[xXo]/.test(text) ? 2 : 0;
  if ([...text].length >= spec.width + prefixLength) return text;
  if (zero && spec.numericPad && !spec.stringHex) return spec.floatPad ? zeroPadFloat(text, spec.width) : zeroPadNumber(text, spec.width);
  return plainPad(text, spec.width, zero ? '0' : ' ', spec.flags.minus);
}
