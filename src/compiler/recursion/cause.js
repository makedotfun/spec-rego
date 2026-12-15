// L033-recursion: the parenthesised cause of a dynamic recursion error (see
// ../recursion.js): the ref that closes the cycle, the values its terms need, and where
// those values come from.

import { textOf } from '../../core/text.js';
import { keyOf } from '../../core/value.js';
import { dynamicEdgeOf, refSelectsRule } from './graph.js';
import { builtinMayReturn, varOrigins } from './origins.js';
import { membersOf, refText, termText } from './values.js';

const MAX_CAUSE_CONDITIONS = 2;
const MAX_ORIGIN_MEMBERS = 5;

export function dynamicCause(path) {
  for (let i = 1; i < path.length; i += 1) {
    const edge = dynamicEdgeOf(path[i - 1], path[i]);
    if (edge === undefined) continue;
    const target = path[i];
    const shown = edge.src.slice(0, Math.min(edge.src.length, target.segs.length));
    let out = ` (${refText(shown)}`;
    if (i > 1) out += ` in ${path[i - 1].name}`;

    const positions = [];
    refSelectsRule(edge.sel, target, edge.bound, positions);
    const conds = [];
    let ok = true;
    for (const pos of positions) {
      const term = edge.sel[pos];
      const value = target.segs[pos].value;
      const existing = conds.find((c) => termText(c.term) === termText(term) && c.term.kind === term.kind);
      if (existing === undefined) conds.push({ term, value });
      else if (keyOf(existing.value) !== keyOf(value)) ok = false;
    }

    const resolve = varOrigins(path[i - 1].rule, path[i - 1].body ?? path[i - 1].rule.body, edge.at);
    const originOf = (cond) => (cond.term.kind === 'Var' && !edge.inner.has(cond.term.name)
      ? resolve(cond.term.name, 0)
      : null);
    const unchecked = conds.some((cond) => {
      const origin = originOf(cond);
      if (origin?.kind === 'collection') {
        return !membersOf(origin.collection).some((m) => keyOf(m) === keyOf(cond.value));
      }
      if (origin?.kind === 'builtin') return !builtinMayReturn(origin.builtin, cond.value);
      return false;
    });

    if (!ok || unchecked || conds.length === 0 || conds.length > MAX_CAUSE_CONDITIONS) {
      out += ` could refer to ${target.name})`;
      return out;
    }
    out += ` refers to ${target.name}`;
    conds.forEach((cond, j) => {
      out += `${j === 0 ? ' if ' : ' and '}${termText(cond.term)} is ${textOf(cond.value)}`;
      const name = termText(cond.term);
      let note = '';
      if (cond.term.kind === 'Ref' && cond.term.head?.name === 'data') {
        note = "rule values aren't known at compile time";
      } else {
        const origin = originOf(cond);
        if (origin?.kind === 'input') note = `${name} comes from ${origin.ref}`;
        else if (origin?.kind === 'rule') note = `${name} comes from rule ${origin.ref}, whose value isn't known at compile time`;
        else if (origin?.kind === 'collection') {
          const members = membersOf(origin.collection);
          note = members.length > MAX_ORIGIN_MEMBERS
            ? `${name} is one of ${members.length} values`
            : `${name} is one of ${textOf(origin.collection)}`;
        } else if (origin?.kind === 'builtin') note = `${name} is computed by ${origin.builtin}`;
        else if (origin?.kind === 'key') note = `${name} is a key of ${path[i - 1].name}`;
        else if (origin?.kind === 'arg') note = `${name} is an argument of ${path[i - 1].name}`;
      }
      if (note !== '') out += ` (${note})`;
    });
    out += ')';
    return out;
  }
  return '';
}

// Every recursion error of the program, in source order.
