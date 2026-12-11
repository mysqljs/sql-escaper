import type { EscapeOptions, Expand, SqlValue } from '../types.js';
import { Buffer } from 'buffer';
import { invalidValue } from '../errors.js';
import { optionFlag, sqlModeOf } from '../mode-flags.js';
import {
  escapeOptions,
  readOptions,
  rejectArgumentAfterOptions,
} from '../options.js';
import {
  hasOwnProperty,
  hasSqlString,
  imitations,
  isDate,
  isDefaultText,
  isExpandable,
  isMark,
  isRecord,
  isTemporal,
  rawSqlOf,
} from '../value-kinds.js';
import { writeDate } from './date.js';
import { quoteIdentifier, toIdentifier } from './identifier.js';
import { escapeText, toText } from './string.js';
import { writeTemporal } from './temporal.js';

/** Counts the SQL texts written as they are, from `raw()` or a `toSqlString` method: any other value writes text that is empty or cannot form a comment with the characters around it. */
export let sqlStringsWritten = 0;

/** Counts the objects `writeNonEmptyAssignments` writes as `key = value` pairs. */
export let assignmentsWritten = 0;

const sqlStringResultNotSql =
  'a toSqlString method returned a value that cannot be written as SQL, such as undefined, NaN, a date, or an object whose text is [object Object]: return the SQL as a string';

const rejectListNotOneValue = (): never => {
  throw invalidValue(
    new TypeError(
      'a key of an object expanded into key = value pairs holds a list of zero or several values, which cannot be the value of one column: join them into one string, such as with JSON.stringify, or write one row per value'
    )
  );
};

const writeAssignments = (
  object: Expand['value'],
  modeFlags: number,
  omittedKey?: string
): string => {
  let sql = '';

  if (object instanceof Map) {
    let writingEntry = false;

    try {
      for (const [key, value] of object) {
        if (typeof value === 'function') continue;

        writingEntry = true;

        if (sql.length > 0) sql += ', ';
        sql += quoteIdentifier(
          typeof key === 'string' ? key : toIdentifier(key),
          modeFlags
        );
        sql += ' = ';
        sql += escapeValue(value, false, modeFlags, true);

        writingEntry = false;
      }
    } catch (error) {
      // An error while writing an entry comes from code of the entry's own, even with the text of a refusal, which every refusal of Map.prototype shares on Bun
      if (!writingEntry && imitations.isRefusedAsMap(error, object))
        imitations.reject('Map');

      throw error;
    }

    return sql;
  }

  for (const key in object) {
    if (key === omittedKey || !hasOwnProperty.call(object, key)) continue;

    const value = object[key];

    if (typeof value === 'function') continue;

    if (sql.length > 0) sql += ', ';
    sql += quoteIdentifier(key, modeFlags);
    sql += ' = ';
    sql += escapeValue(value, false, modeFlags, true);
  }

  return sql;
};

const rejectNoColumnToSet = (): never => {
  throw invalidValue(
    new TypeError(
      'an object expanded into key = value pairs has no column to set: give it at least one column or skip the query'
    )
  );
};

export const rejectListBufferOrDateToSet = (): never => {
  throw invalidValue(
    new TypeError(
      'a list, a buffer, or a date where a SET or ON DUPLICATE KEY UPDATE clause expects key = value pairs would be written as values that set no column: assign it to a column, as in column = ?, or pass the columns to set as an object marked with expand()'
    )
  );
};

const rejectNonFiniteNumber = (value: number): never => {
  throw invalidValue(
    new TypeError(
      `a value is the number ${value}, which has no SQL literal: pass a finite number, or null for no value`
    )
  );
};

const objectToText = (value: object): string =>
  toText(
    value,
    'a value is an object with no toString method and no text to write: convert it to a string first, such as with JSON.stringify'
  );

const rejectSqlStringResult = (): never => {
  throw invalidValue(new TypeError(sqlStringResultNotSql));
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

  return isDefaultText(result, text) ? rejectSqlStringResult() : text;
};

