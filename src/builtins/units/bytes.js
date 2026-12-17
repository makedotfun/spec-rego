// L080-units: byte-level number/unit splitting (Go scans strings by UTF-8 byte) and a simple
// per-rune lowercasing as Go's strings.ToLower does it.

function bytesOf(text) {
  const out = [];
  let at = 0;
  while (at < text.length) {
    const raw = text.codePointAt(at);
    at += raw > 0xffff ? 2 : 1;
    const cp = raw >= 0xd800 && raw <= 0xdfff ? 0xfffd : raw;
    if (cp < 0x80) {
      out.push(cp);
      continue;
    }
    if (cp < 0x800) {
      out.push(0xc0 | (cp >> 6), 0x80 | (cp & 63));
      continue;
    }
    if (cp < 0x10000) {
      out.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
      continue;
    }
    out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 63), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
  }
  return out;
}

function textOf(bytes) {
  let out = '';
  let i = 0;
  while (i < bytes.length) {
    const b = bytes[i];
    if (b < 0x80) {
      out += String.fromCharCode(b);
      i += 1;
      continue;
    }
    let n;
    let min = 0x80;
    let max = 0xbf;
    let cp;
    if (b >= 0xc2 && b <= 0xdf) {
      n = 1;
      cp = b & 0x1f;
    } else if (b >= 0xe0 && b <= 0xef) {
      n = 2;
      cp = b & 0x0f;
      if (b === 0xe0) min = 0xa0;
      if (b === 0xed) max = 0x9f;
    } else if (b >= 0xf0 && b <= 0xf4) {
      n = 3;
      cp = b & 7;
      if (b === 0xf0) min = 0x90;
      if (b === 0xf4) max = 0x8f;
    } else {
      out += '\ufffd';
      i += 1;
      continue;
    }
    let good = i + n < bytes.length;
    for (let k = 1; good && k <= n; k += 1) {
      const c = bytes[i + k];
      if (c < (k === 1 ? min : 0x80) || c > (k === 1 ? max : 0xbf)) good = false;
      else cp = (cp << 6) | (c & 63);
    }
    if (!good) {
      out += '\ufffd';
      i += 1;
      continue;
    }
    out += String.fromCodePoint(cp);
    i += n + 1;
  }
  return out;
}

export function simpleLower(text) {
  let out = '';
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    if (cp >= 65 && cp <= 90) out += String.fromCharCode(cp + 32);
    else if (cp === 0x130) out += 'i';
    else {
      const low = ch.toLowerCase();
      out += [...low].length === 1 ? low : ch;
    }
  }
  return out;
}

/** extractNumAndUnit: the numeric prefix and unit of `text`, or { tooLarge } for a long exponent. */
export function extractNumAndUnit(text) {
  const bytes = bytesOf(text);
  const len = bytes.length;
  const digit = (c) => c >= 48 && c <= 57;
  let boundary = -1;
  for (let idx = 0; idx < len; idx += 1) {
    const r = bytes[idx];
    if (digit(r) || r === 46) continue;
    if (r !== 101 && r !== 69 && r !== 43 && r !== 45) {
      boundary = idx;
      break;
    }
    if (r === 101 || r === 69) {
      const next = bytes[idx + 1];
      const sign = next === 43 || next === 45;
      if (idx === len - 1 || (!digit(next) && !sign)) {
        boundary = idx;
        break;
      }
      if (sign) idx += 1;
      let expEnd = idx + 1;
      while (expEnd < len && digit(bytes[expEnd])) expEnd += 1;
      if (expEnd - (idx + 1) > 6) return { tooLarge: true };
    }
  }
  if (boundary === 0) return { num: '', unit: textOf(bytes) };
  if (boundary > 0) return { num: textOf(bytes.slice(0, boundary)), unit: textOf(bytes.slice(boundary)) };
  return { num: textOf(bytes), unit: '' };
}
