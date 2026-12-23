// Go's parse failures for L073-re2: a GoParseError carries Go's message (`error parsing regexp: ...`)
// exactly as regexp/syntax formats it.

/** A Go parse failure: `code` is Go's error text, `expr` the expression Go names. */
export class GoParseError extends Error {
  constructor(code, expr) {
    super(`error parsing regexp: ${code}: \`${expr}\``);
    this.name = 'GoParseError';
    this.goText = this.message;
  }
}

/** Throws the GoParseError of `code` and `expr`. */
export function fail(code, expr) {
  throw new GoParseError(code, expr);
}