/** Writes the SQL of a value `raw()` created, or with `unsafe.toSqlString` what the `toSqlString` method of any object returns, or returns `undefined`. */
const writeRawSql = (value: object, modeFlags: number): string | undefined => {
  const rawSql = rawSqlOf(value);

  if (rawSql !== undefined) {
    sqlStringsWritten = (sqlStringsWritten + 1) | 0;

    return rawSql;
  }

  if ((modeFlags & optionFlag.toSqlString) === 0 || !hasSqlString(value))
    return undefined;

  sqlStringsWritten = (sqlStringsWritten + 1) | 0;

  const sql: unknown = value.toSqlString(sqlModeOf(modeFlags));

  return typeof sql === 'string' ? sql : writeSqlStringResult(sql);
};

/** Tells whether `format` with `unsafe.expandObjects` may expand the value into `key = value` pairs: an object or a `Map` it does not write as SQL. */
export const isExpandableIn = (
  value: object,
  modeFlags: number
): value is Expand['value'] =>
  isExpandable(value) &&
  ((modeFlags & optionFlag.toSqlString) === 0 || !hasSqlString(value));

export const writeNumber = (value: number): string => {
  const zeroIfFinite = value - value;

  // biome-ignore lint/suspicious/noSelfCompare: the NaN test with the least bytecode keeps writeNumber small enough for V8 to inline into the loops that call it
  if (zeroIfFinite !== zeroIfFinite) rejectNonFiniteNumber(value);

  return value + '';
};

export const writeNonEmptyAssignments = (
  object: Expand['value'],
  modeFlags: number,
  omittedKey?: string
): string => {
  const sql = writeAssignments(object, modeFlags, omittedKey);

  if (sql.length === 0) rejectNoColumnToSet();

  assignmentsWritten = (assignmentsWritten + 1) | 0;

  return sql;
};

/** Writes the value bound to a placeholder that starts an assignment, where a Temporal with no column to set is refused as the date it is. */
export const writeBoundAssignments = (
  object: Expand['value'],
  modeFlags: number,
  omittedKey?: string
): string => {
  const sql = writeAssignments(object, modeFlags, omittedKey);

  if (sql.length === 0) {
    if (isTemporal(object)) rejectListBufferOrDateToSet();

    rejectNoColumnToSet();
  }

  return sql;
};

const typedArrayPrototype: object = Object.getPrototypeOf(Uint8Array.prototype);

const getterOf = (key: PropertyKey) =>
  Object.getOwnPropertyDescriptor(typedArrayPrototype, key)!.get!;

const typedArrayNameOf: (this: unknown) => string | undefined = getterOf(
  Symbol.toStringTag
);
const arrayBufferOf: (this: Uint8Array) => ArrayBuffer = getterOf('buffer');
const byteOffsetOf: (this: Uint8Array) => number = getterOf('byteOffset');
const byteLengthOf: (this: Uint8Array) => number = getterOf('byteLength');

const rejectNonUint8Array = (): never => {
  throw invalidValue(
    new TypeError(
      'a value that passes for a Buffer or a Uint8Array is not one, such as a proxy or an object that only inherits from its prototype: pass a real Buffer or Uint8Array'
    )
  );
};

// Buffer.prototype.toString reads an own hexSlice and length on Node 12 to 22 and an own length on Deno 2.9.8, where hexSlice reads neither
const builtInHexSlice:
  ((this: Uint8Array, start: number, end: number) => string) | undefined =
  Reflect.get(Buffer.prototype, 'hexSlice');

const sliceHex: (this: Uint8Array, start: number, end: number) => string =
  typeof builtInHexSlice === 'function'
    ? builtInHexSlice
    : function (this: Uint8Array, start: number, end: number): string {
        return Buffer.from(
          arrayBufferOf.call(this),
          byteOffsetOf.call(this) + start,
          end - start
        ).toString('hex');
      };

const writeBytes = (bytes: Uint8Array): string => {
  if (typedArrayNameOf.call(bytes) !== 'Uint8Array') rejectNonUint8Array();

  return `X'${sliceHex.call(bytes, 0, byteLengthOf.call(bytes))}'`;
};

