// L049-sets: `&`, `|`, intersection, union. Its row is in DESIGN.md "Leaves".
//
// OPA's set builtins (topdown/sets.go: builtinSetIntersection, builtinSetUnion, builtinIntersection, builtinUnion) over
// ast.Set's Intersect and Union. Equal values are one element, so which spelling of an element stands (`1` or `1.0`)
// is OPA's choice and shows in the result: Union keeps the left set's spelling (it adds the left set's elements first),
// Intersect walks the smaller of its two sets (the left one on a tie) and keeps that set's spelling. intersection and
// union walk their operand in OPA's order of values, folding each element set into the result; an element that is no
// set is refused as an operand of the wrong type, `operand 1 must be set but got <its type>`, as OPA words it.

import { defineBuiltin } from '../core/registry.js';
import { operandOf, operandTypeError } from '../core/operands.js';
import { EMPTY_SET, isSet, setOf } from '../core/value.js';

function intersect(a, b) {
  const [walked, other] = b.size < a.size ? [b, a] : [a, b];
  return setOf(walked.values().filter((x) => other.has(x)));
}

const union = (a, b) => setOf([...a, ...b]);

// The element sets of the set operand of `name`, each checked, in OPA's order of values.
function elementSets(name, operand) {
  const sets = operandOf(name, 1, operand, 'set').values();
  const bad = sets.find((x) => !isSet(x));
  if (bad !== undefined) throw operandTypeError(name, 1, bad, 'set');
  return sets;
}

defineBuiltin('and', { fn: ([a, b]) => intersect(operandOf('and', 1, a, 'set'), operandOf('and', 2, b, 'set')) });
defineBuiltin('or', { fn: ([a, b]) => union(operandOf('or', 1, a, 'set'), operandOf('or', 2, b, 'set')) });

defineBuiltin('intersection', {
  fn: ([xs]) => {
    const sets = elementSets('intersection', xs);
    return sets.length === 0 ? EMPTY_SET : sets.slice(1).reduce(intersect, sets[0]);
  },
});

defineBuiltin('union', { fn: ([xs]) => elementSets('union', xs).reduce(union, EMPTY_SET) });
