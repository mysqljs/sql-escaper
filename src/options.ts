import type {
  AcceptedOptions,
  CreateOptions,
  EscapeIdOptions,
  EscapeOptions,
  OptionsObject,
  PreparedOptions,
  ResolvedOptions,
} from './types.js';
import { invalidArgument, typeOf } from './errors.js';
import { optionFlag, sqlModeFlag, utcOffsetFlags } from './mode-flags.js';
import { charCode, isDigit } from './scanning/characters.js';
import { hasOwnProperty } from './value-kinds.js';

const optionName = {
  timezone: 1,
  sqlMode: 2,
  unsafe: 4,
} as const;

// Bits apart from those of optionName: one number holds every option and unsafe use given to createOptions
const unsafeUseName = {
  expandObjects: 8,
  toSqlString: 16,
  qualifiedNames: 32,
} as const;

const optionNameOf: Readonly<Record<string, number>> = optionName;

const unsafeUseNameOf: Readonly<Record<string, number>> = unsafeUseName;

// Any code can read this mark off a prepared object and copy it: only resolvedOptions confirms one
const preparedMark: unique symbol = Symbol('sql-escaper.prepared-options');

// Written only by createOptions, for the objects it creates and freezes
const resolvedOptions = new WeakMap<object, ResolvedOptions>();

export const escapeOptions: AcceptedOptions = {
  names:
    optionName.timezone |
    optionName.sqlMode |
    optionName.unsafe |
    unsafeUseName.expandObjects |
    unsafeUseName.toSqlString |
    unsafeUseName.qualifiedNames,
  list: 'timezone, sqlMode, and unsafe',
  uses: 'expandObjects, toSqlString, and qualifiedNames',
};

export const sqlModeOptions: AcceptedOptions = {
  names: optionName.sqlMode,
  list: 'sqlMode',
  uses: '',
};

export const escapeIdOptions: AcceptedOptions = {
  names: optionName.unsafe | unsafeUseName.qualifiedNames,
  list: 'unsafe',
  uses: 'qualifiedNames',
};

const expandOptions: AcceptedOptions = {
  names: 0,
  list: 'columns and unsafe',
  uses: 'allColumns',
};

/** The most characters of a text that an error quotes: the text may come from input, and the message must not grow with it. */
const QUOTED_LENGTH = 32;

const LAST_PRINTABLE_ASCII = 126;

let lastTimezone = 'Z';
let lastTimezoneFlags: number = optionFlag.utcOffset;

const isOptionsObject = (value: unknown): value is OptionsObject =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const rejectNotBoolean = (path: string, value: unknown): never => {
  throw invalidArgument(
    new TypeError(`${path} must be a boolean, received ${typeOf(value)}`)
  );
};

const rejectNotObject = (path: string, value: unknown): never => {
  throw invalidArgument(
    new TypeError(`${path} must be an object, received ${typeOf(value)}`)
  );
};

const readBoolean = (path: string, value: unknown, flag: number): number => {
  if (value === true) return flag;
  if (value === false || value === undefined) return 0;

  return rejectNotBoolean(path, value);
};

/** Returns the `\uXXXX` escape of a UTF-16 code unit past printable ASCII, which takes two to four hexadecimal digits. */
const unicodeEscapeOf = (code: number): string => {
  const digits = code.toString(16);

  return code < 256
    ? '\\u00' + digits
    : code < 4096
      ? '\\u0' + digits
      : '\\u' + digits;
};

/** Quotes a text as JSON does, with each character past printable ASCII as a `\uXXXX` escape too: the text may come from input, and a character that is invisible or looks like another must show in the error. */
const quoteInAscii = (text: string): string => {
  const quoted = JSON.stringify(text);
  const length = quoted.length;

  let ascii = '';
  let chunkStart = 0;

  for (let index = 0; index < length; index++) {
    const code = quoted.charCodeAt(index);

    if (code <= LAST_PRINTABLE_ASCII) continue;

    ascii += quoted.slice(chunkStart, index) + unicodeEscapeOf(code);
    chunkStart = index + 1;
  }

  return chunkStart === 0 ? quoted : ascii + quoted.slice(chunkStart);
};

const quoteBounded = (text: string): string =>
  text.length > QUOTED_LENGTH
    ? `a string of ${text.length} characters that starts with ${quoteInAscii(text.slice(0, QUOTED_LENGTH))}`
    : quoteInAscii(text);

