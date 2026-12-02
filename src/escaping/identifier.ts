import type { SqlValue } from '../types.js';
import { toText } from './string.js';

const regex = {
  backtick: /`/g,
  dot: /\./g,
} as const;

const rejectNoOwnName = (): never => {
  throw new TypeError(
    'an identifier is undefined, null, a Symbol, or a function or object without a toString method of its own, which has no name to quote: pass the name as a string'
  );
};

const objectToIdentifier = (value: object): string => {
  const identifier = toText(
    value,
    'an identifier is an object with no toString method and no name to quote: pass the name as a string'
  );
  const defaultText =
    typeof value === 'function'
      ? Function.prototype.toString.call(value)
      : Object.prototype.toString.call(value);

  return identifier === defaultText ? rejectNoOwnName() : identifier;
};

export const toIdentifier = (value: unknown): string => {
  if (typeof value === 'object' || typeof value === 'function')
    return value === null ? rejectNoOwnName() : objectToIdentifier(value);
  if (value === undefined || typeof value === 'symbol')
    return rejectNoOwnName();

  return String(value);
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
