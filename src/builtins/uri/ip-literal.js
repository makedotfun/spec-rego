// Go netip diagnostics include the unparsed byte suffix of the address.
import { ParseError, quoteBytes } from './bytes.js';

function ipError(input, message, at = '') {
  const suffix = at ? ' (at ' + quoteBytes(at) + ')' : '';
  throw new ParseError('invalid host: ParseAddr(' + quoteBytes(input) + '): ' + message + suffix);
}

function validateIPv4(input, bytes) {
  let fields = 1;
  let digits = 0;
  let value = 0;
  for (let i = 0; i < bytes.length; i += 1) {
    const ch = bytes[i];
    if (ch >= '0' && ch <= '9') {
      if (digits === 1 && value === 0) ipError(input, 'IPv4 field has octet with leading zero');
      value = value * 10 + Number(ch);
      digits += 1;
      if (value > 255) ipError(input, 'IPv4 field has value >255');
    } else if (ch === '.') {
      if (digits === 0 || i === bytes.length - 1) {
        ipError(input, 'IPv4 field must have at least one digit', bytes.slice(i));
      }
      if (fields === 4) ipError(input, 'IPv4 address too long');
      fields += 1;
      digits = 0;
      value = 0;
    } else {
      ipError(input, 'unexpected character', bytes.slice(i));
    }
  }
  if (fields < 4) ipError(input, 'IPv4 address too short');
}

function embeddedIPv4(input, rest, groups, compressed) {
  if (!compressed && groups !== 6) {
    ipError(input, 'embedded IPv4 address must replace the final 2 fields of the address', rest);
  }
  if (groups > 6) ipError(input, 'too many hex fields to fit an embedded IPv4 at the end of the address', rest);
  validateIPv4(input, rest);
}

function validateIPv6Groups(input, address) {
  let compressed = address.startsWith('::');
  let rest = compressed ? address.slice(2) : address;
  let groups = 0;
  while (rest && groups < 8) {
    const hex = /^[a-fA-F0-9]*/.exec(rest)[0];
    if (hex.length > 4) ipError(input, 'each group must have 4 or less digits', rest);
    if (!hex) ipError(input, 'each colon-separated field must have at least one digit', rest);
    if (rest[hex.length] === '.') {
      embeddedIPv4(input, rest, groups, compressed);
      groups += 2;
      rest = '';
      break;
    }
    groups += 1;
    rest = rest.slice(hex.length);
    if (!rest) break;
    if (!rest.startsWith(':')) ipError(input, 'unexpected character, want colon', rest);
    if (rest.length === 1) ipError(input, 'colon must be followed by more characters', rest);
    rest = rest.slice(1);
    if (rest.startsWith(':')) {
      if (compressed) ipError(input, 'multiple :: in address', rest);
      compressed = true;
      rest = rest.slice(1);
    }
  }
  if (rest) ipError(input, 'trailing garbage after address', rest);
  if (!compressed && groups < 8) ipError(input, 'address string too short');
  if (compressed && groups === 8) ipError(input, 'the :: must expand to at least one field of zeros');
}

export function validateIPLiteral(input) {
  const first = /[.:%]/.exec(input)?.[0];
  if (first === '.') {
    validateIPv4(input, input);
    throw new ParseError('invalid IP-literal');
  }
  if (first === '%') ipError(input, 'missing IPv6 address');
  if (first !== ':') ipError(input, 'unable to parse IP');
  const zone = input.indexOf('%');
  if (zone === input.length - 1) ipError(input, 'zone must be a non-empty string');
  validateIPv6Groups(input, zone < 0 ? input : input.slice(0, zone));
}
