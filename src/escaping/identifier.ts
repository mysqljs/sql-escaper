import type { SqlValue } from '../types.js';
import { hasNoStringForm } from '../value-kinds.js';

const regex = {
  backtick: /`/g,
  dot: /\./g,
} as const;

const rejectUnconvertibleIdentifier = (
  value: unknown,
  error: unknown
): never => {
  if (typeof value === 'object' && value !== null && hasNoStringForm(value))
    throw new TypeError(
      'an identifier is an object with no toString method and no name to quote: pass the name as a string'
    );

  throw error;
};

export const toIdentifier = (value: unknown): string => {
  try {
    return String(value);
  } catch (error) {
    return rejectUnconvertibleIdentifier(value, error);
  }
};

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
