// METADATA blocks: the events of a YAML text as go.yaml.in/yaml/v3 v3.0.6's parser makes them from the scanner's
// tokens (yaml-scanner.js): STREAM-START, DOCUMENT-START and DOCUMENT-END, ALIAS, SCALAR, SEQUENCE-START
// and -END, MAPPING-START and -END, each node event with its anchor and its tag, the tag's handle put for the
// prefix its directive gives (`!!` is `tag:yaml.org,2002:`). The parser is libyaml's state machine: a state reads
// tokens, answers one event and names the state that follows. What it refuses is a YamlFault.
//
// Ported from go.yaml.in/yaml/v3 (parserc.go, ported there from libyaml), Copyright (c) 2006-2011 Kirill Simonov,
// under the MIT licence; the notes of the leaves that read METADATA blocks (docs/leaves) hold the notice.

import { fault } from './characters.js';
import { peekToken, scannerOf, skipToken } from './yaml-scanner.js';

const DEFAULT_TAGS = [{ handle: '!', prefix: '!' }, { handle: '!!', prefix: 'tag:yaml.org,2002:' }];
const EMPTY = { type: 'SCALAR', anchor: null, tag: '', value: '', plain: true };

const peek = (P) => peekToken(P.scanner);
const skip = (P) => skipToken(P.scanner);
const isOneOf = (token, ...types) => types.includes(token.type);
const popState = (P) => {
  P.state = P.states.pop();
};

// The event of a node; the state `back` is returned to once the node is through.
function node(P, back, block, indentless = false) {
  P.states.push(back);
  return STATES.get(indentless ? 'BLOCK-NODE-OR-INDENTLESS-SEQUENCE' : block ? 'BLOCK-NODE' : 'FLOW-NODE')(P);
}

// An empty scalar where a node is left out; `then` is the state that follows.
function nothing(P, then) {
  P.state = then;
  return EMPTY;
}

// The directives before a document: one %YAML (1.1 only), any %TAG, no handle twice; then the two default handles.
function directives(P) {
  let versioned = false;
  const tags = [];
  for (let token = peek(P); isOneOf(token, 'VERSION-DIRECTIVE', 'TAG-DIRECTIVE'); token = peek(P)) {
    if (token.type === 'VERSION-DIRECTIVE') {
      if (versioned) throw fault('found duplicate %YAML directive');
      if (token.major !== 1 || token.minor !== 1) throw fault('found incompatible YAML document');
      versioned = true;
    } else {
      if (tags.some((tag) => tag.handle === token.value)) throw fault('found duplicate %TAG directive');
      tags.push({ handle: token.value, prefix: token.prefix });
    }
    skip(P);
  }
  P.tags = [...tags, ...DEFAULT_TAGS.filter((tag) => !tags.some((own) => own.handle === tag.handle))];
}

function documentStart(P, implicit) {
  let token = peek(P);
  while (!implicit && token.type === 'DOCUMENT-END') {
    skip(P);
    token = peek(P);
  }
  if (token.type === 'STREAM-END') {
    skip(P);
    P.state = 'END';
    return { type: 'STREAM-END' };
  }
  const bare = implicit && !isOneOf(token, 'VERSION-DIRECTIVE', 'TAG-DIRECTIVE', 'DOCUMENT-START');
  directives(P);
  if (!bare) {
    if (peek(P).type !== 'DOCUMENT-START') throw fault('did not find expected <document start>');
    skip(P);
  }
  P.states.push('DOCUMENT-END');
  P.state = bare ? 'BLOCK-NODE' : 'DOCUMENT-CONTENT';
  return { type: 'DOCUMENT-START' };
}

function documentContent(P) {
  if (!isOneOf(peek(P), 'VERSION-DIRECTIVE', 'TAG-DIRECTIVE', 'DOCUMENT-START', 'DOCUMENT-END', 'STREAM-END')) return STATES.get('BLOCK-NODE')(P);
  popState(P);
  return EMPTY;
}

function documentEnd(P) {
  if (peek(P).type === 'DOCUMENT-END') skip(P);
  P.tags = [];
  P.state = 'DOCUMENT-START';
  return { type: 'DOCUMENT-END' };
}

// The anchor and the tag written before a node's content, in either order: {anchor, tag}, the tag in full.
function properties(P) {
  let [anchor, tagged] = [null, null];
  for (let token = peek(P); (token.type === 'ANCHOR' && anchor === null) || (token.type === 'TAG' && tagged === null); token = peek(P)) {
    if (token.type === 'ANCHOR') anchor = token.value;
    else tagged = token;
    skip(P);
  }
  if (tagged === null) return { anchor, tag: '' };
  if (tagged.value === '') return { anchor, tag: tagged.suffix };
  const directive = P.tags.find((tag) => tag.handle === tagged.value);
  if (directive === undefined) throw fault('found undefined tag handle');
  return { anchor, tag: directive.prefix + tagged.suffix };
}

