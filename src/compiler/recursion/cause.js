// The cause of a dynamic recursion edge for L033-recursion, after OPA v1.23.0's
// dynamicCause, causeConditions, originNote and uncheckedCondition: the ref that may
// close the cycle, the values its terms need for that, and where those values come from.

import { catalogueEntry } from '../../core/catalogue.js';
import { textOf } from '../../core/text.js';
import { equal, typeName } from '../../core/value.js';
import {
  constantPrefixText, constantValue, dataRefText, equalTerm, membersOf, termText,
} from './terms.js';

const MAX_CONDITIONS = 2;
const MAX_ORIGIN_MEMBERS = 5;

/**
 * Whether `segments` selects the rule at `target` whatever its variable terms hold.
 * A variable not in `bound` that occurs once enumerates every child like a wildcard;
 * any other non-constant term may or may not select the rule. When `positions` is an
 * array, the segment indices that must equal the target's are collected into it.
 */
export function selectsRule(segments, target, bound, positions = null) {
  let staticEdge = true;
  const count = Math.min(segments.length, target.length);
  for (let i = 0; i < count; i += 1) {
    const targetValue = constantValue(target[i]);
    if (targetValue === undefined) continue;
    const seg = segments[i];
    if (seg.kind === 'Var' && !bound.has(seg.name)
      && segments.filter((s) => s.kind === 'Var' && s.name === seg.name).length === 1) continue;
    const value = constantValue(seg);
    if (value !== undefined) {
      if (!equal(value, targetValue)) return false;
      continue;
    }
    if (positions === null) return false;
    staticEdge = false;
    positions.push(i);
  }
  return staticEdge;
}

// The conditions on the ref's terms for it to select the target, once per term; null
// when one term would need two values, so no condition can be given.
function causeConditions(refSegments, target, positions) {
  const conditions = [];
  for (const pos of positions) {
    const existing = conditions.find((cond) => equalTerm(cond.term, refSegments[pos]));
    if (existing === undefined) {
      conditions.push({ pos, term: refSegments[pos], value: constantValue(target[pos]) });
    } else if (!equal(existing.value, constantValue(target[pos]))) return null;
  }
  return conditions;
}

// Result types of OPA builtins outside this design's catalogue (DESIGN.md "Out of scope").
const EXCLUDED_RESULTS = {
  'http.send': 'object', 'opa.runtime': 'object', print: 'boolean', 'rand.intn': 'number',
  'time.now_ns': 'number', trace: 'boolean', 'uuid.rfc4122': 'string',
};

// Whether a builtin's declared result type admits the scalar value.
function builtinMayReturn(name, value) {
  const entry = catalogueEntry(name);
  const result = entry === undefined ? EXCLUDED_RESULTS[name] : entry.declText.split('=>').pop().trim();
  if (result === undefined) return true;
  const type = typeName(value);
  if (!['null', 'boolean', 'number', 'string'].includes(type)) return true;
  if (result === 'any' || result === type) return true;
  if (result.startsWith('any<') && result.endsWith('>')) {
    return splitTopLevel(result.slice(4, -1)).some((part) => part === 'any' || part === type);
  }
  return false;
}

function splitTopLevel(text) {
  const parts = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i += 1) {
    if ('<[({'.includes(text[i])) depth += 1;
    else if ('>])}'.includes(text[i])) depth -= 1;
    else if (text[i] === ',' && depth === 0) {
      parts.push(text.slice(start, i).trim());
      start = i + 1;
    }
  }
  parts.push(text.slice(start).trim());
  return parts;
}

// A condition that cannot hold as stated: a variable from a collection that does not
// hold the value, or computed by a builtin whose result type rules it out.
function hasUncheckedCondition(edge, conditions) {
  return conditions.some((cond) => {
    if (cond.term.kind !== 'Var') return false;
    const origin = edge.origins.get(cond.term.name);
    if (origin === undefined) return false;
    if (origin.kind === 'collection') {
      return !membersOf(origin.collection).some((member) => equal(member, cond.value));
    }
    if (origin.kind === 'builtin') return !builtinMayReturn(origin.builtin, cond.value);
    return false;
  });
}

function originNote(edge, source, cond) {
  const term = termText(cond.term);
  if (cond.term.kind === 'Ref') {
    return cond.term.head.kind === 'Var' && cond.term.head.name === 'data'
      ? "rule values aren't known at compile time" : '';
  }
  if (cond.term.kind !== 'Var') return '';
  const origin = edge.origins.get(cond.term.name);
  if (origin === undefined) return '';
  switch (origin.kind) {
    case 'input': return `${term} comes from ${constantPrefixText(origin.ref)}`;
    case 'rule': return `${term} comes from rule ${constantPrefixText(origin.ref)}, whose value isn't known at compile time`;
    case 'collection': {
      const members = membersOf(origin.collection);
      return members.length > MAX_ORIGIN_MEMBERS
        ? `${term} is one of ${members.length} values`
        : `${term} is one of ${textOf(origin.collection)}`;
    }
    case 'builtin': return `${term} is computed by ${origin.builtin}`;
    case 'headKey': return `${term} is a key of ${source.refText}`;
    case 'headArg': return `${term} is an argument of ${source.refText}`;
    default: return '';
  }
}

/**
 * The cause text for the dynamic `edge` from `source` to `target` (entries with
 * refSegments and refText): ` (data[x].p refers to data.test.p if x is "test")`, or
 * the `could refer to` form when the conditions cannot be stated. `inSource` adds the
 * rule the ref sits in, when the edge is not the cycle's first.
 */
export function dynamicCause(edge, source, target, inSource) {
  const shown = edge.srcSegments.slice(0, Math.min(edge.srcSegments.length, target.refSegments.length));
  let text = ` (${dataRefText(shown)}${inSource ? ` in ${source.refText}` : ''}`;
  const positions = [];
  selectsRule(edge.selSegments, target.refSegments, edge.bound, positions);
  const conditions = causeConditions(shown, target.refSegments, positions);
  if (conditions === null || conditions.length === 0 || conditions.length > MAX_CONDITIONS
    || hasUncheckedCondition(edge, conditions)) {
    return `${text} could refer to ${target.refText})`;
  }
  text += ` refers to ${target.refText}`;
  conditions.forEach((cond, i) => {
    text += `${i === 0 ? ' if ' : ' and '}${termText(cond.term)} is ${textOf(cond.value)}`;
    const note = originNote(edge, source, cond);
    if (note !== '') text += ` (${note})`;
  });
  return `${text})`;
}
