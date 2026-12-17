// Go's fmt.Sprintf state machine for sprintf (fmt/print.go: doPrintf, printArg, badVerb, argNumber, parsenum).
// Open Policy Agent's sprintf converts each Rego argument to string, int64, *big.Int or float64 and calls
// fmt.Sprintf; this leaf reproduces those answers, including Go's bad verb, missing argument and extra argument
// marks.

import { fmtBigArg, fmtFloat, fmtIntArg } from './format-num.js';
import { fmtString, pad, truncateString, typeStringOf } from './format-text.js';

const MAX_CRAZY = 1000000;
const BLANK = {
  widPresent: false,
  precPresent: false,
  minus: false,
  plus: false,
  sharp: false,
  space: false,
  zero: false,
  plusV: false,
  sharpV: false,
  wid: 0,
  prec: 0,
};

class Printer {
  constructor() {
    this.buf = '';
    Object.assign(this, BLANK);
    this.reordered = false;
    this.goodArgNum = true;
    this.currentArg = null;
  }

  clearFlags() {
    Object.assign(this, BLANK);
  }

  truncateString(s) {
    return truncateString(this, s);
  }

  badVerb(verb) {
    this.buf += `%!${verb}(`;
    if (this.currentArg === null) {
      this.buf += '<nil>';
    } else {
      this.buf += `${typeStringOf(this.currentArg)}=`;
      printArg(this, this.currentArg, 'v');
    }
    this.buf += ')';
  }
}

function printArg(p, arg, verb) {
  p.currentArg = arg;
  if (verb === 'T') {
    pad(p, truncateString(p, typeStringOf(arg)));
    return;
  }
  if (verb === 'p') {
    if (arg.kind === 'big') p.buf += '0x0';
    else p.badVerb(verb);
    return;
  }
  switch (arg.kind) {
    case 'string':
      fmtString(p, arg.value, verb);
      break;
    case 'int':
      fmtIntArg(p, arg, verb);
      break;
    case 'float':
      fmtFloat(p, arg.value, verb);
      break;
    default:
      fmtBigArg(p, arg, verb);
  }
}

/** The `%v`/`%w` flag dance: sharp and plus move to the V fields before printing. */
function prepareV(p) {
  p.sharpV = p.sharp;
  p.sharp = false;
  p.plusV = p.plus;
  p.plus = false;
}

function printVerb(p, arg, verb) {
  if (verb === 'w' || verb === 'v') prepareV(p);
  printArg(p, arg, verb);
}

function tooLarge(x) {
  return x > MAX_CRAZY || x < -MAX_CRAZY;
}

/** parsenum of fmt/print.go: digits from `start`, consuming the rest when the width is absurdly large. */
function parsenum(f, start, end) {
  if (start >= end) return { num: 0, isnum: false, newi: end };
  let num = 0;
  let isnum = false;
  let i = start;
  for (; i < end && f[i] >= '0' && f[i] <= '9'; i += 1) {
    if (tooLarge(num)) return { num: 0, isnum: false, newi: end };
    num = num * 10 + (f[i].charCodeAt(0) - 48);
    isnum = true;
  }
  return { num, isnum, newi: i };
}

/** parseArgNumber of fmt/print.go: `[n]` (one-indexed) starting at `start`. */
function parseArgNumber(f, start) {
  if (f.length - start < 3) return { index: 0, wid: 1, ok: false };
  for (let i = start + 1; i < f.length; i += 1) {
    if (f[i] === ']') {
      const r = parsenum(f, start + 1, i);
      if (!r.isnum || r.newi !== i) return { index: 0, wid: i - start + 1, ok: false };
      return { index: r.num - 1, wid: i - start + 1, ok: true };
    }
  }
  return { index: 0, wid: 1, ok: false };
}

/** argNumber of fmt/print.go: reads an explicit `[n]` argument index when present. */
function argNumber(p, argNum, f, i, end, numArgs) {
  if (i >= end || f[i] !== '[') return { argNum, i, found: false };
  p.reordered = true;
  const r = parseArgNumber(f, i);
  if (r.ok && r.index >= 0 && r.index < numArgs) return { argNum: r.index, i: i + r.wid, found: true };
  p.goodArgNum = false;
  return { argNum, i: i + r.wid, found: r.ok };
}

function readArgNumber(p, st, f, end, numArgs) {
  const r = argNumber(p, st.argNum, f, st.i, end, numArgs);
  st.argNum = r.argNum;
  st.i = r.i;
  st.afterIndex = r.found;
}

