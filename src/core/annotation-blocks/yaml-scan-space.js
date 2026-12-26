// METADATA blocks: what go.yaml.in/yaml/v3's scanner reads between tokens and at a token's edge: the blanks, line
// breaks and comments before the next token (a tab is skipped only inside a flow collection or where no simple key
// may start), the comment that ends a token's line, a `%YAML` or `%TAG` directive, an anchor or alias, and a tag.
// The comments themselves are dropped; what is kept is how far the scanner goes when it reads one, which decides
// what the next token is.
//
// Ported from go.yaml.in/yaml/v3 (scannerc.go, ported there from libyaml), Copyright (c) 2006-2011 Kirill Simonov,
// under the MIT licence; the notes of the leaves that read METADATA blocks (docs/leaves) hold the notice.

import { at, fault, isAlpha, isBlank, isBlankZ, isBreak, isBreakZ, isDigit, isHex, read, skip, skipLine, utf8Text } from './characters.js';

const PEEK = 512;
const WIDE_BREAKS = '\x85\u2028\u2029';

// Past everything up to the end of the comment that starts at `seen`.
function takeComment(S, seen) {
  while (S.pos < seen || !isBreakZ(at(S))) {
    if (isBreak(at(S))) skipLine(S);
    else skip(S);
  }
}

/** The comment that ends the line of the token just read, taken when no line break was passed since. */
export function scanLineComment(S) {
  if (S.newlines > 0) return;
  let peek = 0;
  while (peek < PEEK && isBlank(at(S, peek))) peek += 1;
  if (peek < PEEK && at(S, peek) === '#') takeComment(S, S.pos + peek);
}

// The comment the cursor stands on and the comment lines below it, taken; the scanner looks 512 places ahead of
// each for the next and stops at a line break of more than one byte.
function scanComments(S) {
  for (let peek = 0; peek < PEEK; peek++) {
    const c = at(S, peek);
    if (isBlank(c) || c === '\n' || c === '\r') continue;
    if (c !== '#') return;
    takeComment(S, S.pos + peek);
    if (WIDE_BREAKS.includes(at(S)) && at(S) !== '') return;
    peek = 0;
  }
}

/** Past blanks, comments and line breaks to the next token; a line break in a block lets a simple key start. */
export function scanToNextToken(S) {
  for (;;) {
    if (S.col === 0 && S.marked) skip(S);
    while (at(S) === ' ' || ((S.flow > 0 || !S.keyAllowed) && at(S) === '\t')) skip(S);
    if (at(S) === '#') scanComments(S);
    if (!isBreak(at(S))) return;
    skipLine(S);
    if (S.flow === 0) S.keyAllowed = true;
  }
}

const skipBlanks = (S) => {
  while (isBlank(at(S))) skip(S);
};

function readAlphas(S) {
  let text = '';
  while (isAlpha(at(S))) text += read(S);
  return text;
}

// One number of a %YAML directive: one or two digits.
function versionNumber(S) {
  let [value, length] = [0, 0];
  for (; isDigit(at(S)); length++) {
    if (length === 2) throw fault('found extremely long version number');
    value = value * 10 + Number(read(S));
  }
  if (length === 0) throw fault('did not find expected version number');
  return value;
}

function versionDirective(S) {
  skipBlanks(S);
  const major = versionNumber(S);
  if (at(S) !== '.') throw fault("did not find expected digit or '.' character");
  skip(S);
  return { type: 'VERSION-DIRECTIVE', major, minor: versionNumber(S) };
}

// A tag handle: `!`, `!!` or `!word!` (a directive's must close with `!` unless it is `!` alone).
function tagHandle(S, directive) {
  if (at(S) !== '!') throw fault("did not find expected '!'");
  let handle = read(S) + readAlphas(S);
  if (at(S) === '!') handle += read(S);
  else if (directive && handle !== '!') throw fault("did not find expected '!'");
  return handle;
}

