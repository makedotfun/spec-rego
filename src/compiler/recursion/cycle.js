// OPA's checkSelfPath: a DFS from each rule (and each else link) back to itself, preferring a static path over a
// dynamic one and formatting the recursion error with the cycle and its dynamic cause.

import { compare, compareStrings } from '../../core/value.js';
import { CODES } from '../../core/errors.js';
import { dynamicCause, dynamicCauseOf, pathIsStatic } from './cause.js';
import { refString } from './terms.js';

function dfsPath(graph, start, staticOnly) {
  const visited = new Set();
  const edgesOf = (u) => {
    const edges = graph.edges.get(u);
    if (edges === undefined) return [];
    const list = [...edges];
    if (!staticOnly) return list;
    return list.filter((v) => dynamicCauseOf(graph, u, v) === null);
  };
  const dfs = (u) => {
    if (visited.has(u)) return [];
    visited.add(u);
    for (const v of edgesOf(u)) {
      if (v === start) return [start, u];
      const p = dfs(v);
      if (p.length > 0) return [...p, u];
    }
    return [];
  };
  const found = dfs(start);
  found.reverse();
  return found;
}

function selfPath(graph, model) {
  const path = dfsPath(graph, model, false);
  if (path.length === 0) return null;
  if (pathIsStatic(graph, path)) {
    return { path, kind: 'is recursive', cause: '' };
  }
  const staticPath = dfsPath(graph, model, true);
  if (staticPath.length > 0) return { path: staticPath, kind: 'is recursive', cause: '' };
  return { path, kind: 'may be recursive', cause: dynamicCause(graph, path) };
}

function messageOf(model, found) {
  const names = found.path.map((x) => refString(x.ref)).join(' -> ');
  return `rule ${refString(model.ref)} ${found.kind}: ${names}${found.cause}`;
}

function traversalOrder(graph, tree) {
  const topByRaw = new Map();
  for (const model of graph.models) {
    if (!model.isElse && model.raw !== undefined) topByRaw.set(model.raw, model);
  }
  const ordered = [];
  const seen = new Set();
  const addRule = (raw) => {
    let model = topByRaw.get(raw);
    if (model === undefined && raw !== undefined) model = graph.models.find((m) => m.raw === raw);
    for (let link = model; link !== null && link !== undefined; link = link.else) {
      if (seen.has(link)) continue;
      seen.add(link);
      ordered.push(link);
    }
  };
  const visit = (node) => {
    if (node.rules !== null && node.rules !== undefined) {
      for (const raw of [...(node.rules.rules ?? []), ...(node.rules.defaults ?? [])]) addRule(raw);
    }
    const children = [...node.children.values()].sort((a, b) => compare(a.key, b.key));
    for (const child of children) visit(child);
  };
  if (tree !== null && tree !== undefined) visit(tree);
  for (const model of graph.models) {
    if (seen.has(model)) continue;
    seen.add(model);
    ordered.push(model);
  }
  return ordered;
}

/** Every recursion error of `graph` with its place, sorted as OPA sorts compiler errors. */
export function recursionEntries(graph, tree = null) {
  const found = [];
  const byModel = new Map();
  for (const model of graph.models) {
    const hit = selfPath(graph, model);
    if (hit === null) continue;
    const entry = {
      model,
      file: model.file,
      line: model.line ?? 1,
      col: model.col ?? 1,
      message: messageOf(model, hit),
    };
    found.push(entry);
    byModel.set(model, entry);
  }
  const byPlace = (a, b) => compareStrings(a.file, b.file) || a.line - b.line || a.col - b.col
    || compareStrings(a.message, b.message);
  let selected = found;
  if (found.length > 10) {
    const order = traversalOrder(graph, tree);
    const index = new Map(order.map((model, i) => [model, i]));
    selected = [...found].sort((a, b) => {
      const ia = index.get(a.model) ?? 0;
      const ib = index.get(b.model) ?? 0;
      return ia - ib;
    }).slice(0, 10);
  }
  selected.sort(byPlace);
  return selected.map(({ file, line, col, message }) => ({ file, line, col, code: CODES.recursion, message }));
}

/** Every recursion error of `graph`, [{code, message}] in OPA's order. */
export function recursionErrors(graph) {
  return recursionEntries(graph).map(({ code, message }) => ({ code, message }));
}
