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
import { escapeId } from './identifier.js';
import { escapeText } from './string.js';
import { writeTemporal } from './temporal.js';

/** Counts the texts returned by `toSqlString`: any other value writes text that is empty or cannot form a comment with the characters around it. */
export let sqlStringsWritten = 0;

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
      sql += escapeId(String(key));
      sql += ' = ';
      sql += escapeValue(value, true, timezone, false, modeFlags);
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
    sql += escapeValue(value, true, timezone, false, modeFlags);
  }

  return sql;
};

export const rejectNoColumnToSet = (): never => {
  throw new TypeError(
    'an object expanded into key = value pairs has no column to set: give it at least one column or skip the query'
  );
};

export const writeNonEmptyAssignments = (
  object: Expand['value'],
  timezone: Timezone | undefined,
  modeFlags: number,
  omittedKey?: string
): string => {
  const sql = writeAssignments(object, timezone, modeFlags, omittedKey);

  if (sql.length === 0) rejectNoColumnToSet();

  return sql;
};

/** Turns every own key of the object into a column. For an object the code did not build, limit the columns with `escape(expand(object, columns))` instead. */
export const objectToValues = (
  object: Record<string, SqlValue> | Map<string, SqlValue>,
  timezone?: Timezone,
  sqlMode?: SqlMode
): string => writeAssignments(object, timezone, toModeFlags(sqlMode));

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
  throw new TypeError(
    'a value that passes for a Buffer or a Uint8Array is not one, such as a proxy or an object that only inherits from its prototype: pass a real Buffer or Uint8Array'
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

export const bufferToString: (buffer: Buffer) => string = writeBytes;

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

export const arrayToList = (
  array: SqlValue[],
  timezone?: Timezone,
  sqlMode?: SqlMode
): string => writeList(array, timezone, toModeFlags(sqlMode));

// biome-ignore lint/complexity/useMaxParams: an options object would allocate on every escaped value
export const escapeNonDateObject = (
  value: Extract<SqlValue, object>,
  stringifyObjects: boolean | undefined,
  timezone: Timezone | undefined,
  topLevel: boolean,
  modeFlags: number
): string => {
  if (isTemporal(value)) return writeTemporal(value, timezone, modeFlags);
  if (Array.isArray(value)) return writeList(value, timezone, modeFlags);
  if (value instanceof Set)
    return writeList(Array.from(value), timezone, modeFlags);
  if (Buffer.isBuffer(value)) return bufferToString(value);
  if (value instanceof Uint8Array) return writeBytes(value);
  if (hasSqlString(value)) {
    sqlStringsWritten = (sqlStringsWritten + 1) | 0;

    return String(value.toSqlString(sqlModeByFlags[modeFlags]));
  }
  if (topLevel && isMark(value))
    return writeNonEmptyAssignments(value.value, timezone, modeFlags);
  if (
    (stringifyObjects === undefined || stringifyObjects === null) &&
    (isRecord(value) || value instanceof Map)
  )
    return writeNonEmptyAssignments(value, timezone, modeFlags);

  return escapeText(String(value), modeFlags);
};

// biome-ignore lint/complexity/useMaxParams: an options object would allocate on every escaped value
export const escapeValue = (
  value: SqlValue,
  stringifyObjects: boolean | undefined,
  timezone: Timezone | undefined,
  topLevel: boolean,
  modeFlags: number
): string => {
  if (value === undefined || value === null) return 'NULL';

  switch (typeof value) {
    case 'boolean':
      return value ? 'true' : 'false';

    case 'number':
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
            modeFlags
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
  escapeValue(value, stringifyObjects, timezone, true, toModeFlags(sqlMode));
