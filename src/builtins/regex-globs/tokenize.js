// L078-regex-globs: the yashtewari/glob-intersection v0.2.0 tokenizer and token model,
// ported from tokenize.go. Positions are rune indexes and errors carry that exact wording.

const END = Symbol('end');

export const FLAG_NONE = 'none';
export const FLAG_PLUS = 'plus';
export const FLAG_STAR = 'star';

const MODIFIER = '\\';
const FLAG_RUNES = { '+': FLAG_PLUS, '*': FLAG_STAR };
const INVALID = 'the input provided is invalid';

function badInput(input, index, message) {
  return new Error(`input:${input.join('')}, pos:${index}, ${message}: ${INVALID}`);
}

function nextRune(index, input) {
  if (index >= input.length) return { newIndex: index, r: 0, escaped: false, err: END };
  if (input[index] === MODIFIER) {
    if (index < input.length - 1) {
      return { newIndex: index + 2, r: input[index + 1], escaped: true, err: null };
    }
    return {
      newIndex: index,
      r: 0,
      escaped: false,
      err: badInput(input, index, 'input ends with a \\ (escape) character'),
    };
  }
  return { newIndex: index + 1, r: input[index], escaped: false, err: null };
}

function nextFlag(index, input) {
  const res = nextRune(index, input);
  if (res.err !== null) return res;
  if (!res.escaped && FLAG_RUNES[res.r] !== undefined) {
    return { newIndex: res.newIndex, f: FLAG_RUNES[res.r], err: null };
  }
  return { newIndex: index, f: FLAG_NONE, err: null };
}

function nextTokenSet(index, input) {
  let runes = [];
  let complete = false;
  let prevExists = false;
  let prev = 0;
  let step = nextRune(index, input);
  if (step.err !== null && step.err !== END) return { token: null, newIndex: step.newIndex, err: step.err };
  while (step.err !== END) {
    if (step.err !== null) return { token: null, newIndex: step.newIndex, err: step.err };
    const r = step.r;
    if (!step.escaped) {
      if (r === '-') {
        if (!prevExists) {
          return { token: null, newIndex: step.newIndex, err: badInput(input, step.newIndex, "range character '-' must be preceded by a Unicode character") };
        }
        if (step.newIndex >= input.length - 1) {
          return { token: null, newIndex: step.newIndex, err: badInput(input, step.newIndex, "range character '-' must be followed by a Unicode character") };
        }
        const hi = nextRune(step.newIndex, input);
        if (!hi.escaped && (hi.r === ']' || hi.r === '-')) {
          return { token: null, newIndex: hi.newIndex, err: badInput(input, hi.newIndex, "range character '-' cannot be followed by a special symbol") };
        }
        const hiCode = hi.r.codePointAt(0);
        if (hiCode < prev) {
          return {
            token: null,
            newIndex: hi.newIndex,
            err: badInput(input, hi.newIndex, `range is out of order: '${String.fromCodePoint(hiCode)}' comes before '${String.fromCodePoint(prev)}' in Unicode`),
          };
        }
        for (let x = prev; x <= hiCode; x += 1) runes.push(String.fromCodePoint(x));
        prevExists = false;
        step = { newIndex: hi.newIndex, r: hi.r, escaped: hi.escaped, err: null };
      } else if (r === ']') {
        complete = true;
      } else {
        runes.push(r);
        prev = r.codePointAt(0);
        prevExists = true;
      }
    } else {
      runes.push(r);
      prev = r.codePointAt(0);
      prevExists = true;
    }
    if (complete) break;
    step = nextRune(step.newIndex, input);
  }
  if (!complete) {
    return { token: null, newIndex: step.newIndex, err: badInput(input, step.newIndex, 'found [ without matching ]') };
  }
  return { token: { type: 2, flag: FLAG_NONE, set: new Set(runes) }, newIndex: step.newIndex, err: null };
}

function nextToken(index, input) {
  const first = nextRune(index, input);
  if (first.err !== null) return { token: null, newIndex: first.newIndex, err: first.err };
  let token;
  let newIndex = first.newIndex;
  const r = first.r;
  if (!first.escaped) {
    if (r === '.') token = { type: 1, flag: FLAG_NONE };
    else if (r === '[') {
      const set = nextTokenSet(newIndex, input);
      if (set.err !== null) return { token: null, newIndex: set.newIndex, err: set.err };
      token = set.token;
      newIndex = set.newIndex;
    } else if (r === ']') {
      return {
        token: null,
        newIndex,
        err: badInput(input, newIndex, "set-close ']' with no preceding '['"),
      };
    } else if (FLAG_RUNES[r] !== undefined) {
      return {
        token: null,
        newIndex,
        err: badInput(input, newIndex, `flag '${r}' must be preceded by a non-flag`),
      };
    } else token = { type: 0, flag: FLAG_NONE, rune: r };
  } else {
    token = { type: 0, flag: FLAG_NONE, rune: r };
  }
  const flag = nextFlag(newIndex, input);
  if (flag.err === END) return { token, newIndex: flag.newIndex, err: null };
  if (flag.err !== null) return { token: null, newIndex: flag.newIndex, err: flag.err };
  token.flag = flag.f;
  return { token, newIndex: flag.newIndex, err: null };
}

export function tokenize(text) {
  const input = [...text];
  const tokens = [];
  let index = 0;
  for (;;) {
    const step = nextToken(index, input);
    if (step.err === END) break;
    if (step.err !== null) throw step.err;
    tokens.push(step.token);
    index = step.newIndex;
  }
  return simplify(tokens);
}

export function sameToken(a, b) {
  if (a.type !== b.type) return false;
  if (a.type === 0) return a.rune === b.rune;
  if (a.type === 1) return true;
  if (a.set.size !== b.set.size) return false;
  for (const r of a.set) if (!b.set.has(r)) return false;
  return true;
}

function simplify(tokens) {
  if (tokens.length === 0) return tokens;
  const simple = [tokens[0]];
  let latest = tokens[0];
  for (let i = 1; i < tokens.length; i += 1) {
    let handled = false;
    const cur = tokens[i];
    if (cur.flag !== FLAG_NONE && latest.flag !== FLAG_NONE && sameToken(cur, latest)) {
      const flag = cur.flag === FLAG_PLUS || latest.flag === FLAG_PLUS ? FLAG_PLUS : FLAG_STAR;
      simple[simple.length - 1].flag = flag;
      latest = simple[simple.length - 1];
      handled = true;
    }
    if (!handled) {
      latest = cur;
      simple.push(cur);
    }
  }
  return simple;
}
