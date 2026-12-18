// The scalar scanners of the YAML scanner: plain, quoted and block scalars (scannerc.go of go.yaml.in/yaml/v3 v3.0.6;
// MIT and Apache-2.0, Copyright (c) 2006-2010 Kirill Simonov, (c) 2011-2019 Canonical Ltd). `sc` is the Scanner of
// yaml-scan.js: its `b` the code points, `pos` the position, `col` the column.

import { fail, finishLine, hexValue, isBlank, isBlankZ, isBreak, isBreakZ, isDigit, isHex, isZ } from './yaml-reader.js';

const ESCAPES = { 0x30: 0, 0x61: 7, 0x62: 8, 0x74: 9, 0x9: 9, 0x6e: 10, 0x76: 11, 0x66: 12, 0x72: 13, 0x65: 0x1b, 0x20: 0x20, 0x22: 0x22, 0x27: 0x27, 0x5c: 0x5c, 0x4e: 0x85, 0x5f: 0xa0, 0x4c: 0x2028, 0x50: 0x2029 };
const CODE_LENGTH = { 0x78: 2, 0x75: 4, 0x55: 8 };

const documentIndicator = (sc) => {
  const { b, pos } = sc;
  const three = (c) => b[pos] === c && b[pos + 1] === c && b[pos + 2] === c;
  return sc.col === 0 && (three(0x2d) || three(0x2e)) && isBlankZ(b, pos + 3);
};

const take = (sc, out) => {
  out.push(sc.b[sc.pos]);
  sc.skip();
};

// What a run of line breaks between two pieces of a flow or plain scalar folds to.
function fold(s, leadingBreak, trailingBreaks) {
  if (leadingBreak[0] === 0xa) {
    if (trailingBreaks.length === 0) s.push(0x20);
    else s.push(...trailingBreaks);
  } else s.push(...leadingBreak, ...trailingBreaks);
}

// One escape of a double-quoted scalar, at the backslash.
function scanEscape(sc, s) {
  const c = sc.b[sc.pos + 1];
  const codeLength = CODE_LENGTH[c] ?? 0;
  if (codeLength === 0) {
    if (!(c in ESCAPES)) fail('found unknown escape character');
    s.push(ESCAPES[c]);
  }
  sc.skip();
  sc.skip();
  if (codeLength === 0) return;
  let value = 0;
  for (let k = 0; k < codeLength; k += 1) {
    if (!isHex(sc.b, sc.pos + k)) fail('did not find expected hexdecimal number');
    value = value * 16 + hexValue(sc.b[sc.pos + k]);
  }
  if ((value >= 0xd800 && value <= 0xdfff) || value > 0x10ffff) fail('found invalid Unicode character escape code');
  s.push(value);
  for (let k = 0; k < codeLength; k += 1) sc.skip();
}

// The characters of a quoted scalar up to its next blank, a line break or its closing quote; whether a backslash
// ended the line (an escaped break, which folds like a blank line).
function quotedRun(sc, single, s) {
  const { b } = sc;
  while (!isBlankZ(b, sc.pos)) {
    const c = b[sc.pos];
    if (single && c === 0x27 && b[sc.pos + 1] === 0x27) {
      s.push(0x27);
      sc.skip();
      sc.skip();
    } else if (c === (single ? 0x27 : 0x22)) return false;
    else if (!single && c === 0x5c && isBreak(b, sc.pos + 1)) {
      sc.skip();
      sc.skipLine();
      return true;
    } else if (!single && c === 0x5c) scanEscape(sc, s);
    else take(sc, s);
  }
  return false;
}

// The blanks and line breaks after a run of a flow or plain scalar, into `st`; `indent` (plain scalars) refuses a tab.
function gatherSpace(sc, st, indent) {
  const { b } = sc;
  while (isBlank(b, sc.pos) || isBreak(b, sc.pos)) {
    if (isBlank(b, sc.pos)) {
      if (indent !== undefined && st.leadingBlanks && sc.col < indent && b[sc.pos] === 0x9) fail('found a tab character that violates indentation');
      if (!st.leadingBlanks) st.whitespaces.push(b[sc.pos]);
      sc.skip();
    } else if (!st.leadingBlanks) {
      st.whitespaces = [];
      st.leadingBreak = sc.readLine();
      st.leadingBlanks = true;
    } else st.trailingBreaks.push(...sc.readLine());
  }
}

// The pending white space of a scalar settled into `s`: a fold after a line break, else the blanks as they were.
function settle(s, st) {
  if (st.leadingBlanks) {
    fold(s, st.leadingBreak, st.trailingBreaks);
    st.trailingBreaks = [];
    st.leadingBreak = [];
    st.leadingBlanks = false;
  } else {
    s.push(...st.whitespaces);
    st.whitespaces = [];
  }
}

