import type { EXPAND_SYMBOL } from './expand-symbol.js';

export type Raw = {
  /** Receives the SQL mode of the call writing this value, for any escaping nested inside it. */
  toSqlString(sqlMode?: Readonly<SqlMode>): string;
};

export type Expand = {
  readonly [EXPAND_SYMBOL]: true;
  readonly value: Record<string, SqlValue> | Map<string, SqlValue>;
};

/** Matches any `Temporal` value without requiring TypeScript's `ESNext.Temporal` lib. */
export type TemporalValue = {
  readonly [Symbol.toStringTag]: `Temporal.${string}`;
  readonly epochMilliseconds?: number;
  toString(): string;
};

export type SqlValue =
  | string
  | number
  | bigint
  | boolean
  | Date
  | TemporalValue
  | Buffer
  | Uint8Array
  | Raw
  | Expand
  | Record<string, unknown>
  | SqlValue[]
  | Set<SqlValue>
  | Map<string, SqlValue>
  | null
  | undefined;

export type Timezone = 'local' | 'Z' | (string & NonNullable<unknown>);

export type PositionalQuery = {
  sql: string;
  values: SqlValue[];
};

/** The SQL mode of the server that runs the query. A name left out is off. */
export type SqlMode = {
  /** The server runs with the `ANSI_QUOTES` SQL mode: double quotes delimit identifiers, not strings. */
  ansiQuotes?: boolean;
  /** The server runs with the `NO_BACKSLASH_ESCAPES` SQL mode: a backslash in a string is an ordinary character, and a quote is escaped by doubling it. */
  noBackslashEscapes?: boolean;
};

/** Every use the package does not recommend is asked for here, by name. An unknown name throws a `TypeError`. */
export type UnsafeUses = {
  /**
   * Expands an object not marked with `expand` into `key = value` pairs: `escape` expands it, and `format` expands it where a `SET` or `ON DUPLICATE KEY UPDATE` clause expects those pairs and writes it as a quoted string elsewhere.
   *
   * **Unsafe:** the object's keys become column names, so an object built from a request lets the client choose which columns the query changes. Mark each object to expand with `expand(value, { columns })` instead, which expands only the columns your code names.
   *
   * @deprecated A bridge for code written for 1.x, removed in a later major version: mark each object to expand with `expand(value, { columns })`.
   * @see https://github.com/mysqljs/sql-escaper#expandobjects
   */
  expandObjects?: boolean;
};

/**
 * How `escape` and `format` write values.
 *
 * Each call reads only the object's own properties, as they are at that call, unless the object is one `createOptions` returned, which holds the settings it read when it was created. A value of the wrong type or an unknown name throws a `TypeError`. The exceptions are `format` with no values or an empty array, and `toPositional` on a query without a placeholder, which only check that the options are an object, without reading them.
 *
 * @see https://github.com/mysqljs/sql-escaper#options
 */
export type EscapeOptions = {
  /** The timezone dates are written in: `'local'` (the default), `'Z'`, or an offset such as `'+02:00'`. */
  timezone?: Timezone;
  /** The SQL mode of the server that runs the query. */
  sqlMode?: SqlMode;
  /** Every use the package does not recommend is asked for here, by name. */
  unsafe?: UnsafeUses;
};

/** How `escapeId` quotes a name. Each call reads only the object's own properties, and a value that is not a boolean or an unknown name throws a `TypeError`. */
export type EscapeIdOptions = {
  /** Quotes a name that holds a dot as one identifier instead of one identifier per part. */
  forbidQualified?: boolean;
};

/** The unsafe use `expand` takes, asked for by name. An unknown name throws a `TypeError`. */
export type ExpandUnsafeUses = {
  /**
   * Expands every own key of the value instead of only the keys `columns` names.
   *
   * **Unsafe:** every key becomes a column name, so a value built from a request lets the client choose which columns the query reads or changes.
   *
   * @deprecated Name the columns to expand with `columns` instead.
   * @see https://github.com/mysqljs/sql-escaper#allcolumns
   */
  allColumns: true;
};

