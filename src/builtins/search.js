// L059-search: contains, indexof, indexof_n, strings.count (code point indices). Its row is in DESIGN.md "Leaves".
//
// OPA's v1/topdown/strings.go (builtinContains, builtinIndexOf, builtinIndexOfN, builtinStringCount); Open Policy
// Agent is copyright The OPA Authors, Apache License 2.0 (NOTICE.md). indexof and indexof_n answer code point
// positions, refuse an empty search string with `empty search character`, and indexof_n reports overlapping
// matches. strings.count counts non-overlapping occurrences, and an empty search counts the code points plus one.

import { builtinError, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { num } from '../core/number.js';
import { arrayOf, isString } from '../core/value.js';

function stringPair(name, args) {
  if (!isString(args[0])) throw operandTypeError(name, 1, args[0], 'string');
  if (!isString(args[1])) throw operandTypeError(name, 2, args[1], 'string');
  return args;
}

function contains(args) {
  const [text, search] = stringPair('contains', args);
  return text.includes(search);
}

/** Code point positions where `search` matches `text`, advancing one code point at a time. */
function matchPositions(text, search) {
  const whole = Array.from(text);
  const part = Array.from(search);
  const hits = [];
  for (let i = 0; i + part.length <= whole.length; i += 1) {
    let hit = true;
    for (let j = 0; j < part.length; j += 1) {
      if (whole[i + j] !== part[j]) {
        hit = false;
        break;
      }
    }
    if (hit) hits.push(num(BigInt(i)));
  }
  return hits;
}

function indexOf(args) {
  const [text, search] = stringPair('indexof', args);
  if (search === '') throw builtinError('indexof', 'empty search character');
  const first = text.indexOf(search);
  if (first < 0) return num(-1n);
  return num(BigInt(Array.from(text.slice(0, first)).length));
}

function indexOfN(args) {
  const [text, search] = stringPair('indexof_n', args);
  if (search === '') throw builtinError('indexof_n', 'empty search character');
  return arrayOf(matchPositions(text, search));
}

function stringCount(args) {
  const [text, search] = stringPair('strings.count', args);
  if (search === '') return num(BigInt(Array.from(text).length + 1));
  let count = 0;
  let at = 0;
  for (;;) {
    const hit = text.indexOf(search, at);
    if (hit < 0) break;
    count += 1;
    at = hit + search.length;
  }
  return num(BigInt(count));
}

defineBuiltin('contains', { fn: contains });
defineBuiltin('indexof', { fn: indexOf });
defineBuiltin('indexof_n', { fn: indexOfN });
defineBuiltin('strings.count', { fn: stringCount });
