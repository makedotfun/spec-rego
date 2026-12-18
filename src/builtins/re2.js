// L073. regex.is_valid only parses and returns false on non-string input. regex.match checks both
// string operands before compilation. The engine is core/re2.js.

import { RegoError } from '../core/errors.js';
import { operandOf } from '../core/operands.js';
import { compileRegex } from '../core/re2.js';
import { defineBuiltin } from '../core/registry.js';

export { compileRegex };

function valid([pattern]) {
  if (typeof pattern !== 'string') return false;
  try {
    compileRegex(pattern, undefined, { validateOnly: true });
    return true;
  } catch (error) {
    if (error instanceof RegoError) return false;
    throw error;
  }
}

function match([pattern, text], { name }) {
  operandOf(name, 1, pattern, 'string');
  operandOf(name, 2, text, 'string');
  return compileRegex(pattern, name).match(text);
}

defineBuiltin('regex.match', { fn: match });
defineBuiltin('regex.is_valid', { fn: valid });
