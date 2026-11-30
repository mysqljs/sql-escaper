import type { SqlValue } from '../types.js';

const regex = {
  backtick: /`/g,
  dot: /\./g,
} as const;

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

  const identifier = String(value);

  if (identifier.indexOf('`') === -1) {
    if (
      forbidQualified ||
      identifier.indexOf('.') === -1 ||
      identifier.indexOf('->') !== -1
    )
      return `\`${identifier}\``;

    return `\`${identifier.replace(regex.dot, '`.`')}\``;
  }

  const quoted = identifier.replace(regex.backtick, '``');

  if (forbidQualified || identifier.indexOf('->') !== -1)
    return `\`${quoted}\``;

  return `\`${quoted.replace(regex.dot, '`.`')}\``;
};
