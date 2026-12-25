// L078-regex-globs: Go's fmt.Errorf (doPrintf) over string and error operands, for the glob library's error, whose
// format string has the glob spliced into it: a % in the glob is a verb there. Flags, width, precision and [n] argument
// indexes; %v %s %q %x %X %T on a string, the error's text for those verbs, Go's "%!d(string=...)" for any other verb
// (wrapped in "&{...}" for the error, which fmt prints as a pointer to its struct), %!w(MISSING), %!(BADINDEX),
// %!(BADWIDTH), %!(BADPREC), %!(NOVERB) and %!(EXTRA ...).

import { quote } from '../../core/text.js';

const TYPE = { string: 'string', error: '*errors.errorString' };

const runes = (s) => [...s];
const utf8 = (s) => encodeURIComponent(s).replace(/%(..)|./g, (m, h) => (h ? String.fromCharCode(parseInt(h, 16)) : m));

function pad(f, s) {
  const n = f.wid - runes(s).length;
  if (n <= 0) return s;
  if (f.minus) return s + ' '.repeat(n);
  return (f.zero ? '0' : ' ').repeat(n) + s;
}

const truncate = (f, s) => (f.prec >= 0 ? runes(s).slice(0, f.prec).join('') : s);

// strconv.CanBackquote: no backquote, no control character but tab, no byte order mark.
const canBackquote = (t) => ![...t].some((c) => {
  const cp = c.codePointAt(0);
  return cp === 0x60 || cp === 0x7f || cp === 0xfeff || (cp < 0x20 && cp !== 9);
});

function fmtQ(f, s) {
  const t = truncate(f, s);
  if (f.sharp && canBackquote(t)) return pad(f, `\`${t}\``);
  const q = quote(t);
  return pad(f, f.plus ? q.replace(/[^\u0000-\u007f]/gu, (c) => asciiEscape(c.codePointAt(0))) : q);
}

const asciiEscape = (cp) => (cp > 0xffff ? `\\U${cp.toString(16).padStart(8, '0')}` : `\\u${cp.toString(16).padStart(4, '0')}`);

function fmtSx(f, s, upper) {
  let bytes = [...utf8(s)].map((c) => c.charCodeAt(0));
  if (f.prec >= 0) bytes = bytes.slice(0, f.prec);
  const prefix = upper ? '0X' : '0x';
  const hex = bytes.map((b) => b.toString(16).padStart(2, '0')).map((h) => (upper ? h.toUpperCase() : h));
  if (hex.length === 0) return pad(f, '');
  const body = f.space ? hex.map((h) => (f.sharp ? prefix + h : h)).join(' ') : (f.sharp ? prefix : '') + hex.join('');
  return pad(f, body);
}

function fmtString(f, s, verb) {
  if (verb === 'v') return f.sharpV ? fmtQ(f, s) : pad(f, truncate(f, s));
  if (verb === 's') return pad(f, truncate(f, s));
  if (verb === 'x' || verb === 'X') return fmtSx(f, s, verb === 'X');
  if (verb === 'q') return fmtQ(f, s);
  return `%!${verb}(string=${fmtString(f, s, 'v')})`;
}

function printArg(f, arg, verb) {
  if (verb === 'T') return pad(f, truncate(f, TYPE[arg.type]));
  if (arg.type === 'string') return fmtString(f, arg.value, verb);
  const v = verb === 'w' ? 'v' : verb;
  if (f.sharpV) {
    const text = `errors.errorString{s:${fmtQ(f, arg.value)}}`;
    return verb === 'w' ? `&%!w(errors.errorString=${text})` : `&${text}`;
  }
  if ('vsxXq'.includes(v)) return fmtString(f, arg.value, v);
  return `&{${fmtString(f, arg.value, v)}}`;
}

