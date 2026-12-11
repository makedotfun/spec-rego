// Source positions for type errors (L035-type-check): each node gets the index of its
// first token in a source-order walk (modules in file order, a rule's head before its
// body, the query last), so collected errors sort as OPA's location-sorted errors do.

import { compareStrings } from '../../core/value.js';

/** Assigns every node its source-order index, for merging stage errors by position. */
export function assignSeqProgram(program) {
  assignSeq(program, { ordered: sortedModules(program) });
}

/** The modules in the file-name order the modules stage reads them. */
export function sortedModules(program) {
  return program.modules
    .map((mod, idx) => ({ mod, name: `module-${idx}.rego` }))
    .sort((a, b) => compareStrings(a.name, b.name))
    .map((entry) => entry.mod);
}

// Source positions: each node gets the index of its first token in a source-order walk
// (modules in file order, a rule's head before its body, the query last), so collected
// errors sort as OPA's location-sorted errors do.
export function assignSeq(program, cx) {
  let seq = 0;
  const termSeq = (term) => {
    if (!term || typeof term !== 'object') return seq;
    switch (term.kind) {
      case 'Ref': {
        const start = termSeq(term.head);
        for (const s of term.path) termSeq(s);
        term._seq = start;
        return start;
      }
      case 'Call': {
        const fnStart = termSeq(term.fn);
        const argStarts = term.args.map(termSeq);
        term._seq = term.infix ? (argStarts[0] ?? fnStart) : fnStart;
        return term._seq;
      }
      case 'ArrayTerm':
      case 'SetTerm':
        term._seq = seq++;
        for (const item of term.items) termSeq(item);
        return term._seq;
      case 'ObjectTerm':
        term._seq = seq++;
        for (const [k, v] of term.entries) {
          termSeq(k);
          termSeq(v);
        }
        return term._seq;
      case 'ArrayCompr':
      case 'SetCompr':
        term._seq = seq++;
        termSeq(term.term);
        bodySeq(term.body);
        return term._seq;
      case 'ObjectCompr':
        term._seq = seq++;
        termSeq(term.key);
        termSeq(term.value);
        bodySeq(term.body);
        return term._seq;
      case 'Template':
        term._seq = seq++;
        for (const part of term.parts) if (typeof part !== 'string') termSeq(part);
        return term._seq;
      default:
        term._seq = seq++;
        return term._seq;
    }
  };
  const bodySeq = (body) => {
    for (const lit of body) {
      lit._seq = seq++;
      if (lit.kind === 'Expr') termSeq(lit.term);
      else if (lit.kind === 'SomeIn') {
        if (lit.key) termSeq(lit.key);
        termSeq(lit.value);
        termSeq(lit.domain);
      } else if (lit.kind === 'Every') {
        if (lit.key) termSeq(lit.key);
        termSeq(lit.value);
        termSeq(lit.domain);
        bodySeq(lit.body);
      } else if (lit.kind === 'And' || lit.kind === 'Or') {
        bodySeq(lit.left);
        bodySeq(lit.right);
      }
      for (const m of lit.with ?? []) {
        termSeq(m.target);
        termSeq(m.value);
      }
    }
  };
  const ruleSeq = (rule) => {
    for (const s of rule.ref.path) termSeq(s);
    for (const a of rule.args ?? []) termSeq(a);
    if (rule.key && !rule.ref.path.includes(rule.key)) termSeq(rule.key);
    if (rule.value) termSeq(rule.value);
    bodySeq(rule.body);
    if (rule.else) ruleSeq(rule.else);
  };
  for (const mod of cx.ordered) for (const rule of mod.rules) ruleSeq(rule);
  bodySeq(program.query);
}
