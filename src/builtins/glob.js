// L079-glob: glob.match with delimiters (gobwas/glob semantics), glob.quote_meta. The pattern parser is
// glob/parse.js and the matcher glob/match.js. A null delimiter argument means no delimiters; an empty array
// means the default delimiter '.'.

import { builtinError, operandElementError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { globMatches } from './glob/match.js';
import { parseGlob } from './glob/parse.js';

function separatorsOf(delimiters) {
  if (delimiters === null) return new Set();
  operandOf('glob.match', 2, delimiters, 'null', 'array');
  if (delimiters.length === 0) return new Set([0x2e]);
  const separators = new Set();
  for (const delimiter of delimiters) {
    if (typeof delimiter !== 'string') {
      throw operandElementError('glob.match', 2, delimiters, delimiter, 'string');
    }
    for (const ch of delimiter) separators.add(ch.codePointAt(0));
  }
  return separators;
}

defineBuiltin('glob.match', {
  fn: ([pattern, delimiters, value]) => {
    operandOf('glob.match', 1, pattern, 'string');
    const separators = separatorsOf(delimiters);
    operandOf('glob.match', 3, value, 'string');
    let node;
    try {
      node = parseGlob(pattern);
    } catch (err) {
      throw builtinError('glob.match', err.message);
    }
    return globMatches(node, separators, value);
  },
});

defineBuiltin('glob.quote_meta', {
  fn: ([value]) => {
    operandOf('glob.quote_meta', 1, value, 'string');
    return value.replace(/[*?[\]{},\\]/g, '\\$&');
  },
});
