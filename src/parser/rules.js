// The parser's modules and rules (L003-parser). A module is `package <ref>`,
// then any `import <ref> [as <name>]`, then rules. A rule is
// `[default] <ref>[(<args>)] [contains <term> | := <term> | = <term>] [if]
// [{ <body> } | <literal>] [else [= | := <term>] [if] { <body> }]...`.
// In v1 a rule with a body needs `if`, and a multi-value rule needs
// `contains`. A bare head (no value, body or `else`) is no rule: a bare var
// or a bare ref is a parse error. A `default` rule must have a value with no
// variable in it, and an `else` chain hangs off a complete or function rule.

import { varOf } from './terms.js';

/** Whether the term is ground: a scalar. */
const isGround = (term) => term.kind === 'Scalar';

/** The kind of a rule head: function, ref, set, object or complete. */
function ruleKind(head, args, contains) {
  if (args !== null) return 'function';
  const path = head.kind === 'Ref' ? head.path : [];
  if (path.slice(0, -1).some((s) => !isGround(s))) return 'ref';
  if (contains !== null) return 'set';
  if (path.length > 0 && !isGround(path[path.length - 1])) return 'object';
  return 'complete';
}

/** Whether the term holds a variable anywhere in it. */
export function hasVar(term) {
  switch (term.kind) {
    case 'Var':
      return true;
    case 'Ref':
      return hasVar(term.head) || term.path.some(hasVar);
    case 'Call':
      return hasVar(term.fn) || term.args.some(hasVar);
    case 'ArrayTerm':
    case 'SetTerm':
      return term.items.some(hasVar);
    case 'ObjectTerm':
      return term.entries.some(([k, v]) => hasVar(k) || hasVar(v));
    case 'ArrayCompr':
    case 'SetCompr':
      return hasVar(term.term);
    case 'ObjectCompr':
      return hasVar(term.key) || hasVar(term.value);
    case 'Template':
      return term.parts.some((part) => typeof part !== 'string' && hasVar(part));
    default:
      return false;
  }
}

/** The Module node of the Rego source `text`, the module at `index`. */
export function parseModule(p, text, index) {
  const pkg = parsePackage(p);
  const imports = [];
  while (p.at('import')) imports.push(parseImport(p));
  const module = { kind: 'Module', package: pkg, imports, rules: [], logic: logicOf(imports), comments: p.comments, text };
  p.module = module;
  while (!p.at('eof')) module.rules.push(parseRule(p, index));
  p.expect('eof');
  return module;
}

/** `package <ref>`. */
function parsePackage(p) {
  p.expect('package');
  return parseRefNode(p);
}

/** `import <ref> [as <name>]`, with OPA's import paths and aliases checked. */
function parseImport(p) {
  const from = p.peek();
  p.next();
  const path = parseRefNode(p);
  let alias = null;
  if (p.at('as')) {
    p.next();
    alias = p.expect('ident').value;
  }
  validateImport(p, path, alias);
  return { kind: 'Import', path, alias, text: p.text(from) };
}

/** The parse error of an import OPA rejects: its head, its keyword or version, and its alias. */
function validateImport(p, path, alias) {
  const segments = [path.head.name];
  for (const segment of path.path) {
    if (segment.kind !== 'Scalar' || typeof segment.value !== 'string') {
      return p.fail('an import path holds only names');
    }
    segments.push(segment.value);
  }
  const [head, second, third] = segments;
  if (head === 'future' || head === 'rego') {
    if (alias !== null) return p.fail(`\`${head}\` imports cannot be aliased`);
  } else if (alias === 'data' || alias === 'input') {
    return p.fail('an import alias must not be a reserved name');
  }
  if (head === 'data' || head === 'input') return undefined;
  if (head === 'future') {
    const keywords = ['and', 'contains', 'every', 'if', 'in', 'not', 'or'];
    if (second !== 'keywords') return p.fail('invalid import, must be `future.keywords`');
    if (segments.length === 3 && !keywords.includes(third)) {
      return p.fail('unexpected keyword in a future.keywords import');
    }
    return undefined;
  }
  if (head === 'rego') {
    if (segments.length !== 2 || (second !== 'v1' && second !== 'v2')) {
      return p.fail('invalid import, must be one of: `rego.v1`, `rego.v2`');
    }
    return undefined;
  }
  return p.fail('unexpected import path, must begin with one of: {data, future, input, rego}');
}

/** A ref as a node (a bare name is a Ref with no path). */
function parseRefNode(p) {
  const token = p.peek();
  if (token.type !== 'ident') return p.fail('a package or import is a ref');
  p.next();
  const ref = p.parseRef(varOf(token.value, token.text));
  if (ref.kind === 'Ref') return ref;
  return { kind: 'Ref', head: ref, path: [], text: ref.text };
}

