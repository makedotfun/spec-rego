// L079-glob: the parser of the gobwas/glob pattern syntax (gobwas/glob v1.1.0, parse.go), as OPA v1.23.0
// compiles it. A faithful port of its stack-based parse: leaf tokens push matchers, `{` pushes a terms and a
// list operator, `,` collapses the current alternative, `}` collapses the group into alternatives, and a
// leftover operator at the end is an unclosed `{`. Errors are GlobSyntaxError with the lexer's byte offset and
// Go's reason, so `glob: syntax error at <offset>: <reason>` reads letter for letter as Go's.
//
// The tree it builds: {t:'text', s} a literal run, {t:'single'} `?`, {t:'any'} `*`, {t:'super'} `**`,
// {t:'set', cps, not} `[abc]` / `[!abc]`, {t:'range', lo, hi, not} `[a-c]` / `[!a-c]`, {t:'seq', items} a
// sequence, {t:'alt', items} `{a,b}`, {t:'void'} the empty match. match.js compiles it to an NFA.

import { Lexer } from './lexer.js';

/** A malformed pattern: the byte offset it was detected at and Go's reason. */
export class GlobSyntaxError extends Error {
  constructor(offset, reason) {
    super(`glob: syntax error at ${offset}: ${reason}`);
    this.offset = offset;
    this.reason = reason;
  }
}

const syntaxError = (lex, reason) => new GlobSyntaxError(lex.offset(), reason);

const seqOf = (items) => (items.length === 0 ? { t: 'void' } : items.length === 1 ? items[0] : { t: 'seq', items });

// parseRange: the character class after its `[`, up to and including `]`: a range or a set, either possibly
// negated. The lexer's fetchRange has already decided which shape the tokens take.
function parseRange(lex) {
  let not = false;
  let lo = -1;
  let hi = -1;
  let chars = null;
  for (;;) {
    const tok = lex.next();
    if (tok.type === 'eof') throw syntaxError(lex, 'unclosed `[`');
    if (tok.type === 'error') throw syntaxError(lex, tok.data);
    if (tok.type === 'not') not = true;
    else if (tok.type === 'range_lo') lo = tok.data.codePointAt(0);
    else if (tok.type === 'range_hi') {
      hi = tok.data.codePointAt(0);
      if (hi < lo) throw syntaxError(lex, 'range hi character is less than lo');
    } else if (tok.type === 'text') {
      chars = new Set();
      for (const ch of tok.data) chars.add(ch.codePointAt(0));
    } else if (tok.type === 'range_close') {
      const isRange = lo >= 0 && hi >= 0;
      if ((chars !== null) === isRange) throw syntaxError(lex, 'could not parse range');
      return isRange ? { t: 'range', lo, hi, not } : { t: 'set', cps: chars, not };
    }
  }
}

const OP_TERMS = 0;
const OP_LIST = 1;

// `,`: collapse the terms above the list operator into one alternative (a void when there are none, `{,a}`),
// then open the next alternative.
function onSeparator(lex, stack, operators) {
  const k = operators.length - 1;
  if (k < 0) throw syntaxError(lex, 'unexpected `,`');
  const x = operators[k];
  if (x.kind === OP_LIST) operators.pop();
  if (x.index === stack.length) stack.push({ t: 'void' });
  else {
    stack[x.index] = seqOf(stack.slice(x.index));
    stack.length = x.index + 1;
  }
  operators.push({ kind: OP_LIST, index: stack.length });
}

// `}`: collapse the trailing alternative, then everything above the terms operator into an alt.
function onClose(lex, stack, operators) {
  for (;;) {
    const k = operators.length - 1;
    if (k < 0) throw syntaxError(lex, 'unexpected `}`');
    const x = operators[k];
    operators.pop();
    const items = stack.slice(x.index);
    const m = x.kind === OP_TERMS ? { t: 'alt', items } : seqOf(items);
    if (x.index === stack.length) stack.push(m);
    else {
      stack.length = x.index + 1;
      stack[x.index] = m;
    }
    if (x.kind === OP_TERMS) return;
  }
}

function onLeaf(lex, tok, stack) {
  if (tok.type === 'single') stack.push({ t: 'single' });
  else if (tok.type === 'text') stack.push({ t: 'text', s: tok.data });
  else if (tok.type === 'range_open') stack.push(parseRange(lex));
  else if (tok.type === 'any') stack.push({ t: 'any' });
  else if (tok.type === 'super') stack.push({ t: 'super' });
  else throw syntaxError(lex, `unexpected token ${tok.type}<${JSON.stringify(tok.data)}>`);
}

/** The matcher tree of `pattern`, or a GlobSyntaxError. */
export function parseGlob(pattern) {
  const lex = new Lexer(pattern);
  const stack = [];
  const operators = [];
  for (;;) {
    const tok = lex.next();
    if (tok.type === 'eof') break;
    if (tok.type === 'error') throw syntaxError(lex, tok.data);
    if (tok.type === 'terms_open') {
      operators.push({ kind: OP_TERMS, index: stack.length }, { kind: OP_LIST, index: stack.length });
    } else if (tok.type === 'separator') onSeparator(lex, stack, operators);
    else if (tok.type === 'terms_close') onClose(lex, stack, operators);
    else onLeaf(lex, tok, stack);
  }
  if (operators.length !== 0) throw syntaxError(lex, 'unclosed `{`');
  return seqOf(stack);
}