/** An error writes an ordinary name as it is, and quotes any other. */
const isOrdinaryName = (name: string): boolean => {
  const length = name.length;

  if (length > QUOTED_LENGTH) return false;

  for (let index = 0; index < length; index++) {
    const code = name.charCodeAt(index);

    if (code < charCode.space || code > LAST_PRINTABLE_ASCII) return false;
  }

  return true;
};

const settingNameIn = (parent: string, name: string): string =>
  isOrdinaryName(name)
    ? `${parent}.${name}`
    : `${quoteBounded(name)} in ${parent}`;

const rejectUnknownOption = (
  name: string,
  accepted: AcceptedOptions
): never => {
  throw invalidArgument(
    new TypeError(
      `${isOrdinaryName(name) ? name : quoteBounded(name)} is not an option: the options are ${accepted.list}`
    )
  );
};

const rejectUnknownUnsafeUse = (name: string, uses: string): never => {
  throw invalidArgument(
    new TypeError(
      `${settingNameIn('unsafe', name)} is not an unsafe use: the unsafe uses are ${uses}`
    )
  );
};

const rejectInvalidTimezone = (timezone: string): never => {
  throw invalidArgument(
    new TypeError(
      `timezone must be 'local', 'Z', or a UTC offset from -23:59 to +23:59 in the form '+02:00', '+0200', or '+02', received ${quoteBounded(timezone)}`
    )
  );
};

/** Returns the number that the two digits at the position write, or -1 when either is not a digit. */
const twoDigitsAt = (text: string, position: number): number => {
  const tens = text.charCodeAt(position);
  const units = text.charCodeAt(position + 1);

  return isDigit(tens) && isDigit(units)
    ? (tens - charCode.zero) * 10 + units - charCode.zero
    : -1;
};

/** Returns the minutes of an offset written as `+HH`, `+HHMM`, or `+HH:MM`, or -1 for any other length or separator. */
const offsetMinutesOf = (timezone: string): number => {
  switch (timezone.length) {
    case 3:
      return 0;
    case 5:
      return twoDigitsAt(timezone, 3);
    case 6:
      return timezone.charCodeAt(3) === charCode.colon
        ? twoDigitsAt(timezone, 4)
        : -1;
    default:
      return -1;
  }
};

const parseTimezone = (timezone: string): number => {
  if (timezone === 'Z') return optionFlag.utcOffset;

  const sign = timezone.charCodeAt(0);
  const hours = twoDigitsAt(timezone, 1);
  const minutes = offsetMinutesOf(timezone);

  if (
    (sign !== charCode.plus && sign !== charCode.dash) ||
    hours < 0 ||
    hours > 23 ||
    minutes < 0 ||
    minutes > 59
  )
    return rejectInvalidTimezone(timezone);

  return utcOffsetFlags(sign === charCode.dash, hours, minutes);
};

const readTimezone = (value: unknown): number => {
  if (value === undefined || value === 'local') return 0;
  if (typeof value !== 'string')
    throw invalidArgument(
      new TypeError(
        `timezone must be a string such as 'local', 'Z', or '+02:00', received ${typeOf(value)}`
      )
    );

  if (value !== lastTimezone) {
    lastTimezoneFlags = parseTimezone(value);
    lastTimezone = value;
  }

  return lastTimezoneFlags;
};

const readSqlMode = (value: unknown): number => {
  if (value === undefined) return 0;
  if (!isOptionsObject(value)) return rejectNotObject('sqlMode', value);

  const names = Object.getOwnPropertyNames(value);
  const length = names.length;
  let modeFlags = 0;

  for (let index = 0; index < length; index++) {
    const name = names[index]!;

    if (name === 'noBackslashEscapes')
      modeFlags |= readBoolean(
        'sqlMode.noBackslashEscapes',
        value.noBackslashEscapes,
        sqlModeFlag.noBackslashEscapes
      );
    else if (name === 'ansiQuotes')
      modeFlags |= readBoolean(
        'sqlMode.ansiQuotes',
        value.ansiQuotes,
        sqlModeFlag.ansiQuotes
      );
    else
      throw invalidArgument(
        new TypeError(
          `${settingNameIn('sqlMode', name)} is not a SQL mode: the SQL modes are ansiQuotes and noBackslashEscapes`
        )
      );
  }

  return modeFlags;
};

