// L073-re2: Go's regexp parse errors, in Go's words (DESIGN.md "Leaves").
//
// A bad pattern is a RegoError of code eval_builtin_error whose message is Go's own parse message whole:
// "error parsing regexp: <what>: `<the offending fragment>`". compileRegex throws it as it stands; a builtin
// that compiles a pattern catches it and rethrows it under its own name (operands.js builtinError), which is
// how OPA reports a bad pattern under --strict-builtin-errors: "regex.match: error parsing regexp: ...".

import { CODES, regoError } from '../../core/errors.js';

/** The RegoError of a pattern Go refuses: `what` is Go's phrase, `expr` the fragment Go names. */
export function syntaxError(what, expr) {
  return regoError(CODES.evalBuiltin, `error parsing regexp: ${what}: \`${expr}\``);
}

export const ERR = Object.freeze({
  charClass: 'invalid character class',
  charRange: 'invalid character class range',
  escape: 'invalid escape sequence',
  namedCapture: 'invalid named capture',
  perl: 'invalid or unsupported Perl syntax',
  repeatOp: 'invalid nested repetition operator',
  repeatCount: 'invalid repeat count',
  missingBracket: 'missing closing ]',
  missingParen: 'missing closing )',
  missingRepeatArg: 'missing argument to repetition operator',
  trailingBackslash: 'trailing backslash at end of expression',
  unexpectedParen: 'unexpected )',
  tooLarge: 'expression too large',
});
