// Keyword ref heads and keyword refs (`default.foo`, `as.foo`, `if.foo`): in OPA, a Rego keyword directly
// followed by `.` (with no intervening space) is scanned as a plain identifier, never a keyword.

import { CODES } from '../../core/errors.js';
import { syntaxOf } from '../../core/registry.js';
import { ASSIGN, INFIX, UNIFY } from '../../core/syntax.js';

const sanitized = new WeakSet();
const cached = new Map();
const IGNORE_LITERAL = new Set(['eof', '}', ';']);

function sanitizeTokens(tokens) {
  if (sanitized.has(tokens)) return;
  sanitized.add(tokens);
  for (let i = 0; i < tokens.length - 1; i += 1) {
    const cur = tokens[i];
    const next = tokens[i + 1];
    if (cur.type === 'keyword' && next.type === 'punct' && next.value === '.' && next.start === cur.end) {
      cur.type = 'ident';
    }
  }
}

function builtinRef(name) {
  return { kind: 'Ref', text: name, head: { kind: 'Var', name, text: name }, path: [] };
}

function withCommaIn(p, left) {
  if (!p.at(',')) return left;
  const infixIn = syntaxOf('infix', 'in');
  if (infixIn === undefined) return left;
  const saved = p.mark();
  const comma = p.next();
  try {
    const node = infixIn(p, left, comma);
    if (node !== null) return node;
    p.reset(saved);
    return left;
  } catch (err) {
    if (err?.code !== CODES.notImplemented) throw err;
    p.reset(saved);
    p.next();
    const second = p.parseTerm(INFIX.in.power + 1);
    if (!p.at('in')) {
      p.reset(saved);
      return left;
    }
    p.next();
    const domain = p.parseTerm(INFIX.in.power + 1);
    return {
      kind: 'Call',
      text: `${left.text}, ${second.text} in ${domain.text}`,
      fn: builtinRef('internal.member_3'),
      args: [left, second, domain],
      target: null,
      infix: 'in',
    };
  }
}

function parseExprLiteralAfterReset(p, start) {
  let term = withCommaIn(p, p.parseTerm(0));
  if (p.at('=') || p.at(':=')) {
    const op = p.next();
    const rhs = p.parseTerm(0);
    const fnName = op.value === ':=' ? ASSIGN : UNIFY;
    term = { kind: 'Call', text: p.text(start), fn: builtinRef(fnName), args: [term, rhs], target: null, infix: op.value };
  }
  return { kind: 'Expr', text: p.text(start), term, negated: false, with: [] };
}

function wrapWithSanitize(origFn) {
  return (...args) => {
    sanitizeTokens(args[0].tokens);
    return origFn(...args);
  };
}

function wrapLiteral(origFn) {
  return (p, tok) => {
    sanitizeTokens(p.tokens);
    if (tok.type !== 'ident' && origFn !== undefined) return origFn(p, tok);
    p.pos -= 1;
    return parseExprLiteralAfterReset(p, tok);
  };
}

export function wrapSyntax(table, key, origFn) {
  if (table === 'literal') {
    if (IGNORE_LITERAL.has(key)) return origFn;
  } else if (origFn === undefined || (table !== 'term' && table !== 'infix')) {
    return origFn;
  }
  const cacheKey = `${table}:${key}`;
  let byOrig = cached.get(cacheKey);
  if (byOrig === undefined) {
    byOrig = new Map();
    cached.set(cacheKey, byOrig);
  }
  let wrapped = byOrig.get(origFn);
  if (wrapped === undefined) {
    wrapped = table === 'literal' ? wrapLiteral(origFn) : wrapWithSanitize(origFn);
    byOrig.set(origFn, wrapped);
  }
  return wrapped;
}
