// The cause of a dynamic recursion edge (L033-recursion), after OPA v1.23.0's dynamicCause
// in v1/ast/compile.go: the ref that may close the cycle, the values its terms need to
// select the target rule, and where those terms get their values when that is known
// (recursion/origins.js). A cause that cannot be stated that way, one needing too many
// conditions, or one whose condition cannot hold as stated, says only that the ref could
// refer to the target.

import { catalogueEntry } from '../../core/catalogue.js';
import { textOf } from '../../core/text.js';
import { equal, typeName } from '../../core/value.js';
import { membersOf, refText, segmentKey, shownName, termText } from './terms.js';

/** The most conditions a cause spells out; past it the cause only names the ref. */
const MAX_CONDITIONS = 2;
/** The most collection members a cause lists; past it the cause counts them. */
const MAX_MEMBERS = 5;

/**
 * The cause of a dynamic edge, in parentheses: the ref that may close the cycle, the values
 * its terms need at `positions` to select `target`, and where those terms get their values.
 * A cause that cannot be stated that way says only that the ref could refer to the target.
 */
export function causeText(edge, source, target, positions, nameSource) {
  const shown = edge.src.slice(0, Math.min(edge.src.length, target.segs.length));
  const conds = [];
  let statable = true;
  for (const pos of positions) {
    const found = conds.find((c) => segmentKey(c.seg) === segmentKey(shown[pos]));
    if (found === undefined) conds.push({ pos, seg: shown[pos], value: target.segs[pos].value });
    else if (!equal(found.value, target.segs[pos].value)) statable = false;
  }
  const head = ` (${refText(shown)}${nameSource ? ` in ${source.name}` : ''}`;
  if (!statable || conds.length === 0 || conds.length > MAX_CONDITIONS
    || conds.some((c) => unchecked(edge, c))) {
    return `${head} could refer to ${target.name})`;
  }
  const parts = conds.map((c, i) => {
    const note = originNote(edge, source, c);
    return `${i === 0 ? ' if ' : ' and '}${segmentShown(c.seg)} is ${textOf(c.value)}${note}`;
  });
  return `${head} refers to ${target.name}${parts.join('')})`;
}

const segmentShown = (seg) => (seg.kind === 'var' ? shownName(seg.name) : termText(seg.node));

// A condition that cannot hold as stated: a variable ranging over a collection that does
// not hold the value, or computed by a builtin whose result type rules the value out.
function unchecked(edge, cond) {
  const seg = edge.src[cond.pos];
  if (seg.kind !== 'var') return false;
  const origin = edge.origins.get(seg.name);
  if (origin === undefined) return false;
  if (origin.kind === 'collection') {
    return !membersOf(origin.collection).some((m) => equal(m, cond.value));
  }
  if (origin.kind === 'builtin') return !builtinMayReturn(origin.builtin, cond.value);
  return false;
}

function builtinMayReturn(name, value) {
  const entry = catalogueEntry(name);
  if (entry === undefined) return true;
  const type = typeName(value);
  if (type === 'array' || type === 'object' || type === 'set') return true;
  const result = entry.decl.result;
  if (result.kind === 'any') {
    return result.of.length === 0 || result.of.some((t) => t.kind === type);
  }
  return result.kind === type;
}

function originNote(edge, source, cond) {
  const seg = edge.src[cond.pos];
  const shown = segmentShown(cond.seg);
  if (seg.kind === 'term' && seg.node.kind === 'Ref'
    && seg.node.head.kind === 'Var' && seg.node.head.name === 'data') {
    return " (rule values aren't known at compile time)";
  }
  if (seg.kind !== 'var') return '';
  const origin = edge.origins.get(seg.name);
  if (origin === undefined) return '';
  switch (origin.kind) {
    case 'input':
      return ` (${shown} comes from ${refText(origin.segs)})`;
    case 'rule':
      return ` (${shown} comes from rule ${refText(origin.segs)}, whose value isn't known at compile time)`;
    case 'collection': {
      const members = membersOf(origin.collection);
      return members.length > MAX_MEMBERS
        ? ` (${shown} is one of ${members.length} values)`
        : ` (${shown} is one of ${textOf(origin.collection)})`;
    }
    case 'builtin':
      return ` (${shown} is computed by ${origin.builtin})`;
    case 'headKey':
      return ` (${shown} is a key of ${source.name})`;
    case 'headArg':
      return ` (${shown} is an argument of ${source.name})`;
    default:
      return '';
  }
}
