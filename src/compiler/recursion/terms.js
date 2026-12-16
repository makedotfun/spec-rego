// Terms of the recursion stage (L033-recursion): a ref is read as a list of segment descriptors,
// {kind: 'const', value} for a ground segment, {kind: 'var', name} for a variable and
// {kind: 'term', node} for anything else (a nested ref, a call, a comprehension). The first
// descriptor is the ref's head: the variable `data` for a data ref, the rule's name's package
// path for a rule's own ref. Also here: the constant value of a ground term, the members of a
// constant collection, and the text OPA writes a term or a ref as in a recursion error.

import { KEYWORDS } from '../../core/syntax.js';
import { textOf } from '../../core/text.js';
import {
  arrayOf, isArray, isNumber, isObject, isSet, keyOf, objectOf, setOf,
} from '../../core/value.js';

const IDENT = /^[a-zA-Z_][a-zA-Z0-9_]*$/;
const KEYWORD_SET = new Set(KEYWORDS);
const WILDCARD = /^_\$\d+$/;

/** The name a variable is shown under: a wildcard's generated name reads back as `_`. */
export const shownName = (name) => (WILDCARD.test(name) ? '_' : name);

/**
 * The constant value of the ground term `node`, or undefined when the term is not ground.
 * A set or object term is ground only when every element, key and value is.
 */
export function constantValue(node) {
  if (!node || typeof node !== 'object') return undefined;
  switch (node.kind) {
    case 'Scalar':
      return node.value;
    case 'ArrayTerm':
    case 'SetTerm': {
      const items = [];
      for (const item of node.items) {
        const v = constantValue(item);
        if (v === undefined) return undefined;
        items.push(v);
      }
      return node.kind === 'ArrayTerm' ? arrayOf(items) : setOf(items);
    }
    case 'ObjectTerm': {
      const pairs = [];
      for (const [k, v] of node.entries) {
        const key = constantValue(k);
        const value = constantValue(v);
        if (key === undefined || value === undefined) return undefined;
        pairs.push([key, value]);
      }
      return objectOf(pairs);
    }
    default:
      return undefined;
  }
}

/** The descriptor of one ref segment term. */
export function segmentOf(node) {
  if (node.kind === 'Var') return { kind: 'var', name: node.name, node };
  const value = constantValue(node);
  if (value !== undefined) return { kind: 'const', value, node };
  return { kind: 'term', node };
}

/** The descriptors of the data ref `node`: the head `data`, then a descriptor a segment. */
export function refSegments(node) {
  return [{ kind: 'var', name: 'data', node: node.head }, ...node.path.map(segmentOf)];
}

/** Whether every segment past the head of `segs` is ground. */
export const isGroundRef = (segs) => segs.slice(1).every((s) => s.kind === 'const');

/** How many segments of `segs` are the variable `name`. */
export const countVar = (segs, name) => segs.filter((s) => s.kind === 'var' && s.name === name).length;

/**
 * The members of the constant collection `value`: an array's or a set's elements, an object's
 * values, in compare() order; null when `value` is no collection.
 */
export function membersOf(value) {
  if (isArray(value)) return [...value];
  if (isSet(value)) return [...value.values()];
  if (isObject(value)) return value.entries().map(([, v]) => v);
  return null;
}

/**
 * The member of the constant `value` under the constant key `key`, as OPA's ast.Value Get
 * reads it, or undefined when there is none: an array is indexed by an integer number, an
 * object by its key, a set holds its own member.
 */
export function memberAt(value, key) {
  if (isArray(value)) {
    if (!isNumber(key) || /[eE]/.test(key.text)) return undefined;
    const n = Number(key.text);
    return Number.isInteger(n) && n >= 0 && n < value.length ? value[n] : undefined;
  }
  if (isObject(value)) return value.get(key);
  if (isSet(value)) return value.has(key) ? key : undefined;
  return undefined;
}

/** The text of one segment descriptor inside a ref: `.name`, or the segment in brackets. */
function segmentText(seg) {
  if (seg.kind === 'const') {
    const v = seg.value;
    if (typeof v === 'string' && IDENT.test(v) && !KEYWORD_SET.has(v)) return `.${v}`;
    return `[${textOf(v)}]`;
  }
  if (seg.kind === 'var') return `[${shownName(seg.name)}]`;
  return `[${termText(seg.node)}]`;
}

/** The text of the ref `segs` as OPA writes it: `data.p[x].foo`, `data[input.x].r`. */
export function refText(segs) {
  const head = segs[0].kind === 'var' ? shownName(segs[0].name) : termText(segs[0].node);
  return head + segs.slice(1).map(segmentText).join('');
}