/** The words of `and`/`or` the module's imports enable. */
function logicOf(imports) {
  const words = [];
  for (const imp of imports) {
    const segments = [imp.path.head.name, ...imp.path.path.map((s) => (s.kind === 'Scalar' ? s.value : null))];
    if (segments[0] === 'rego' && segments[1] === 'v2') words.push('and', 'or');
    if (segments[0] === 'future' && segments[1] === 'keywords' && segments[2] === undefined) words.push('and', 'or');
    if (segments[0] === 'future' && segments[1] === 'keywords' && segments[2] === 'and') words.push('and');
    if (segments[0] === 'future' && segments[1] === 'keywords' && segments[2] === 'or') words.push('or');
  }
  return [...new Set(words)];
}

/** One rule, its `else` chain included. */
export function parseRule(p, index) {
  const from = p.peek();
  let isDefault = false;
  // `default` is the marker only when it is not the first segment of a
  // dotted rule name (`default.foo` names a rule; `default p` marks one).
  const defaultName = p.at('default') && p.peek(1).type === 'punct' && p.peek(1).value === '.' && p.peek(1).start === p.peek().end;
  if (p.at('default') && !defaultName) {
    p.next();
    isDefault = true;
  }
  const head = parseHead(p);
  const args = head.kind === 'Call' ? head.args : null;
  const ref = head.kind === 'Call' ? head.fn : head;
  let contains = null;
  let value = null;
  let assign = false;
  if (p.at('contains')) {
    p.next();
    contains = p.parseTerm(0);
  } else if (p.at(':=')) {
    p.next();
    value = p.parseTerm(0);
    assign = true;
  } else if (p.at('=')) {
    p.next();
    value = p.parseTerm(0);
  }
  const kind = ruleKind(ref, args, contains);
  if (isDefault && value === null) return p.fail('illegal default rule (must have a value)');
  if (isDefault && hasVar(value)) return p.fail('illegal default rule (value cannot contain var)');
  let key = null;
  if (kind === 'set') key = contains;
  else if (kind === 'object') key = ref.path[ref.path.length - 1];
  const parsedBody = parseRuleBody(p);
  const rule = {
    kind, default: isDefault, ref, args, key, value, assign,
    body: parsedBody ?? [], else: null, module: index, text: p.text(from),
  };
  rule.else = parseElse(p, rule, index, parsedBody !== null);
  return rule;
}

/** A rule's head: a ref, or a call for a function. A bare head is an error. A keyword right before `.` or `(` is a name. */
function parseHead(p) {
  const token = p.peek();
  const next = p.peek(1);
  const keywordName = token.type === 'keyword' && next.type === 'punct' && (next.value === '.' || next.value === '(') && next.start === token.end;
  if (token.type !== 'ident' && !keywordName) {
    if (token.type === 'number') return p.fail('number cannot be used for rule name');
    if (token.type === 'string') return p.fail('string cannot be used for rule name');
    return p.fail('a rule head is a ref');
  }
  p.next();
  const head = p.parseRef(varOf(token.value, token.text));
  if (head.kind === 'Call') {
    if (head.fn.kind !== 'Ref' || head.fn.head.kind !== 'Var') {
      return p.fail('a function head is a name');
    }
    return head;
  }
  if (p.at('contains') || p.at(':=') || p.at('=') || p.at('if') || p.at('{') || p.at('else')) {
    if (head.kind === 'Var') return { kind: 'Ref', head, path: [], text: head.text };
    return head;
  }
  if (head.kind === 'Var') return p.fail('var cannot be used for rule name');
  return p.fail('`contains` keyword is required for partial set rules');
}

/** A rule's body: `[if] [{ <body> } | <literal>]`, or null. `if` followed by a glued `.` names a rule, not a body. */
function parseRuleBody(p) {
  const ifName = p.at('if') && p.peek(1).type === 'punct' && p.peek(1).value === '.' && p.peek(1).start === p.peek().end;
  if (!p.at('if') || ifName) {
    if (p.at('{')) return p.fail('`if` keyword is required before rule body');
    return null;
  }
  p.next();
  if (p.at('{')) {
    p.next();
    return p.parseBody('}');
  }
  return [p.parseLiteral()];
}

/** An `else` chain off a complete or function rule with a body, or null. `else` followed by a glued `.` names a rule. */
function parseElse(p, rule, index, hadBody) {
  const elseName = p.at('else') && p.peek(1).type === 'punct' && p.peek(1).value === '.' && p.peek(1).start === p.peek().end;
  if (!p.at('else') || elseName) return null;
  if (!hadBody) return p.fail('unexpected else keyword');
  if (rule.kind !== 'complete' && rule.kind !== 'function') {
    return p.fail('else keyword cannot be used on multi-value rules');
  }
  const from = p.peek();
  p.next();
  let value = null;
  let assign = false;
  if (p.at('=')) {
    p.next();
    value = p.parseTerm(0);
  } else if (p.at(':=')) {
    p.next();
    value = p.parseTerm(0);
    assign = true;
  }
  const parsedBody = parseRuleBody(p);
  const next = {
    kind: rule.kind, default: false, ref: rule.ref, args: rule.args, key: null, value, assign,
    body: parsedBody ?? [], else: null, module: index, text: p.text(from),
  };
  next.else = parseElse(p, next, index, parsedBody !== null);
  return next;
}
