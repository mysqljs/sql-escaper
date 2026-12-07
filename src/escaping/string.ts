import { invalidValue } from '../errors.js';
import { sqlModeFlag } from '../mode-flags.js';
import { hasNoStringForm } from '../value-kinds.js';

const regex = {
  backslash: /\\/g,
  charactersToEscape: /[\0\b\t\n\r\x1a"'\\]/g,
} as const;

const rejectConversion = (
  value: unknown,
  error: unknown,
  noStringFormMessage: string
): never => {
  if (typeof value === 'object' && value !== null && hasNoStringForm(value))
    throw invalidValue(new TypeError(noStringFormMessage));

  throw error;
};

export const toText = (value: unknown, noStringFormMessage: string): string => {
  try {
    return String(value);
  } catch (error) {
    return rejectConversion(value, error, noStringFormMessage);
  }
};

export const escapeString = (value: string): string => {
  const charactersToEscape = regex.charactersToEscape;

  charactersToEscape.lastIndex = 0;

  const first = charactersToEscape.exec(value);

  if (first === null) return `'${value}'`;

  const length = value.length;

  let result = "'" + value.slice(0, first.index);
  let chunkStart = first.index;

  for (let index = first.index; index < length; index++) {
    let escaped: string;

    switch (value.charCodeAt(index)) {
      case 0:
        escaped = '\\0';
        break;
      case 8:
        escaped = '\\b';
        break;
      case 9:
        escaped = '\\t';
        break;
      case 10:
        escaped = '\\n';
        break;
      case 13:
        escaped = '\\r';
        break;
      case 26:
        escaped = '\\Z';
        break;
      case 34:
        escaped = '\\"';
        break;
      case 39:
        escaped = "\\'";
        break;
      case 92:
        escaped = '\\\\';
        break;
      default:
        continue;
    }

    result += value.slice(chunkStart, index) + escaped;
    chunkStart = index + 1;
  }

  return result + value.slice(chunkStart) + "'";
};

const quoteByDoubling = (value: string): string => {
  let quotePosition = value.indexOf("'");

  if (quotePosition === -1) return `'${value}'`;

  let result = "'";
  let chunkStart = 0;

  while (quotePosition !== -1) {
    result += value.slice(chunkStart, quotePosition + 1) + "'";
    chunkStart = quotePosition + 1;
    quotePosition = value.indexOf("'", chunkStart);
  }

  return result + value.slice(chunkStart) + "'";
};

const quoteString = (value: string): string => {
  const literal = quoteByDoubling(value);

  if (!value.includes('\\')) return literal;

  return `REPLACE(${literal.replace(regex.backslash, '\\%')}, '\\%', LEFT('\\%', 1))`;
};

export const escapeText = (value: string, modeFlags: number): string =>
  (modeFlags & sqlModeFlag.noBackslashEscapes) === 0
    ? escapeString(value)
    : quoteString(value);
