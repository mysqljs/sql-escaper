import type { SqlValue } from '../types.js';
import { toText } from './string.js';

const regex = {
  backtick: /`/g,
  dot: /\./g,
} as const;

export const toIdentifier = (value: unknown): string =>
  toText(
    value,
    'an identifier is an object with no toString method and no name to quote: pass the name as a string'
  );

export const escapeId = (
  value: SqlValue,
  forbidQualified?: boolean
): string => {
  if (Array.isArray(value)) {
    const length = value.length;
    let sql = '';

    for (let index = 0; index < length; index++) {
      if (index > 0) sql += ', ';

      sql += escapeId(value[index], forbidQualified);
    }

    return sql;
  }

  const identifier = typeof value === 'string' ? value : toIdentifier(value);
  const quoted =
    identifier.indexOf('`') === -1
      ? identifier
      : identifier.replace(regex.backtick, '``');

  if (
    forbidQualified ||
    quoted.indexOf('.') === -1 ||
    quoted.indexOf('->') !== -1
  )
    return `\`${quoted}\``;

  return `\`${quoted.replace(regex.dot, '`.`')}\``;
};
