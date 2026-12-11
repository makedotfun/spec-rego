// L003-parser, modules and rules: the package, the imports (which turn on `and`/`or`), and every rule head form:
// `default`, functions, `contains`, `=`/`:=` values, `if` bodies and single-literal bodies, `else` chains. A rule
// with a body needs `if`; a body-less rule needs a value, `contains`, or function args; anything else is a parse
// error (OPA's parseRules plus its `if`-required check, and its body-as-rule fallback for value-only rules).

import { tokenKey } from '../core/syntax.js';
import { isGround, refOf, varOf } from './term.js';

/** The dotted name of a ref (its segments joined by `.`), for recognising `future.keywords.*` and `rego.v2`. */
function dottedName(ref) {
  if (ref.kind === 'Var') return ref.name;
  if (ref.kind !== 'Ref') return '';
  const parts = [ref.head.name];
  for (const seg of ref.path) {
    if (seg.kind !== 'Scalar' || typeof seg.value !== 'string') return '';
    parts.push(seg.value);
  }
  return parts.join('.');
}

/**
 * parseModuleBody(p, index): the Module node of the source `p` tokenised: `package <ref>`, imports, rules. The
 * module's `logic` is the set of `and`/`or` its imports enable (`import rego.v2` both; `import
 * future.keywords.and`/`or` one each; plain `import future.keywords` neither), and the rules are parsed with it.
 */
export function parseModuleBody(p, index) {
  p.expect('package');
  const pkg = parsePackageRef(p);
  const imports = [];
  while (p.at('import')) imports.push(parseImport(p));
  for (const imp of imports) {
    const name = dottedName(imp.path);
    if (name === 'rego.v2') {
      p.logic.add('and');
      p.logic.add('or');
    } else if (name === 'future.keywords.and') p.logic.add('and');
    else if (name === 'future.keywords.or') p.logic.add('or');
  }
  const rules = [];
  while (!p.at('eof')) rules.push(...parseRule(p, index));
  return {
    kind: 'Module',
    text: p.source,
    package: pkg,
    imports,
    rules,
    logic: p.logic,
    comments: p.comments,
  };
}

/** parsePackageRef(p): the package ref after `package`: idents/keywords joined by adjacent `.`s, under `data`. */
function parsePackageRef(p) {
  const startTok = p.peek();
  const segments = [];
  for (;;) {
    const tok = p.peek();
    if (tok.type !== 'ident' && tok.type !== 'keyword') p.fail('expected ident');
    p.next();
    segments.push({ kind: 'Scalar', value: tok.value, text: tok.text });
    const dot = p.peek();
    if (tokenKey(dot) !== '.') break;
    if (dot.start !== p.lastEnd) p.fail('expected ident');
    p.next();
  }
  return { kind: 'Ref', head: { kind: 'Var', name: 'data', text: 'data' }, path: segments, text: p.text(startTok) };
}

/** parseImport(p): `import <ref> [as <name>]`, the path a Ref (a bare name becomes a one-segment ref). */
function parseImport(p) {
  p.expect('import');
  const startTok = p.peek();
  const tok = p.peek();
  if (tok.type !== 'ident' && tok.type !== 'keyword') p.fail('expected ident');
  let path = p.parseRef(varOf(p), startTok);
  if (path.kind === 'Var') path = refOf(path.name, [], path.text);
  if (path.kind !== 'Ref') p.fail('expected ref');
  let alias = null;
  if (p.at('as')) {
    p.next();
    const aliasTok = p.peek();
    if (tokenKey(aliasTok) !== 'ident') p.fail('expected ident');
    p.next();
    alias = aliasTok.value;
  }
  return { kind: 'Import', path, alias };
}

/** Whether the token after `tok` is an adjacent ref suffix (`.`, `[`, `(`): the keyword is a name, not a marker. */
function suffixFollows(p, tok) {
  const after = p.peek(1);
  return (
    after !== undefined &&
    after.start === tok.end &&
    (tokenKey(after) === '.' || tokenKey(after) === '[' || tokenKey(after) === '(')
  );
}

/** Whether the current token is the `if` of a body: the `if` keyword, not followed by a ref suffix (an `if` followed
 * adjacently by `.`, `[` or `(` is the next rule's head name, `if.foo := 1`, not this rule's body). */
function bodyIf(p) {
  return p.at('if') && !suffixFollows(p, p.peek());
}

/**
 * parseRule(p, index): one rule (returning an array: a rule, or a rule plus its chained `{...}` bodies, which share
 * the head). A rule's head is a name with adjacent `.`/`[`/`(` suffixes; the name is an ident or a keyword
 * (`as.foo := 1`, `contains.foo := 1`). `default` is the default marker unless a ref suffix follows it, in which
 * case it is the head name (`default.foo := 1`).
 */
