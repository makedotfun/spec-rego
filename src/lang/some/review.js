// The landed type checker reads a declared `input`/`data` as the root document, so
// `some input; input = 1` is a match error to it. That refusal is none of OPA's when
// the respelled program (declared roots renamed apart, scope.js) type-checks clean;
// a refusal the respelled program earns too stands as written.

import { checkFunctions, checkTypes } from '../../compiler/type-check/program.js';
import { onStageError } from '../../core/compile.js';
import { copyOf } from '../../core/respell.js';
import { declaresRoot, visitProgram } from './scope.js';

onStageError((stage, error, program) => {
  if ((stage !== 'types' && stage !== 'functions') || program.tree === null) return false;
  const declares = declaresRoot(program.query)
    || program.modules.some((module) => module.rules.some((rule) => declaresRoot(rule.body)));
  if (!declares) return false;
  const copy = { modules: copyOf(program.modules), query: copyOf(program.query), tree: program.tree };
  visitProgram(copy, true);
  try {
    if (stage === 'types') checkTypes(copy);
    else checkFunctions(copy);
  } catch {
    return false;
  }
  return true;
});
