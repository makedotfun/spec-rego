// L036-interpolation: Template strings `$"..."` and $`...`: values as text, escapes,
// undefined parts. Its row is in DESIGN.md "Leaves". The lexeme scans a template string into
// its literal and expression parts (interpolation/lex.js), the syntax entry reads each
// expression as a term with its `with` modifiers (interpolation/parse.js), and the node
// evaluator, matcher and builtin answer for the Template node and internal.template_string
// (interpolation/eval.js).

import { intercept } from '../core/eval.js';
import { defineBuiltin, defineLexeme, defineMatch, defineNode, defineSyntax } from '../core/registry.js';
import { afterStages, onStageError } from '../core/compile.js';
import { templateFinish, templateReview } from './interpolation/checks.js';
import { evaluateTemplate, templateStringFn } from './interpolation/eval.js';
import { lexTemplate } from './interpolation/lex.js';
import { matchTemplate } from './interpolation/match.js';
import { parseTemplate } from './interpolation/parse.js';
import { eqCallIntercept, eqLiteralIntercept, fnCallIntercept } from './interpolation/unify.js';

defineLexeme('$', lexTemplate);
defineSyntax('term', 'template', parseTemplate);
defineNode('Template', evaluateTemplate);
defineMatch('Template', matchTemplate);
defineBuiltin('internal.template_string', { fn: templateStringFn });
intercept('node', 'Call', eqCallIntercept);
intercept('node', 'Call', fnCallIntercept);
intercept('literal', 'Expr', eqLiteralIntercept);
onStageError(templateReview);
afterStages(templateFinish);
