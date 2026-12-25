// METADATA blocks: the tokens of a YAML text as go.yaml.in/yaml/v3 v3.0.6's scanner makes them: the stream and
// document marks, the directives, block structure by indentation (BLOCK-SEQUENCE-START, BLOCK-MAPPING-START,
// BLOCK-END), the flow indicators, KEY and VALUE (a simple key is found only once its `:` is read, on the same
// line and within 1024 characters, and its KEY is then put back before it), anchors, aliases, tags and scalars.
// The scanner reads ahead as Go's does: until three tokens wait, and past them while the first may still turn out
// to be a simple key. What it refuses is a YamlFault.
//
// Ported from go.yaml.in/yaml/v3 (scannerc.go, ported there from libyaml), Copyright (c) 2006-2011 Kirill Simonov,
// under the MIT licence; the notes of the leaves that read METADATA blocks (docs/leaves) hold the notice.

import { at, atDocumentMarker, cursorOf, fault, isBlank, isBlankZ, skip } from './characters.js';
import { scanBlockScalar, scanFlowScalar, scanPlainScalar } from './yaml-scan-scalars.js';
import { scanAnchor, scanDirective, scanLineComment, scanTag, scanToNextToken } from './yaml-scan-space.js';

const MAX_DEPTH = 10000;
const NO_KEY = { possible: false, required: false, number: 0, line: 0, index: 0, col: 0 };

/** scannerOf(text): the scanner's state over `text`, no token read yet. */
export function scannerOf(text) {
  return {
    ...cursorOf(text), flow: 0, queue: [], parsed: 0, available: false, indent: -1, indents: [],
    keyAllowed: false, keys: [], keyOfToken: new Map(), started: false,
  };
}

// The token at `number` (counted from the stream's first; before the queue's end when negative).
function insert(S, number, token) {
  if (number < S.parsed) S.queue.push(token);
  else S.queue.splice(number - S.parsed, 0, token);
}

// Whether the simple key `key` may still be one: on the line it started and within 1024 characters.
function isValidKey(S, key) {
  if (!key.possible) return false;
  if (key.line < S.line || key.index + 1024 < S.pos) {
    if (key.required) throw fault("could not find expected ':'");
    key.possible = false;
    return false;
  }
  return true;
}

function removeSimpleKey(S) {
  const key = S.keys[S.keys.length - 1];
  if (!key.possible) return;
  if (key.required) throw fault("could not find expected ':'");
  key.possible = false;
  S.keyOfToken.delete(key.number);
}

// The token about to be read may be a simple key: remembered with its number in the stream.
function saveSimpleKey(S) {
  if (!S.keyAllowed) return;
  const required = S.flow === 0 && S.indent === S.col;
  removeSimpleKey(S);
  const number = S.parsed + S.queue.length;
  S.keys[S.keys.length - 1] = { possible: true, required, number, line: S.line, index: S.pos, col: S.col };
  S.keyOfToken.set(number, S.keys.length - 1);
}

// A block collection opens at `column` when it is deeper than the current one; its start goes before token `number`.
function rollIndent(S, column, number, type) {
  if (S.flow > 0 || S.indent >= column) return;
  S.indents.push(S.indent);
  S.indent = column;
  if (S.indents.length > MAX_DEPTH) throw fault(`exceeded max depth of ${MAX_DEPTH}`);
  insert(S, number, { type });
}

function unrollIndent(S, column) {
  if (S.flow > 0) return;
  while (S.indent > column) {
    S.queue.push({ type: 'BLOCK-END' });
    S.indent = S.indents.pop();
  }
}

// What ends every block: the stream's end, a directive, a document marker.
function closeBlocks(S) {
  unrollIndent(S, -1);
  removeSimpleKey(S);
  S.keyAllowed = false;
}

function fetchStreamEnd(S) {
  if (S.col !== 0) [S.col, S.line] = [0, S.line + 1];
  closeBlocks(S);
  S.queue.push({ type: 'STREAM-END' });
}

function fetchDocumentMarker(S) {
  closeBlocks(S);
  const type = at(S) === '-' ? 'DOCUMENT-START' : 'DOCUMENT-END';
  for (let k = 0; k < 3; k++) skip(S);
  S.queue.push({ type });
}

// An indicator of one character as the token `type`.
function indicator(S, type) {
  skip(S);
  S.queue.push({ type });
  return true;
}

function fetchFlowStart(S, type) {
  saveSimpleKey(S);
  S.keys.push({ ...NO_KEY, number: S.parsed + S.queue.length });
  S.flow += 1;
  if (S.flow > MAX_DEPTH) throw fault(`exceeded max depth of ${MAX_DEPTH}`);
  S.keyAllowed = true;
  return indicator(S, type);
}

function fetchFlowEnd(S, type) {
  removeSimpleKey(S);
  if (S.flow > 0) {
    S.flow -= 1;
    S.keyOfToken.delete(S.keys.pop().number);
  }
  S.keyAllowed = false;
  return indicator(S, type);
}

function fetchFlowEntry(S) {
  removeSimpleKey(S);
  S.keyAllowed = true;
  return indicator(S, 'FLOW-ENTRY');
}

