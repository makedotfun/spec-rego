// L095-annotations: where an annotation applies and what OPA checks of it. Each block attaches to the first statement
// below its `# METADATA` row; its scope defaults by that statement (rule, document for an entrypoint, package) and must
// fit it (OPA's checkAnnotationScopes, parse errors). Then the annotation set (BuildAnnotationSet) refuses a package,
// document or subpackages scope declared twice for one path, a type error naming where the first one stands.

import { keysOf } from '../../core/paths.js';

const SCOPES = ['rule', 'document', 'package', 'subpackages'];

/** The scope an annotation without one takes from the statement it is attached to. */
function defaultScope(annotation, statement) {
  if (annotation.scope !== '' || statement === null) return annotation.scope;
  if (statement.kind === 'rule') return annotation.entrypoint ? 'document' : 'rule';
  return statement.kind === 'package' ? 'package' : 'import';
}

/** OPA's refusal of an annotation's scope or entrypoint where it stands, or null. */
function scopeError(scope, entrypoint, statement) {
  const kind = statement?.kind ?? null;
  if (scope === 'rule' || scope === 'document') {
    if (kind !== 'rule') return `annotation scope '${scope}' must be applied to rule (have ${kind ?? 'nil'})`;
  } else if (scope === 'package' || scope === 'subpackages') {
    if (kind !== 'package') return `annotation scope '${scope}' must be applied to package (have ${kind ?? 'nil'})`;
  } else {
    return `invalid annotation scope '${scope}'. Use one of ${SCOPES.map((s) => `'${s}'`).join(', ').replace(/, ('[a-z]+')$/, ', or $1')}`;
  }
  if (entrypoint && scope !== 'document' && scope !== 'package') {
    return `annotation entrypoint applied to non-document or package scope '${scope}'`;
  }
  return null;
}

/**
 * Attaches `annotation` to the first of `statements` ({row, kind, node}) below its row and settles its scope.
 * Answers OPA's refusal of it there, or null.
 */
export function attach(annotation, statements) {
  const statement = statements.find((s) => s.row > annotation.line) ?? null;
  annotation.statement = statement;
  annotation.scope = defaultScope(annotation, statement);
  return scopeError(annotation.scope, annotation.entrypoint, statement);
}

const segment = (key) => {
  if (typeof key === 'string') return `s${JSON.stringify(key)}`;
  if (key === null || typeof key === 'boolean') return `c${key}`;
  return typeof key === 'object' && key.text !== undefined ? `n${key.text}` : null;
};

/** The path a package or a rule documents, as keys: the package's path, then the rule head's ground prefix. */
function pathOf(module, statement) {
  const path = ['vdata', ...keysOf(module.package.path).map(segment)];
  if (statement.kind === 'package') return path;
  const rule = statement.node;
  path.push(`s${JSON.stringify(rule.ref.head.name)}`);
  for (const key of keysOf(rule.ref.path)) {
    const seg = key === undefined ? null : segment(key);
    if (seg === null) break;
    path.push(seg);
  }
  return path;
}

/** The annotation set's checks over `entries` ({annotation, module, index}), modules in file-name order. */
export function redeclarations(entries) {
  const packages = new Map();
  const paths = new Map();
  const errors = [];
  const where = (e) => `module-${e.index}.rego:${e.annotation.line}`;
  const insert = (path, entry) => {
    path.forEach((_, i) => {
      const key = path.slice(0, i + 1).join('/');
      if (!paths.has(key)) paths.set(key, null);
    });
    paths.set(path.join('/'), entry);
  };
  for (const entry of entries) {
    const { annotation, module } = entry;
    const { scope, statement } = annotation;
    if (scope === 'rule' || statement === null) continue;
    const path = pathOf(module, statement).join('/');
    const known = scope === 'package' ? packages.get(path) : paths.get(path);
    const clash = scope === 'document' ? known !== undefined : known !== undefined && known !== null;
    if (clash && known !== null) errors.push(`${scope} annotation redeclared: ${where(known)}`);
    else if (scope === 'package') packages.set(path, entry);
    else insert(pathOf(module, statement), entry);
  }
  return errors;
}
