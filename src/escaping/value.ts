import type { Expand, SqlMode, SqlValue, Timezone } from '../types.js';
import { Buffer } from 'buffer';
import { sqlModeByFlags, toModeFlags } from '../mode-flags.js';
import {
  hasOwnProperty,
  hasSqlString,
  isDate,
  isMark,
  isRecord,
  isTemporal,
} from '../value-kinds.js';
import { writeDate } from './date.js';
import { escapeId, toIdentifier } from './identifier.js';
import { escapeString, escapeText, toText } from './string.js';
import { writeTemporal } from './temporal.js';

/** Counts the texts returned by `toSqlString`: any other value writes text that is empty or cannot form a comment with the characters around it. */
export let sqlStringsWritten = 0;

/** Counts the objects `writeNonEmptyAssignments` writes as `key = value` pairs. */
export let assignmentsWritten = 0;

const rejectListNotOneValue = (): never => {
  throw new TypeError(
    'a key of an object expanded into key = value pairs holds a list of zero or several values, which cannot be the value of one column: join them into one string, such as with JSON.stringify, or write one row per value'
  );
};

const writeAssignments = (
  object: Expand['value'],
  timezone: Timezone | undefined,
  modeFlags: number,
  omittedKey?: string
): string => {
  let sql = '';

  if (object instanceof Map) {
    for (const [key, value] of object) {
      if (typeof value === 'function') continue;

      if (sql.length > 0) sql += ', ';
      sql += escapeId(typeof key === 'string' ? key : toIdentifier(key));
      sql += ' = ';
      sql += escapeValue(value, true, timezone, false, modeFlags, true);
    }

    return sql;
  }

  for (const key in object) {
    if (key === omittedKey || !hasOwnProperty.call(object, key)) continue;

    const value = object[key];

    if (typeof value === 'function') continue;

    if (sql.length > 0) sql += ', ';
    sql += escapeId(key);
    sql += ' = ';
    sql += escapeValue(value, true, timezone, false, modeFlags, true);
  }

  return sql;
};

const rejectNoColumnToSet = (): never => {
  throw new TypeError(
    'an object expanded into key = value pairs has no column to set: give it at least one column or skip the query'
  );
};

export const rejectListBufferOrDateToSet = (): never => {
  throw new TypeError(
    'a list, a buffer, or a date where a SET or ON DUPLICATE KEY UPDATE clause expects key = value pairs would be written as values that set no column: assign it to a column, as in column = ?, or pass the columns to set as an object marked with expand()'
  );
};

const rejectNonFiniteNumber = (value: number): never => {
  throw new TypeError(
    `a value is the number ${value}, which has no SQL literal: pass a finite number, or null for no value`
  );
};

const objectToText = (value: object): string =>
  toText(
    value,
    'a value is an object with no toString method and no text to write: convert it to a string first, such as with JSON.stringify'
  );

const sqlStringResultNotSql =
  'a toSqlString method returned a value that cannot be written as SQL, such as undefined, NaN, a date, or an object whose text is [object Object]: return the SQL as a string';

const rejectSqlStringResult = (): never => {
  throw new TypeError(sqlStringResultNotSql);
};

const writeSqlStringResult = (result: unknown): string => {
  if (
    result === null ||
    typeof result === 'boolean' ||
    typeof result === 'bigint' ||
    (typeof result === 'number' && Number.isFinite(result))
  )
    return String(result);

  if (typeof result !== 'object' || isDate(result) || isTemporal(result))
    return rejectSqlStringResult();

  const text = toText(result, sqlStringResultNotSql);

  return text === Object.prototype.toString.call(result)
    ? rejectSqlStringResult()
    : text;
};

export const writeNumber = (value: number): string => {
  const zeroIfFinite = value - value;

  // biome-ignore lint/suspicious/noSelfCompare: the NaN test with the least bytecode keeps writeNumber small enough for V8 to inline into the loops that call it
  if (zeroIfFinite !== zeroIfFinite) rejectNonFiniteNumber(value);

  return value + '';
};

export const writeNonEmptyAssignments = (
  object: Expand['value'],
  timezone: Timezone | undefined,
  modeFlags: number,
  omittedKey?: string
): string => {
  const sql = writeAssignments(object, timezone, modeFlags, omittedKey);

  if (sql.length === 0) rejectNoColumnToSet();

  assignmentsWritten = (assignmentsWritten + 1) | 0;

  return sql;
};

/** Writes the value bound to a placeholder that starts an assignment, where a Temporal with no column to set is refused as the date it is. */
export const writeBoundAssignments = (
  object: Expand['value'],
  timezone: Timezone | undefined,
  modeFlags: number,
  omittedKey?: string
): string => {
  const sql = writeAssignments(object, timezone, modeFlags, omittedKey);

  if (sql.length === 0) {
    if (isTemporal(object)) rejectListBufferOrDateToSet();

    rejectNoColumnToSet();
  }

  return sql;
};

/** Turns every own key of the object into a column. For an object the code did not build, limit the columns with `escape(expand(object, columns))` instead. */
export const objectToValues = (
  object: Record<string, SqlValue> | Map<string, SqlValue>,
  timezone?: Timezone,
  sqlMode?: SqlMode
): string => writeAssignments(object, timezone, toModeFlags(sqlMode));

export const bufferToString = (buffer: Buffer): string =>
  `X${escapeString(buffer.toString('hex'))}`;