// A `-` or `?` that opens a block entry: allowed where a simple key is, and it may open a block collection.
function blockEntry(S, type, opens, refusal) {
  if (S.flow === 0) {
    if (!S.keyAllowed) throw fault(refusal);
    rollIndent(S, S.col, -1, opens);
  }
  removeSimpleKey(S);
  S.keyAllowed = type === 'BLOCK-ENTRY' || S.flow === 0;
  return indicator(S, type);
}

function fetchValue(S) {
  const key = S.keys[S.keys.length - 1];
  if (isValidKey(S, key)) {
    insert(S, key.number, { type: 'KEY' });
    rollIndent(S, key.col, key.number, 'BLOCK-MAPPING-START');
    key.possible = false;
    S.keyOfToken.delete(key.number);
    S.keyAllowed = false;
  } else {
    if (S.flow === 0) {
      if (!S.keyAllowed) throw fault('mapping values are not allowed in this context');
      rollIndent(S, S.col, -1, 'BLOCK-MAPPING-START');
    }
    S.keyAllowed = S.flow === 0;
  }
  return indicator(S, 'VALUE');
}

// A token that may be a simple key and after which none may start: an anchor, a tag, a quoted or plain scalar.
function fetchKeyable(S, scan) {
  saveSimpleKey(S);
  S.keyAllowed = false;
  S.queue.push(scan(S));
  return true;
}

function fetchBlockScalar(S, literal) {
  removeSimpleKey(S);
  S.keyAllowed = true;
  S.queue.push(scanBlockScalar(S, literal));
  return true;
}

// A `?` or `:` is an indicator inside a flow collection, and before a blank anywhere.
const indicates = (S) => S.flow > 0 || isBlankZ(at(S, 1));

// What each indicator fetches; false when it is none where it stands (then it may start a plain scalar).
const FETCH = new Map([
  ['[', (S) => fetchFlowStart(S, 'FLOW-SEQUENCE-START')],
  ['{', (S) => fetchFlowStart(S, 'FLOW-MAPPING-START')],
  [']', (S) => fetchFlowEnd(S, 'FLOW-SEQUENCE-END')],
  ['}', (S) => fetchFlowEnd(S, 'FLOW-MAPPING-END')],
  [',', fetchFlowEntry],
  ['-', (S) => isBlankZ(at(S, 1)) && blockEntry(S, 'BLOCK-ENTRY', 'BLOCK-SEQUENCE-START', 'block sequence entries are not allowed in this context')],
  ['?', (S) => indicates(S) && blockEntry(S, 'KEY', 'BLOCK-MAPPING-START', 'mapping keys are not allowed in this context')],
  [':', (S) => indicates(S) && fetchValue(S)],
  ['*', (S) => fetchKeyable(S, () => scanAnchor(S, 'ALIAS'))],
  ['&', (S) => fetchKeyable(S, () => scanAnchor(S, 'ANCHOR'))],
  ['!', (S) => fetchKeyable(S, scanTag)],
  ['|', (S) => S.flow === 0 && fetchBlockScalar(S, true)],
  ['>', (S) => S.flow === 0 && fetchBlockScalar(S, false)],
  ["'", (S) => fetchKeyable(S, () => scanFlowScalar(S, true))],
  ['"', (S) => fetchKeyable(S, () => scanFlowScalar(S, false))],
]);

// Whether a plain scalar may start with the character at the cursor.
function startsPlain(S) {
  const [c, next] = [at(S), at(S, 1)];
  if (!isBlankZ(c) && !'-?:,[]{}#&*!|>\'"%@`'.includes(c)) return true;
  return (c === '-' && !isBlank(next)) || (S.flow === 0 && (c === '?' || c === ':') && !isBlankZ(next));
}

function fetchNextToken(S) {
  at(S);
  if (!S.started) {
    Object.assign(S, { started: true, indent: -1, keys: [{ ...NO_KEY }], keyAllowed: true });
    S.queue.push({ type: 'STREAM-START' });
    return;
  }
  scanToNextToken(S);
  unrollIndent(S, S.col);
  if (at(S) === '') return fetchStreamEnd(S);
  if (S.col === 0 && at(S) === '%') {
    closeBlocks(S);
    S.queue.push(scanDirective(S));
    return;
  }
  if (atDocumentMarker(S)) return fetchDocumentMarker(S);
  if (!FETCH.get(at(S))?.(S)) {
    if (!startsPlain(S)) throw fault('found character that cannot start any token');
    fetchKeyable(S, scanPlainScalar);
  }
  if (S.queue[S.queue.length - 1].type !== 'BLOCK-ENTRY') scanLineComment(S);
}

// More tokens into the queue: until three wait, and on while the first may still become a simple key.
function fetchMoreTokens(S) {
  for (;;) {
    if (S.queue.length > 2) {
      const key = S.keys[S.keyOfToken.get(S.parsed)];
      if (key === undefined || !isValidKey(S, key)) break;
    }
    fetchNextToken(S);
  }
  S.available = true;
}

/** peekToken(S): the next token of the stream, left in place. */
export function peekToken(S) {
  if (!S.available) fetchMoreTokens(S);
  return S.queue[0];
}

/** skipToken(S): the next token of the stream taken off. */
export function skipToken(S) {
  S.available = false;
  S.parsed += 1;
  S.queue.shift();
}
