import type {
  AcceptedOptions,
  CreateOptions,
  EscapeIdOptions,
  EscapeOptions,
  OptionsObject,
  PreparedOptions,
  ResolvedOptions,
} from './types.js';
import { optionFlag, sqlModeFlag, utcOffsetFlags } from './mode-flags.js';

const optionName = {
  stringifyObjects: 1,
  timezone: 2,
  sqlMode: 4,
  unsafe: 8,
} as const;

// Bits apart from those of optionName: one number holds every option and unsafe use given to createOptions
const unsafeUseName = {
  expandObjects: 16,
  toSqlString: 32,
  qualifiedNames: 64,
} as const;

const optionNameOf: Readonly<Record<string, number>> = optionName;

const unsafeUseNameOf: Readonly<Record<string, number>> = unsafeUseName;

// Any code can read this mark off a prepared object and copy it: only resolvedOptions confirms one
const preparedMark: unique symbol = Symbol('sql-escaper.prepared-options');

// Written only by createOptions, for the objects it creates and freezes
const resolvedOptions = new WeakMap<object, ResolvedOptions>();

const migrationGuide =
  'https://github.com/mysqljs/sql-escaper/blob/main/MIGRATION.md';

const regex = {
  timezone: /([+\-\s])(\d\d):?(\d\d)?/,
} as const;

export const escapeOptions: AcceptedOptions = {
  names:
    optionName.stringifyObjects |
    optionName.timezone |
    optionName.sqlMode |
    optionName.unsafe |
    unsafeUseName.expandObjects |
    unsafeUseName.toSqlString |
    unsafeUseName.qualifiedNames,
  list: 'timezone, sqlMode, and unsafe',
  uses: 'expandObjects, toSqlString, and qualifiedNames',
  example: "{ timezone: 'Z' }",
};

export const valueOptions: AcceptedOptions = {
  names: optionName.timezone | optionName.sqlMode,
  list: 'timezone and sqlMode',
  uses: '',
  example: "{ timezone: 'Z' }",
};

export const sqlModeOptions: AcceptedOptions = {
  names: optionName.sqlMode,
  list: 'sqlMode',
  uses: '',
  example: '{ sqlMode: { noBackslashEscapes: true } }',
};

export const escapeIdOptions: AcceptedOptions = {
  names: optionName.unsafe | unsafeUseName.qualifiedNames,
  list: 'unsafe',
  uses: 'qualifiedNames',
  example: '',
};

const expandOptions: AcceptedOptions = {
  names: 0,
  list: 'columns and unsafe',
  uses: 'allColumns',
  example: "{ columns: ['name', 'email'] }",
};

let lastTimezone = 'Z';
let lastTimezoneFlags: number = optionFlag.utcOffset;

const typeOf = (value: unknown): string => {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';

  return typeof value;
};

const isOptionsObject = (value: unknown): value is OptionsObject =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const settingsInOneObject = (accepted: AcceptedOptions): string =>
  accepted.example === ''
    ? 'pass the settings in one object'
    : `pass the settings in one object, such as ${accepted.example},`;

const rejectNotOptions = (value: unknown, accepted: AcceptedOptions): never => {
  throw new TypeError(
    `argument options must be an object, received ${typeOf(value)}: ${settingsInOneObject(accepted)} instead of positional arguments, as the migration guide shows: ${migrationGuide}`
  );
};

const rejectUnknownOption = (
  name: string,
  accepted: AcceptedOptions
): never => {
  if (
    (accepted.names & optionName.sqlMode) !== 0 &&
    (name === 'ansiQuotes' || name === 'noBackslashEscapes')
  )
    throw new TypeError(
      `${name} is not an option: set it inside sqlMode, such as { sqlMode: { ${name}: true } }, as the migration guide shows: ${migrationGuide}`
    );

  if (
    (accepted.names & optionName.stringifyObjects) !== 0 &&
    name === 'stringifyObjects'
  )
    throw new TypeError(
      `stringifyObjects is not an option: an object not marked with expand() is written as a quoted string, as stringifyObjects: true wrote it, so leave the option out and mark each object to expand with expand(), or pass unsafe: { expandObjects: true } to keep expanding unmarked objects, as the migration guide shows: ${migrationGuide}`
    );

  throw new TypeError(
    `${name} is not an option: the options are ${accepted.list}`
  );
};

const rejectNotBoolean = (path: string, value: unknown): never => {
  throw new TypeError(`${path} must be a boolean, received ${typeOf(value)}`);
};