const writeList = (
  array: SqlValue[],
  timezone: Timezone | undefined,
  modeFlags: number
): string => {
  const length = array.length;
  let sql = '';

  for (let index = 0; index < length; index++) {
    if (index > 0) sql += ', ';

    const value = array[index];

    if (Array.isArray(value))
      sql += `(${writeList(value, timezone, modeFlags)})`;
    else if (value instanceof Set)
      sql += `(${writeList(Array.from(value), timezone, modeFlags)})`;
    else sql += escapeValue(value, true, timezone, false, modeFlags);
  }

  return sql;
};

const writeOnlyValue = (
  list: SqlValue[],
  timezone: Timezone | undefined,
  modeFlags: number
): string => {
  if (list.length !== 1) rejectListNotOneValue();

  const value = list[0];

  if (Array.isArray(value))
    return `(${writeOnlyValue(value, timezone, modeFlags)})`;
  if (value instanceof Set)
    return `(${writeOnlyValue(Array.from(value), timezone, modeFlags)})`;

  return escapeValue(value, true, timezone, false, modeFlags);
};

export const arrayToList = (
  array: SqlValue[],
  timezone?: Timezone,
  sqlMode?: SqlMode
): string => writeList(array, timezone, toModeFlags(sqlMode));

export const writeObjectAsText = (value: object, modeFlags: number): string =>
  escapeText(objectToText(value), modeFlags);

// biome-ignore lint/complexity/useMaxParams: an options object would allocate on every escaped value
export const writeObjectUnlessText = (
  value: Extract<SqlValue, object>,
  stringifyObjects: boolean | undefined,
  timezone: Timezone | undefined,
  topLevel: boolean,
  modeFlags: number
): string | undefined => {
  if (isTemporal(value)) return writeTemporal(value, timezone, modeFlags);
  if (Array.isArray(value)) return writeList(value, timezone, modeFlags);
  if (value instanceof Set)
    return writeList(Array.from(value), timezone, modeFlags);
  if (Buffer.isBuffer(value)) return bufferToString(value);
  if (value instanceof Uint8Array) return bufferToString(Buffer.from(value));
  if (hasSqlString(value)) {
    sqlStringsWritten = (sqlStringsWritten + 1) | 0;

    const sql: unknown = value.toSqlString(sqlModeByFlags[modeFlags]);

    return typeof sql === 'string' ? sql : writeSqlStringResult(sql);
  }
  if (topLevel && isMark(value))
    return writeNonEmptyAssignments(value.value, timezone, modeFlags);
  if (
    (stringifyObjects === undefined || stringifyObjects === null) &&
    (isRecord(value) || value instanceof Map)
  )
    return writeNonEmptyAssignments(value, timezone, modeFlags);

  return undefined;
};

// A copy of the dispatch in writeObjectUnlessText: a branch there grows it past the bytecode V8 inlines into format.
const writeColumnObject = (
  value: Extract<SqlValue, object>,
  timezone: Timezone | undefined,
  modeFlags: number
): string => {
  if (isTemporal(value)) return writeTemporal(value, timezone, modeFlags);
  if (Array.isArray(value)) return writeOnlyValue(value, timezone, modeFlags);
  if (value instanceof Set)
    return writeOnlyValue(Array.from(value), timezone, modeFlags);
  if (Buffer.isBuffer(value)) return bufferToString(value);
  if (value instanceof Uint8Array) return bufferToString(Buffer.from(value));
  if (hasSqlString(value)) {
    sqlStringsWritten = (sqlStringsWritten + 1) | 0;

    const sql: unknown = value.toSqlString(sqlModeByFlags[modeFlags]);

    return typeof sql === 'string' ? sql : writeSqlStringResult(sql);
  }

  return writeObjectAsText(value, modeFlags);
};

// biome-ignore lint/complexity/useMaxParams: an options object would allocate on every escaped value
export const escapeNonDateObject = (
  value: Extract<SqlValue, object>,
  stringifyObjects: boolean | undefined,
  timezone: Timezone | undefined,
  topLevel: boolean,
  modeFlags: number,
  columnValue?: boolean
): string => {
  if (columnValue) return writeColumnObject(value, timezone, modeFlags);

  const written = writeObjectUnlessText(
    value,
    stringifyObjects,
    timezone,
    topLevel,
    modeFlags
  );

  return written === undefined ? writeObjectAsText(value, modeFlags) : written;
};

// biome-ignore lint/complexity/useMaxParams: an options object would allocate on every escaped value
export const escapeValue = (
  value: SqlValue,
  stringifyObjects: boolean | undefined,
  timezone: Timezone | undefined,
  topLevel: boolean,
  modeFlags: number,
  columnValue?: boolean
): string => {
  if (value === undefined || value === null) return 'NULL';

  switch (typeof value) {
    case 'boolean':
      return value ? 'true' : 'false';

    case 'number':
      return writeNumber(value);

    case 'bigint':
      return value + '';

    case 'object':
      return isDate(value)
        ? writeDate(value, timezone || 'local', modeFlags)
        : escapeNonDateObject(
            value,
            stringifyObjects,
            timezone,
            topLevel,
            modeFlags,
            columnValue
          );

    case 'string':
      return escapeText(value, modeFlags);

    default:
      return escapeText(String(value), modeFlags);
  }
};

export const escape = (
  value: SqlValue,
  stringifyObjects?: boolean,
  timezone?: Timezone,
  sqlMode?: SqlMode
): string =>
  escapeValue(
    value,
    stringifyObjects,
    timezone,
    true,
    toModeFlags(sqlMode),
    false
  );
