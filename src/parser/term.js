// L003-parser, terms: precedence climbing over INFIX, operands (scalars, variables, refs, calls, parenthesised
// terms), refs with their adjacency rule, and the `k, v in xs` form. The `term` table's entries are other leaves'
// (in G01 they throw not-implemented, which is the correct answer for an array, object, set or template term).

import { num } from '../core/number.js';
import { syntaxOf } from '../core/registry.js';
import { INFIX, KEYWORDS, ROOT_DOCUMENTS, tokenKey } from '../core/syntax.js';

/** A Ref term of the head var `name` and the path segments `path` (each a term). */
export function refOf(name, path, text) {
  return { kind: 'Ref', head: { kind: 'Var', name, text: name }, path, text };
}

/** A Call term of the ref `fn`, the argument terms `args`, the infix operator `infix` (or null). */
export function callOf(fn, args, infix, text) {
  return { kind: 'Call', fn, args, target: null, infix, text };
}

/** The builtin ref of the builtin `name` (a one-segment ref whose head is the builtin's name). */
export function builtinRef(name) {
  return { kind: 'Ref', head: { kind: 'Var', name, text: name }, path: [], text: name };
}

/**
 * parseTerm(p, minPower, commaIn): the term at `p` of at least `minPower` binding power, precedence-climbing over
 * INFIX (all left-associative: the right-hand side parses at power + 1). With commaIn and minPower <= 10, a `,`
 * starts the `k, v in xs` form, but only when `in` really follows it: the entry is called only once `in` is
 * confirmed, so `f(a, b)` never wakes the (stub) `in` entry.
 */
export function parseTerm(p, minPower, commaIn) {
  const startTok = p.peek();
  let left = parseOperand(p);
  for (;;) {
    const tok = p.peek();
    const key = tokenKey(tok);
    // `and`/`or` are infix operators when the module enables them (the `logic` table's entries, other leaves';
    // in G01 they throw not-implemented). They bind loosest, so only at the top level of a term.
    if (tok.type === 'ident' && (tok.value === 'and' || tok.value === 'or') && p.logic.has(tok.value) && minPower <= 0) {
      const logicFn = syntaxOf('logic', tok.value);
      if (logicFn !== undefined) return logicFn(p, left);
      p.fail(`unexpected ${tok.value}`);
    }
    if (commaIn && minPower <= 10 && key === ',') {
      const m = p.mark();
      p.next();
      const value = parseTerm(p, 20, false);
      if (value !== null && p.at('in')) {
        const infixFn = syntaxOf('infix', 'in');
        if (infixFn === undefined) p.fail('expected in');
        return infixFn(p, [left, value]);
      }
      p.reset(m);
      break;
    }
    if (key === 'in' && minPower <= 10) {
      const infixFn = syntaxOf('infix', 'in');
      if (infixFn !== undefined) return infixFn(p, left);
      p.next();
      const right = parseTerm(p, 11, false);
      return callOf(builtinRef('internal.member_2'), [left, right], 'in', p.text(startTok));
    }
    const op = INFIX[key];
    if (op === undefined || op.power < minPower) break;
    p.next();
    const right = parseTerm(p, op.power + 1, false);
    left = callOf(builtinRef(op.builtin), [left, right], key, p.text(startTok));
  }
  return left;
}

/**
 * parseOperand(p): one operand: a scalar, a variable or ref (with its suffixes), a `-` prefix, a parenthesised
 * term, or the `term` table's entry for the token (an array, object, set or template term in other leaves).
 */
/** Whether the token after `tok` is an adjacent ref suffix (`.`, `[`, `(`): the keyword is a ref or call head. */
function suffixFollows(p, tok) {
  const after = p.peek(1);
  return (
    after !== undefined &&
    after.start === tok.end &&
    (tokenKey(after) === '(' || tokenKey(after) === '.' || tokenKey(after) === '[')
  );
}

