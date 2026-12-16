// L033-recursion: rules and functions that depend on themselves, the `recursion` stage (DESIGN.md "Compile
// stages"), as OPA v1.23.0's checkRecursion reports them. Builds OPA's dependency graph over the rules (else links
// included): every ref in a rule body or head selects the rules it may reach through the rule tree, a ref with a
// variable term is narrowed by finite values bound before it, and a static path is preferred to a dynamic one. A
// cycle reports `rule <ref> is recursive: <path>`; a cycle only closed through a variable reports `may be recursive`
// with OPA's cause, naming the ref and the value its variable would need.

import { beforeStage, onStageError, onStageErrorEarly } from '../core/compile.js';
import { CODES, compileErrors } from '../core/errors.js';
import { defineStage } from '../core/registry.js';
import { localGenerator, usedLocals } from '../core/head-locals.js';
import { copyOf } from '../core/respell.js';
import { buildGraph } from './recursion/graph.js';
import { normalizeProgram } from './recursion/model.js';
import { rewriteHeadRefs } from './recursion/locals.js';
import { shadowCallIssues } from './recursion/shadow-calls.js';
import { rewriteModels } from './recursion/rewrite.js';
import { compareStrings } from '../core/value.js';
import { recursionEntries } from './recursion/cycle.js';
import { explainedByRuleCall } from './recursion/safety.js';
import { errorOnlyFromQuery, undefinedIsLate } from './recursion/undef.js';

const snapshots = new WeakMap();
const pendingUnused = new WeakMap();
const UNUSED = /^declared var (.+) unused$/;

function unusedPlace(modules, errors) {
  const first = errors[0]?.message?.match(UNUSED)?.[1];
  if (first === undefined) return null;
  const order = modules.map((module, index) => ({ module, file: `module-${index}.rego` }))
    .sort((a, b) => compareStrings(a.file, b.file));
  const escaped = first.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const name = new RegExp(`(?<![A-Za-z0-9_])${escaped}(?![A-Za-z0-9_])`);
  for (const { module, file } of order) {
    const lines = (module.text ?? '').split('\n');
    for (let i = 0; i < lines.length; i += 1) {
      if (/\b(some|every)\b/.test(lines[i]) && name.test(lines[i])) {
        const at = lines[i].search(name);
        return { file, line: i + 1, col: at < 0 ? 1 : at + 1 };
      }
    }
  }
  return { file: order[0]?.file ?? 'module-0.rego', line: 1 };
}

function recursionEntriesOf(program) {
  if (program.tree === null || program.tree === undefined) return [];
  const snapshot = snapshots.get(program.modules);
  const modules = snapshot?.modules ?? program.modules;
  const generator = localGenerator(usedLocals(modules));
  const models = normalizeProgram(program, snapshot);
  return recursionEntries(buildGraph(rewriteModels(models, generator, models.extraLocals, program.tree), program.tree), program.tree);
}

function copyRule(link, rawOf) {
  if (link === null || link === undefined) return null;
  const copy = { ...link };
  copy.ref = copyOf(link.ref);
  copy.args = copyOf(link.args);
  copy.key = copyOf(link.key);
  copy.value = copyOf(link.value);
  copy.body = copyOf(link.body);
  copy.else = copyRule(link.else, rawOf);
  rawOf.set(copy, link);
  return copy;
}

beforeStage('safety', (program) => {
  if (program.tree === null || program.tree === undefined) return;
  const rawOf = new WeakMap();
  const modules = program.modules.map((module) => ({
    ...module,
    package: copyOf(module.package),
    rules: module.rules.map((rule) => copyRule(rule, rawOf)),
  }));
  snapshots.set(program.modules, { modules, rawOf });
});

function shadowModels(program) {
  const snapshot = snapshots.get(program.modules);
  const models = normalizeProgram(program, snapshot);
  let n = 0;
  rewriteHeadRefs(models, () => `__shadow${n++}__`);
  return models;
}

