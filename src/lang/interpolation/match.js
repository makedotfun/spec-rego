// Matching for L036-interpolation: a Template against a string decomposes the string over
// the parts — an unbound variable part binds the substring it stands over, or a ground
// scalar or collection whose Rego text that substring is, and every other part must produce
// the text it stands over.

import { mapChildren } from '../../core/ast.js';
import { evaluate } from '../../core/eval.js';
import { formatValue, partTexts } from './eval.js';
import { parseTermText } from './parse.js';

// The values a variable part may bind over `text`: the text itself, and any ground scalar or
// collection whose Rego text it is, so a body binding the variable to a number or a
// collection still meets the template.
function candidatesOf(text, env, cache) {
  const hit = cache.get(text);
  if (hit !== undefined) return hit;
  const values = [text];
  if (text.length <= 200 && (text.startsWith('[') || text.startsWith('{') || text.startsWith('set()') ||
      /^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?$/.test(text) ||
      text === 'true' || text === 'false' || text === 'null')) {
    try {
      const term = parseTermText(text);
      if (groundTerm(term)) {
        for (const [value] of evaluate(term, env)) {
          if (formatValue(value) === text) values.push(value);
        }
      }
    } catch {
      // not a value's text: the string alone stands
    }
  }
  cache.set(text, values);
  return values;
}

function groundTerm(term) {
  if (term.kind === 'Scalar') return true;
  if (term.kind === 'ArrayTerm' || term.kind === 'SetTerm') return term.items.every(groundTerm);
  if (term.kind === 'ObjectTerm') return term.entries.every(([k, v]) => groundTerm(k) && groundTerm(v));
  return false;
}

function* matchParts(parts, index, value, pos, env, tail, cache) {
  if (index === parts.length) {
    if (pos === value.length) yield env;
    return;
  }
  const part = parts[index];
  if (typeof part === 'string') {
    if (value.startsWith(part, pos)) yield* matchParts(parts, index + 1, value, pos + part.length, env, tail, cache);
    return;
  }
  if (part.kind === 'Var' && !env.isBound(part.name)) {
    const last = value.length - tail[index + 1];
    const anchor = typeof parts[index + 1] === 'string' ? parts[index + 1] : null;
    for (let end = pos; end <= last; end += 1) {
      if (anchor !== null && !value.startsWith(anchor, end)) continue;
      for (const candidate of candidatesOf(value.slice(pos, end), env, cache)) {
        yield* matchParts(parts, index + 1, value, end, env.bind(part.name, candidate), tail, cache);
      }
    }
    return;
  }
  for (const [text, e] of partTexts(part, env)) {
    if (value.startsWith(text, pos)) yield* matchParts(parts, index + 1, value, pos + text.length, e, tail, cache);
  }
}

/** The Template matcher: the envs under which the template equals the string `value`. */
export function matchTemplate(node, value, env) {
  if (typeof value !== 'string') return [];
  const tail = new Array(node.parts.length + 1).fill(0);
  for (let i = node.parts.length - 1; i >= 0; i -= 1) {
    tail[i] = tail[i + 1] + (typeof node.parts[i] === 'string' ? node.parts[i].length : 0);
  }
  return matchParts(node.parts, 0, value, 0, env, tail, new Map());
}

// Whether a Template stands anywhere under `term`.
export function holdsTemplate(term) {
  if (term === null || typeof term !== 'object') return false;
  if (term.kind === 'Template') return true;
  let found = false;
  mapChildren(term, (child) => {
    if (holdsTemplate(child)) found = true;
    return child;
  });
  return found;
}
