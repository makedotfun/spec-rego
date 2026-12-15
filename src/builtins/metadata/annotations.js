// L096-metadata: METADATA blocks read off a program's modules and assembled into the values
// rego.metadata.rule and rego.metadata.chain answer (OPA v1.23.0's Annotations.toTerm and AnnotationSet.Chain).
//
// A block is a column-1 `# METADATA` comment and the column-1 comment lines directly under it; it attaches to
// the first statement below it (the package, an import, or a rule), as OPA's statementBelow finds it. Scope
// defaults to rule above a rule (document when entrypoint is true) and package above the package. The chain of
// a rule is its rule-scope blocks, closest first (or one bare {path} entry when it has none), then the
// document-scope block for its ground path, the package-scope block for its package, and the subpackages
// blocks of its package and each ancestor package, closest first. An annotation object holds scope always and
// each other field only when non-empty (entrypoint only when true); compile is never in it.

import { RegoNumber, num } from '../../core/number.js';
import { arrayOf, keyOf, objectOf } from '../../core/value.js';
import { parseYamlBlock } from './yaml.js';

const isMap = (v) => v !== null && typeof v === 'object' && !Array.isArray(v) && !(v instanceof RegoNumber);
const asList = (v) => (Array.isArray(v) ? v : []);
const asText = (v) => (typeof v === 'string' && v !== '' ? v : null);

/** Plain YAML data as a Rego value: objects, arrays, scalars, numbers already RegoNumber. */
function regoValue(v) {
  if (Array.isArray(v)) return arrayOf(v.map(regoValue));
  if (isMap(v)) return objectOf(Object.entries(v).map(([k, val]) => [k, regoValue(val)]));
  return v ?? null;
}

