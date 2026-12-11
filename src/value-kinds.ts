import type {
  Expand,
  ImitationChecks,
  SqlStringObject,
  SqlValue,
  StringConversions,
  TemporalValue,
} from './types.js';
import { invalidValue } from './errors.js';
import { EXPAND_SYMBOL } from './expand-symbol.js';
import { RAW_SYMBOL } from './raw-symbol.js';

export const hasOwnProperty = Object.prototype.hasOwnProperty;

const valueOfReturningItself = Object.prototype.valueOf;

export const isRecord = (value: unknown): value is Record<string, SqlValue> =>
  typeof value === 'object' &&
  value !== null &&
  !Array.isArray(value) &&
  !(value instanceof Set) &&
  !(value instanceof Map);

export const isList = (value: unknown): value is SqlValue[] | Set<SqlValue> =>
  Array.isArray(value) || value instanceof Set;

/** Tells whether a list cannot be the value of one column: it holds zero or several values, or only one that is itself such a list, at any depth. */
export const isListNotOneValue = (
  list: SqlValue[] | Set<SqlValue>
): boolean => {
  if (!Array.isArray(list)) return imitations.isSetNotOneValue(list);
  if (list.length !== 1) return true;

  const only = list[0];

  return isList(only) && isListNotOneValue(only);
};

/**
 * Tells a Date, a Set, or a Map from a value that only passes for one, and refuses that value where the built-in it reads refuses it. Each built-in refuses a receiver without the data of its type, and takes one from any realm.
 *
 * One binding, with each check as a method: a binding declared before the identifier escaper moves its read of its regex table, at slot 241 of the ESM build and 242 of the CommonJS one, toward slot 256, from which V8 reads with a longer operand and writing an expanded object cost 1.3% more CPU instructions on Node. A call to a function of the module, even where no Set is written, cost writing an array 1.2% more.
 */
export const imitations: ImitationChecks = {
  dateGetTime: Date.prototype.getTime,
  setSize: Object.getOwnPropertyDescriptor(Set.prototype, 'size')!.get!,
  setValues: Set.prototype.values,
  mapEntries: Map.prototype.entries,
  mapHas: Map.prototype.has,
  mapGet: Map.prototype.get,
  passesFor: (subject, builtIn) =>
    `${subject} passes for a ${builtIn} but is not one, such as an object that ${builtIn === 'Date' ? 'names Date in Symbol.toStringTag' : `only inherits from ${builtIn}.prototype`}: pass a real ${builtIn}`,
  reject: (builtIn) => {
    throw invalidValue(new TypeError(imitations.passesFor('a value', builtIn)));
  },
  // Tells whether an error is the one the built-in throws for the value, rather than one that the value's own code or the handler of a proxy threw
  isRefusalBy: (error, method, value) => {
    if (!(error instanceof TypeError)) return false;

    try {
      method.call(value);
    } catch (refusal) {
      return refusal instanceof TypeError && refusal.message === error.message;
    }

    return false;
  },
  isRefusedAsSet: (error, set) =>
    imitations.isRefusalBy(error, imitations.setValues, set) ||
    imitations.isRefusalBy(error, imitations.setSize, set),
  isRefusedAsMap: (error, map) =>
    imitations.isRefusalBy(error, imitations.mapEntries, map) ||
    imitations.isRefusalBy(error, imitations.mapHas, map) ||
    imitations.isRefusalBy(error, imitations.mapGet, map),
  // Date.prototype.getTime refuses a value without a date as it reads the time, so only a getTime of the value's own needs the check
  timeOfDate: (date) => {
    if (date.getTime !== imitations.dateGetTime) {
      try {
        imitations.dateGetTime.call(date);
      } catch {
        return imitations.reject('Date');
      }

      return date.getTime();
    }

    try {
      return date.getTime();
    } catch {
      return imitations.reject('Date');
    }
  },
  valuesOf: (set) => {
    try {
      return Array.from(set);
    } catch (error) {
      if (imitations.isRefusedAsSet(error, set)) imitations.reject('Set');

      throw error;
    }
  },
  isSetNotOneValue: (set) => {
    let only: SqlValue;

    try {
      if (set.size !== 1) return true;

      only = set.values().next().value;
    } catch (error) {
      if (imitations.isRefusedAsSet(error, set)) imitations.reject('Set');

      throw error;
    }

    return isList(only) && isListNotOneValue(only);
  },
};

export const isDate = (value: unknown): value is Date =>
  Object.prototype.toString.call(value) === '[object Date]';

export const isTemporal = (value: unknown): value is TemporalValue =>
  Object.prototype.toString.call(value).startsWith('[object Temporal.');

export const hasSqlString = (value: object): value is SqlStringObject =>
  'toSqlString' in value && typeof value.toSqlString === 'function';

const isOwn = <Key extends PropertyKey>(
  value: object,
  key: Key
): value is Record<Key, unknown> => hasOwnProperty.call(value, key);

/** Returns the SQL of a value `raw()` created, in any installed copy, or `undefined` for any other value. */
export const rawSqlOf = (value: object): string | undefined => {
  if (!(RAW_SYMBOL in value && isOwn(value, RAW_SYMBOL))) return undefined;

  const sql = value[RAW_SYMBOL];

  return typeof sql === 'string' ? sql : undefined;
};

export const isExpandable = (value: object): value is Expand['value'] =>
  !(
    Array.isArray(value) ||
    value instanceof Uint8Array ||
    value instanceof Date ||
    rawSqlOf(value) !== undefined ||
    isDate(value)
  ) &&
  (isRecord(value) || value instanceof Map);

export const isMarkable = (value: unknown): value is Expand['value'] =>
  typeof value === 'object' &&
  value !== null &&
  isExpandable(value) &&
  !hasOwnProperty.call(value, EXPAND_SYMBOL);

export const isMark = (value: object): value is Expand =>
  isOwn(value, EXPAND_SYMBOL) &&
  value[EXPAND_SYMBOL] === true &&
  isOwn(value, 'value') &&
  isMarkable(value.value);

/** For an object `String` just failed on, tells whether the failure came from having no method to give text rather than from the object's own code. */
export const hasNoStringForm = (value: StringConversions): boolean => {
  try {
    if (
      typeof value[Symbol.toPrimitive] === 'function' ||
      typeof value.toString === 'function'
    )
      return false;

    const valueOf = value.valueOf;

    return typeof valueOf !== 'function' || valueOf === valueOfReturningItself;
  } catch {
    return false;
  }
};

export const isDefaultText = (value: object, text: string): boolean =>
  text ===
  (typeof value === 'function'
    ? Function.prototype.toString.call(value)
    : Object.prototype.toString.call(value));