/** intFromArg of fmt/print.go: an int64 argument (a sprintf int) serves as width or precision when small enough. */
function intFromArg(args, argNum) {
  if (argNum >= args.length) return { num: 0, isInt: false, argNum };
  const arg = args[argNum];
  let num = 0;
  let isInt = false;
  if (arg.kind === 'int' && arg.value >= -1000000n && arg.value <= 1000000n) {
    num = Number(arg.value);
    isInt = true;
  }
  if (tooLarge(num)) {
    num = 0;
    isInt = false;
  }
  return { num, isInt, argNum: argNum + 1 };
}

/** The flags loop's fast path and its end: flags up to a lowercase verb with an argument available prints directly. */
function scanFlags(p, f, start, end, argNum, args) {
  let i = start;
  for (; i < end; i += 1) {
    const c = f[i];
    if (c === '#') p.sharp = true;
    else if (c === '0') p.zero = true;
    else if (c === '+') p.plus = true;
    else if (c === '-') p.minus = true;
    else if (c === ' ') p.space = true;
    else if (c >= 'a' && c <= 'z' && argNum < args.length) {
      printVerb(p, args[argNum], c);
      return { i: i + 1, argNum: argNum + 1, done: true };
    } else break;
  }
  return { i, argNum, done: false };
}

function readWidth(p, st, f, end, args) {
  if (st.i < end && f[st.i] === '*') {
    st.i += 1;
    const w = intFromArg(args, st.argNum);
    p.wid = w.num;
    p.widPresent = w.isInt;
    st.argNum = w.argNum;
    if (!p.widPresent) p.buf += '%!(BADWIDTH)';
    if (p.wid < 0) {
      p.wid = -p.wid;
      p.minus = true;
      p.zero = false;
    }
    st.afterIndex = false;
    return;
  }
  const w = parsenum(f, st.i, end);
  p.wid = w.num;
  p.widPresent = w.isnum;
  st.i = w.newi;
  if (st.afterIndex && p.widPresent) p.goodArgNum = false;
}

function readStarPrecision(p, st, args) {
  st.i += 1;
  const pr = intFromArg(args, st.argNum);
  p.prec = pr.num;
  p.precPresent = pr.isInt;
  st.argNum = pr.argNum;
  if (p.prec < 0) {
    p.prec = 0;
    p.precPresent = false;
  }
  if (!p.precPresent) p.buf += '%!(BADPREC)';
  st.afterIndex = false;
}

function readPrecision(p, st, f, end, args) {
  if (!(st.i + 1 < end && f[st.i] === '.')) return;
  st.i += 1;
  if (st.afterIndex) p.goodArgNum = false;
  readArgNumber(p, st, f, end, args.length);
  if (st.i < end && f[st.i] === '*') {
    readStarPrecision(p, st, args);
    return;
  }
  const pr = parsenum(f, st.i, end);
  p.prec = pr.num;
  p.precPresent = pr.isnum;
  st.i = pr.newi;
  if (!p.precPresent) {
    p.prec = 0;
    p.precPresent = true;
  }
}

function emitSlowVerb(p, st, verb, args) {
  if (verb === '%') {
    p.buf += '%';
    return;
  }
  if (!p.goodArgNum) {
    p.buf += `%!${verb}(BADINDEX)`;
    return;
  }
  if (st.argNum >= args.length) {
    p.buf += `%!${verb}(MISSING)`;
    return;
  }
  printVerb(p, args[st.argNum], verb);
  st.argNum += 1;
}

function appendExtra(p, argNum, args) {
  if (p.reordered || argNum >= args.length) return;
  p.clearFlags();
  p.buf += '%!(EXTRA ';
  for (let k = argNum; k < args.length; k += 1) {
    if (k > argNum) p.buf += ', ';
    p.buf += `${typeStringOf(args[k])}=`;
    printArg(p, args[k], 'v');
  }
  p.buf += ')';
}

/** fmt.Sprintf(format, args) over sprintf's converted arguments. */
export function goSprintf(format, args) {
  const p = new Printer();
  const f = Array.from(format);
  const end = f.length;
  const st = { argNum: 0, i: 0, afterIndex: false };
  while (st.i < end) {
    p.goodArgNum = true;
    const last = st.i;
    while (st.i < end && f[st.i] !== '%') st.i += 1;
    if (st.i > last) p.buf += f.slice(last, st.i).join('');
    if (st.i >= end) break;
    st.i += 1;
    p.clearFlags();
    const fast = scanFlags(p, f, st.i, end, st.argNum, args);
    st.i = fast.i;
    st.argNum = fast.argNum;
    if (fast.done) continue;
    readArgNumber(p, st, f, end, args.length);
    readWidth(p, st, f, end, args);
    readPrecision(p, st, f, end, args);
    if (!st.afterIndex) readArgNumber(p, st, f, end, args.length);
    if (st.i >= end) {
      p.buf += '%!(NOVERB)';
      break;
    }
    emitSlowVerb(p, st, f[st.i], args);
    st.i += 1;
  }
  appendExtra(p, st.argNum, args);
  return p.buf;
}
