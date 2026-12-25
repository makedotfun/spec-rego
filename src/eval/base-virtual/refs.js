// A ref with a constant that is no string beside the rules, `data.a.b[1]` where `data.a.b` holds rules: it can only read
// the base document. OPA v1.23.0's type checker (refChecker.checkRef) refuses such a key at the first two segments of a
// ref, and there only where rules lie below; anywhere else the ref may be of any type. The compiler's own checks refuse
// it everywhere, so their refusal is taken back when they accept the program with these refs spelled as refs into
// the input, which may be of any type too.

import { mapRefs } from '../../core/ast.js';
import { beforeQuery } from '../../core/begin.js';
import { onStageError } from '../../core/compile.js';
import { stageOf } from '../../core/registry.js';
import { copyOf, spelling } from '../../core/respell.js';
import { childOf } from '../../core/rule-tree.js';

const INPUT = { kind: 'Var', name: 'input', text: 'input' };
const CHECKED = 2;

const holdsRules = (node) => node.rules !== null || [...node.children.values()].some(holdsRules);

function readsBase(path, tree) {
  let node = tree;
  for (const [index, part] of path.entries()) {
    if (part.kind !== 'Scalar' || node.rules !== null) return false;
    const child = childOf(node, part.value);
    if (child === undefined) return typeof part.value !== 'string' && (index >= CHECKED || !holdsRules(node));
    node = child;
  }
  return false;
}

// Rewrites `program` in place; answers whether it had such a ref.
function spellAsInput(program) {
  let changed = false;
  const respell = (ref) => {
    if (ref.head.kind !== 'Var' || ref.head.name !== 'data' || !readsBase(ref.path, program.tree)) return ref;
    changed = true;
    return { ...ref, head: INPUT };
  };
  for (const module of program.modules) module.rules = mapRefs(module.rules, respell);
  program.query = mapRefs(program.query, respell);
  return changed;
}

spelling(spellAsInput);

const isUndefinedRef = (error) => error?.message.startsWith('undefined ref: ') === true;

// Whether the type checks accept `program` with such refs respelled: their own error is thrown when they do not, and
// a program without such a ref is not judged again.
function acceptedRespelled(program) {
  const copy = { modules: copyOf(program.modules), query: copyOf(program.query), tree: program.tree };
  if (!spellAsInput(copy)) return false;
  stageOf('types')?.(copy);
  return true;
}

onStageError((stage, error, program) => stage === 'types' && isUndefinedRef(error) && acceptedRespelled(program));

// A refusal for several errors, such a ref the first of them, stands for the others.
beforeQuery((program, data, refusal) => {
  if (isUndefinedRef(refusal)) acceptedRespelled(program);
});
