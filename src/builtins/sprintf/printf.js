// L061-sprintf: Go's fmt.Sprintf over the arguments OPA hands it (fmt/print.go doPrintf, printArg, badVerb). An
// argument is { type, v }: int64 and *big.Int hold a bigint, float64 a number, string a string. A directive is
// %[flags][width][.precision]verb, where width and precision may be * (an int64 argument) and [n] picks the
// argument; what goes wrong is written into the text (%!d(MISSING), %!(EXTRA …), %!(BADWIDTH) and the like).

import { printFloat } from './floats.js';
import { printBigInt, printInt64 } from './integers.js';
import { Fmt } from './state.js';
import { fmtS, printString } from './strings.js';

const MAX_NUM = 1e6;
const tooLarge = (x) => x > MAX_NUM || x < -MAX_NUM;

/** parsenum: the decimal number at s[start..end), or isnum false; past a million it gives up at the end. */
function parsenum(s, start, end) {
  let num = 0;
  let isnum = false;
  let i = start;
  for (; i < end && s[i] >= '0' && s[i] <= '9'; i += 1) {
    if (tooLarge(num)) return { num: 0, isnum: false, i: end };
    num = num * 10 + Number(s[i]);
    isnum = true;
  }
  return { num, isnum, i };
}

/** intFromArg: an int64 argument that is at most a million either way, as a width or a precision. */
function intFromArg(args, argNum) {
  if (argNum >= args.length) return { num: 0, isInt: false, argNum };
  const a = args[argNum];
  if (a.type !== 'int64' || tooLarge(Number(a.v))) return { num: 0, isInt: false, argNum: argNum + 1 };
  return { num: Number(a.v), isInt: true, argNum: argNum + 1 };
}

// A *big.Int as reflect prints it when its Format may not run (inside %!w(…)): &{neg [words]}.
function bigValueText(n) {
  const words = [];
  for (let m = n < 0n ? -n : n; m > 0n; m >>= 64n) words.push(m & ((1n << 64n) - 1n));
  return `&{${n < 0n} [${words.join(' ')}]}`;
}

class Printer {
  constructor(format, args) {
    this.format = format;
    this.args = args;
    this.f = new Fmt();
    this.erroring = false;
    this.reordered = false;
    this.goodArgNum = true;
  }

  badVerb(arg, verb) {
    this.erroring = true;
    this.f.write(`%!${verb}(${arg.type}=`);
    this.printArg(arg, 'v');
    this.f.write(')');
    this.erroring = false;
  }

  printArg(arg, verb) {
    const f = this.f;
    if (verb === 'T') {
      fmtS(f, arg.type);
      return;
    }
    if (arg.type === '*big.Int') {
      if (verb === 'p' || verb === 'w') this.badVerb(arg, verb);
      else if (this.erroring) f.write(bigValueText(arg.v));
      else printBigInt(f, arg.v, verb);
      return;
    }
    const print = { int64: printInt64, float64: printFloat, string: printString }[arg.type];
    if (!print(f, arg.v, verb)) this.badVerb(arg, verb);
  }

  // %v and %w move the # and + flags to their v forms.
  vFlags() {
    const f = this.f;
    f.sharpV = f.sharp;
    f.sharp = false;
    f.plusV = f.plus;
    f.plus = false;
  }

  argNumber(argNum, i) {
    const s = this.format;
    if (i >= s.length || s[i] !== '[') return { argNum, i, found: false };
    this.reordered = true;
    const close = s.indexOf(']', i + 1);
    if (s.length - i < 3 || close < 0) {
      this.goodArgNum = false;
      return { argNum, i: i + 1, found: false };
    }
    const { num, isnum, i: end } = parsenum(s, i + 1, close);
    if (!isnum || end !== close) {
      this.goodArgNum = false;
      return { argNum, i: close + 1, found: false };
    }
    const index = num - 1;
    if (index >= 0 && index < this.args.length) return { argNum: index, i: close + 1, found: true };
    this.goodArgNum = false;
    return { argNum, i: close + 1, found: true };
  }

