// Scan directives without regex backtracking. An explicit [index] changes the
// argument cursor, including when the next item is a dynamic width or precision.
import { render } from './render.js';

function select(state, spec) {
  const { pattern, pos } = state;
  if (pattern[pos] !== '[') return false;
  state.reordered = true;
  const end = pos + 2 < pattern.length ? pattern.indexOf(']', pos + 1) : -1;
  state.pos = end < 0 ? pos + 1 : end + 1;
  const digits = pattern.slice(pos + 1, end);
  const index = Number(digits);
  if (end < 0 || !/^\d+$/.test(digits) || index < 1 || index > state.args.length) {
    spec.invalid = true;
    return end >= 0 && /^\d+$/.test(digits);
  }
  state.cursor = index - 1;
  return true;
}

function decimal(state) {
  const { pattern } = state;
  let n = 0;
  while (state.pos < pattern.length) {
    const digit = pattern.charCodeAt(state.pos) - 48;
    if (digit < 0 || digit > 9) break;
    if (n > 1_000_000) {
      state.pos = pattern.length;
      return 0;
    }
    n = n * 10 + digit;
    state.pos++;
  }
  return n;
}

function star(state, spec, precision) {
  state.pos++;
  const arg = state.args[state.cursor++];
  const n = arg?.type === 'int64' ? Number(arg.value) : NaN;
  if (!(Math.abs(n) <= 1_000_000) || (precision && n < 0)) {
    state.output.push(precision ? '%!(BADPREC)' : '%!(BADWIDTH)');
    return undefined;
  }
  if (n < 0) spec.left = true;
  return Math.abs(n);
}

function fields(state, spec) {
  const { pattern } = state;
  let indexed = select(state, spec);
  if (pattern[state.pos] === '*') {
    spec.width = star(state, spec, false) ?? 0;
    indexed = false;
  } else {
    const start = state.pos;
    spec.width = decimal(state);
    if (indexed && start !== state.pos) spec.invalid = true;
  }
  if (pattern[state.pos] === '.' && state.pos + 1 < pattern.length) {
    if (indexed) spec.invalid = true;
    state.pos++;
    indexed = select(state, spec);
    if (pattern[state.pos] === '*') {
      spec.precision = star(state, spec, true);
      indexed = false;
    } else {
      spec.precision = decimal(state);
    }
  }
  if (!indexed) select(state, spec);
}

function directive(state) {
  const { pattern } = state;
  const start = state.pos;
  while (state.pos < pattern.length && '+-# 0'.includes(pattern[state.pos])) state.pos++;
  const flags = pattern.slice(start, state.pos);
  const spec = {
    plus: flags.includes('+'), left: flags.includes('-'), zero: flags.includes('0'),
    space: flags.includes(' '), sharp: flags.includes('#'),
  };
  fields(state, spec);
  if (state.pos === pattern.length) return '%!(NOVERB)';
  const verb = String.fromCodePoint(pattern.codePointAt(state.pos));
  state.pos += verb.length;
  if (verb === '%') return verb;
  if (spec.invalid) return '%!' + verb + '(BADINDEX)';
  if (state.cursor >= state.args.length) return '%!' + verb + '(MISSING)';
  return render(state.args[state.cursor++], verb, spec);
}

export function format(pattern, args) {
  const state = { pattern, args, pos: 0, cursor: 0, output: [], reordered: false };
  while (state.pos < pattern.length) {
    const at = pattern.indexOf('%', state.pos);
    if (at < 0) {
      state.output.push(pattern.slice(state.pos));
      break;
    }
    state.output.push(pattern.slice(state.pos, at));
    state.pos = at + 1;
    state.output.push(directive(state));
  }
  if (!state.reordered && state.cursor < args.length) {
    const extra = args.slice(state.cursor).map(arg => arg.type + '=' + render(arg, 'v', { width: 0 }));
    state.output.push('%!(EXTRA ' + extra.join(', ') + ')');
  }
  return state.output.join('');
}