function shadowErrors(program, kind) {
  const found = [];
  for (const model of shadowModels(program)) {
    const issues = shadowCallIssues(model)[kind];
    for (const name of issues) {
      const message = kind === 'nested' ? `called function ${name} shadowed` : `undefined function ${name}`;
      found.push({ file: model.file, line: model.line ?? 1, col: model.col ?? 1, message });
    }
  }
  found.sort((a, b) => compareStrings(a.file, b.file) || a.line - b.line || a.col - b.col
    || compareStrings(a.message, b.message));
  return found;
}

/** The recursion errors of `program`, [{code, message}] in OPA's order. */
export function recursionErrorsOf(program) {
  return recursionEntriesOf(program).map(({ code, message }) => ({ code, message }));
}

/** checkRecursion(program): the `recursion` stage: every cycle of the rule graph reported. */
export function checkRecursion(program) {
  const recursion = recursionEntriesOf(program);
  const pending = pendingUnused.get(program.modules);
  if (pending !== undefined) {
    if (recursion.length === 0) throw compileErrors(pending.errors);
    const rec = recursion[0];
    const before = pending.place !== null && (compareStrings(pending.place.file, rec.file) < 0
      || (pending.place.file === rec.file && pending.place.line < rec.line)
      || (pending.place.file === rec.file && pending.place.line === rec.line
        && (pending.place.col ?? 1) < (rec.col ?? 1)));
    if (before) throw compileErrors(pending.errors);
  }
  if (recursion.length > 0) throw compileErrors(recursion.map(({ code, message }) => ({ code, message })));
}

defineStage('recursion', checkRecursion);

beforeStage('conflicts', (program) => {
  if (program.tree === null || program.tree === undefined) return;
  const errors = shadowErrors(program, 'nested');
  if (errors.length > 0) throw compileErrors(errors.map((e) => ({ code: CODES.compile, message: e.message })));
});

beforeStage('safety', (program) => {
  if (program.tree === null || program.tree === undefined) return;
  const errors = shadowErrors(program, 'top');
  if (errors.length > 0) throw compileErrors(errors.map((e) => ({ code: CODES.type, message: e.message })));
});

// The core's modules stage reports an early, approximate recursion check before the stages OPA runs first
// (declarations, conflicts, undefined functions, safety). Defer it to this stage once this leaf is registered.
const BEFORE_RECURSION = /^(conflicting rules|rule .+ conflicts with|multiple default rules|undefined function|.+ arity mismatch|function .+ has arity )/;

function lateTypeError(error) {
  if (error?.code !== CODES.type) return false;
  const errors = error.errors ?? [error];
  return errors.every((e) => e.code === CODES.type && !BEFORE_RECURSION.test(e.message));
}

function isRecoverableUnused(error) {
  return error?.code === CODES.compile && (error.errors ?? [error]).every((e) => UNUSED.test(e.message));
}

function deferUnused(stage, error, program) {
  if (!isRecoverableUnused(error)) return false;
  if (!['locals', 'declarations', 'modules'].includes(stage)) return false;
  try {
    if (recursionEntriesOf(program).length === 0) return false;
  } catch {
    return false;
  }
  const errors = error.errors ?? [{ code: error.code, message: error.message }];
  pendingUnused.set(program.modules, { errors, place: unusedPlace(program.modules, errors) });
  return true;
}

onStageErrorEarly((stage, error, program) => {
  if (program.tree === null || program.tree === undefined) return false;
  if (['modules', 'functions', 'safety'].includes(stage) && explainedByRuleCall(program, error)) return true;
  return deferUnused(stage, error, program);
});

onStageError((stage, error, program) => {
  if (program.tree === null || program.tree === undefined) return false;
  if (stage !== 'modules') return false;
  if (error?.code === CODES.recursion) return true;
  if (errorOnlyFromQuery(program, error)) {
    const errors = recursionErrorsOf(program);
    if (errors.length > 0) throw compileErrors(errors);
    return false;
  }
  if (!lateTypeError(error) && !undefinedIsLate(program, error)) return false;
  const errors = recursionErrorsOf(program);
  if (errors.length > 0) throw compileErrors(errors);
  return false;
});