  // The flags after a %; a lowercase verb with an argument left is printed at once. Returns the index after
  // them, or -1 when the directive is done.
  flags(i0, state) {
    const s = this.format;
    const f = this.f;
    const set = { '#': 'sharp', 0: 'zero', '+': 'plus', '-': 'minus', ' ': 'space' };
    for (let i = i0; i < s.length; i += 1) {
      const c = s[i];
      if (set[c]) f[set[c]] = true;
      else if (c >= 'a' && c <= 'z' && state.argNum < this.args.length) {
        if (c === 'v' || c === 'w') this.vFlags();
        this.printArg(this.args[state.argNum], c);
        state.argNum += 1;
        return { i: i + 1, done: true };
      } else return { i, done: false };
    }
    return { i: s.length, done: false };
  }

  width(i0, state) {
    const f = this.f;
    let i = i0;
    if (this.format[i] === '*') {
      i += 1;
      const r = intFromArg(this.args, state.argNum);
      [f.wid, f.widPresent, state.argNum] = [r.num, r.isInt, r.argNum];
      if (!f.widPresent) f.write('%!(BADWIDTH)');
      if (f.wid < 0) {
        f.wid = -f.wid;
        f.minus = true;
        f.zero = false;
      }
      state.afterIndex = false;
      return i;
    }
    const r = parsenum(this.format, i, this.format.length);
    [f.wid, f.widPresent] = [r.num, r.isnum];
    if (state.afterIndex && f.widPresent) this.goodArgNum = false;
    return r.i;
  }

  precision(i0, state) {
    const s = this.format;
    const f = this.f;
    let i = i0;
    if (!(i + 1 < s.length && s[i] === '.')) return i;
    i += 1;
    if (state.afterIndex) this.goodArgNum = false;
    const a = this.argNumber(state.argNum, i);
    [state.argNum, i, state.afterIndex] = [a.argNum, a.i, a.found];
    if (s[i] === '*') {
      i += 1;
      const r = intFromArg(this.args, state.argNum);
      [f.prec, f.precPresent, state.argNum] = [r.num, r.isInt, r.argNum];
      if (f.prec < 0) {
        f.prec = 0;
        f.precPresent = false;
      }
      if (!f.precPresent) f.write('%!(BADPREC)');
      state.afterIndex = false;
      return i;
    }
    const r = parsenum(s, i, s.length);
    [f.prec, f.precPresent] = [r.isnum ? r.num : 0, true];
    return r.i;
  }

  // One directive from just after its %; returns the index after it, or -1 at a format cut short.
  directive(i0, state) {
    const s = this.format;
    const f = this.f;
    f.clear();
    const fl = this.flags(i0, state);
    if (fl.done) return fl.i;
    let a = this.argNumber(state.argNum, fl.i);
    [state.argNum, state.afterIndex] = [a.argNum, a.found];
    let i = this.width(a.i, state);
    i = this.precision(i, state);
    if (!state.afterIndex) {
      a = this.argNumber(state.argNum, i);
      [state.argNum, i, state.afterIndex] = [a.argNum, a.i, a.found];
    }
    if (i >= s.length) {
      f.write('%!(NOVERB)');
      return -1;
    }
    const verb = String.fromCodePoint(s.codePointAt(i));
    i += verb.length;
    if (verb === '%') f.write('%');
    else if (!this.goodArgNum) f.write(`%!${verb}(BADINDEX)`);
    else if (state.argNum >= this.args.length) f.write(`%!${verb}(MISSING)`);
    else {
      if (verb === 'v' || verb === 'w') this.vFlags();
      this.printArg(this.args[state.argNum], verb);
      state.argNum += 1;
    }
    return i;
  }

  extra(argNum) {
    const f = this.f;
    f.clear();
    f.write('%!(EXTRA ');
    this.args.slice(argNum).forEach((arg, k) => {
      if (k > 0) f.write(', ');
      f.write(`${arg.type}=`);
      this.printArg(arg, 'v');
    });
    f.write(')');
  }

  run() {
    const s = this.format;
    const state = { argNum: 0, afterIndex: false };
    let i = 0;
    while (i < s.length) {
      this.goodArgNum = true;
      const pct = s.indexOf('%', i);
      const stop = pct < 0 ? s.length : pct;
      if (stop > i) this.f.write(s.slice(i, stop));
      if (stop >= s.length) break;
      i = this.directive(stop + 1, state);
      if (i < 0) break;
    }
    if (!this.reordered && state.argNum < this.args.length) this.extra(state.argNum);
    return this.f.text();
  }
}

/** Go's fmt.Sprintf(format, args...) for OPA's argument kinds. */
export const sprintfGo = (format, args) => new Printer(format, args).run();
