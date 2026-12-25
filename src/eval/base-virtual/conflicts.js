// The conflicts of the rules with the base document, as OPA v1.23.0's CheckPathConflicts finds them (v1/ast/conflicts.go
// and storage.NonEmpty): going down the rule tree, a node with rules, functions included, whose path holds base data or
// lies under a base value that is no object is refused, and nothing below it is looked at. Only string keys count. The
// errors go in the order of their locations.

import { fileOf, ruleTree } from '../../compiler/rule-conflicts/tree.js';
import { beforeQuery } from '../../core/begin.js';
import { CODES, compileErrors } from '../../core/errors.js';
import { isObject } from '../../core/value.js';
import { stepBase } from './documents.js';

const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// Whether base data stands at `path`, or a value that is no object on the way to it.
function isTaken(data, path) {
  let value = data;
  for (const key of path) {
    const next = stepBase(value, key);
    if (next === undefined) return !isObject(value);
    value = next;
  }
  return true;
}

// Where OPA finds the rules of a node: at the first of them, the rules of an outer package before an inner one's.
function placeOf({ rules, defaults }, modules) {
  const places = [...rules, ...defaults].map(({ module, line }) => (
    { depth: modules[module].package.path.length, file: fileOf(module), line }));
  return places.sort((a, b) => a.depth - b.depth || byText(a.file, b.file) || a.line - b.line)[0];
}

function* conflicts(node, path, program, data) {
  for (const child of node.children.values()) {
    if (typeof child.key !== 'string') continue;
    const at = [...path, child.key];
    if (child.rules !== null && isTaken(data, at)) {
      yield { ...placeOf(child.rules, program.modules), message: `conflicting rule for data path ${at.join('/')} found` };
    } else {
      yield* conflicts(child, at, program, data);
    }
  }
}

// Where `message` stands if it is that of a conflict of the rules with each other, which OPA finds in the same stage: at
// the first rule of the node it names, or, naming only the places of rules, before every rule of the first one's file.
function placeOfConflict(message, modules) {
  const name = /^(?:rule|conflicting rules) (.+?) (?:conflicts with:|found)/.exec(message)?.[1];
  if (name !== undefined) {
    const node = [...ruleTree(modules).values()].find(({ rules }) => rules.at(-1)?.name === name);
    return node?.rules[0];
  }
  const file = / at (module-\d+\.rego):\d+/.exec(message)?.[1];
  return file === undefined ? undefined : { file, line: 0 };
}

const inPlace = (a, b) => byText(a.file, b.file) || a.line - b.line;

beforeQuery((program, data, refusal) => {
  if (program.tree === null) return;
  const found = [...conflicts(program.tree, [], program, data)].sort((a, b) => inPlace(a, b) || byText(a.message, b.message));
  if (found.length === 0) return;
  const other = refusal === undefined ? undefined : placeOfConflict(refusal.message, program.modules);
  if (other !== undefined && inPlace(other, found[0]) < 0) return;
  throw compileErrors(found.map(({ message }) => ({ code: CODES.compile, message })));
});
