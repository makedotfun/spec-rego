// The YAML parser: tokens to a node tree (parserc.go and the node builder of decode.go in go.yaml.in/yaml/v3 v3.0.6;
// MIT and Apache-2.0, Copyright (c) 2006-2010 Kirill Simonov, (c) 2011-2019 Canonical Ltd). It reads the first
// document of the text, as yaml.Unmarshal does. A node is `{kind: 'scalar', tag, value, style}`,
// `{kind: 'seq' | 'map', tag, content}` or `{kind: 'alias', name, target}`; a node that has an anchor is named in the
// anchors table the aliases read.

import { fail } from './yaml-reader.js';
import { Scanner } from './yaml-scan.js';
import { resolve, shortTag, TAGS } from './yaml-resolve.js';

const DEFAULT_HANDLES = { '!': '!', '!!': 'tag:yaml.org,2002:' };
const isOneOf = (token, ...types) => types.includes(token.type);

class YamlParser {
  constructor(text) {
    this.sc = new Scanner(text);
    this.handles = { ...DEFAULT_HANDLES };
    this.anchors = new Map();
  }

  // The tag an event carries: its handle's prefix and its suffix, or '' for none.
  tagOf(token) {
    if (token === null) return '';
    if (token.handle === '') return token.suffix;
    if (!(token.handle in this.handles)) fail('found undefined tag handle');
    return this.handles[token.handle] + token.suffix;
  }

  scalarNode(tagText, value, style, anchor) {
    let tag;
    if (tagText !== '' && tagText !== '!') tag = shortTag(tagText);
    else if (style !== 'plain') tag = TAGS.str;
    else if (value === '<<') tag = TAGS.merge;
    else tag = resolve('', value).tag;
    const node = { kind: 'scalar', tag, value, style, tagged: tagText !== '' && tagText !== '!' };
    if (anchor !== null) this.anchors.set(anchor, node);
    return node;
  }

  collection(kind, tagText, anchor, flow) {
    const tag = tagText !== '' && tagText !== '!' ? shortTag(tagText) : kind === 'seq' ? TAGS.seq : TAGS.map;
    const node = { kind, tag, content: [], flow };
    if (anchor !== null) this.anchors.set(anchor, node);
    return node;
  }

  empty(tagText = '', anchor = null) {
    return this.scalarNode(tagText, '', 'plain', anchor);
  }

  // A node, as libyaml's parse_node: `block` allows block collections, `indentless` a sequence at its key's indent.
  node(block, indentless) {
    const { sc } = this;
    let token = sc.peek();
    if (token.type === 'alias') {
      sc.take();
      const target = this.anchors.get(token.value);
      if (target === undefined) fail(`unknown anchor '${token.value}' referenced`);
      return { kind: 'alias', name: token.value, target };
    }
    let anchor = null;
    let tagToken = null;
    if (token.type === 'anchor') {
      anchor = sc.take().value;
      if (sc.peek().type === 'tag') tagToken = sc.take();
    } else if (token.type === 'tag') {
      tagToken = sc.take();
      if (sc.peek().type === 'anchor') anchor = sc.take().value;
    }
    const tagText = this.tagOf(tagToken);
    token = sc.peek();
    if (indentless && token.type === 'block-entry') return this.indentlessSequence(tagText, anchor);
    if (token.type === 'scalar') {
      sc.take();
      return this.scalarNode(tagText, token.value, token.style, anchor);
    }
    if (token.type === 'flow-sequence-start') return this.flowSequence(tagText, anchor);
    if (token.type === 'flow-mapping-start') return this.flowMapping(tagText, anchor);
    if (block && token.type === 'block-sequence-start') return this.blockSequence(tagText, anchor);
    if (block && token.type === 'block-mapping-start') return this.blockMapping(tagText, anchor);
    if (anchor !== null || tagToken !== null) return this.empty(tagText, anchor);
    return fail('did not find expected node content');
  }

  blockSequence(tagText, anchor) {
    const { sc } = this;
    const seq = this.collection('seq', tagText, anchor, false);
    sc.take();
    for (;;) {
      const token = sc.peek();
      if (token.type === 'block-entry') {
        sc.take();
        seq.content.push(isOneOf(sc.peek(), 'block-entry', 'block-end') ? this.empty() : this.node(true, false));
      } else if (token.type === 'block-end') {
        sc.take();
        return seq;
      } else fail("did not find expected '-' indicator");
    }
  }