const readUnsafe = (value: unknown, accepted: AcceptedOptions): number => {
  if (value === undefined) return 0;
  if (!isOptionsObject(value)) return rejectNotObject('unsafe', value);

  const names = Object.getOwnPropertyNames(value);
  const length = names.length;
  const takes = accepted.names;
  let flags = 0;

  for (let index = 0; index < length; index++) {
    const name = names[index]!;

    if (name === 'expandObjects' && (takes & unsafeUseName.expandObjects) !== 0)
      flags |= readBoolean(
        'unsafe.expandObjects',
        value.expandObjects,
        optionFlag.expandObjects
      );
    else if (
      name === 'toSqlString' &&
      (takes & unsafeUseName.toSqlString) !== 0
    )
      flags |= readBoolean(
        'unsafe.toSqlString',
        value.toSqlString,
        optionFlag.toSqlString
      );
    else if (
      name === 'qualifiedNames' &&
      (takes & unsafeUseName.qualifiedNames) !== 0
    )
      flags |= readBoolean(
        'unsafe.qualifiedNames',
        value.qualifiedNames,
        optionFlag.qualifiedNames
      );
    else rejectUnknownUnsafeUse(name, accepted.uses);
  }

  return flags;
};

const readOption = (
  options: OptionsObject,
  name: string,
  accepted: AcceptedOptions
): number => {
  const names = accepted.names;

  switch (name) {
    case 'timezone':
      if ((names & optionName.timezone) !== 0)
        return readTimezone(options.timezone);
      break;
    case 'sqlMode':
      if ((names & optionName.sqlMode) !== 0)
        return readSqlMode(options.sqlMode);
      break;
    case 'unsafe':
      if ((names & optionName.unsafe) !== 0)
        return readUnsafe(options.unsafe, accepted);
      break;
    default:
      break;
  }

  return rejectUnknownOption(name, accepted);
};

/** Throws when the options are neither left out nor an object, without reading any setting. */
export const checkOptionsArgument = (options: unknown): void => {
  if (options !== undefined && !isOptionsObject(options))
    rejectNotObject('argument options', options);
};

/** Throws for an argument given after the options, which would otherwise be dropped along with the setting it holds. */
export const rejectArgumentAfterOptions = (options: unknown): never => {
  checkOptionsArgument(options);

  throw invalidArgument(
    new TypeError(
      'received an argument after options: options is the last argument, and every setting goes inside it'
    )
  );
};

const readOwnOptions = (
  options: OptionsObject,
  accepted: AcceptedOptions
): number => {
  const names = Object.getOwnPropertyNames(options);
  const length = names.length;
  let flags = 0;

  for (let index = 0; index < length; index++)
    flags |= readOption(options, names[index]!, accepted);

  return flags;
};

/** A plain object is never cached: a caller may change it between calls. */
export const readOptions = (
  options: unknown,
  accepted: AcceptedOptions
): number => {
  if (options === undefined) return 0;
  if (!isOptionsObject(options))
    return rejectNotObject('argument options', options);

  if (options[preparedMark] === true) {
    const resolved = resolvedOptions.get(options);

    if (resolved !== undefined && (resolved.names & ~accepted.names) === 0)
      return resolved.flags;
  }

  return readOwnOptions(options, accepted);
};

const rejectNotColumnList = (received: string): never => {
  throw invalidArgument(
    new TypeError(`columns must be an array of strings, received ${received}`)
  );
};

// Returns a copy, each name read once: expand writes the names checked here, never what the given array yields later
const readColumns = (value: unknown): readonly string[] | undefined => {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) return rejectNotColumnList(typeOf(value));

  const given: readonly unknown[] = value;
  const length = given.length;
  const columns = new Array<string>(length);

  for (let index = 0; index < length; index++) {
    const column = given[index];

    if (typeof column !== 'string')
      return rejectNotColumnList(`${typeOf(column)} at index ${index}`);

    columns[index] = column;
  }

  return columns;
};

const readAllColumns = (value: unknown): boolean => {
  if (value === undefined) return false;
  if (!isOptionsObject(value)) return rejectNotObject('unsafe', value);

  const names = Object.getOwnPropertyNames(value);
  const length = names.length;
  let allColumns = false;

  for (let index = 0; index < length; index++) {
    const name = names[index]!;

    if (name === 'allColumns')
      allColumns = readBoolean('unsafe.allColumns', value.allColumns, 1) === 1;
    else rejectUnknownUnsafeUse(name, expandOptions.uses);
  }

  return allColumns;
};