// The octets of a run of %XX escapes that make one UTF-8 character.
function uriEscapes(S) {
  const octets = [];
  for (let left = 0; octets.length === 0 || left > 0; left--) {
    if (!(at(S) === '%' && isHex(at(S, 1)) && isHex(at(S, 2)))) throw fault('did not find URI escaped octet');
    const octet = Number.parseInt(at(S, 1) + at(S, 2), 16);
    if (octets.length === 0) {
      left = octet < 0x80 ? 1 : (octet & 0xe0) === 0xc0 ? 2 : (octet & 0xf0) === 0xe0 ? 3 : (octet & 0xf8) === 0xf0 ? 4 : 0;
      if (left === 0) throw fault('found an incorrect leading UTF-8 octet');
    } else if ((octet & 0xc0) !== 0x80) throw fault('found an incorrect trailing UTF-8 octet');
    octets.push(octet);
    for (let k = 0; k < 3; k++) skip(S);
  }
  return utf8Text(octets);
}

const isUriChar = (c) => isAlpha(c) || (c !== '' && ";/?:@&=+$,.!~*'()[]%".includes(c));

// A tag's URI after `head` (a handle whose text past the `!` opens the URI).
function tagUri(S, head) {
  let uri = head.slice(1);
  let found = head !== '';
  for (; isUriChar(at(S)); found = true) uri += at(S) === '%' ? uriEscapes(S) : read(S);
  if (!found) throw fault('did not find expected tag URI');
  return uri;
}

function tagDirective(S) {
  skipBlanks(S);
  const handle = tagHandle(S, true);
  if (!isBlank(at(S))) throw fault('did not find expected whitespace');
  skipBlanks(S);
  const prefix = tagUri(S, '');
  if (!isBlankZ(at(S))) throw fault('did not find expected whitespace or line break');
  return { type: 'TAG-DIRECTIVE', value: handle, prefix };
}

/** The directive that starts at the cursor (`%YAML 1.1`, `%TAG !e! prefix`), with the rest of its line. */
export function scanDirective(S) {
  skip(S);
  const name = readAlphas(S);
  if (name === '') throw fault('could not find expected directive name');
  if (!isBlankZ(at(S))) throw fault('found unexpected non-alphabetical character');
  if (name !== 'YAML' && name !== 'TAG') throw fault('found unknown directive name');
  const token = name === 'YAML' ? versionDirective(S) : tagDirective(S);
  skipBlanks(S);
  if (at(S) === '#') while (!isBreakZ(at(S))) skip(S);
  if (!isBreakZ(at(S))) throw fault('did not find expected comment or line break');
  skipLine(S);
  return token;
}

/** The anchor (`&name`) or alias (`*name`) at the cursor, a token of `type`. */
export function scanAnchor(S, type) {
  skip(S);
  const value = readAlphas(S);
  const ends = isBlankZ(at(S)) || '?:,]}%@`'.includes(at(S));
  if (value === '' || !ends) throw fault('did not find expected alphabetic or numeric character');
  return { type, value };
}

/** The tag at the cursor: {value: its handle, suffix}; a verbatim `!<uri>` and a lone `!` have no handle. */
export function scanTag(S) {
  let handle = '';
  let suffix;
  if (at(S, 1) === '<') {
    skip(S);
    skip(S);
    suffix = tagUri(S, '');
    if (at(S) !== '>') throw fault("did not find the expected '>'");
    skip(S);
  } else {
    handle = tagHandle(S, false);
    if (handle.length > 1 && handle.endsWith('!')) suffix = tagUri(S, '');
    else {
      suffix = tagUri(S, handle);
      handle = '!';
      if (suffix === '') [handle, suffix] = ['', '!'];
    }
  }
  if (!isBlankZ(at(S))) throw fault('did not find expected whitespace or line break');
  return { type: 'TAG', value: handle, suffix };
}
