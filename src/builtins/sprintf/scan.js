// Directive scanner adapted from Go 1.27.4 fmt/print.go (doPrintf, parseArgNumber, intFromArg).
// Copyright 2009 The Go Authors. BSD-3-Clause, see license below.
// Keep the format cursor and the argument cursor independent: an index can change the latter
// even on a percent escape or a malformed directive, and a bad star still consumes its argument.
import { render } from './render.js';

function number(s, end = s.text.length) {
  const start = s.i;
  let n = 0;
  while (s.i < end && /[0-9]/.test(s.text[s.i])) {
    if (n > 1e6) {
      s.i = end;
      return undefined;
    }
    n = n * 10 + Number(s.text[s.i++]);
  }
  return s.i === start ? undefined : n;
}

function index(s) {
  if (s.text[s.i] !== '[') return false;
  s.reordered = true;
  const close = s.i + 2 < s.text.length ? s.text.indexOf(']', s.i + 1) : -1;
  s.i++;
  const n = number(s, close);
  const found = n !== undefined && s.i === close;
  if (close >= 0) s.i = close + 1;
  if (found && n >= 1 && n <= s.args.length) s.next = n - 1;
  else s.bad = true;
  return found;
}

function star(s, precision) {
  s.i++;
  if (s.next < s.args.length) {
    const a = s.args[s.next++];
    if (a.type === 'int64') {
      const n = Number(a.value);
      if (Math.abs(n) <= 1e6 && (!precision || n >= 0)) return n;
    }
  }
  s.out += precision ? '%!(BADPREC)' : '%!(BADWIDTH)';
  return undefined;
}

function options(s) {
  const start = s.i;
  while (s.i < s.text.length && '#0+- '.includes(s.text[s.i])) s.i++;
  const flags = s.text.slice(start, s.i);
  let indexed = index(s);
  let width;
  if (s.text[s.i] === '*') {
    width = star(s, false);
    indexed = false;
  } else {
    width = number(s);
    if (indexed && width !== undefined) s.bad = true;
  }
  let prec;
  if (s.text[s.i] === '.' && s.i + 1 < s.text.length) {
    s.i++;
    if (indexed) s.bad = true;
    indexed = index(s);
    if (s.text[s.i] === '*') {
      prec = star(s, true);
      indexed = false;
    } else prec = number(s) ?? 0;
  }
  if (!indexed) index(s);
  return {
    width: Math.abs(width ?? 0), prec, left: width < 0 || flags.includes('-'), zero: flags.includes('0'),
    space: flags.includes(' '), plus: flags.includes('+'), sharp: flags.includes('#'),
  };
}

function directive(s) {
  s.bad = false;
  const opt = options(s);
  if (s.i >= s.text.length) return '%!(NOVERB)';
  const verb = String.fromCodePoint(s.text.codePointAt(s.i));
  s.i += verb.length;
  if (verb === '%') return '%';
  if (s.bad) return `%!${verb}(BADINDEX)`;
  if (s.next >= s.args.length) return `%!${verb}(MISSING)`;
  return render(s.args[s.next++], verb, opt);
}

export function format(text, args) {
  const s = { text, args, i: 0, next: 0, out: '', reordered: false };
  for (let at = text.indexOf('%'); at !== -1; at = text.indexOf('%', s.i)) {
    s.out += text.slice(s.i, at);
    s.i = at + 1;
    const part = directive(s);
    s.out += part;
  }
  s.out += text.slice(s.i);
  if (!s.reordered && s.next < args.length) {
    const extra = args.slice(s.next).map(a => a.type + '=' + render(a, 'v', { width: 0 }));
    s.out += '%!(EXTRA ' + extra.join(', ') + ')';
  }
  return s.out;
}
/*
Copyright 2009 The Go Authors.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are
met:

   * Redistributions of source code must retain the above copyright
notice, this list of conditions and the following disclaimer.
   * Redistributions in binary form must reproduce the above
copyright notice, this list of conditions and the following disclaimer
in the documentation and/or other materials provided with the
distribution.
   * Neither the name of Google LLC nor the names of its
contributors may be used to endorse or promote products derived from
this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS
"AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT
LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR
A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT
OWNER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL,
SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT
LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE,
DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY
THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
*/