const rejectNotObject = (path: string, value: unknown): never => {
  throw new TypeError(`${path} must be an object, received ${typeOf(value)}`);
};

const rejectUnknownUnsafeUse = (name: string, uses: string): never => {
  throw new TypeError(
    `unsafe.${name} is not an unsafe use: the unsafe uses are ${uses}`
  );
};

const readBoolean = (path: string, value: unknown, flag: number): number => {
  if (value === true) return flag;
  if (value === false || value === undefined) return 0;

  return rejectNotBoolean(path, value);
};

const parseTimezone = (timezone: string): number => {
  const match = regex.timezone.exec(timezone);

  if (match === null) return optionFlag.utcOffset;

  const minutes = match[3];

  return utcOffsetFlags(
    match[1] === '-',
    Number.parseInt(match[2]!, 10),
    minutes ? Number.parseInt(minutes, 10) : 0
  );
};

const readTimezone = (value: unknown): number => {
  if (value === undefined || value === 'local' || value === '') return 0;
  if (typeof value !== 'string')
    throw new TypeError(
      `timezone must be a string such as 'local', 'Z', or '+02:00', received ${typeOf(value)}`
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
    const name = names[index];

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
      throw new TypeError(
        `sqlMode.${name} is not a SQL mode: the SQL modes are ansiQuotes and noBackslashEscapes`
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

/** Throws for a 1.x call, which passes the settings as positional arguments instead of one options object. */
export const checkOptionsArgument = (
  options: unknown,
  accepted: AcceptedOptions
): void => {
  if (options !== undefined && !isOptionsObject(options))
    rejectNotOptions(options, accepted);
};

/** Throws for a 1.x call that passes a setting after the place of the options object. */
export const rejectPositionalSettings = (
  options: unknown,
  accepted: AcceptedOptions
): never => {
  checkOptionsArgument(options, accepted);

  throw new TypeError(
    `received an argument after options: ${settingsInOneObject(accepted)} instead of positional arguments, as the migration guide shows: ${migrationGuide}`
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
  if (!isOptionsObject(options)) return rejectNotOptions(options, accepted);

  if (options[preparedMark] === true) {
    const resolved = resolvedOptions.get(options);

    if (resolved !== undefined && (resolved.names & ~accepted.names) === 0)
      return resolved.flags;
  }

  return readOwnOptions(options, accepted);
};

const rejectNotColumnList = (received: string): never => {
  throw new TypeError(
    `columns must be an array of strings, received ${received}`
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
  throw new TypeError(
    `argument options must name the columns to expand, such as ${expandOptions.example}, or ask for every own key with unsafe: { allColumns: true }, as the migration guide shows: ${migrationGuide}`
  );
};

/** Returns the columns `expand` may write, or `undefined` for every own key of the value. */
export const readExpandOptions = (
  options: unknown
): readonly string[] | undefined => {
  if (options === undefined) return rejectNoColumns();
  if (!isOptionsObject(options))
    return rejectNotOptions(options, expandOptions);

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
    throw new TypeError(
      'argument options has both columns and unsafe.allColumns, which choose the keys to expand in two ways: pass only columns'
    );

  return undefined;
};

const keepSetting = (_name: string, value: unknown): unknown => value;

// Object.defineProperty keeps a name such as __proto__ an own property, where assignment would set the prototype
const copyOwnSettings = (
  settings: OptionsObject,
  copySetting: (name: string, value: unknown) => unknown
): Record<string, unknown> => {
  const copy: Record<string, unknown> = {};
  const names = Object.getOwnPropertyNames(settings);
  const length = names.length;

  for (let index = 0; index < length; index++) {
    const name = names[index]!;

    Object.defineProperty(copy, name, {
      value: copySetting(name, settings[name]),
      enumerable: true,
    });
  }

  return copy;
};

const copyOption = (name: string, value: unknown): unknown =>
  (name === 'sqlMode' || name === 'unsafe') && isOptionsObject(value)
    ? Object.freeze(copyOwnSettings(value, keepSetting))
    : value;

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

  const prepared = copyOwnSettings(source, copyOption);
  const resolved: ResolvedOptions = {
    flags: readOwnOptions(prepared, escapeOptions),
    names: namesGiven(prepared),
  };

  Object.defineProperty(prepared, preparedMark, { value: true });
  resolvedOptions.set(Object.freeze(prepared), resolved);

  return prepared as PreparedOptions<Options>;
};