// Go's parsenum, a decimal number at format[i]: [value, index after], value -1 when there is none. One with a digit after
// more than a million is none, and takes the rest of the format with it.
function number(format, i) {
  let n = -1;
  let j = i;
  for (; format[j] >= '0' && format[j] <= '9'; j++) {
    if (n > 1e6) return [-1, format.length];
    n = Math.max(n, 0) * 10 + Number(format[j]);
  }
  return [n, j];
}

class Printer {
  constructor(format, args) {
    Object.assign(this, { format, args, out: '', argNum: 0, reordered: false, i: 0 });
  }

  // Go's argNumber: an explicit [n] at the cursor. Returns whether there was a good one.
  index(f) {
    if (this.format[this.i] !== '[') return false;
    this.reordered = true;
    const close = this.format.indexOf(']', this.i + 1);
    const [n, after] = close < 0 ? [-1, -1] : number(this.format, this.i + 1);
    if (close < 0 || this.format.length - this.i < 3) {
      this.i += 1;
      f.good = false;
      return false;
    }
    const ok = n >= 0 && after === close;
    this.i = close + 1;
    if (ok && n >= 1 && n <= this.args.length) {
      this.argNum = n - 1;
      return true;
    }
    f.good = false;
    return ok;
  }

  // A * width or precision: an operand that is no int.
  star(bad) {
    this.i++;
    if (this.argNum < this.args.length) this.argNum++;
    this.out += bad;
    return -1;
  }

  flags(f) {
    for (; this.i < this.format.length && '#0+- '.includes(this.format[this.i]); this.i++) {
      const c = this.format[this.i];
      if (c === '#') f.sharp = true;
      else if (c === '0') f.zero = !f.minus;
      else if (c === '+') f.plus = true;
      else if (c === '-') [f.minus, f.zero] = [true, false];
      else f.space = true;
    }
  }

  sizes(f) {
    let after = this.index(f);
    if (this.format[this.i] === '*') [f.wid, after] = [this.star('%!(BADWIDTH)'), false];
    else {
      [f.wid, this.i] = number(this.format, this.i);
      if (after && f.wid >= 0) f.good = false;
    }
    if (this.i + 1 < this.format.length && this.format[this.i] === '.') {
      this.i++;
      if (after) f.good = false;
      after = this.index(f);
      if (this.format[this.i] === '*') [f.prec, after] = [this.star('%!(BADPREC)'), false];
      else [f.prec, this.i] = number(this.format, this.i).map((x, k) => (k === 0 ? Math.max(x, 0) : x));
    }
    if (!after) this.index(f);
  }

  verb() {
    const f = { sharp: false, zero: false, plus: false, minus: false, space: false, wid: -1, prec: -1, good: true };
    this.flags(f);
    this.sizes(f);
    if (this.i >= this.format.length) {
      this.out += '%!(NOVERB)';
      return;
    }
    const verb = String.fromCodePoint(this.format.codePointAt(this.i));
    this.i += verb.length;
    if (verb === '%') this.out += '%';
    else if (!f.good) this.out += `%!${verb}(BADINDEX)`;
    else if (this.argNum >= this.args.length) this.out += `%!${verb}(MISSING)`;
    else {
      if (verb === 'v' || verb === 'w') Object.assign(f, { sharpV: f.sharp, sharp: false, plusV: f.plus, plus: false });
      this.out += printArg(f, this.args[this.argNum++], verb);
    }
  }
}

/** fmt.Errorf(format, args...) as text; args are {type: 'string' | 'error', value}. */
export function errorf(format, args) {
  const p = new Printer(format, args);
  while (p.i < format.length) {
    const k = format.indexOf('%', p.i);
    p.out += format.slice(p.i, k < 0 ? format.length : k);
    if (k < 0) break;
    p.i = k + 1;
    p.verb();
  }
  if (!p.reordered && p.argNum < args.length) {
    p.out += `%!(EXTRA ${args.slice(p.argNum).map((a) => `${TYPE[a.type]}=${a.value}`).join(', ')})`;
  }
  return p.out;
}
