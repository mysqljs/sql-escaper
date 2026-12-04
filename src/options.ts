import type {
  CreateOptions,
  EscapeIdOptions,
  EscapeOptions,
  PreparedOptions,
  ResolvedOptions,
} from './types.js';
import { optionFlag, sqlModeFlag, utcOffsetFlags } from './mode-flags.js';

type OptionsObject = Readonly<Record<string, unknown>> & {
  readonly [preparedMark]?: true;
};

/** Which options a function takes, how its errors list them, and an example of its options object. */
type AcceptedOptions = {
  readonly names: number;
  readonly list: string;
  readonly example: string;
};

const optionName = {
  stringifyObjects: 1,
  timezone: 2,
  sqlMode: 4,
  unsafe: 8,
  forbidQualified: 16,
} as const;

const optionNameOf: Readonly<Record<string, number>> = optionName;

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
    optionName.unsafe,
  list: 'stringifyObjects, timezone, sqlMode, and unsafe',
  example: "{ timezone: 'Z' }",
};

export const valueOptions: AcceptedOptions = {
  names: optionName.timezone | optionName.sqlMode,
  list: 'timezone and sqlMode',
  example: "{ timezone: 'Z' }",
};

export const sqlModeOptions: AcceptedOptions = {
  names: optionName.sqlMode,
  list: 'sqlMode',
  example: '{ sqlMode: { noBackslashEscapes: true } }',
};

const escapeIdOptions: AcceptedOptions = {
  names: optionName.forbidQualified,
  list: 'forbidQualified',
  example: '{ forbidQualified: true }',
};

const preparableOptions: AcceptedOptions = {
  names: escapeOptions.names | escapeIdOptions.names,
  list: 'stringifyObjects, timezone, sqlMode, unsafe, and forbidQualified',
  example: "{ timezone: 'Z' }",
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

const rejectNotOptions = (value: unknown, accepted: AcceptedOptions): never => {
  throw new TypeError(
    `argument options must be an object, received ${typeOf(value)}: pass the settings in one object, such as ${accepted.example}, instead of positional arguments, as the migration guide shows: ${migrationGuide}`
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

const readBoolean = (path: string, value: unknown, flag: number): number => {
  if (value === true) return flag;
  if (value === false || value === undefined) return 0;

  return rejectNotBoolean(path, value);
};

const readStringifyObjects = (value: unknown): number => {
  if (value === undefined) return 0;
  if (value === false) return optionFlag.stringifyObjectsGiven;
  if (value === true)
    return optionFlag.stringifyObjects | optionFlag.stringifyObjectsGiven;

  return rejectNotBoolean('stringifyObjects', value);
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

const readUnsafe = (value: unknown): number => {
  if (value === undefined) return 0;
  if (!isOptionsObject(value)) return rejectNotObject('unsafe', value);

  const names = Object.getOwnPropertyNames(value);

  if (names.length > 0)
    throw new TypeError(
      `unsafe.${names[0]} is not an unsafe use: there is none to turn on, so leave unsafe out`
    );

  return 0;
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
    case 'stringifyObjects':
      if ((names & optionName.stringifyObjects) !== 0)
        return readStringifyObjects(options.stringifyObjects);
      break;
    case 'unsafe':
      if ((names & optionName.unsafe) !== 0) return readUnsafe(options.unsafe);
      break;
    case 'forbidQualified':
      if ((names & optionName.forbidQualified) !== 0)
        return readBoolean(
          'forbidQualified',
          options.forbidQualified,
          optionFlag.forbidQualified
        );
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
    `received an argument after options: pass the settings in one object, such as ${accepted.example}, instead of positional arguments, as the migration guide shows: ${migrationGuide}`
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

/** Read on every call and never cached by identity: a caller may change the same object between calls. Only an object `createOptions` returned, which cannot change, skips the read when the function takes each option it holds. */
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

const namesGiven = (options: OptionsObject): number => {
  const names = Object.getOwnPropertyNames(options);
  const length = names.length;
  let given = 0;

  for (let index = 0; index < length; index++)
    given |= optionNameOf[names[index]!]!;

  return given;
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
    flags: readOwnOptions(prepared, preparableOptions),
    names: namesGiven(prepared),
  };

  Object.defineProperty(prepared, preparedMark, { value: true });
  resolvedOptions.set(Object.freeze(prepared), resolved);

  return prepared as PreparedOptions<Options>;
};

export const readForbidQualified = (
  options: EscapeIdOptions | undefined
): boolean =>
  (readOptions(options, escapeIdOptions) & optionFlag.forbidQualified) !== 0;