const COLLECTIONS = new Map([
  ['FLOW-SEQUENCE-START', { type: 'SEQUENCE-START', then: 'FLOW-SEQUENCE-FIRST-ENTRY', block: false }],
  ['FLOW-MAPPING-START', { type: 'MAPPING-START', then: 'FLOW-MAPPING-FIRST-KEY', block: false }],
  ['BLOCK-SEQUENCE-START', { type: 'SEQUENCE-START', then: 'BLOCK-SEQUENCE-FIRST-ENTRY', block: true }],
  ['BLOCK-MAPPING-START', { type: 'MAPPING-START', then: 'BLOCK-MAPPING-FIRST-KEY', block: true }],
]);

function parseNode(P, block, indentless) {
  if (peek(P).type === 'ALIAS') {
    const anchor = peek(P).value;
    popState(P);
    skip(P);
    return { type: 'ALIAS', anchor };
  }
  const props = properties(P);
  const token = peek(P);
  if (indentless && token.type === 'BLOCK-ENTRY') {
    P.state = 'INDENTLESS-SEQUENCE-ENTRY';
    return { type: 'SEQUENCE-START', ...props };
  }
  if (token.type === 'SCALAR') {
    popState(P);
    skip(P);
    return { type: 'SCALAR', ...props, value: token.value, plain: token.plain };
  }
  const collection = COLLECTIONS.get(token.type);
  if (collection !== undefined && (block || !collection.block)) {
    P.state = collection.then;
    return { type: collection.type, ...props };
  }
  if (props.anchor === null && props.tag === '') throw fault('did not find expected node content');
  popState(P);
  return { ...EMPTY, ...props };
}

function blockSequenceEntry(P, first) {
  if (first) skip(P);
  if (peek(P).type === 'BLOCK-END') {
    popState(P);
    skip(P);
    return { type: 'SEQUENCE-END' };
  }
  if (peek(P).type !== 'BLOCK-ENTRY') throw fault("did not find expected '-' indicator");
  skip(P);
  if (isOneOf(peek(P), 'BLOCK-ENTRY', 'BLOCK-END')) return nothing(P, 'BLOCK-SEQUENCE-ENTRY');
  return node(P, 'BLOCK-SEQUENCE-ENTRY', true);
}

function indentlessSequenceEntry(P) {
  if (peek(P).type !== 'BLOCK-ENTRY') {
    popState(P);
    return { type: 'SEQUENCE-END' };
  }
  skip(P);
  if (isOneOf(peek(P), 'BLOCK-ENTRY', 'KEY', 'VALUE', 'BLOCK-END')) return nothing(P, 'INDENTLESS-SEQUENCE-ENTRY');
  return node(P, 'INDENTLESS-SEQUENCE-ENTRY', true);
}

function blockMappingKey(P, first) {
  if (first) skip(P);
  if (peek(P).type === 'BLOCK-END') {
    popState(P);
    skip(P);
    return { type: 'MAPPING-END' };
  }
  if (peek(P).type !== 'KEY') throw fault('did not find expected key');
  skip(P);
  if (isOneOf(peek(P), 'KEY', 'VALUE', 'BLOCK-END')) return nothing(P, 'BLOCK-MAPPING-VALUE');
  return node(P, 'BLOCK-MAPPING-VALUE', true, true);
}

function blockMappingValue(P) {
  if (peek(P).type !== 'VALUE') return nothing(P, 'BLOCK-MAPPING-KEY');
  skip(P);
  if (isOneOf(peek(P), 'KEY', 'VALUE', 'BLOCK-END')) return nothing(P, 'BLOCK-MAPPING-KEY');
  return node(P, 'BLOCK-MAPPING-KEY', true, true);
}

// The entry of a flow collection that closes with `close`: past the `,` every entry but the first needs; true
// when the collection ends here.
function flowEntry(P, first, close, problem) {
  if (first) skip(P);
  if (peek(P).type === close) return true;
  if (!first) {
    if (peek(P).type !== 'FLOW-ENTRY') throw fault(problem);
    skip(P);
  }
  return peek(P).type === close;
}

function flowEnd(P, type) {
  popState(P);
  skip(P);
  return { type };
}

function flowSequenceEntry(P, first) {
  if (flowEntry(P, first, 'FLOW-SEQUENCE-END', "did not find expected ',' or ']'")) return flowEnd(P, 'SEQUENCE-END');
  if (peek(P).type !== 'KEY') return node(P, 'FLOW-SEQUENCE-ENTRY', false);
  skip(P);
  P.state = 'FLOW-SEQUENCE-ENTRY-MAPPING-KEY';
  return { type: 'MAPPING-START', anchor: null, tag: '' };
}

