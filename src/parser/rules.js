// L003-parser (rules): rule heads and else chains (DESIGN.md "Parser", "Grammar"). A rule is
// [default] <ref>[(args)] [contains <term> | := <term> | = <term>] [if] [{ <body> } | <literal>] [else ...]...
// Its kind: args a function; contains a set; only the last segment non-ground an object; a non-ground segment
// before the last a ref; all ground a complete. An object rule's key is its last segment; a set rule's key is
// its contains element. `else` is only for complete rules and functions, and shares the head.

import { CODES, regoError } from '../core/errors.js';
import { parseRef, parseTerm, refOf } from './terms.js';
import { parseBody, parseLiteral } from './body.js';

function parseFail(message) {
  throw regoError(CODES.parse, message);
}

/** ground(term): whether the term has no variable, ref, call or template anywhere in it. */
export function ground(term) {
  switch (term.kind) {
    case 'Scalar':
      return true;
    case 'ArrayTerm':
    case 'SetTerm':
      return term.items.every(ground);
    case 'ObjectTerm':
      return term.entries.every((entry) => ground(entry.key) && ground(entry.value));
    default:
      return false;
  }
}

/** The kind of a rule from its head ref alone: complete, object or ref. */
function kindFromHead(ref) {
  let nonGround = -1;
  for (let i = 0; i < ref.path.length; i++) {
    if (!ground(ref.path[i])) {
      if (nonGround !== -1) return 'ref';
      nonGround = i;
    }
  }
  if (nonGround === -1) return 'complete';
  if (nonGround === ref.path.length - 1) return 'object';
  return 'ref';
}

/** The head of a rule: its ref, and its argument terms when a call follows (a function). */
function parseRuleHead(p) {
  const tok = p.peek();
  if (tok.type !== 'ident' && !(tok.type === 'keyword' && p.peek(1).type === 'punct' && p.peek(1).value === '.')) {
    parseFail('expected a rule name');
  }
  p.next();
  const head = { kind: 'Var', text: tok.text, name: tok.value };
  const ref = parseRef(p, head);
  if (ref.kind === 'Call') return { ref: ref.fn, args: ref.args };
  if (ref.kind === 'Var') return { ref: refOf(ref, [], ref.text), args: null };
  if (ref.kind !== 'Ref') parseFail('expected a rule name');
  return { ref, args: null };
}

/** The body after `if`: a braced body, or one literal. */
function parseRuleBody(p) {
  if (p.at('{')) {
    p.next();
    return parseBody(p, '}');
  }
  return [parseLiteral(p)];
}

/** An `else` rule: the parent's head, its own value and body, and the next `else`. An `else` may only follow a
 * rule with a body, and a further `else` only an `else` with a body. */
function parseElse(p, index, headInfo) {
  const start = p.peek();
  p.next();
  let value = null;
  let assign = false;
  if (p.at('=') || p.at(':=')) {
    const op = p.next();
    assign = op.value === ':=';
    value = parseTerm(p, 0, false);
  }
  let body = [];
  let hasBody = false;
  if (p.at('if')) {
    hasBody = true;
    p.next();
    body = parseRuleBody(p);
  }
  let next = null;
  if (p.at('else')) {
    if (!hasBody) parseFail('else needs a rule body');
    next = parseElse(p, index, headInfo);
  }
  return {
    kind: headInfo.kind,
    text: p.textFrom(start),
    default: false,
    ref: headInfo.ref,
    args: headInfo.args,
    key: headInfo.key,
    value,
    assign,
    body,
    else: next,
    module: index,
  };
}

/** parseRule(p, index): one rule of the module at `index`. */
export function parseRule(p, index) {
  const start = p.peek();
  let isDefault = false;
  if (p.at('default')) {
    p.next();
    isDefault = true;
  }
  const head = parseRuleHead(p);
  let kind = null;
  let key = null;
  let value = null;
  let assign = false;
  let hasValue = false;
  if (p.at('contains')) {
    if (head.args !== null) parseFail('a function cannot contain a value');
    if (isDefault) parseFail('a default rule cannot contain a value');
    p.next();
    key = parseTerm(p, 0, false);
    kind = 'set';
    hasValue = true;
  } else if (p.at(':=') || p.at('=')) {
    const op = p.next();
    assign = op.value === ':=';
    value = parseTerm(p, 0, false);
    hasValue = true;
  }
  if (kind === null) {
    if (head.args !== null) kind = 'function';
    else kind = kindFromHead(head.ref);
  }
  if (kind === 'object') key = head.ref.path[head.ref.path.length - 1];
  let body = [];
  let hasBody = false;
  if (p.at('if')) {
    hasBody = true;
    p.next();
    body = parseRuleBody(p);
  }
  if (!hasValue && !hasBody) parseFail('expected a rule value or body');
  let elseRule = null;
  if (p.at('else')) {
    if (!hasBody) parseFail('else needs a rule body');
    if (kind !== 'complete' && kind !== 'function') parseFail('else is only for complete rules and functions');
    elseRule = parseElse(p, index, { ref: head.ref, args: head.args, key, kind });
  }
  return {
    kind,
    text: p.textFrom(start),
    default: isDefault,
    ref: head.ref,
    args: head.args,
    key,
    value,
    assign,
    body,
    else: elseRule,
    module: index,
  };
}