const writeList = (array: SqlValue[], modeFlags: number): string => {
  const length = array.length;
  let sql = '';

  for (let index = 0; index < length; index++) {
    if (index > 0) sql += ', ';

    const value = array[index];

    if (Array.isArray(value)) sql += `(${writeList(value, modeFlags)})`;
    else if (value instanceof Set)
      sql += `(${writeList(imitations.valuesOf(value), modeFlags)})`;
    else sql += escapeValue(value, false, modeFlags);
  }

  return sql;
};

const writeOnlyValue = (list: SqlValue[], modeFlags: number): string => {
  if (list.length !== 1) rejectListNotOneValue();

  const value = list[0];

  if (Array.isArray(value)) return `(${writeOnlyValue(value, modeFlags)})`;
  if (value instanceof Set)
    return `(${writeOnlyValue(imitations.valuesOf(value), modeFlags)})`;

  return escapeValue(value, false, modeFlags);
};

export const writeObjectAsText = (value: object, modeFlags: number): string =>
  escapeText(objectToText(value), modeFlags);

/** Writes an object that has a form other than text, or returns `undefined`. An unmarked object expands only at the top level of an `escape` call with `unsafe.expandObjects`. */
export const writeObjectUnlessText = (
  value: Extract<SqlValue, object>,
  topLevel: boolean,
  modeFlags: number
): string | undefined => {
  if (isTemporal(value)) return writeTemporal(value, modeFlags);
  if (Array.isArray(value)) return writeList(value, modeFlags);
  if (value instanceof Set)
    return writeList(imitations.valuesOf(value), modeFlags);
  if (Buffer.isBuffer(value)) return writeBytes(value);
  if (value instanceof Uint8Array) return writeBytes(value);

  const sql = writeRawSql(value, modeFlags);

  if (sql !== undefined) return sql;
  if (!topLevel) return undefined;
  if (isMark(value)) return writeNonEmptyAssignments(value.value, modeFlags);
  if (
    (modeFlags & optionFlag.expandObjects) !== 0 &&
    (isRecord(value) || value instanceof Map)
  )
    return writeNonEmptyAssignments(value, modeFlags);

  return undefined;
};

// A copy of the dispatch in writeObjectUnlessText: a branch there grows it past the bytecode V8 inlines into format.
const writeColumnObject = (
  value: Extract<SqlValue, object>,
  modeFlags: number
): string => {
  if (isTemporal(value)) return writeTemporal(value, modeFlags);
  if (Array.isArray(value)) return writeOnlyValue(value, modeFlags);
  if (value instanceof Set)
    return writeOnlyValue(imitations.valuesOf(value), modeFlags);
  if (Buffer.isBuffer(value)) return writeBytes(value);
  if (value instanceof Uint8Array) return writeBytes(value);

  const sql = writeRawSql(value, modeFlags);

  return sql === undefined ? writeObjectAsText(value, modeFlags) : sql;
};

export const escapeNonDateObject = (
  value: Extract<SqlValue, object>,
  topLevel: boolean,
  modeFlags: number,
  columnValue?: boolean
): string => {
  if (columnValue) return writeColumnObject(value, modeFlags);

  const written = writeObjectUnlessText(value, topLevel, modeFlags);

  return written === undefined ? writeObjectAsText(value, modeFlags) : written;
};

export const escapeValue = (
  value: SqlValue,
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
        ? writeDate(value, modeFlags)
        : escapeNonDateObject(value, topLevel, modeFlags, columnValue);

    case 'string':
      return escapeText(value, modeFlags);

    default:
      return escapeText(String(value), modeFlags);
  }
};

/** Escapes a value for use in SQL: a string as a quoted literal, a list as comma-separated values, an object marked with `expand` as `key = value` pairs, and any other object as a quoted string. */
export const escape: (value: SqlValue, options?: EscapeOptions) => string = (
  value,
  options,
  afterOptions?: unknown,
  secondAfterOptions?: unknown
) => {
  if (afterOptions !== undefined || secondAfterOptions !== undefined)
    rejectArgumentAfterOptions(options);

  return escapeValue(value, true, readOptions(options, escapeOptions), false);
};