function flowSequenceEntryMappingKey(P) {
  if (!isOneOf(peek(P), 'VALUE', 'FLOW-ENTRY', 'FLOW-SEQUENCE-END')) return node(P, 'FLOW-SEQUENCE-ENTRY-MAPPING-VALUE', false);
  skip(P);
  return nothing(P, 'FLOW-SEQUENCE-ENTRY-MAPPING-VALUE');
}

function flowSequenceEntryMappingValue(P) {
  if (peek(P).type === 'VALUE') {
    skip(P);
    if (!isOneOf(peek(P), 'FLOW-ENTRY', 'FLOW-SEQUENCE-END')) return node(P, 'FLOW-SEQUENCE-ENTRY-MAPPING-END', false);
  }
  return nothing(P, 'FLOW-SEQUENCE-ENTRY-MAPPING-END');
}

function flowMappingKey(P, first) {
  if (flowEntry(P, first, 'FLOW-MAPPING-END', "did not find expected ',' or '}'")) return flowEnd(P, 'MAPPING-END');
  if (peek(P).type !== 'KEY') return node(P, 'FLOW-MAPPING-EMPTY-VALUE', false);
  skip(P);
  if (isOneOf(peek(P), 'VALUE', 'FLOW-ENTRY', 'FLOW-MAPPING-END')) return nothing(P, 'FLOW-MAPPING-VALUE');
  return node(P, 'FLOW-MAPPING-VALUE', false);
}

function flowMappingValue(P, empty) {
  if (!empty && peek(P).type === 'VALUE') {
    skip(P);
    if (!isOneOf(peek(P), 'FLOW-ENTRY', 'FLOW-MAPPING-END')) return node(P, 'FLOW-MAPPING-KEY', false);
  }
  return nothing(P, 'FLOW-MAPPING-KEY');
}

function streamStart(P) {
  if (peek(P).type !== 'STREAM-START') throw fault('did not find expected <stream-start>');
  skip(P);
  P.state = 'IMPLICIT-DOCUMENT-START';
  return { type: 'STREAM-START' };
}

const STATES = new Map([
  ['STREAM-START', streamStart],
  ['IMPLICIT-DOCUMENT-START', (P) => documentStart(P, true)],
  ['DOCUMENT-START', (P) => documentStart(P, false)],
  ['DOCUMENT-CONTENT', documentContent],
  ['DOCUMENT-END', documentEnd],
  ['BLOCK-NODE', (P) => parseNode(P, true, false)],
  ['BLOCK-NODE-OR-INDENTLESS-SEQUENCE', (P) => parseNode(P, true, true)],
  ['FLOW-NODE', (P) => parseNode(P, false, false)],
  ['BLOCK-SEQUENCE-FIRST-ENTRY', (P) => blockSequenceEntry(P, true)],
  ['BLOCK-SEQUENCE-ENTRY', (P) => blockSequenceEntry(P, false)],
  ['INDENTLESS-SEQUENCE-ENTRY', indentlessSequenceEntry],
  ['BLOCK-MAPPING-FIRST-KEY', (P) => blockMappingKey(P, true)],
  ['BLOCK-MAPPING-KEY', (P) => blockMappingKey(P, false)],
  ['BLOCK-MAPPING-VALUE', blockMappingValue],
  ['FLOW-SEQUENCE-FIRST-ENTRY', (P) => flowSequenceEntry(P, true)],
  ['FLOW-SEQUENCE-ENTRY', (P) => flowSequenceEntry(P, false)],
  ['FLOW-SEQUENCE-ENTRY-MAPPING-KEY', flowSequenceEntryMappingKey],
  ['FLOW-SEQUENCE-ENTRY-MAPPING-VALUE', flowSequenceEntryMappingValue],
  ['FLOW-SEQUENCE-ENTRY-MAPPING-END', (P) => nothingMore(P)],
  ['FLOW-MAPPING-FIRST-KEY', (P) => flowMappingKey(P, true)],
  ['FLOW-MAPPING-KEY', (P) => flowMappingKey(P, false)],
  ['FLOW-MAPPING-VALUE', (P) => flowMappingValue(P, false)],
  ['FLOW-MAPPING-EMPTY-VALUE', (P) => flowMappingValue(P, true)],
]);

// The end of the one-pair mapping a `key: value` entry of a flow sequence is.
function nothingMore(P) {
  peek(P);
  P.state = 'FLOW-SEQUENCE-ENTRY';
  return { type: 'MAPPING-END' };
}

/** parserOf(text): the parser's state over the YAML `text`, nothing read yet. */
export function parserOf(text) {
  return { scanner: scannerOf(text), state: 'STREAM-START', states: [], tags: [] };
}

/** nextEvent(P): the next event of the stream. */
export function nextEvent(P) {
  return STATES.get(P.state)(P);
}
