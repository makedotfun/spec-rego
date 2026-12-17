// L073-re2: compiled Go regular expression program backed by a translated JavaScript RegExp
// (u flag, d flag for indices). Match iteration follows Go regexp.allMatches: leftmost-first
// matches, an empty match immediately after a previous match is dropped, and searching steps
// by one rune on empty matches. Also holds Go's replaceAll and a helper for code-point width.

import { CODES, regoError } from '../../core/errors.js';
import { expandTemplate } from './expand.js';
import { translatePattern } from './translate.js';

function codepointWidth(text, at) {
  if (at >= text.length) return 0;
  return text.codePointAt(at) > 0xffff ? 2 : 1;
}

function matchOf(m) {
  const indices = m.indices.map((pair) => (pair === undefined ? undefined : [pair[0], pair[1]]));
  return { indices };
}

export function compileRegex(pattern) {
  let translated;
  try {
    translated = translatePattern(pattern);
  } catch (err) {
    throw regoError(CODES.evalBuiltin, err.message);
  }
  let full;
  try {
    full = new RegExp(translated.source, 'gud');
  } catch {
    throw regoError(CODES.evalBuiltin, `error parsing regexp: invalid or unsupported Perl syntax: \`${pattern}\``);
  }
  const names = translated.names;

  function midSurrogate(text, at) {
    if (at <= 0 || at >= text.length) return false;
    const before = text.charCodeAt(at - 1);
    const here = text.charCodeAt(at);
    return before >= 0xd800 && before <= 0xdbff && here >= 0xdc00 && here <= 0xdfff;
  }

  function findFrom(text, from) {
    let at = from;
    while (at <= text.length) {
      full.lastIndex = at;
      const m = full.exec(text);
      if (m === null) return null;
      if (!midSurrogate(text, m.index)) return matchOf(m);
      at = m.index + 1;
    }
    return null;
  }

  function matchString(text) {
    return findFrom(text, 0) !== null;
  }

  function allMatches(text, max) {
    if (max === 0) return [];
    const out = [];
    let pos = 0;
    let prevEnd = -1;
    const end = text.length;
    while (pos <= end) {
      const m = findFrom(text, pos);
      if (m === null) break;
      const start = m.indices[0][0];
      const finish = m.indices[0][1];
      let accept = true;
      if (finish === pos) {
        if (start === prevEnd) accept = false;
        const width = codepointWidth(text, pos);
        if (width > 0) pos += width;
        else pos = end + 1;
      } else {
        pos = finish;
      }
      prevEnd = finish;
      if (accept) {
        out.push(m);
        if (max !== undefined && max !== null && out.length >= max) break;
      }
    }
    return out;
  }

  function replaceAll(text, template) {
    let out = '';
    let lastEnd = 0;
    let searchPos = 0;
    const end = text.length;
    while (searchPos <= end) {
      const m = findFrom(text, searchPos);
      if (m === null) break;
      const start = m.indices[0][0];
      const finish = m.indices[0][1];
      out += text.slice(lastEnd, start);
      if (finish > lastEnd || start === 0) {
        out += expandTemplate(names, text, m.indices, template);
      }
      lastEnd = finish;
      const width = codepointWidth(text, searchPos);
      if (searchPos + width > finish) searchPos += width;
      else if (searchPos + 1 > finish) searchPos += 1;
      else searchPos = finish;
    }
    return out + text.slice(lastEnd);
  }

  return {
    pattern,
    names,
    groupCount: names.length - 1,
    exec: (text, from = 0) => findFrom(text, from),
    matchString,
    findAll: (text, max) => allMatches(text, max),
    replaceAll,
  };
}

export function groupStrings(text, match) {
  return match.indices.map((pair) => (pair === undefined ? '' : text.slice(pair[0], pair[1])));
}
