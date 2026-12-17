// L075-regex-split: regex.split. Its row is in DESIGN.md "Leaves".
//
// OPA's v1/topdown/regex.go (builtinRegexSplit) calls Go regexp.Regexp.Split(s, -1): a pattern
// matching the empty string with an empty input and a non-empty pattern returns [""], otherwise
// each match ends one substring and the trailing remainder is appended when the last match did
// not end at the end of the input. Captures are not included.

import { operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isString } from '../core/value.js';
import { compileFor } from './re2.js';

defineBuiltin('regex.split', {
  fn: ([pattern, text]) => {
    const name = 'regex.split';
    if (!isString(pattern)) throw operandTypeError(name, 1, pattern, 'string');
    if (!isString(text)) throw operandTypeError(name, 2, text, 'string');
    const re = compileFor(name, pattern);
    if (pattern.length > 0 && text.length === 0) return arrayOf(['']);
    const matches = re.findAll(text, null);
    const out = [];
    let beg = 0;
    let end = 0;
    for (const m of matches) {
      const [start, finish] = m.indices[0];
      end = start;
      if (finish !== 0) out.push(text.slice(beg, end));
      beg = finish;
    }
    if (end !== text.length) out.push(text.slice(beg));
    return arrayOf(out);
  },
});
