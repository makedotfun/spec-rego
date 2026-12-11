// A comprehension program's unsafe refusal is this leaf's to judge, in OPA's order, not the respell
// review's or the assign leaf's locals check (which the respell review's acceptance steps around).
// Spelled with every variable, call, ref and comprehension read as the root document, the respelled
// checks pass and the refusal is accepted; the leaf's review of the later stages and its finisher
// then judge every scope's safety themselves. Programs without a comprehension are spelled as they
// were.

import { rewriteChildren } from '../../core/ast-walk.js';
import { spelling } from '../../core/respell.js';
import { containsComprehension, isComprehension } from './kinds.js';

const dataRef = (text) => ({ kind: 'Ref', text, head: { kind: 'Var', name: 'data', text: 'data' }, path: [] });

spelling((copy) => {
  const nodes = [...copy.modules.flatMap((mod) => mod.rules), ...copy.query];
  if (!containsComprehension(nodes)) return;
  const spellNode = (node) => {
    if (node.kind === 'Var' || node.kind === 'Ref' || isComprehension(node)) return dataRef(node.text);
    if (node.kind === 'Call') {
      if (node.target?.kind === 'builtin' && node.target.name === 'assign') {
        node.args[1] = dataRef(node.args[1].text);
        return node;
      }
      return dataRef(node.text);
    }
    rewriteChildren(node, spellNode);
    return node;
  };
  for (const mod of copy.modules) for (const rule of mod.rules) rewriteChildren(rule, spellNode);
  for (const literal of copy.query) rewriteChildren(literal, spellNode);
});