const rejectNoColumns = (): never => {
  throw invalidArgument(
    new TypeError(
      "argument options must name the columns to expand, such as { columns: ['name', 'email'] }"
    )
  );
};

/** Returns the columns `expand` may write, or `undefined` for every own key of the value. */
export const readExpandOptions = (
  options: unknown
): readonly string[] | undefined => {
  if (options === undefined) return rejectNoColumns();
  if (!isOptionsObject(options))
    return rejectNotObject('argument options', options);

  const names = Object.getOwnPropertyNames(options);
  const length = names.length;
  let columns: readonly string[] | undefined;
  let allColumns = false;

  for (let index = 0; index < length; index++) {
    const name = names[index]!;

    if (name === 'columns') columns = readColumns(options.columns);
    else if (name === 'unsafe') allColumns = readAllColumns(options.unsafe);
    else rejectUnknownOption(name, expandOptions);
  }

  if (!allColumns) return columns === undefined ? rejectNoColumns() : columns;
  if (columns !== undefined)
    throw invalidArgument(
      new TypeError(
        'argument options has both columns and unsafe.allColumns, which choose the keys to expand in two ways: pass only columns'
      )
    );

  return undefined;
};

const keepSetting = (_name: string, value: unknown): unknown => value;

/** Copies the own settings, each read once, apart from the value of an unknown name, which is never read: the name alone keeps its place, for the readers to reject. */
const copyOwnSettings = (
  settings: OptionsObject,
  knownNames: Readonly<Record<string, number>>,
  copySetting: (name: string, value: unknown) => unknown
): Record<string, unknown> => {
  const copy: Record<string, unknown> = {};
  const names = Object.getOwnPropertyNames(settings);
  const length = names.length;

  for (let index = 0; index < length; index++) {
    const name = names[index]!;
    const value = hasOwnProperty.call(knownNames, name)
      ? copySetting(name, settings[name])
      : undefined;

    // Object.defineProperty keeps a name such as __proto__ an own property, where assignment would set the prototype, and a descriptor that inherits nothing keeps a get, a set, or an enumerable on Object.prototype out of it
    Object.defineProperty(
      copy,
      name,
      Object.assign(Object.create(null), { value, enumerable: true })
    );
  }

  return copy;
};

const copyOption = (name: string, value: unknown): unknown => {
  if (!isOptionsObject(value)) return value;
  if (name === 'sqlMode')
    return Object.freeze(copyOwnSettings(value, sqlModeFlag, keepSetting));
  if (name === 'unsafe')
    return Object.freeze(copyOwnSettings(value, unsafeUseNameOf, keepSetting));

  return value;
};

const namesIn = (
  settings: OptionsObject,
  nameOf: Readonly<Record<string, number>>
): number => {
  const names = Object.getOwnPropertyNames(settings);
  const length = names.length;
  let given = 0;

  for (let index = 0; index < length; index++) given |= nameOf[names[index]!]!;

  return given;
};

const namesGiven = (options: OptionsObject): number => {
  const given = namesIn(options, optionNameOf);

  if ((given & optionName.unsafe) === 0) return given;

  const uses = options.unsafe;

  return isOptionsObject(uses) ? given | namesIn(uses, unsafeUseNameOf) : given;
};

/**
 * Reads the options once and returns them as a frozen object, which every function that takes options uses without reading them again.
 *
 * It validates every option when it is called, as strictly as each call does, so an invalid setting throws a `TypeError` here, even one that a call would not have read. A function given an option it does not take still throws a `TypeError`, as it does for the same plain object. Later changes to the object passed in, or to what its getters return, are ignored: create a new one to change a setting. Another copy of the package reads the returned object as plain options.
 *
 * @see https://github.com/mysqljs/sql-escaper#createoptions
 */
export const createOptions: CreateOptions = <
  Options extends EscapeOptions | EscapeIdOptions,
>(
  options?: Options
): PreparedOptions<Options> => {
  const source: unknown = options === undefined ? {} : options;

  if (!isOptionsObject(source))
    return rejectNotObject('argument options', source);

  const prepared = copyOwnSettings(source, optionNameOf, copyOption);
  const resolved: ResolvedOptions = {
    flags: readOwnOptions(prepared, escapeOptions),
    names: namesGiven(prepared),
  };

  Object.defineProperty(
    prepared,
    preparedMark,
    Object.assign(Object.create(null), { value: true })
  );
  resolvedOptions.set(Object.freeze(prepared), resolved);

  return prepared as PreparedOptions<Options>;
};
