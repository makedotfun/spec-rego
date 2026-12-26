// L075-regex-split: regex.split. The text between the matches, after Go's Split: no piece before an empty match at the
// very start, none after one at the very end. Its row is in DESIGN.md "Leaves".

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf } from '../core/value.js';
import { matchesOf, programOf } from './regex-split/walk.js';

const NAME = 'regex.split';

function split([pattern, text]) {
  operandOf(NAME, 1, pattern, 'string');
  operandOf(NAME, 2, text, 'string');
  const regex = programOf(NAME, pattern);
  if (pattern !== '' && text === '') return arrayOf(['']);
  const pieces = [];
  let begin = 0;
  let last = 0;
  for (const [start, end] of matchesOf(regex, text)) {
    last = start;
    if (end !== 0) pieces.push(text.slice(begin, start));
    begin = end;
  }
  if (last !== text.length) pieces.push(text.slice(begin));
  return arrayOf(pieces);
}

defineBuiltin(NAME, { fn: split });