function literalText(lit) {
  const neg = lit.negated ? 'not ' : '';
  switch (lit.kind) {
    case 'Expr': {
      const t = lit.term;
      if (t.kind === 'Call' && t.infix !== null && t.args.length === 2) {
        return `${neg}${termText(t.args[0])} ${t.infix} ${termText(t.args[1])}`;
      }
      return neg + termText(t);
    }
    case 'Some':
      return `${neg}some ${lit.vars.map((v) => shownName(v.name)).join(', ')}`;
    case 'SomeIn': {
      const key = lit.key ? `${termText(lit.key)}, ` : '';
      return `${neg}some ${key}${termText(lit.value)} in ${termText(lit.domain)}`;
    }
    case 'Every': {
      const key = lit.key ? `${termText(lit.key)}, ` : '';
      return `${neg}every ${key}${termText(lit.value)} in ${termText(lit.domain)} { ${bodyText(lit.body)} }`;
    }
    case 'And':
      return `${neg}(${bodyText(lit.left)}) and (${bodyText(lit.right)})`;
    case 'Or':
      return `${neg}(${bodyText(lit.left)}) or (${bodyText(lit.right)})`;
    default:
      return neg + (lit.text ?? lit.kind);
  }
}

const bodyText = (body) => body.map(literalText).join('; ');

/** The text of the term `node` as OPA's ast.Term String() writes it. */
export function termText(node) {
  if (!node || typeof node !== 'object') return String(node);
  switch (node.kind) {
    case 'Scalar':
      return textOf(node.value);
    case 'Var':
      return shownName(node.name);
    case 'Ref': {
      const head = node.head.kind === 'Var' ? shownName(node.head.name) : termText(node.head);
      return head + node.path.map((seg) => segmentText(segmentOf(seg))).join('');
    }
    case 'Call':
      return `${termText(node.fn)}(${node.args.map(termText).join(', ')})`;
    case 'ArrayTerm':
      return `[${node.items.map(termText).join(', ')}]`;
    case 'SetTerm':
      return node.items.length === 0 ? 'set()' : `{${node.items.map(termText).join(', ')}}`;
    case 'ObjectTerm':
      return `{${node.entries.map(([k, v]) => `${termText(k)}: ${termText(v)}`).join(', ')}}`;
    case 'ArrayCompr':
      return `[${termText(node.term)} | ${bodyText(node.body)}]`;
    case 'SetCompr':
      return `{${termText(node.term)} | ${bodyText(node.body)}}`;
    case 'ObjectCompr':
      return `{${termText(node.key)}: ${termText(node.value)} | ${bodyText(node.body)}}`;
    case 'Template': {
      const parts = node.parts.map((p) => (typeof p === 'string' ? p : `{${termText(p)}}`)).join('');
      return `$"${parts}"`;
    }
    default:
      return node.text ?? node.kind;
  }
}

/**
 * A key two segment descriptors share exactly when OPA's terms are equal: variables by name,
 * ground segments by value, other terms by their structure with ground parts by value.
 */
export function segmentKey(seg) {
  if (seg.kind === 'var') return `var:${seg.name}`;
  if (seg.kind === 'const') return `const:${keyOf(seg.value)}`;
  return `term:${termKey(seg.node)}`;
}

function termKey(node) {
  if (!node || typeof node !== 'object') return String(node);
  const value = constantValue(node);
  if (value !== undefined) return `const:${keyOf(value)}`;
  switch (node.kind) {
    case 'Var':
      return `var:${node.name}`;
    case 'Ref':
      return `ref:${termKey(node.head)}|${node.path.map(termKey).join('|')}`;
    case 'Call':
      return `call:${termKey(node.fn)}|${node.args.map(termKey).join('|')}`;
    case 'ArrayTerm':
    case 'SetTerm':
      return `${node.kind}:${node.items.map(termKey).join('|')}`;
    case 'ObjectTerm':
      return `object:${node.entries.map(([k, v]) => `${termKey(k)}=${termKey(v)}`).join('|')}`;
    case 'ArrayCompr':
    case 'SetCompr':
      return `${node.kind}:${termKey(node.term)}|${node.body.map(literalKey).join('|')}`;
    case 'ObjectCompr':
      return `objectCompr:${termKey(node.key)}=${termKey(node.value)}|${node.body.map(literalKey).join('|')}`;
    case 'Template':
      return `template:${node.parts.map((p) => (typeof p === 'string' ? `s:${p}` : termKey(p))).join('|')}`;
    default:
      return node.kind;
  }
}

function literalKey(lit) {
  const withKey = (lit.with ?? []).map((m) => `${termKey(m.target)}=${termKey(m.value)}`).join('|');
  const base = `${lit.kind}:${lit.negated ? 'not:' : ''}${withKey}`;
  switch (lit.kind) {
    case 'Expr':
      return `${base}:${termKey(lit.term)}`;
    case 'SomeIn':
    case 'Every': {
      const body = lit.kind === 'Every' ? lit.body.map(literalKey).join('|') : '';
      return `${base}:${lit.key ? termKey(lit.key) : ''},${termKey(lit.value)},${termKey(lit.domain)},${body}`;
    }
    case 'And':
    case 'Or':
      return `${base}:${lit.left.map(literalKey).join('|')},${lit.right.map(literalKey).join('|')}`;
    default:
      return base;
  }
}