/** A ref written in an annotation (`input.x`, `schema["acl-schema"]`, `data.a[0]`) as its path array. */
function refPath(text) {
  const out = [];
  let rest = String(text).trim();
  const head = /^[A-Za-z_][A-Za-z0-9_]*/.exec(rest);
  if (head === null) return out;
  out.push(head[0]);
  rest = rest.slice(head[0].length);
  while (rest !== '') {
    const dot = /^\.([A-Za-z_][A-Za-z0-9_]*)/.exec(rest);
    const bracket = /^\[\s*("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|-?\d+(?:\.\d+)?)\s*\]/.exec(rest);
    if (dot !== null) {
      out.push(dot[1]);
      rest = rest.slice(dot[0].length);
    } else if (bracket !== null) {
      const seg = bracket[1];
      out.push(seg.startsWith('"') || seg.startsWith("'") ? JSON.parse(seg.replace(/^'|'$/g, '"')) : num(seg));
      rest = rest.slice(bracket[0].length);
    } else break;
  }
  return out;
}

function authorValue(entry) {
  const pairs = [];
  if (typeof entry === 'string') {
    const m = /^(.*?)\s*<([^<>]*)>\s*$/.exec(entry.trim());
    const name = m === null ? entry.trim() : m[1].trim();
    if (name !== '') pairs.push(['name', name]);
    if (m !== null && m[2].trim() !== '') pairs.push(['email', m[2].trim()]);
  } else if (isMap(entry)) {
    if (asText(entry.name) !== null) pairs.push(['name', entry.name]);
    if (asText(entry.email) !== null) pairs.push(['email', entry.email]);
  }
  return objectOf(pairs);
}

function resourceValue(entry) {
  const pairs = [];
  const ref = typeof entry === 'string' ? entry : isMap(entry) ? asText(entry.ref) : null;
  if (ref !== null && ref.trim() !== '') pairs.push(['ref', ref.trim().replaceAll(' ', '%20')]);
  if (isMap(entry) && asText(entry.description) !== null) pairs.push(['description', entry.description]);
  return objectOf(pairs);
}

function schemaValue(entry) {
  if (!isMap(entry)) return objectOf();
  const pairs = [];
  if (typeof entry.path === 'string' || typeof entry.schema === 'string' || 'definition' in entry) {
    if (typeof entry.path === 'string') pairs.push(['path', arrayOf(refPath(entry.path))]);
    if (typeof entry.schema === 'string') pairs.push(['schema', arrayOf(refPath(entry.schema))]);
    if ('definition' in entry) pairs.push(['definition', regoValue(entry.definition)]);
    return objectOf(pairs);
  }
  for (const [path, value] of Object.entries(entry)) {
    pairs.push(['path', arrayOf(refPath(path))]);
    if (typeof value === 'string') pairs.push(['schema', arrayOf(refPath(value))]);
    else pairs.push(['definition', regoValue(value)]);
  }
  return objectOf(pairs);
}

/** One parsed block's YAML as the annotation object OPA answers, under its resolved scope. */
function annotationObject(yaml, scope) {
  const pairs = [['scope', scope]];
  if (!isMap(yaml)) return objectOf(pairs);
  if (asText(yaml.title) !== null) pairs.push(['title', yaml.title]);
  if (yaml.entrypoint === true) pairs.push(['entrypoint', true]);
  if (asText(yaml.description) !== null) pairs.push(['description', yaml.description]);
  const orgs = asList(yaml.organizations).filter((o) => typeof o === 'string');
  if (orgs.length > 0) pairs.push(['organizations', arrayOf(orgs)]);
  if (asList(yaml.related_resources).length > 0) {
    pairs.push(['related_resources', arrayOf(yaml.related_resources.map(resourceValue))]);
  }
  if (asList(yaml.authors).length > 0) pairs.push(['authors', arrayOf(yaml.authors.map(authorValue))]);
  if (asList(yaml.schemas).length > 0) pairs.push(['schemas', arrayOf(yaml.schemas.map(schemaValue))]);
  if (isMap(yaml.custom) && Object.keys(yaml.custom).length > 0) pairs.push(['custom', regoValue(yaml.custom)]);
  if (isMap(yaml.labels) && Object.keys(yaml.labels).length > 0) pairs.push(['labels', regoValue(yaml.labels)]);
  return objectOf(pairs);
}

/** The METADATA blocks of one module: [{rows, startLine, endLine, firstText}] in source order. */
function blocksOf(module) {
  const blocks = [];
  let current = null;
  for (const comment of module.comments ?? []) {
    const content = comment.text.replace(/^# ?/, '');
    const atColumnOne = comment.col === 1;
    if (atColumnOne && /^METADATA\s*$/.test(content.trim())) {
      current = { rows: [], startLine: comment.line, endLine: comment.line, firstText: comment.text };
      blocks.push(current);
    } else if (current !== null && atColumnOne && comment.line === current.endLine + 1) {
      current.rows.push(content);
      current.endLine = comment.line;
    } else {
      current = null;
    }
  }
  return blocks;
}

/**
 * Each block's place in the module text (which starts at the package statement), or -1 when the block sits
 * above the package: a block below the package appears in the text, one above it does not. Identical blocks
 * share their occurrences in order, the excess earliest ones being the ones above the package.
 */
function blockPlaces(module, blocks) {
  const text = module.text ?? '';
  const groups = new Map();
  for (const block of blocks) {
    const group = groups.get(block.firstText) ?? [];
    group.push(block);
    groups.set(block.firstText, group);
  }
  const places = new Map();
  for (const [firstText, group] of groups) {
    const occurrences = [];
    for (let at = text.indexOf(firstText); at >= 0; at = text.indexOf(firstText, at + 1)) occurrences.push(at);
    const abovePackage = Math.max(0, group.length - occurrences.length);
    group.forEach((block, i) => places.set(block, i < abovePackage ? -1 : occurrences[i - abovePackage] ?? -1));
  }
  return places;
}

/** A rule's ground path: its package, its head name, and the scalar head segments after it. */
function groundPath(pkgPath, rule) {
  const out = [...pkgPath, rule.ref.head.name];
  for (const seg of rule.ref.path) {
    if (seg.kind !== 'Scalar') break;
    out.push(seg.value);
  }
  return out;
}

const pathKey = (path) => path.map((seg) => keyOf(seg)).join('/');

/**
 * The annotation set of a program: rule-scope blocks by rule object (closest first), and the document,
 * package and subpackages blocks by path. A block whose scope does not fit its statement, or that attaches
 * to an import or to nothing, contributes nothing (L095-annotations refuses those programs outright).
 */
function annotationSet(program) {
  const set = { byRule: new Map(), document: new Map(), package: new Map(), subpackages: new Map() };
  for (const module of program.modules) {
    const pkgPath = module.package.path.map((seg) => seg.value);
    const blocks = blocksOf(module);
    const places = blockPlaces(module, blocks);
    const importEnds = (module.imports ?? []).map((imp) => {
      const at = (module.text ?? '').indexOf(imp.text);
      return at < 0 ? -1 : at + imp.text.length;
    });
    for (const block of blocks) {
      const yaml = parseYamlBlock(block.rows);
      const declared = isMap(yaml) && typeof yaml.scope === 'string' ? yaml.scope : null;
      const place = places.get(block);
      if (place < 0) {
        const scope = declared ?? 'package';
        if (scope === 'package' || scope === 'subpackages') {
          const table = scope === 'package' ? set.package : set.subpackages;
          if (!table.has(pathKey(pkgPath))) table.set(pathKey(pkgPath), annotationObject(yaml, scope));
        }
        continue;
      }
      if (importEnds.some((end) => place < end)) continue;
      const rule = module.rules.find((r) => r.line > block.endLine);
      if (rule === undefined) continue;
      const entrypoint = isMap(yaml) && yaml.entrypoint === true;
      const scope = declared ?? (entrypoint ? 'document' : 'rule');
      if (scope === 'rule') {
        const list = set.byRule.get(rule) ?? [];
        list.push({ line: block.startLine, object: annotationObject(yaml, scope) });
        set.byRule.set(rule, list);
      } else if (scope === 'document') {
        const key = pathKey(groundPath(pkgPath, rule));
        if (!set.document.has(key)) set.document.set(key, annotationObject(yaml, scope));
      }
    }
  }
  for (const list of set.byRule.values()) list.sort((a, b) => b.line - a.line);
  return set;
}

/** Every metadata call node under `node`, mapped to `info` (the rule it sits in); first claim stands. */
function indexCalls(node, info, calls, seen) {
  if (node === null || typeof node !== 'object' || seen.has(node)) return;
  seen.add(node);
  if (!Array.isArray(node) && node.kind === 'Call'
    && (node.target?.name === 'rego.metadata.rule' || node.target?.name === 'rego.metadata.chain')) {
    if (!calls.has(node)) calls.set(node, info);
  }
  for (const value of Object.values(node)) indexCalls(value, info, calls, seen);
}

const programs = new WeakMap();

/** A program's annotation set and its metadata calls' enclosing rules, built once and kept with it. */
export function metadataIndex(program) {
  let index = programs.get(program);
  if (index !== undefined) return index;
  const calls = new Map();
  for (const module of program.modules) {
    const pkgPath = module.package.path.map((seg) => seg.value);
    for (const rule of module.rules) {
      const info = { rule, pkgPath, path: groundPath(pkgPath, rule) };
      indexCalls(rule, info, calls, new Set());
    }
  }
  index = { set: annotationSet(program), calls };
  programs.set(program, index);
  return index;
}

/** rego.metadata.rule() for the rule `info` names (null in a query): its closest rule-scope block, or {}. */
export function ruleMetadata(index, info) {
  if (info === null || info === undefined) return objectOf();
  return index.set.byRule.get(info.rule)?.[0]?.object ?? objectOf();
}

/** rego.metadata.chain() for the rule `info` names (null in a query): the chain entries, innermost first. */
export function chainMetadata(index, info) {
  if (info === null || info === undefined) return arrayOf([]);
  const { set } = index;
  const entry = (path, annotations) => objectOf(
    annotations === undefined ? [['path', arrayOf(path)]] : [['path', arrayOf(path)], ['annotations', annotations]],
  );
  const ruleBlocks = set.byRule.get(info.rule) ?? [];
  const entries = ruleBlocks.length > 0
    ? ruleBlocks.map((block) => entry(info.path, block.object))
    : [entry(info.path)];
  const document = set.document.get(pathKey(info.path));
  if (document !== undefined) entries.push(entry(info.path, document));
  const pkg = set.package.get(pathKey(info.pkgPath));
  if (pkg !== undefined) entries.push(entry(info.pkgPath, pkg));
  for (let len = info.pkgPath.length; len >= 1; len--) {
    const prefix = info.pkgPath.slice(0, len);
    const sub = set.subpackages.get(pathKey(prefix));
    if (sub !== undefined) entries.push(entry(prefix, sub));
  }
  return arrayOf(entries);
}
