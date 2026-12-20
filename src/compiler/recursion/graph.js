// L033-recursion: the dependency graph of rule sets and its cycles, as plain data so the
// stage in ../recursion.js only has to read the program into it. A node is a rule set; an
// edge {to, may, explain} says a rule of the set reads the document of `to`, certainly
// (may false) or through a dynamic ref segment (may true, explain naming the values that
// would close the reference).

/**
 * How a ref with segments `segs` (each {kind, value?, name?, text?, known?}) may read the
 * rule set at `targetPath` (segment descriptors {value} or {any, name} for a variable
 * head segment), or null when it cannot: the segments both hold must agree, a scalar by
 * `segKey` equality. A dynamic segment within the target's length makes the edge a may,
 * with one binding per dynamic segment, `name is value` in `segText`, unless the segment
 * is a variable narrowed to known values (`known`): values that exclude the target rule
 * the edge out, one known value makes it certain, and several are named as OPA names
 * them (`name is "test" (name is one of ["test", "other"])`). A ref shorter than the
 * target reads its extent; a longer one reads through it.
 */
export function edgeTo(segs, targetPath, segKey, segText) {
  const shared = Math.min(segs.length, targetPath.length);
  const bindings = [];
  let may = false;
  for (let i = 0; i < shared; i += 1) {
    const seg = segs[i];
    const target = targetPath[i];
    if (seg.kind === 'Scalar') {
      if (!target.any && segKey(seg.value) !== segKey(target.value)) return null;
    } else if (target.any) {
      // The head's own variable read back (`p[k] := p[k]`) is the same document.
      if ((seg.text ?? seg.name) !== target.name) may = true;
    } else if (seg.known !== undefined) {
      if (!seg.known.some((v) => segKey(v) === segKey(target.value))) return null;
      if (seg.known.length > 1) {
        may = true;
        const name = seg.text ?? seg.name ?? '_';
        const oneOf = `[${seg.known.map((v) => segText(v)).join(', ')}]`;
        bindings.push(`${name} is ${segText(target.value)} (${name} is one of ${oneOf})`);
      }
    } else {
      may = true;
      bindings.push(`${seg.text ?? seg.name ?? '_'} is ${segText(target.value)}`);
    }
  }
  return { may, bindings };
}

/**
 * The first cycle from `start` back to itself in `edgesOf` (a Map of node to edges), as
 * {cycle, edges} with cycle[0] and its last entry both `start`, or null. Depth-first in
 * edge order; a node already shown to reach no cycle back to `start` is not rewalked.
 */
export function cycleFrom(start, edgesOf) {
  const path = [start];
  const via = [];
  const onPath = new Set([start]);
  const settled = new Set();
  const frames = [{ node: start, next: 0 }];
  while (frames.length > 0) {
    const frame = frames[frames.length - 1];
    const edges = edgesOf.get(frame.node) ?? [];
    if (frame.next >= edges.length) {
      frames.pop();
      settled.add(frame.node);
      if (frame.node !== start) {
        path.pop();
        via.pop();
        onPath.delete(frame.node);
      }
      continue;
    }
    const edge = edges[frame.next];
    frame.next += 1;
    if (edge.to === start) return { cycle: [...path, start], edges: [...via, edge] };
    if (onPath.has(edge.to) || settled.has(edge.to)) continue;
    path.push(edge.to);
    via.push(edge);
    onPath.add(edge.to);
    frames.push({ node: edge.to, next: 0 });
  }
  return null;
}

/**
 * Every node of `nodes` that lies on a cycle, mapped to its cycleFrom answer. Nodes are
 * asked in the order given; a node a found cycle passes through is asked too, since OPA
 * reports each recursive rule, not one per cycle.
 */
export function recursiveNodes(nodes, edgesOf) {
  const found = new Map();
  for (const node of nodes) {
    const hit = cycleFrom(node, edgesOf);
    if (hit !== null) found.set(node, hit);
  }
  return found;
}
