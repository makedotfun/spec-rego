// Directives, anchors, aliases and tags of the YAML scanner (scannerc.go of go.yaml.in/yaml/v3 v3.0.6; MIT and
// Apache-2.0, Copyright (c) 2006-2010 Kirill Simonov, (c) 2011-2019 Canonical Ltd).

import { fail, finishLine, hexValue, utf8Decode, isAlpha, isBlank, isBlankZ, isDigit, isHex } from './yaml-reader.js';

const URI_EXTRA = new Set(';/?:@&=+$,.!~*\'()[]%'.split('').map((c) => c.codePointAt(0)));

const text = (cps) => String.fromCodePoint(...cps);

function anchorEnds(b, i) {
  return isBlankZ(b, i) || [0x3f, 0x3a, 0x2c, 0x5d, 0x7d, 0x25, 0x40, 0x60].includes(b[i]);
}

/** An anchor or alias name, after its `&` or `*`. */
export function scanAnchor(sc) {
  sc.skip();
  const s = [];
  while (isAlpha(sc.b, sc.pos)) {
    s.push(sc.b[sc.pos]);
    sc.skip();
  }
  if (s.length === 0 || !anchorEnds(sc.b, sc.pos)) fail('did not find expected alphabetic or numeric character');
  return text(s);
}

function tagHandle(sc, directive) {
  const { b } = sc;
  if (b[sc.pos] !== 0x21) fail("did not find expected '!'");
  const s = ['!'];
  sc.skip();
  while (isAlpha(b, sc.pos)) {
    s.push(String.fromCodePoint(b[sc.pos]));
    sc.skip();
  }
  if (b[sc.pos] === 0x21) {
    s.push('!');
    sc.skip();
  } else if (directive && s.join('') !== '!') fail("did not find expected '!'");
  return s.join('');
}

// A %XX escaped octet run of a tag URI: the octets of one UTF-8 character.
function uriEscapes(sc) {
  const { b } = sc;
  const octets = [];
  let w = 1024;
  while (w > 0) {
    if (!(b[sc.pos] === 0x25 && isHex(b, sc.pos + 1) && isHex(b, sc.pos + 2))) fail('did not find URI escaped octet');
    const octet = hexValue(b[sc.pos + 1]) * 16 + hexValue(b[sc.pos + 2]);
    if (w === 1024) {
      w = octet < 0x80 ? 1 : octet >> 5 === 6 ? 2 : octet >> 4 === 14 ? 3 : octet >> 3 === 30 ? 4 : 0;
      if (w === 0) fail('found an incorrect leading UTF-8 octet');
    } else if ((octet & 0xc0) !== 0x80) fail('found an incorrect trailing UTF-8 octet');
    octets.push(octet);
    sc.skip();
    sc.skip();
    sc.skip();
    w -= 1;
  }
  return utf8Decode(octets, true) ?? '\ufffd';
}

function tagUri(sc, head) {
  const { b } = sc;
  let s = head !== null && head.length > 1 ? head.slice(1) : '';
  let hasTag = head !== null && head.length > 0;
  while (isAlpha(b, sc.pos) || URI_EXTRA.has(b[sc.pos])) {
    if (b[sc.pos] === 0x25) s += uriEscapes(sc);
    else {
      s += String.fromCodePoint(b[sc.pos]);
      sc.skip();
    }
    hasTag = true;
  }
  if (!hasTag) fail('did not find expected tag URI');
  return s;
}

/** A tag: `{handle, suffix}`. */
export function scanTag(sc) {
  const { b } = sc;
  let handle = '';
  let suffix;
  if (b[sc.pos + 1] === 0x3c) {
    sc.skip();
    sc.skip();
    suffix = tagUri(sc, null);
    if (b[sc.pos] !== 0x3e) fail("did not find the expected '>'");
    sc.skip();
  } else {
    handle = tagHandle(sc, false);
    if (handle.length > 1 && handle.endsWith('!')) suffix = tagUri(sc, null);
    else {
      suffix = tagUri(sc, handle);
      handle = '!';
      if (suffix.length === 0) [handle, suffix] = [suffix, handle];
    }
  }
  if (!isBlankZ(b, sc.pos)) fail('did not find expected whitespace or line break');
  return { handle, suffix };
}

function versionNumber(sc) {
  let value = 0;
  let length = 0;
  while (isDigit(sc.b, sc.pos)) {
    length += 1;
    if (length > 2) fail('found extremely long version number');
    value = value * 10 + sc.b[sc.pos] - 0x30;
    sc.skip();
  }
  if (length === 0) fail('did not find expected version number');
  return value;
}

/** A directive at the start of a line: `{kind: 'version', major, minor}` or `{kind: 'tag', handle, prefix}`. */
export function scanDirective(sc) {
  const { b } = sc;
  sc.skip();
  const name = [];
  while (isAlpha(b, sc.pos)) {
    name.push(String.fromCodePoint(b[sc.pos]));
    sc.skip();
  }
  if (name.length === 0) fail('could not find expected directive name');
  if (!isBlankZ(b, sc.pos)) fail('found unexpected non-alphabetical character');
  let directive;
  while (isBlank(b, sc.pos)) sc.skip();
  if (name.join('') === 'YAML') {
    const major = versionNumber(sc);
    if (b[sc.pos] !== 0x2e) fail("did not find expected digit or '.' character");
    sc.skip();
    directive = { kind: 'version', major, minor: versionNumber(sc) };
  } else if (name.join('') === 'TAG') {
    const handle = tagHandle(sc, true);
    if (!isBlank(b, sc.pos)) fail('did not find expected whitespace');
    while (isBlank(b, sc.pos)) sc.skip();
    const prefix = tagUri(sc, null);
    if (!isBlankZ(b, sc.pos)) fail('did not find expected whitespace or line break');
    directive = { kind: 'tag', handle, prefix };
  } else fail('found unknown directive name');
  finishLine(sc);
  return directive;
}
