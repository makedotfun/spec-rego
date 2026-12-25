// L074-regex-find: regex.find_n and regex.find_all_string_submatch_n. The first n matches, or every one when n is
// negative; a group that took no part in a match is an empty string. Its row is in DESIGN.md "Leaves".
//
// n is an integer the way OPA reads one off the number's text: at most nineteen characters after the sign, a point
// only with zeros after it, inside 64 bits. 2.0 is an integer, 2e0 is not.

import { builtinError, operandError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf } from '../core/value.js';
import { compileRegex } from './re2.js';

const LIMIT = 2n ** 63n;

function countOf(name, value) {
  const { text } = operandOf(name, 3, value, 'number');
  const parts = /^(-?)(?=.{1,19}$)([0-9]+)(?:\.0*)?$/.exec(text);
  const count = parts === null ? LIMIT : BigInt(parts[1] + parts[2]);
  if (count >= LIMIT || count < -LIMIT) {
    throw operandError(name, 3, 'must be integer number but got floating-point number');
  }
  return count < 0n ? Infinity : Number(count);
}

/** The first `limit` matches, on the engine's exec alone. As in Go's FindAll, an empty one right after another is none. */
function firstMatches(regex, text, limit) {
  const matches = [];
  let [from, end] = [0, -1];
  while (matches.length < limit && from <= text.length) {
    const match = regex.exec(text, from);
    if (match === null) break;
    if (match[1] > from || match[0] !== end) matches.push(match);
    [, end] = match;
    from = Math.max(end, from + (text.codePointAt(from) > 0xffff ? 2 : 1));
  }
  return matches;
}

/** The answer of `read`; a pattern that Go does not read is refused in the name of the builtin `name`. */
function named(name, read) {
  try {
    return read();
  } catch (error) {
    const start = error.message.search(/error parsing regexp/);
    if (start < 0) throw error;
    throw builtinError(name, error.message.substring(start));
  }
}

/** The builtin `name`, which answers with an array of what `read` makes of each match. */
function finder(name, read) {
  const fn = ([pattern, text, n]) => {
    operandOf(name, 1, pattern, 'string');
    operandOf(name, 2, text, 'string');
    const limit = countOf(name, n);
    const regex = named(name, () => compileRegex(pattern));
    return arrayOf(firstMatches(regex, text, limit).map((match) => read(text, match)));
  };
  defineBuiltin(name, { fn });
}

const whole = (text, [start, end]) => text.slice(start, end);

function groups(text, match) {
  const texts = [];
  for (let i = 0; i < match.length; i += 2) texts.push((match[i] ?? -1) < 0 ? '' : text.slice(match[i], match[i + 1]));
  return arrayOf(texts);
}

finder('regex.find_n', whole);
finder('regex.find_all_string_submatch_n', groups);