const newSpace = () => ({ leadingBreak: [], trailingBreaks: [], whitespaces: [], leadingBlanks: false });

/** A quoted scalar, at its opening quote. */
export function scanFlowScalar(sc, single) {
  sc.skip();
  const s = [];
  const st = newSpace();
  const { b } = sc;
  for (;;) {
    if (documentIndicator(sc)) fail('found unexpected document indicator');
    if (isZ(b, sc.pos)) fail('found unexpected end of stream');
    st.leadingBlanks = quotedRun(sc, single, s);
    if (b[sc.pos] === (single ? 0x27 : 0x22)) break;
    gatherSpace(sc, st);
    settle(s, st);
  }
  sc.skip();
  return { value: s, style: single ? 'single' : 'double' };
}

const FLOW_BREAK = new Set([0x2c, 0x3f, 0x5b, 0x5d, 0x7b, 0x7d]);

/** A plain scalar. */
export function scanPlainScalar(sc) {
  const s = [];
  const st = newSpace();
  const indent = sc.indent + 1;
  const { b } = sc;
  for (;;) {
    if (documentIndicator(sc) || b[sc.pos] === 0x23) break;
    while (!isBlankZ(b, sc.pos)) {
      const c = b[sc.pos];
      if ((c === 0x3a && isBlankZ(b, sc.pos + 1)) || (sc.flowLevel > 0 && FLOW_BREAK.has(c))) break;
      if (st.leadingBlanks || st.whitespaces.length > 0) settle(s, st);
      take(sc, s);
    }
    if (!(isBlank(b, sc.pos) || isBreak(b, sc.pos))) break;
    gatherSpace(sc, st, indent);
    if (sc.flowLevel === 0 && sc.col < indent) break;
  }
  if (st.leadingBlanks) sc.simpleKeyAllowed = true;
  return { value: s, style: 'plain' };
}

// The indentation indicator and chomping indicator of a block scalar header, in either order.
function blockHeader(sc) {
  const { b } = sc;
  let chomping = 0;
  let increment = 0;
  const chompAt = () => {
    if (b[sc.pos] === 0x2b || b[sc.pos] === 0x2d) {
      chomping = b[sc.pos] === 0x2b ? 1 : -1;
      sc.skip();
      return true;
    }
    return false;
  };
  const digitAt = () => {
    if (!isDigit(b, sc.pos)) return false;
    if (b[sc.pos] === 0x30) fail('found an indentation indicator equal to 0');
    increment = b[sc.pos] - 0x30;
    sc.skip();
    return true;
  };
  if (chompAt()) digitAt();
  else if (digitAt()) chompAt();
  return { chomping, increment };
}

// The empty lines and indentation before a block scalar's next line; the indentation it settles on.
function blockBreaks(sc, state) {
  const { b } = sc;
  let maxIndent = 0;
  for (;;) {
    while ((state.indent === 0 || sc.col < state.indent) && b[sc.pos] === 0x20) sc.skip();
    if (sc.col > maxIndent) maxIndent = sc.col;
    if ((state.indent === 0 || sc.col < state.indent) && b[sc.pos] === 0x9) fail('found a tab character where an indentation space is expected');
    if (!isBreak(b, sc.pos)) break;
    state.breaks.push(...sc.readLine());
  }
  if (state.indent === 0) state.indent = Math.max(maxIndent, sc.indent + 1, 1);
}

/** A block scalar, at its `|` or `>`. */
export function scanBlockScalar(sc, literal) {
  sc.skip();
  const { b } = sc;
  const { chomping, increment } = blockHeader(sc);
  finishLine(sc);
  const state = { indent: increment > 0 ? Math.max(sc.indent, 0) + increment : 0, breaks: [] };
  if (increment > 0 && sc.indent < 0) state.indent = increment;
  const s = [];
  let leadingBreak = [];
  blockBreaks(sc, state);
  let leadingBlank = false;
  while (sc.col === state.indent && !isZ(b, sc.pos)) {
    const trailingBlank = isBlank(b, sc.pos);
    if (!literal && !leadingBlank && !trailingBlank && leadingBreak[0] === 0xa) {
      if (state.breaks.length === 0) s.push(0x20);
    } else s.push(...leadingBreak);
    s.push(...state.breaks);
    state.breaks = [];
    leadingBlank = isBlank(b, sc.pos);
    while (!isBreakZ(b, sc.pos)) take(sc, s);
    leadingBreak = sc.readLine();
    blockBreaks(sc, state);
  }
  if (chomping !== -1) s.push(...leadingBreak);
  if (chomping === 1) s.push(...state.breaks);
  return { value: s, style: literal ? 'literal' : 'folded' };
}
