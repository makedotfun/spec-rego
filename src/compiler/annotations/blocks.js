// L095-annotations: a module's METADATA blocks, as OPA's parser finds them among its comments (parser.go,
// metadataBlocks): a comment at column 1 whose text, trimmed, starts `METADATA` opens one, and each comment at column
// 1 on the very next line that opens none continues it. The block's YAML is those comments' text, each without its
// `#` and one leading space; it is decoded and its fields checked as OPA does.

import { decodeAnnotation } from './decode.js';
import { AnnotationError, checkFields, trimSpace } from './fields.js';
import { parseYaml } from './yaml-parse.js';

const textOf = (comment) => comment.text.slice(1);

/** Whether `comment` opens a METADATA block. */
const opensBlock = (comment) => comment.col === 1 && trimSpace(textOf(comment)).startsWith('METADATA');

/** Whether `comment`, after `prev`, ends the block `prev` is in. */
const endsBlock = (comment, prev) => comment.col !== 1 || comment.line - 1 !== prev.line || opensBlock(comment);

/** The METADATA blocks among `comments`, each its comments in order. */
export function metadataBlocks(comments) {
  const blocks = [];
  for (let i = 0; i < comments.length;) {
    if (!opensBlock(comments[i])) {
      i += 1;
      continue;
    }
    let end = i + 1;
    while (end < comments.length && !endsBlock(comments[end], comments[end - 1])) end += 1;
    blocks.push(comments.slice(i, end));
    i = end;
  }
  return blocks;
}

/**
 * The annotation one block holds: the decoded fields, and `line`, the row of its `# METADATA` comment. Throws a
 * YamlError (an AnnotationError for a refused field) when OPA's parser refuses it.
 */
export function readBlock(block) {
  const yaml = block.slice(1).map((comment) => {
    const text = textOf(comment);
    return `${text.startsWith(' ') ? text.slice(1) : text}\n`;
  }).join('');
  if (trimSpace(yaml) === '') throw new AnnotationError('expected METADATA block, found whitespace');
  const raw = decodeAnnotation(parseYaml(yaml));
  checkFields(raw);
  return { ...raw, line: block[0].line };
}
