// gobwas/glob's pattern language: the lexer and parser (syntax/lexer.go, parse.go) producing a sequence of nodes,
// and the matcher. Nodes: {kind: 'text', chars}, {kind: 'star', crossing} (`*` keeps to one segment, `**` crosses
// separators), {kind: 'single'}, {kind: 'set', not, test(char)}, {kind: 'alt', alts: [sequence...]}. A sequence is
// {id, nodes}. Matching is a backtracking walk over code points, memoised per (sequence, node, position).

const ERR = (at, reason) => ({ error: { at, reason } });

class GlobLexer {
  constructor(pattern) {
    this.chars = Array.from(pattern);
    this.i = 0;
    this.depth = 0;
    this.error = undefined;
  }

  fail(at, reason) {
    this.error = { at, reason };
    return null;
  }

  // bracket: a `[...]` class, entered after its `[` (gobwas/glob's fetchRange and parseRange). A `!` first negates;
  // a character followed by `-` starts a range whose hi is the very next character, then `]` must follow; otherwise
  // the members run up to the `]`, `\` escaping. The offsets reported are the lexer's position after the last
  // character it read, as Go's are.
  bracket() {
    const c = this.chars;
    let not = false;
    if (c[this.i] === '!') {
      not = true;
      this.i += 1;
    }
    if (this.i >= c.length) return this.fail(c.length, 'unexpected end of input');
    if (c[this.i + 1] === '-') {
      const lo = c[this.i].codePointAt(0);
      if (this.i + 2 >= c.length) return this.fail(c.length, 'unexpected end of input');
      const hi = c[this.i + 2].codePointAt(0);
      this.i += 3;
      if (this.i >= c.length) return this.fail(c.length, 'unexpected end of input');
      if (c[this.i] !== ']') return this.fail(this.i + 1, 'expected close range character');
      this.i += 1;
      if (hi < lo) return this.fail(this.i, 'range hi character is less than lo');
      return { kind: 'set', not, test: (ch) => ch.codePointAt(0) >= lo && ch.codePointAt(0) <= hi };
    }
    const members = new Set();
    while (c[this.i] !== ']') {
      if (this.i >= c.length) return this.fail(c.length, 'unexpected end of input');
      const ch = this.literal();
      if (ch === null) return null;
      members.add(ch);
    }
    this.i += 1;
    if (members.size === 0) return this.fail(this.i, 'could not parse range');
    return { kind: 'set', not, test: (ch) => members.has(ch) };
  }

  // literal: the next character, a `\` taking the one after it.
  literal() {
    const c = this.chars;
    if (c[this.i] === '\\') {
      if (this.i + 1 >= c.length) return this.fail(c.length, 'trailing backslash');
      this.i += 2;
      return c[this.i - 1];
    }
    this.i += 1;
    return c[this.i - 1];
  }

  // next: the next token, or null at the end or on an error.
  next() {
    const c = this.chars;
    if (this.i >= c.length) return null;
    const ch = c[this.i];
    if (ch === '*') {
      let j = this.i;
      while (c[j] === '*') j += 1;
      const crossing = j - this.i > 1;
      this.i = j;
      return { kind: 'star', crossing };
    }
    if (ch === '?') {
      this.i += 1;
      return { kind: 'single' };
    }
    if (ch === '[') {
      this.i += 1;
      return this.bracket();
    }
    if (ch === '{' || (this.depth > 0 && (ch === ',' || ch === '}'))) {
      this.i += 1;
      this.depth += ch === '{' ? 1 : ch === '}' ? -1 : 0;
      return { kind: ch === '{' ? 'open' : ch === ',' ? 'sep' : 'close' };
    }
    const lit = this.literal();
    return lit === null ? null : { kind: 'text', chars: [lit] };
  }
}

let nextId = 0;
const sequence = () => ({ id: nextId++, nodes: [] });

// append: a token onto a sequence, adjacent texts joined and adjacent stars reduced to the most general.
function append(seq, token) {
  const last = seq.nodes[seq.nodes.length - 1];
  if (token.kind === 'text' && last?.kind === 'text') last.chars.push(...token.chars);
  else if (token.kind === 'star' && last?.kind === 'star') last.crossing = last.crossing || token.crossing;
  else seq.nodes.push(token);
}

/** The parsed pattern: {nodes} (a sequence) or {error: {at, reason}}, `at` an index into the code points. */
export function parseGlob(pattern) {
  const lexer = new GlobLexer(pattern);
  const root = sequence();
  const stack = [root];
  for (;;) {
    const token = lexer.next();
    if (token === null) break;
    const top = stack[stack.length - 1];
    if (token.kind === 'open') {
      const alt = { kind: 'alt', alts: [sequence()] };
      top.nodes.push(alt);
      stack.push(alt.alts[0]);
    } else if (token.kind === 'sep') {
      const group = stack[stack.length - 2].nodes.at(-1);
      group.alts.push(sequence());
      stack[stack.length - 1] = group.alts.at(-1);
    } else if (token.kind === 'close') {
      stack.pop();
    } else {
      append(top, token);
    }
  }
  if (lexer.error !== undefined) return ERR(lexer.error.at, lexer.error.reason);
  if (stack.length > 1) return ERR(lexer.chars.length, 'unclosed `{`');
  return root;
}

/** Whether the parsed pattern `root` matches all of `text`, `separators` a Set of the separator characters. */
export function matchGlob(root, text, separators) {
  const chars = Array.from(text);
  const memo = new Map();
  const run = (seq, i, pos, next) => {
    const key = `${seq.id}|${i}|${pos}`;
    if (memo.has(key)) return memo.get(key);
    const result = step(seq, i, pos, next);
    memo.set(key, result);
    return result;
  };
  const step = (seq, i, pos, next) => {
    if (i === seq.nodes.length) return next(pos);
    const node = seq.nodes[i];
    if (node.kind === 'text') {
      const n = node.chars.length;
      for (let k = 0; k < n; k += 1) if (chars[pos + k] !== node.chars[k]) return false;
      return run(seq, i + 1, pos + n, next);
    }
    if (node.kind === 'single') return pos < chars.length && !separators.has(chars[pos]) && run(seq, i + 1, pos + 1, next);
    if (node.kind === 'set') return pos < chars.length && node.test(chars[pos]) !== node.not && run(seq, i + 1, pos + 1, next);
    if (node.kind === 'alt') return node.alts.some((alt) => run(alt, 0, pos, (p) => run(seq, i + 1, p, next)));
    for (let end = pos; ; end += 1) {
      if (run(seq, i + 1, end, next)) return true;
      if (end >= chars.length || (!node.crossing && separators.has(chars[end]))) return false;
    }
  };
  return run(root, 0, 0, (pos) => pos === chars.length);
}
