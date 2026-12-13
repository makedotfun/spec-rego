// L034-rule-conflicts: a rule's full ref as OPA's checkRuleConflicts reads it (`rule.Ref()`: the package path, the
// head name, the head's ref segments), with the order, equality and text OPA's ast.Ref gives it.

import { refPathText } from '../../core/text.js';
import { compare, compareStrings } from '../../core/value.js';

// A part is {value} (a ground segment: a string, a number) or {name} (a variable of the head's ref).
const partOf = (seg) => (seg.kind === 'Scalar' ? { value: seg.value } : { name: seg.kind === 'Var' ? seg.name : seg.text });

/** The parts of `rule`'s head ref, relative to its package: the head name, then each segment. */
export function headParts(rule) {
  return [{ value: rule.ref.head.name }, ...rule.ref.path.map(partOf)];
}

/** The parts of `rule`'s full ref under `data`, in `mod`. */
export function ruleParts(mod, rule) {
  return [...mod.package.path.map(partOf), ...headParts(rule)];
}

export const isGround = (parts) => parts.every((p) => p.name === undefined);

/** The parts before the first variable. */
export function groundPrefix(parts) {
  const at = parts.findIndex((p) => p.name !== undefined);
  return at < 0 ? parts : parts.slice(0, at);
}

const partText = (p) => (p.name !== undefined ? `[${p.name}]` : refPathText([p.value]).slice('data'.length));

/** The text of a full ref, as OPA writes it: `data.t.p[r]`. */
export const refText = (parts) => `data${parts.map(partText).join('')}`;

/** The text of a ref whose first part OPA writes as a bare variable: a rule's head ref (`p.q.r`), a package path. */
export const bareText = (parts) => `${parts[0].value}${parts.slice(1).map(partText).join('')}`;

// OPA's term order: every scalar sorts before a variable; variables by name.
function partCompare(a, b) {
  if (a.name !== undefined || b.name !== undefined) {
    if (a.name === undefined) return -1;
    if (b.name === undefined) return 1;
    return compareStrings(a.name, b.name);
  }
  return compare(a.value, b.value);
}

/** OPA's RefCompare: part by part, then the shorter first. */
export function refCompare(a, b) {
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i++) {
    const c = partCompare(a[i], b[i]);
    if (c !== 0) return c;
  }
  return Math.sign(a.length - b.length);
}

/** Whether `ref` starts with every part of `prefix`. */
export const hasPrefix = (ref, prefix) => ref.length >= prefix.length && prefix.every((p, i) => partCompare(p, ref[i]) === 0);

/** Whether the refs can name one document: no position where both are ground and differ (OPA's refsOverlap). */
export function refsOverlap(a, b) {
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i++) {
    if (a[i].name === undefined && b[i].name === undefined && compare(a[i].value, b[i].value) !== 0) return false;
  }
  return true;
}