/**
 * Which keys of the value `expand` turns into columns: the ones `columns` names, or every own key with `unsafe: { allColumns: true }`. Giving neither or both throws a `TypeError`.
 *
 * It is read as strictly as the options of `escape`: only own properties count, and a value of the wrong type or an unknown name throws a `TypeError`.
 *
 * @see https://github.com/mysqljs/sql-escaper#expand
 */
export type ExpandOptions =
  | {
      /** The keys that become columns, in this order. A key the value lacks, or only inherits, is left out instead of set to `NULL`. */
      columns: readonly string[];
      /** Every use the package does not recommend is asked for here, by name. */
      unsafe?: { [Name in keyof ExpandUnsafeUses]?: false };
    }
  | {
      columns?: undefined;
      unsafe: ExpandUnsafeUses;
    };

/** How `arrayToList`, `objectToValues`, `dateToString`, and `temporalToString` write values. */
export type ValueOptions = Pick<EscapeOptions, 'timezone' | 'sqlMode'>;

/** Any object received as options, before its settings are read. */
export type OptionsObject = Readonly<Record<PropertyKey, unknown>>;

/** Which options a function takes and which removed ones it rejects by name, how its errors list the options, and an example of its options object. */
export type AcceptedOptions = {
  readonly names: number;
  readonly list: string;
  readonly example: string;
};

/** What `createOptions` read from the options once: the flags of the calls that take them, and which options were given. */
export type ResolvedOptions = {
  readonly flags: number;
  readonly names: number;
};

/**
 * An options object `createOptions` returned. Its settings, `sqlMode` and `unsafe` included, cannot be changed.
 *
 * @see https://github.com/mysqljs/sql-escaper#createoptions
 */
export type PreparedOptions<Options extends EscapeOptions | EscapeIdOptions> = {
  readonly [Name in keyof Options]: Options[Name] extends object | undefined
    ? Readonly<Options[Name]>
    : Options[Name];
};

/** Makes each name that `Accepted` does not hold a type error. */
type OnlyOptionsOf<Options, Accepted> = Options & {
  readonly [Name in Exclude<keyof Options, keyof Accepted>]: never;
};

/** Takes either the options of `escapeId` or those of the other functions, since none takes both. */
export type CreateOptions = {
  <Options extends EscapeIdOptions>(
    options: OnlyOptionsOf<Options, EscapeIdOptions>
  ): PreparedOptions<Options>;
  <Options extends EscapeOptions = Record<never, never>>(
    options?: OnlyOptionsOf<Options, EscapeOptions>
  ): PreparedOptions<Options>;
};

/** The methods `String` may call to turn an object into text, in the order it tries them. */
export type StringConversions = {
  readonly [Symbol.toPrimitive]?: unknown;
  readonly toString?: unknown;
  readonly valueOf?: unknown;
};

/** How far one SET or ON DUPLICATE KEY UPDATE clause has been read, from the end of its keyword up to `position`. */
export type SetListReader = {
  readonly setEnd: number;
  position: number;
  depth: number;
  sawContent: boolean;
  lastWasComma: boolean;
};

/** How MySQL and MariaDB may read the executable comments and optimizer hints of one query, up to `position`. */
export type CommentReader = {
  readonly sql: string;
  readonly modeFlags: number;
  readonly overlappingSlashes: number[];
  readonly stackedVersioned: boolean[];
  position: number;
  mySqlStates: number;
  mariaDbStates: number;
  conflictPosition: number;
  conflict: number;
  versionEnd: number;
  agreedEnd: number;
  strayCommentStart: number;
  nextOpener: number;
  stackedDepth: number;
  stackedSkippableDepth: number;
  stackedHintDepth: number;
  stackedMariaDbDepth: number;
  stacksWithMariaDbComment: boolean;
  stackedVersionEnd: number;
  stackedEnd: number;
  exposedPlaceholder: number;
};

/** What the checks for the ambiguous quotes of one query read as SQL, one array per reading they follow: from each position marked 1, that reading reaches the end of the query without a placeholder. */
export type AmbiguousQuoteChecks = {
  readonly sql: string;
  readonly modeFlags: number;
  readonly readWithCommentsAsSql: Uint8Array;
  readonly readWithBackslashEscapes: Uint8Array;
};
