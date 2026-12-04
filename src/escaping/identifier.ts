import type { EscapeIdOptions, SqlValue } from '../types.js';
import { optionFlag } from '../mode-flags.js';
import { escapeIdOptions, readOptions } from '../options.js';
import { isDefaultText } from '../value-kinds.js';
import { toText } from './string.js';

const regex = {
  backtick: /`/g,
  dot: /\./g,
} as const;

const noOwnName =
  'an identifier has no name of its own, such as undefined, null, a boolean, a Symbol, or an object or function whose text is missing, is its source code, or is only its type, like [object Object]: pass the name as a string';

const rejectNoOwnName = (): never => {
  throw new TypeError(noOwnName);
};

const objectToIdentifier = (value: object): string => {
  const identifier = toText(value, noOwnName);

  return isDefaultText(value, identifier) ? rejectNoOwnName() : identifier;
};

export const toIdentifier = (value: unknown): string => {
  if (
    value === undefined ||
    value === null ||
    typeof value === 'boolean' ||
    typeof value === 'symbol'
  )
    return rejectNoOwnName();
  if (typeof value === 'object' || typeof value === 'function')
    return objectToIdentifier(value);

  return String(value);
};

/** Quotes a name, or each name of a list, as one identifier, or as one identifier per part between dots with `unsafe.qualifiedNames`. */
export const quoteIdentifier = (value: SqlValue, modeFlags: number): string => {
  if (Array.isArray(value)) {
    const length = value.length;
    let sql = '';

    for (let index = 0; index < length; index++) {
      if (index > 0) sql += ', ';

      sql += quoteIdentifier(value[index], modeFlags);
    }

    return sql;
  }

  const identifier = typeof value === 'string' ? value : toIdentifier(value);
  const quoted =
    identifier.indexOf('`') === -1
      ? identifier
      : identifier.replace(regex.backtick, '``');

  if (
    (modeFlags & optionFlag.qualifiedNames) === 0 ||
    quoted.indexOf('.') === -1 ||
    quoted.indexOf('->') !== -1
  )
    return `\`${quoted}\``;

  return `\`${quoted.replace(regex.dot, '`.`')}\``;
};

/** Quotes a database, table, or column name, or a list of them, keeping each dot inside the name it belongs to. */
export const escapeId = (
  value: SqlValue,
  options?: EscapeIdOptions
): string => {
  if (options === undefined) return quoteIdentifier(value, 0);

  return quoteIdentifier(value, readOptions(options, escapeIdOptions));
};
