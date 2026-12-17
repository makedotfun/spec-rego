// L095-annotations: find METADATA comment blocks in a module and parse each block's YAML
// into an annotation object (OPA ast/parser.go metadataBlocks, metadataParser.Parse).

import { CODES, regoError } from '../../core/errors.js';
import { annotationFromMap } from './values.js';
import { parseYaml } from './yaml.js';

export function isMetadataComment(comment) {
  if (comment.col !== 1 || !comment.text.startsWith('#')) return false;
  return comment.text.slice(1).trimStart().startsWith('METADATA');
}

function blockBuster(curr, prev) {
  return curr.col !== 1 || curr.line - 1 !== prev.line || isMetadataComment(curr);
}

function metadataBlocks(comments) {
  const blocks = [];
  let i = 0;
  while (i < comments.length) {
    if (!isMetadataComment(comments[i])) {
      i += 1;
      continue;
    }
    let end = i + 1;
    while (end < comments.length && !blockBuster(comments[end], comments[end - 1])) end += 1;
    blocks.push(comments.slice(i, end));
    i = end;
  }
  return blocks;
}

function blockContent(comments) {
  let out = '';
  for (const c of comments.slice(1)) {
    let s = c.text;
    if (s.startsWith('#')) s = s.slice(1);
    if (s.startsWith(' ')) s = s.slice(1);
    out += `${s}\n`;
  }
  return out;
}

function parseBlock(comments, moduleIndex) {
  const text = blockContent(comments);
  if (text.trim() === '') throw regoError(CODES.parse, 'expected METADATA block, found whitespace');
  try {
    const raw = parseYaml(text);
    return annotationFromMap(raw, {
      row: comments[0].line,
      endRow: comments[comments.length - 1].line,
      moduleIndex,
    });
  } catch (err) {
    throw regoError(CODES.parse, `yaml: ${err.message}`);
  }
}

/** moduleAnnotations(module, moduleIndex): the annotations of the module's METADATA blocks. */
export function moduleAnnotations(module, moduleIndex) {
  const comments = module.comments ?? [];
  const annotations = [];
  for (const block of metadataBlocks(comments)) {
    annotations.push(parseBlock(block, moduleIndex));
  }
  return annotations;
}
