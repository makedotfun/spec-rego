// What regex.split and regex.replace share: the compiled pattern and the walk over its matches, on nothing of the engine
// but its exec(text, from).

import { builtinError } from '../../core/operands.js';
import { compileRegex } from '../re2.js';

/** The compiled `pattern`; the refusal of one that Go does not read is in the name of the builtin `name`. */
export function programOf(name, pattern) {
  try {
    return compileRegex(pattern);
  } catch (error) {
    const at = error.message.indexOf('error parsing regexp');
    throw at < 0 ? error : builtinError(name, error.message.slice(at));
  }
}

/** The index after the character at `at`, which may take two. */
const after = (text, at) => at + (text.codePointAt(at) > 0xffff ? 2 : 1);

/** Every match in order, [start, end, start of group 1, ...]; an empty one that touches the match before it is passed over. */
export function matchesOf(regex, text) {
  const found = [];
  let last = null;
  for (let at = 0; at <= text.length;) {
    const next = regex.exec(text, at);
    if (next === null) return found;
    const empty = next[1] === at;
    if (!empty || last === null || next[0] !== last[1]) found.push(next);
    at = empty ? after(text, at) : next[1];
    last = next;
  }
  return found;
}
