// L095-annotations: a YAML node's properties, its anchor (`&name`) and tag (`!tag`), and the alias (`*name`) that
// names an anchored node again.

import { isBlankz, skipInline } from './yaml-reader.js';

const isAlpha = (c) => /^[0-9A-Za-z_-]$/.test(c);

/** Moves over an anchor's or alias's name: letters, digits, `_` and `-`, then a blank or an indicator. */
function readName(r) {
  const start = r.pos;
  while (isAlpha(r.ch())) r.pos += 1;
  if (r.pos === start || !(isBlankz(r.ch()) || '?:,]}%@`'.includes(r.ch()))) {
    r.fail('did not find expected alphabetic or numeric character');
  }
  return r.text.slice(start, r.pos);
}

const isUriChar = (c, flow) => /^[0-9A-Za-z_\-;/?:@&=+$.%!~*'()]$/.test(c) || (!flow && /^[,[\]]$/.test(c));

/** A tag: `!<verbatim>`, `!!suffix`, `!handle!suffix`, `!suffix` or `!` alone; a blank must follow it. */
function readTag(r, flow) {
  const start = r.pos;
  if (r.ch(1) === '<') {
    const end = r.text.indexOf('>', r.pos);
    if (end === -1) r.fail('did not find the expected \'>\'');
    r.pos = end + 1;
  } else {
    r.pos += 1;
    while (isUriChar(r.ch(), flow)) {
      if (r.ch() === '%' && !/^%[0-9A-Fa-f]{2}$/.test(r.text.slice(r.pos, r.pos + 3))) r.fail('did not find URI escaped octet');
      r.pos += 1;
    }
  }
  if (!isBlankz(r.ch()) && !(flow && r.ch() === ',')) r.fail('did not find expected whitespace or line break');
  const tag = r.text.slice(start, r.pos);
  if (/^![0-9A-Za-z_-]+!/.test(tag)) r.fail('found undefined tag handle');
  return tag;
}

/** The properties at the position, each followed by blanks: {anchor, tag}, either null when absent. */
export function readProperties(r, flow = false) {
  const props = { anchor: null, tag: null };
  for (;;) {
    if (r.ch() === '&' && props.anchor === null) {
      r.pos += 1;
      props.anchor = readName(r);
    } else if (r.ch() === '!' && props.tag === null) {
      props.tag = readTag(r, flow);
    } else {
      return props;
    }
    skipInline(r);
  }
}

/** Gives `node` its properties: the tag, and the anchor that names it for later aliases. */
export function withProperties(r, node, props) {
  if (props.tag !== null) node.tag = props.tag;
  if (props.anchor !== null) r.anchors.set(props.anchor, node);
  return node;
}

/** The node an alias names; an alias of no anchor seen yet is refused. */
export function alias(r) {
  r.pos += 1;
  const name = readName(r);
  const node = r.anchors.get(name);
  if (node === undefined) r.fail(`unknown anchor '${name}' referenced`);
  return node;
}

/** An empty node, the null of an absent value. */
export const emptyNode = (r) => ({ kind: 'scalar', value: '', style: 'plain', tag: null, line: r.line() });