export function parseRule(p, index) {
  let isDefault = false;
  if (p.at('default') && !suffixFollows(p, p.peek())) {
    p.next();
    isDefault = true;
  }
  const nameTok = p.peek();
  // A keyword is a head name only when a ref suffix follows it adjacently; a bare keyword is not a head
  // (`else := 2` after a body-less rule is the `else` of nothing, a parse error).
  if (nameTok.type !== 'ident' && !(nameTok.type === 'keyword' && suffixFollows(p, nameTok))) p.fail('expected ident');
  const head = parseHead(p);
  const rule = {
    kind: ruleKind(head),
    default: isDefault,
    ref: head.ref,
    args: head.args,
    key: head.key,
    value: head.value,
    assign: head.assign,
    body: [],
    else: null,
    module: index,
  };
  if (isDefault) return [rule];
  if (bodyIf(p)) {
    p.next();
    if (p.at('{')) {
      p.next();
      rule.body = p.parseBody('}');
      p.expect('}');
    } else {
      rule.body = [p.parseLiteral()];
    }
    rule.else = parseElseChain(p, head, index);
    return [rule];
  }
  if (p.at('{')) p.fail('`if` keyword is required before rule body');
  if (head.usesContains) return [rule];
  if (head.value !== null) return [rule];
  if (head.args !== null) return [rule];
  p.fail('expected rule value term or rule body');
}

/**
 * parseHead(p): the head of a rule: a name with its suffixes, then `contains <term>` (a multi-value rule, never a
 * function), `= <term>` or `:= <term>` (a value). The head ref is a Ref (a bare name becomes one); a call's fn is
 * the ref and its args are the function's args. `value` is null when there is none (meaning `true`).
 */
function parseHead(p) {
  const startTok = p.peek();
  const nameTok = p.next();
  const headVar = { kind: 'Var', name: nameTok.value, text: nameTok.text };
  let head = p.parseRef(headVar, startTok);
  let args = null;
  let ref;
  if (head.kind === 'Call') {
    ref = head.fn;
    args = head.args;
  } else if (head.kind === 'Var') {
    ref = refOf(head.name, [], head.text);
  } else {
    ref = head;
  }
  let key = null;
  let value = null;
  let assign = false;
  let usesContains = false;
  if (p.at('contains')) {
    if (args !== null) p.fail('the contains keyword can only be used with multi-value rule definitions');
    usesContains = true;
    p.next();
    key = p.parseTerm(0, false);
  } else if (p.at('=')) {
    p.next();
    value = p.parseTerm(0, false);
  } else if (p.at(':=')) {
    p.next();
    assign = true;
    value = p.parseTerm(0, false);
  }
  return { ref, args, key, value, assign, usesContains };
}

/** The rule kind of a parsed head (DESIGN.md "Rules"): function, set, object, ref, complete, in that order. */
function ruleKind(head) {
  if (head.args !== null) return 'function';
  if (head.usesContains) return 'set';
  const path = head.ref.path;
  for (let i = 0; i < path.length - 1; i++) if (!isGround(path[i])) return 'ref';
  if (path.length > 0 && !isGround(path[path.length - 1])) return 'object';
  return 'complete';
}

/**
 * parseElseChain(p, head, index): the `else` chain of a rule, or null. An `else` is only allowed on a rule with no
 * key and a ground head ref; its value (`=`/`:=` term) comes right after `else`, before `if`; a value with no body
 * ends the chain (an `else` after it is a parse error).
 */
function parseElseChain(p, head, index) {
  if (!p.at('else')) return null;
  // `else` followed adjacently by a ref suffix is a rule head name (`else.foo := 1`), not an else-chain.
  if (suffixFollows(p, p.peek())) return null;
  if (head.key !== null) p.fail('else keyword cannot be used on multi-value rules');
  const path = head.ref.path;
  for (let i = 0; i < path.length; i++) if (!isGround(path[i])) p.fail('else keyword cannot be used on rules with variables in head');
  return parseElse(p, head, index);
}

/** parseElse(p, head, index): one `else` rule, copying the main rule's head, plus its own chain. */
function parseElse(p, head, index) {
  p.expect('else');
  let value = null;
  let assign = head.assign;
  let hasBody = false;
  if (bodyIf(p)) {
    hasBody = true;
  } else if (p.at('{')) {
    p.fail('`if` keyword is required before rule body');
  } else if (p.at('=') || p.at(':=')) {
    const opTok = p.next();
    assign = opTok.value === ':=';
    value = p.parseTerm(0, false);
    if (bodyIf(p)) hasBody = true;
    else if (p.at('{')) p.fail('`if` keyword is required before rule body');
  } else {
    p.fail('expected else value term or rule body');
  }
  const rule = {
    kind: ruleKind(head),
    default: false,
    ref: head.ref,
    args: head.args,
    key: head.key,
    value,
    assign,
    body: [],
    else: null,
    module: index,
  };
  if (!hasBody) return rule;
  p.expect('if');
  if (p.at('{')) {
    p.next();
    rule.body = p.parseBody('}');
    p.expect('}');
  } else {
    rule.body = [p.parseLiteral()];
  }
  if (p.at('else')) rule.else = parseElse(p, head, index);
  return rule;
}
