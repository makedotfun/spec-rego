// L059-search: literal string searches, with offsets measured in Unicode code points.
import { num } from '../core/number.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf } from '../core/value.js';

function search(name, operation) {
  defineBuiltin(name, {
    fn([text, needle]) {
      operandOf(name, 1, text, 'string');
      operandOf(name, 2, needle, 'string');
      return operation(text, needle, name);
    },
  });
}

// Both bounds are UTF-16 offsets at code point boundaries.
function distance(text, start, end) {
  let count = 0;
  for (let i = start; i < end; i += text.codePointAt(i) > 0xffff ? 2 : 1) count++;
  return count;
}

function* positions(text, needle, name) {
  if (needle === '') throw builtinError(name, 'empty search character');
  // Advance the search one unit to preserve overlaps. Convert only the gap
  // between successive hits so even a dense set of matches scans each gap once.
  let previous = 0;
  let index = 0;
  for (let hit = text.indexOf(needle); hit >= 0; hit = text.indexOf(needle, hit + 1)) {
    index += distance(text, previous, hit);
    yield num(index);
    previous = hit;
  }
}

search('contains', (text, needle) => text.includes(needle));
search('indexof', (text, needle, name) => positions(text, needle, name).next().value ?? num(-1));
search('indexof_n', (text, needle, name) => arrayOf(positions(text, needle, name)));

search('strings.count', (text, needle) => {
  // The empty string occurs at each boundary, including the end of the text.
  if (needle === '') return num(distance(text, 0, text.length) + 1);
  let count = 0;
  for (let hit = text.indexOf(needle); hit >= 0; hit = text.indexOf(needle, hit + needle.length)) count++;
  return num(count);
});
