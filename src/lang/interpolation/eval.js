// Evaluation for L036-interpolation. A Template evaluates its parts left to right: a string
// part stands as it is, a term part contributes its value as text (a string raw, any other
// value in its Rego text), one result per combination of part values, the environment
// threading through so a part's bindings reach the parts after it. A part with no value
// contributes `<undefined>` and binds nothing. A carried `with` part (parse.js) is read back
// into an `eq` literal under its modifiers, so the `with` evaluator of the day decides what
// the modifiers mean. Matching and unification live in match.js and unify.js.

import { CODES, regoError } from '../../core/errors.js';
import { evalLiteral, evaluate } from '../../core/eval.js';
import { operandTypeError } from '../../core/operands.js';
import { textOf } from '../../core/text.js';
import { isArray, isObject, isSet, typeName } from '../../core/value.js';
import { makeBuiltinRef } from '../../parser/expr.js';

const OUT = '_$template$out';
const UNDEFINED_TEXT = '<undefined>';

export const formatValue = (value) => (typeof value === 'string' ? value : textOf(value));

// A builtin's failure inside a part, not strict, is the part's undefined, as it is a call's.
function builtinFailure(err, env) {
  const builtin = err?.name === 'RegoError' && (err.code === CODES.evalType || err.code === CODES.evalBuiltin);
  if (!builtin || env.ctx.strict) return false;
  env.ctx.builtinErrors.push(err);
  return true;
}

// The pairs of `pairs`, with a builtin's failure among them read as one undefined part.
function* guarded(pairs, env) {
  let any = false;
  try {
    for (const pair of pairs) {
      any = true;
      yield pair;
    }
  } catch (err) {
    if (!builtinFailure(err, env)) throw err;
    yield [UNDEFINED_TEXT, env];
    return;
  }
  if (!any) yield [UNDEFINED_TEXT, env];
}

function* evaluatedTexts(part, env) {
  for (const [value, e] of evaluate(part, env)) yield [formatValue(value), e];
}

function* carriedPairs(part, env) {
  const items = part.args[0].items;
  const mods = [];
  for (let i = 1; i < items.length; i += 2) mods.push({ target: items[i], value: items[i + 1] });
  const eq = {
    kind: 'Call',
    text: part.text,
    fn: makeBuiltinRef('eq'),
    args: [items[0], { kind: 'Var', name: OUT, text: OUT }],
    target: { kind: 'builtin', name: 'eq' },
    infix: null,
  };
  const literal = { kind: 'Expr', text: part.text, term: eq, negated: false, with: mods };
  for (const e of evalLiteral(literal, env)) yield [formatValue(e.lookup(OUT)), e];
}

// The texts one part contributes under `env`, each with the env that produced it.
export function partTexts(part, env) {
  return guarded(part.templateWith === true ? carriedPairs(part, env) : evaluatedTexts(part, env), env);
}

function* walkParts(parts, index, env, acc) {
  if (index === parts.length) {
    yield [acc, env];
    return;
  }
  const part = parts[index];
  if (typeof part === 'string') {
    yield* walkParts(parts, index + 1, env, acc + part);
    return;
  }
  for (const [text, e] of partTexts(part, env)) yield* walkParts(parts, index + 1, e, acc + text);
}

/** The Template node evaluator: the strings the template takes under `env`. */
export function evaluateTemplate(node, env) {
  return walkParts(node.parts, 0, env, '');
}

// One element of internal.template_string's array, as OPA's builtin reads it: a string raw, a
// scalar in its text, a set by its one element (none is `<undefined>`, several the conflict
// OPA reports), an array or object its internal error.
function elementText(value) {
  if (typeof value === 'string') return value;
  if (isSet(value)) {
    if (value.size === 0) return UNDEFINED_TEXT;
    if (value.size > 1) throw regoError(CODES.evalConflict, 'template-strings must not produce multiple outputs');
    return formatValue(value.values()[0]);
  }
  if (isArray(value) || isObject(value)) {
    throw regoError(CODES.evalInternal, `illegal argument type: ${typeName(value)}`);
  }
  return textOf(value);
}

/** internal.template_string: the array's elements as one string. */
export function templateStringFn(args, bctx) {
  const [parts] = args;
  if (!isArray(parts)) throw operandTypeError(bctx.name, 1, parts, 'array');
  return parts.map(elementText).join('');
}