export function parseOperand(p) {
  const tok = p.peek();
  const key = tokenKey(tok);
  if (key === 'number') {
    p.next();
    return { kind: 'Scalar', value: num(tok.value.text), text: tok.text };
  }
  if (key === 'string') {
    p.next();
    return { kind: 'Scalar', value: tok.value, text: tok.text };
  }
  if (key === 'true' || key === 'false' || key === 'null') {
    // A bare `true`/`false`/`null` is a Scalar; followed adjacently by a ref suffix it is a Var of that name
    // (`false.foo` is a ref, not the boolean — OPA reads the keyword as a name there).
    if (suffixFollows(p, tok)) return parseRef(p, varOf(p), tok);
    p.next();
    const value = key === 'null' ? null : key === 'true';
    return { kind: 'Scalar', value, text: tok.text };
  }
  if (key === '-') {
    p.next();
    const after = p.peek();
    const akey = tokenKey(after);
    if (akey === 'number') {
      p.next();
      const text = `-${after.text}`;
      return { kind: 'Scalar', value: num(text), text };
    }
    if (akey === 'ident' || (after.type === 'keyword' && suffixFollows(p, after))) {
      const inner = parseRef(p, varOf(p), tok);
      return callOf(builtinRef('minus'), [{ kind: 'Scalar', value: num('0'), text: '0' }, inner], null, p.text(tok));
    }
    p.fail('expected number');
  }
  if (key === '(') {
    p.next();
    const inner = parseTerm(p, 0, true);
    p.expect(')');
    return { ...inner, text: p.text(tok) };
  }
  if (key === 'ident' || tok.type === 'keyword') {
    if (KEYWORDS.includes(tok.value)) {
      // A keyword followed adjacently by a ref suffix is a ref or call head (`contains("a", "b")`, `as.foo`,
      // `default[1]`); `set()` is the empty set, which parseRef spots and hands to the `term` table's `set()` entry.
      if (suffixFollows(p, tok)) return parseRef(p, varOf(p), tok);
      const entry = syntaxOf('term', key);
      if (entry !== undefined) return entry(p);
      p.fail(`unexpected ${tok.value}`);
    }
    return parseRef(p, varOf(p), tok);
  }
  const entry = syntaxOf('term', key);
  if (entry !== undefined) return entry(p);
  p.fail(`unexpected ${key}`);
}

/** A Var term of the next token (an ident, or a keyword used as a name), `_` getting its own name. */
export function varOf(p) {
  const tok = p.next();
  const name = tok.value === '_' ? p.wildcard() : tok.value;
  return { kind: 'Var', name, text: tok.text };
}

/** A ref with `segment` appended (a Ref grows, a Var becomes a Ref, anything else becomes a Ref over it). */
function appendSegment(ref, segment, startTok, p) {
  if (ref.kind === 'Ref') return { ...ref, path: [...ref.path, segment], text: p.text(startTok) };
  if (ref.kind === 'Var') return refOf(ref.name, [segment], p.text(startTok));
  return { kind: 'Ref', head: ref, path: [segment], text: p.text(startTok) };
}

/** The `.field` suffix: a `.` followed by an ident or any keyword (a field name). */
function refDot(p, ref, startTok) {
  p.next();
  const field = p.peek();
  if (field.type !== 'ident' && field.type !== 'keyword') p.fail('expected ident');
  p.next();
  const segment = { kind: 'Scalar', value: field.value, text: field.text };
  return appendSegment(ref, segment, startTok, p);
}

/** The `[term]` suffix: a subscript term. */
function refBracket(p, ref, startTok) {
  p.next();
  const sub = parseTerm(p, 0, true);
  p.expect(']');
  return appendSegment(ref, sub, startTok, p);
}

/** The `(args)` suffix: call arguments; a bare `set` with no args is the empty set. */
function refCall(p, ref, startTok) {
  p.next();
  const args = [];
  if (!p.at(')')) {
    for (;;) {
      args.push(parseTerm(p, 0, false));
      if (p.accept(',')) {
        if (p.at(')')) p.fail('expected term');
        continue;
      }
      break;
    }
  }
  p.expect(')');
  if (ref.kind === 'Var' && ref.name === 'set' && args.length === 0) {
    const entry = syntaxOf('term', 'set()');
    if (entry !== undefined) return entry(p);
    p.fail('unexpected set()');
  }
  const fn = ref.kind === 'Ref' ? ref : refOf(ref.name, [], ref.text);
  return callOf(fn, args, null, p.text(startTok));
}

/**
 * parseRef(p, head, startTok): the ref or call starting at the Var term `head` (whose first token is `startTok`).
 * A suffix (`.`, `[`, `(`) continues the ref only when it directly follows the previous token with no whitespace
 * (OPA's parseTermFinish); after a call, only `.` and `[` continue it. A `.` is followed by an ident or any keyword
 * (a field name); a `[` holds a subscript term; a `(` holds call arguments. `data` and `input` alone are refs, and a
 * bare `set` with an adjacent `()` is the empty set (the `term` table's `set()` entry).
 */
export function parseRef(p, head, startTok) {
  let ref = head;
  let afterCall = false;
  for (;;) {
    const tok = p.peek();
    if (tok.start !== p.lastEnd) break;
    const key = tokenKey(tok);
    if (key === '.') {
      ref = refDot(p, ref, startTok);
      afterCall = false;
      continue;
    }
    if (key === '[') {
      ref = refBracket(p, ref, startTok);
      afterCall = false;
      continue;
    }
    if (key === '(' && !afterCall) {
      ref = refCall(p, ref, startTok);
      afterCall = true;
      continue;
    }
    break;
  }
  if (ref.kind === 'Var' && ROOT_DOCUMENTS.includes(ref.name)) return refOf(ref.name, [], ref.text);
  return ref;
}

/** Whether `term` is a ground scalar (a literal value, not a variable or ref). */
export function isGround(term) {
  return term.kind === 'Scalar';
}
