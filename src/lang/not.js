'// L021-not: Negation: , undefined as true. Its row is in DESIGN.md Leaves.

import { syntaxOf } from '\''../core/registry.js'\'';
import { defineSyntax, defineNode } from '\''../core/registry.js'\'';
import { importPaths } from '\''./logic-ops/parse.js'\'';

/** Whether not (…) is a body or a group in this module. */
function notBodyEnabled(p) {
  const paths = importPaths(p);
  return paths.includes('\''rego.v2'\'') || paths.includes('\''future.keywords.not'\'') || paths.includes('\''future.keywords'\'');
}

function parseNotLiteral(p, start) {
  // '\''not'\'' token already consumed by parseLiteralImpl; start is the '\''not'\'' token
  
  // Check for  or  with logic keywords enabled
  const next = p.peek();
  if ((next.value === '\''{'\'' || next.value === '\''('\'') && notBodyEnabled(p)) {
    // Delegate to logic-ops'\'' logic table '\''not'\'' entry
    const logicNot = syntaxOf('\''logic'\'', '\''not'\'');
    if (logicNot !== undefined) {
      return logicNot(p, null, start);
    }
  }
  
  // Simple : parse as expression literal with negated flag
  const inner = parseExprLiteral(p, start);
  return { ...inner, negated: true, text: p.text(start) };
}

function parseExprLiteral(p, start) {
  // Use the parser'\''s parseTerm method which does precedence climbing
  let term = p.parseTerm(0);
  const op = p.at('\''='\'') || p.at('\'':='\'') ? p.next() : null;
  if (op !== null) {
    const fnName = op.value === '\'':='\'' ? '\''assign'\'' : '\''eq'\'';
    const fn = { kind: '\''Ref'\'', text: fnName, head: { kind: '\''Var'\'', name: fnName, text: fnName }, path: [] };
    term = { kind: '\''Call'\'', text: p.text(start), fn, args: [term, p.parseTerm(0)], target: null, infix: op.value };
  }
  return { kind: '\''Expr'\'', text: p.text(start), term, negated: false, with: [] };
}

defineSyntax('\''literal'\'', '\''not'\'', parseNotLiteral);
// No node evaluator needed: core/eval.js handles negated Expr via evalNot
'