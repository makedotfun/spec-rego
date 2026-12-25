// METADATA blocks: the scalars of a YAML text as go.yaml.in/yaml/v3's scanner reads them: a block scalar (`|`,
// `>`, with its chomping and indentation indicators; a tab where its indentation is counted is refused), a quoted
// scalar (its escapes are libyaml's: `\'` is one, `\/` is none) and a plain scalar (folded over its lines, ended by
// `: `, by ` #`, by a less indented line and, inside a flow collection, by `,?[]{}`). Each is a SCALAR token of
// {value, plain}; the scanner's state `S` is the cursor (characters.js) with the block indentation, the flow depth
// and whether a simple key may start.
//
// Ported from go.yaml.in/yaml/v3 (scannerc.go, ported there from libyaml), Copyright (c) 2006-2011 Kirill Simonov,
// under the MIT licence; the notes of the leaves that read METADATA blocks (docs/leaves) hold the notice.

import { at, atDocumentMarker, fault, isBlank, isBlankZ, isBreak, isBreakZ, isDigit, isHex, read, readLine, skip, skipLine } from './characters.js';

const scalar = (value, plain) => ({ type: 'SCALAR', value, plain });

// The header of a block scalar after its `|` or `>`: {chomping: -1, 0 or 1, increment: 0 for none}.
function blockHeader(S) {
  let [chomping, increment] = [0, 0];
  const chomp = () => {
    if (at(S) === '+' || at(S) === '-') chomping = read(S) === '+' ? 1 : -1;
  };
  const indentation = () => {
    if (!isDigit(at(S))) return;
    if (at(S) === '0') throw fault('found an indentation indicator equal to 0');
    increment = Number(read(S));
  };
  if (at(S) === '+' || at(S) === '-') {
    chomp();
    indentation();
  } else {
    indentation();
    if (increment > 0) chomp();
  }
  return { chomping, increment };
}

// The indentation and the line breaks before the next line of a block scalar; the first line fixes the
// indentation when the header gave none.
function blockBreaks(S, block) {
  let widest = 0;
  for (;;) {
    while ((block.indent === 0 || S.col < block.indent) && at(S) === ' ') skip(S);
    widest = Math.max(widest, S.col);
    if ((block.indent === 0 || S.col < block.indent) && at(S) === '\t') throw fault('found a tab character where an indentation space is expected');
    if (!isBreak(at(S))) break;
    block.breaks += readLine(S);
  }
  if (block.indent === 0) block.indent = Math.max(widest, S.indent + 1, 1);
}

/** The block scalar whose `|` (literal) or `>` (folded) is at the cursor. */
export function scanBlockScalar(S, literal) {
  skip(S);
  const { chomping, increment } = blockHeader(S);
  while (isBlank(at(S))) skip(S);
  if (at(S) === '#') while (!isBreakZ(at(S))) skip(S);
  if (!isBreakZ(at(S))) throw fault('did not find expected comment or line break');
  skipLine(S);
  const block = { indent: increment > 0 ? Math.max(S.indent, 0) + increment : 0, breaks: '' };
  blockBreaks(S, block);
  let [text, leadingBreak, leadingBlank] = ['', '', false];
  while (S.col === block.indent && at(S) !== '') {
    const folds = !literal && !leadingBlank && !isBlank(at(S)) && leadingBreak[0] === '\n';
    if (!folds) text += leadingBreak;
    else if (block.breaks === '') text += ' ';
    text += block.breaks;
    block.breaks = '';
    leadingBlank = isBlank(at(S));
    while (!isBreakZ(at(S))) text += read(S);
    leadingBreak = readLine(S);
    blockBreaks(S, block);
  }
  if (chomping !== -1) text += leadingBreak;
  if (chomping === 1) text += block.breaks;
  return scalar(text, false);
}

const ESCAPES = new Map([
  ['0', '\0'], ['a', '\x07'], ['b', '\b'], ['t', '\t'], ['\t', '\t'], ['n', '\n'], ['v', '\v'], ['f', '\f'], ['r', '\r'], ['e', '\x1b'],
  [' ', ' '], ['"', '"'], ["'", "'"], ['\\', '\\'], ['N', '\x85'], ['_', '\xa0'], ['L', '\u2028'], ['P', '\u2029'],
]);
const HEX_LENGTH = new Map([['x', 2], ['u', 4], ['U', 8]]);

