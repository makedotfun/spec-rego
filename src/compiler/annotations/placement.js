// Where a METADATA block lands: the statement below it (v1/ast/annotations.go: statementBelow, attachAnnotationsNodes,
// checkAnnotationScopes and the scope checks). The parser leaves the package and the imports without a line, so their
// lines are found again from the module's own text: the first rule's line fixes where the text starts in the source;
// without a rule the comments the text holds do; otherwise use the earliest gap that can hold the statements.
// Adapted from OPA v1.23.0 (Apache-2.0, Copyright The OPA Authors).

import { tokenize } from '../../lexer/lexer.js';
import { parseModule } from '../../parser/parser.js';
import { trimSpace } from './record.js';

// The METADATA blocks of a module's comments (v1/ast/parser.go: IsMetadataComment, blockBuster, metadataBlocks and
// the metadataParser's buffer). A comment starts a block when it begins in column 1 and, trimmed, starts with
// `METADATA`; the block goes on over the comments that follow on the next lines, in column 1, and are no METADATA
// comment themselves. The YAML of a block is its comments after the first, each without its `#` and one space.

// The text of a comment as OPA's comments hold it: without the `#`, and without a carriage return at its end.
const bodyOf = (c) => c.text.slice(1).replace(/\r$/, '');

const startsBlock = (c) => c.col === 1 && trimSpace(bodyOf(c)).startsWith('METADATA');

/** The blocks of `comments` ({text, line, col}, in source order): `{line, yaml, blank}` each. */
export function metadataBlocks(comments) {
  const blocks = [];
  for (let i = 0; i < comments.length;) {
    if (!startsBlock(comments[i])) {
      i += 1;
      continue;
    }
    let end = i + 1;
    while (end < comments.length && !(comments[end].col !== 1 || comments[end].line - 1 !== comments[end - 1].line || startsBlock(comments[end]))) end += 1;
    const lines = comments.slice(i + 1, end).map((c) => `${bodyOf(c).replace(/^ /, '')}\n`);
    const yaml = lines.join('');
    blocks.push({ line: comments[i].line, yaml, blank: trimSpace(yaml) === '' });
    i = end;
  }
  return blocks;
}

const SCOPES = ['rule', 'document', 'package', 'subpackages'];

// How many lines the module's text starts below line 1 of the source: the offset to add to a line of the text.
function textOffset(mod, tokenized) {
  if (mod.rules.length > 0) return mod.rules[0].line - parseModule(mod.text).rules[0].line;
  const inside = tokenized.comments;
  const all = mod.comments;
  if (inside.length === 0) {
    // The parser strips comments on both ends. A run of comments from the top must precede the package. A single
    // line between comments is taken for a blank one, as `package t` there parses alike; the block after a larger
    // gap has no target.
    const height = tokenized.tokens.at(-2).line;
    let offset = 0;
    for (const c of all) {
      if (c.col > 1) return Math.max(offset, c.line - height);
      if (c.line > offset + height + 1) break;
      offset = c.line;
    }
    return offset;
  }
  for (let s = 0; s + inside.length <= all.length; s += 1) {
    const delta = all[s].line - inside[0].line;
    const same = inside.every((c, i) => all[s + i].text === c.text && all[s + i].line - c.line === delta);
    if (same && (s === 0 || all[s - 1].line < delta + 1)) return delta;
  }
  return all[all.length - 1].line;
}

/** The statements of `mod` that a block can land on, by line: `{kind: 'package' | 'import' | 'rule', row, rule?}`. */
export function statements(mod) {
  const tokenized = tokenize(mod.text);
  const offset = textOffset(mod, tokenized);
  const list = [{ kind: 'package', row: 1 + offset }];
  tokenized.tokens.forEach((t, i) => {
    const after = tokenized.tokens[i - 1];
    if (t.type === 'keyword' && t.value === 'import' && !(after?.type === 'punct' && after.value === '.')) list.push({ kind: 'import', row: t.line + offset });
  });
  for (const rule of mod.rules) list.push({ kind: 'rule', row: rule.line, rule });
  return list.sort((a, b) => a.row - b.row);
}

/**
 * The scope checks of one block `a` ({scope, entrypoint}, `node` the statement below it or null): the scope it gets
 * by default and whether the block is allowed there. Returns true when OPA's parser refuses the block.
 */
export function refuses(a) {
  const kind = a.node?.kind;
  if (a.scope === '') {
    if (kind === 'rule') a.scope = a.entrypoint ? 'document' : 'rule';
    else if (kind === 'package') a.scope = 'package';
    else if (kind === 'import') a.scope = 'import';
  }
  if (!SCOPES.includes(a.scope)) return true;
  const forRule = a.scope === 'rule' || a.scope === 'document';
  if (kind !== (forRule ? 'rule' : 'package')) return true;
  return a.entrypoint && a.scope !== 'document' && a.scope !== 'package';
}
