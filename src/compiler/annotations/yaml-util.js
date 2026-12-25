// L095-annotations: the YAML reader for METADATA blocks (OPA uses go-yaml v3). A node is
// {kind: 'scalar', value, style, tag}, {kind: 'seq', items, tag}, {kind: 'map', pairs, tag} (pairs are
// [key, value] nodes) or {kind: 'alias', name, target}; style is plain, single, double, literal or folded.
// Anchors are resolved while parsing, as go-yaml's node graph does: an alias holds its anchored node, and an
// unknown anchor is a parse error wherever it stands. Duplicate keys are the decoder's business (decode.js),
// so a mapping under an unknown annotation field is never checked for them, as in OPA.

/** A YAML syntax error; the stage reports it as OPA's rego_parse_error. */
export class YamlError extends Error {}

/** The empty plain scalar: a missing value, an empty document. */
export const nullNode = () => ({ kind: 'scalar', value: '', style: 'plain', tag: null });

/** The count of leading spaces of `line`; a tab in the indentation is go-yaml's scanner error. */
export function indentOf(line) {
  let i = 0;
  while (line[i] === ' ') i += 1;
  if (line[i] === '\t' && line.slice(i).trim() !== '') {
    throw new YamlError("yaml: found character '\\t' that cannot start any token");
  }
  return i;
}

/** Whether `line` holds nothing a block structure reads: blank, or a YAML comment. */
export function isBlankOrComment(line) {
  const text = line.trimStart();
  return text === '' || text.startsWith('#');
}

/** The index of the first line at or after `from` that is not blank or a comment, or lines.length. */
export function significantFrom(lines, from) {
  let i = from;
  while (i < lines.length && isBlankOrComment(lines[i])) i += 1;
  return i;
}

/** `text` with a trailing YAML comment (` #...`) and trailing blanks removed. */
export function stripComment(text) {
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '#' && (i === 0 || text[i - 1] === ' ' || text[i - 1] === '\t')) {
      return text.slice(0, i).trimEnd();
    }
  }
  return text.trimEnd();
}

const ANCHOR_NAME = /^[^\s[\]{},]+/;

/**
 * Reads any anchor (`&name`) and tag (`!!str`, `!tag`, `!`) prefixes at the start of `text`, in either order.
 * Answers {anchor, tag, rest}; `rest` is what follows them (possibly empty: the node is the block below).
 */
export function readPrefixes(text) {
  let anchor = null;
  let tag = null;
  let rest = text;
  for (;;) {
    const trimmed = rest.replace(/^[ \t]+/, '');
    const head = trimmed[0];
    if (head !== '&' && head !== '!') return { anchor, tag, rest: trimmed };
    const m = ANCHOR_NAME.exec(trimmed.slice(1));
    const word = m === null ? '' : m[0];
    if (head === '&') {
      if (word === '') throw new YamlError('yaml: did not find expected alphabetic or numeric character');
      anchor = word;
    } else {
      tag = `!${word}`;
    }
    rest = trimmed.slice(1 + word.length);
    if (rest !== '' && rest[0] !== ' ' && rest[0] !== '\t') {
      throw new YamlError('yaml: did not find expected whitespace or line break');
    }
  }
}

/** Registers `node` under `anchor` (a later anchor of the name replaces it) and stamps its tag. */
export function finishNode(state, node, anchor, tag) {
  if (tag !== null) node.tag = tag;
  if (anchor !== null) state.anchors.set(anchor, node);
  return node;
}

/** The alias node of `*name`: its anchored node, or go-yaml's unknown-anchor error. */
export function aliasNode(state, name) {
  const target = state.anchors.get(name);
  if (target === undefined) throw new YamlError(`yaml: unknown anchor '${name}' referenced`);
  return { kind: 'alias', name, target, tag: null };
}
