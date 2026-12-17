// Reading json.remove's paths and dropping what they name (OPA v1/topdown/json.go: getJSONPaths, parsePath,
// pathsToObject's leaves, jsonRemove). Open Policy Agent is copyright The OPA Authors, Apache License 2.0
// (NOTICE.md).

import { operandError, operandTypeError } from '../../core/operands.js';
import { arrayOf, equal, isArray, isObject, isSet, isString, keyOf, objectOf, setOf, typeName } from '../../core/value.js';

const BAD_PATH = 'must be one of {set, array} containing string paths or array of path segments but got ';

/** One path's segments: a pointer string (leading slashes trimmed, `~1` and `~0` unescaped) or an array as given. */
function segmentsOf(name, term) {
  if (isString(term)) {
    if (term === '') return [];
    if (term.indexOf('~') < 0 && term.startsWith('/') && term.indexOf('/', 1) < 0) return [term.slice(1)];
    const body = term.replace(/^\/+/, '');
    return body.split('/').map((seg) => seg.replaceAll('~1', '/').replaceAll('~0', '~'));
  }
  if (isArray(term)) return term;
  throw operandError(name, 2, `${BAD_PATH}${typeName(term)}`);
}

/** Every path of operand 2, read in the operand's own order so the first bad style element is the one reported. */
function parseAll(name, operand) {
  const terms = isArray(operand) ? operand : isSet(operand) ? operand.values() : null;
  if (terms === null) throw operandTypeError(name, 2, operand, 'set', 'array');
  const parsed = [];
  for (const term of terms) parsed.push(segmentsOf(name, term));
  return parsed;
}

/** Whether segment list `short` is a proper prefix of segment list `long` (segment equality by Rego value). */
function isPrefix(short, long) {
  if (short.length >= long.length) return false;
  for (let i = 0; i < short.length; i += 1) if (!equal(short[i], long[i])) return false;
  return true;
}

/**
 * The paths that remove something: empty paths name nothing, and a path under another path is hidden by it (in
 * pathsToObject a null leaf stops insertion, and inserting a shorter path overwrites a longer path's node).
 */
export function removalLeaves(name, operand) {
  const paths = parseAll(name, operand).filter((segments) => segments.length > 0);
  return paths.filter((segments) => !paths.some((other) => isPrefix(other, segments)));
}

/** The removal groups of operand 2's paths, ready for removeNamed. */
export function removalGroups(name, operand) {
  return groupsFor(removalLeaves(name, operand));
}

/** The kept leaf paths grouped by first segment (compare-equal segments share one group). */
function groupsFor(paths) {
  const groups = new Map();
  for (const path of paths) {
    const id = keyOf(path[0]);
    let group = groups.get(id);
    if (group === undefined) {
      group = { exact: false, deeper: [] };
      groups.set(id, group);
    }
    if (path.length === 1) group.exact = true;
    else group.deeper.push(path.slice(1));
  }
  return groups;
}

/** The value under a named member: dropped when the path ends there, else narrowed by the deeper paths. */
function narrow(value, group) {
  if (group.exact) return undefined;
  return removeNamed(value, groupsFor(group.deeper));
}

function narrowObject(obj, groups) {
  const pairs = [];
  for (const [key, value] of obj.entries()) {
    const group = groups.get(keyOf(key));
    if (group === undefined) pairs.push([key, value]);
    else {
      const kept = narrow(value, group);
      if (kept !== undefined) pairs.push([key, kept]);
    }
  }
  return objectOf(pairs);
}

function narrowSet(items, groups) {
  const kept = [];
  for (const element of items.values()) {
    const group = groups.get(keyOf(element));
    if (group === undefined) kept.push(element);
    else {
      const value = narrow(element, group);
      if (value !== undefined) kept.push(value);
    }
  }
  return setOf(kept);
}

function narrowArray(items, groups) {
  if (groups.size === 0) return arrayOf(items);
  const kept = [];
  for (let index = 0; index < items.length; index += 1) {
    const group = groups.get(keyOf(String(index)));
    if (group === undefined) kept.push(items[index]);
    else {
      const value = narrow(items[index], group);
      if (value !== undefined) kept.push(value);
    }
  }
  return arrayOf(kept);
}

/** jsonRemove: `value` narrowed by the leaf paths grouped under it (an object, set, array, or untouched scalar). */
export function removeNamed(value, groups) {
  if (groups.size === 0) return value;
  if (isObject(value)) return narrowObject(value, groups);
  if (isSet(value)) return narrowSet(value, groups);
  if (isArray(value)) return narrowArray(value, groups);
  return value;
}
