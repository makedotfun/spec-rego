// The dynamic subterms of a negated expression, for L021-not. OPA's compiler rewrites a dynamic term in an
// operand position — a call or comprehension that is an operand of `=`, a comparison or `in`, or an argument of
// a nested call — into an assignment before the negated literal: it is evaluated outside the negation, so it
// must be defined for the negation to hold, its iteration gives a row each, and a variable it binds escapes
// (`not count(input.a[i]) == 3` binds `i`). A ref or composite in those positions stays inside the negation,
// where its variables must already be bound. This module finds those subterms and maps a term with each of
// them replaced.

const DYNAMIC = new Set(['Call', 'ArrayCompr', 'SetCompr', 'ObjectCompr']);
const COMPARISONS = new Set(['equal', 'neq', 'lt', 'lte', 'gt', 'gte']);
const MEMBERS = new Set(['internal.member_2', 'internal.member_3']);

export const builtinName = (term) => (term?.kind === 'Call' && term.target?.kind === 'builtin'
  ? term.target.name : null);
export const isComparison = (term) => COMPARISONS.has(builtinName(term)) && term.args.length === 2;
export const isMember = (term) => MEMBERS.has(builtinName(term));
export const isEq = (term) => builtinName(term) === 'eq';

// `term` with its dynamic subterms replaced by `replace(subterm)`, in the position the term stands in:
// 'top' for the negated term itself, 'operand' for an operand of `=`, a comparison or `in`, 'arg' for an
// argument of the top call, 'part' for a part of a composite, ref or template in one of those positions.
function mapIn(term, position, replace) {
  if (!term || typeof term !== 'object') return term;
  if (position !== 'top' && DYNAMIC.has(term.kind)) return replace(term);
  switch (term.kind) {
    case 'Call': {
      const name = builtinName(term);
      const operand = name === 'eq' || isComparison(term) || isMember(term);
      const args = term.args.map((arg) => mapIn(arg, operand ? 'operand' : 'arg', replace));
      return { ...term, args };
    }
    case 'Ref':
      return { ...term, head: mapIn(term.head, 'part', replace),
        path: term.path.map((seg) => mapIn(seg, 'part', replace)) };
    case 'ArrayTerm':
    case 'SetTerm':
      return { ...term, items: term.items.map((item) => mapIn(item, 'part', replace)) };
    case 'ObjectTerm':
      return { ...term, entries: term.entries.map(([k, v]) => [mapIn(k, 'part', replace), mapIn(v, 'part', replace)]) };
    case 'Template':
      return { ...term, parts: term.parts.map((part) => (typeof part === 'string' ? part : mapIn(part, 'part', replace))) };
    default:
      return term;
  }
}

/** The dynamic subterms of the negated term `term`, in evaluation order. */
export function hoistedTerms(term) {
  const out = [];
  mapIn(term, 'top', (sub) => {
    out.push(sub);
    return sub;
  });
  return out;
}

/** `term` with each dynamic subterm replaced by `replace(subterm, index)`. */
export function mapHoisted(term, replace) {
  let index = 0;
  return mapIn(term, 'top', (sub) => replace(sub, index++));
}