// The character an escape in a double-quoted scalar stands for; the cursor is on its backslash.
function escape(S) {
  const letter = at(S, 1);
  const length = HEX_LENGTH.get(letter);
  if (length === undefined && !ESCAPES.has(letter)) throw fault('found unknown escape character');
  skip(S);
  skip(S);
  if (length === undefined) return ESCAPES.get(letter);
  let digits = '';
  for (let k = 0; k < length; k++) digits += at(S, k);
  if (digits.length !== length || ![...digits].every(isHex)) throw fault('did not find expected hexdecimal number');
  const point = Number.parseInt(digits, 16);
  if ((point >= 0xd800 && point <= 0xdfff) || point > 0x10ffff) throw fault('found invalid Unicode character escape code');
  for (let k = 0; k < length; k++) skip(S);
  return String.fromCodePoint(point);
}

// The characters of a quoted scalar up to a blank, a line break or its closing quote: {text, broken}, broken
// when an escaped line break ended them.
function quotedWord(S, single) {
  let text = '';
  while (!isBlankZ(at(S))) {
    const c = at(S);
    if (single && c === "'" && at(S, 1) === "'") {
      text += "'";
      skip(S);
      skip(S);
    } else if (c === (single ? "'" : '"')) break;
    else if (!single && c === '\\' && isBreak(at(S, 1))) {
      skip(S);
      skipLine(S);
      return { text, broken: true };
    } else text += !single && c === '\\' ? escape(S) : read(S);
  }
  return { text, broken: false };
}

// The blanks and line breaks at the cursor, read as a scalar folds them: blanks stay as they are, one line break
// is a space, each further one a line feed; `folded` is true when a line break was already passed.
function foldedSpace(S, folded, indent = -1) {
  let [blanks, leadingBreak, trailingBreaks, broken] = ['', '', '', folded];
  while (isBlank(at(S)) || isBreak(at(S))) {
    if (isBlank(at(S))) {
      if (broken && S.col < indent && at(S) === '\t') throw fault('found a tab character that violates indentation');
      if (broken) skip(S);
      else blanks += read(S);
    } else if (broken) trailingBreaks += readLine(S);
    else [blanks, leadingBreak, broken] = ['', readLine(S), true];
  }
  if (!broken) return { text: blanks, broken };
  if (leadingBreak[0] !== '\n') return { text: leadingBreak + trailingBreaks, broken };
  return { text: trailingBreaks === '' ? ' ' : trailingBreaks, broken };
}

/** The quoted scalar whose opening quote is at the cursor. */
export function scanFlowScalar(S, single) {
  skip(S);
  let text = '';
  for (;;) {
    if (atDocumentMarker(S)) throw fault('found unexpected document indicator');
    if (at(S) === '') throw fault('found unexpected end of stream');
    const word = quotedWord(S, single);
    text += word.text;
    if (at(S) === (single ? "'" : '"')) break;
    text += foldedSpace(S, word.broken).text;
  }
  skip(S);
  return scalar(text, false);
}

const endsPlain = (S) => (at(S) === ':' && isBlankZ(at(S, 1))) || (S.flow > 0 && at(S) !== '' && ',?[]{}'.includes(at(S)));

/** The plain scalar that starts at the cursor; one that ran over a line break lets a simple key start after it. */
export function scanPlainScalar(S) {
  const indent = S.indent + 1;
  let text = '';
  let space = { text: '', broken: false };
  for (;;) {
    if (atDocumentMarker(S) || at(S) === '#') break;
    while (!isBlankZ(at(S)) && !endsPlain(S)) {
      text += space.text + read(S);
      space = { text: '', broken: false };
    }
    if (!isBlank(at(S)) && !isBreak(at(S))) break;
    space = foldedSpace(S, space.broken, indent);
    if (S.flow === 0 && S.col < indent) break;
  }
  if (space.broken) S.keyAllowed = true;
  return scalar(text, true);
}