  indentlessSequence(tagText, anchor) {
    const { sc } = this;
    const seq = this.collection('seq', tagText, anchor, false);
    while (sc.peek().type === 'block-entry') {
      sc.take();
      seq.content.push(isOneOf(sc.peek(), 'block-entry', 'key', 'value', 'block-end') ? this.empty() : this.node(true, false));
    }
    return seq;
  }

  blockMapping(tagText, anchor) {
    const { sc } = this;
    const map = this.collection('map', tagText, anchor, false);
    sc.take();
    for (;;) {
      const token = sc.peek();
      if (token.type === 'block-end') {
        sc.take();
        return map;
      }
      if (token.type !== 'key') fail('did not find expected key');
      sc.take();
      map.content.push(isOneOf(sc.peek(), 'key', 'value', 'block-end') ? this.empty() : this.node(true, true));
      if (sc.peek().type === 'value') {
        sc.take();
        map.content.push(isOneOf(sc.peek(), 'key', 'value', 'block-end') ? this.empty() : this.node(true, true));
      } else map.content.push(this.empty());
    }
  }

  // The key and the value of one `? key : value` pair of a flow collection, up to `end`.
  flowPair(map, end) {
    const { sc } = this;
    sc.take();
    map.content.push(isOneOf(sc.peek(), 'value', 'flow-entry', end) ? this.empty() : this.node(false, false));
    if (sc.peek().type === 'value') {
      sc.take();
      map.content.push(isOneOf(sc.peek(), 'flow-entry', end) ? this.empty() : this.node(false, false));
    } else map.content.push(this.empty());
  }

  flowSequence(tagText, anchor) {
    const { sc } = this;
    const seq = this.collection('seq', tagText, anchor, true);
    sc.take();
    let first = true;
    for (;;) {
      if (sc.peek().type === 'flow-sequence-end') {
        sc.take();
        return seq;
      }
      if (!first) {
        if (sc.peek().type !== 'flow-entry') fail("did not find expected ',' or ']'");
        sc.take();
      }
      first = false;
      const token = sc.peek();
      if (token.type === 'key') {
        const pair = this.collection('map', '', null, true);
        this.flowPair(pair, 'flow-sequence-end');
        seq.content.push(pair);
      } else if (token.type !== 'flow-sequence-end') seq.content.push(this.node(false, false));
    }
  }

  flowMapping(tagText, anchor) {
    const { sc } = this;
    const map = this.collection('map', tagText, anchor, true);
    sc.take();
    let first = true;
    for (;;) {
      if (sc.peek().type === 'flow-mapping-end') {
        sc.take();
        return map;
      }
      if (!first) {
        if (sc.peek().type !== 'flow-entry') fail("did not find expected ',' or '}'");
        sc.take();
      }
      first = false;
      const token = sc.peek();
      if (token.type === 'key') this.flowPair(map, 'flow-mapping-end');
      else if (token.type !== 'flow-mapping-end') {
        map.content.push(this.node(false, false), this.empty());
      }
    }
  }

  directives() {
    const { sc } = this;
    let version = false;
    const seen = new Set();
    while (sc.peek().type === 'directive') {
      const d = sc.take();
      if (d.kind === 'version') {
        if (version) fail('found duplicate %YAML directive');
        if (d.major !== 1 || (d.minor !== 1 && d.minor !== 2)) fail('found incompatible YAML document');
        version = true;
      } else {
        if (seen.has(d.handle)) fail('found duplicate %TAG directive');
        seen.add(d.handle);
        this.handles[d.handle] = d.prefix;
      }
    }
  }

  /** The root node of the first document, or null for none. */
  document() {
    const { sc } = this;
    sc.take();
    const explicit = sc.peek().type === 'directive' || sc.peek().type === 'document-start';
    if (!explicit && sc.peek().type === 'stream-end') return null;
    this.directives();
    if (explicit && sc.peek().type !== 'document-start') fail('did not find expected <document start>');
    if (explicit) sc.take();
    const stop = isOneOf(sc.peek(), 'directive', 'document-start', 'document-end', 'stream-end');
    const root = stop ? this.empty() : this.node(true, false);
    if (sc.peek().type === 'document-end') sc.take();
    return root;
  }
}

/** parseYaml(text): the root node of the first YAML document of `text`, or null for none; throws a YamlError. */
export function parseYaml(text) {
  const parser = new YamlParser(text === '' ? '\n' : text);
  return parser.document();
}
