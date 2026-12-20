import type { EXPAND_SYMBOL } from './expand-symbol.js';
import type { RAW_SYMBOL } from './raw-symbol.js';

/** SQL written as it is, created by `raw`. */
export type Raw = {
  readonly [RAW_SYMBOL]: string;
  /** Returns the SQL, for code that reads it outside this package. */
  toSqlString(): string;
};

/** Any object with a `toSqlString` method, which `format` and `escape` call only with the unsafe use `toSqlString`. */
export type SqlStringObject = {
  toSqlString(sqlMode?: Readonly<SqlMode>): unknown;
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
  /**
   * Writes any object that has a `toSqlString` method as the SQL the method returns, without escaping, as a value created by `raw` is written. The method receives the SQL mode of the call, or `undefined` when no mode is on.
   *
   * **Unsafe:** the method is looked up through the object's prototype chain, so code that sets a function on `Object.prototype.toSqlString` makes every plain object, such as a request body parsed from JSON, write the SQL that function returns. Wrap the SQL with `raw(value.toSqlString())` instead, which writes only that value as SQL.
   *
   * @deprecated A bridge for code written for 1.x, removed in a later major version: wrap the SQL with `raw(value.toSqlString())`.
   * @see https://github.com/mysqljs/sql-escaper#tosqlstring
   */
  toSqlString?: boolean;
  /**
   * Splits a name bound to `??`, given to `escapeId`, or written as a key of an expanded object, on each dot into qualified parts: `'app.users'` becomes `` `app`.`users` `` instead of `` `app.users` ``.
   *
   * **Unsafe:** a name or a key taken from a request can hold a dot and name a column of another table, or a table of another database. Write the qualified name in the query as `??.??`, or quote each part with `escapeId`, instead.
   *
   * @deprecated A bridge for code written for 1.x, removed in a later major version: write a qualified name as `??.??`, or quote each part with `escapeId`.
   * @see https://github.com/mysqljs/sql-escaper#qualifiednames
   */
  qualifiedNames?: boolean;
};

/**
 * How `escape`, `format`, and `compile` write values.
 *
 * Each call reads only the object's own properties, as they are at that call, unless the object is one `createOptions` returned, which holds the settings it read when it was created. A value of the wrong type or an unknown name throws a `TypeError`. The exceptions are `format` with no values or an empty array, and `toPositional` on a query without a placeholder, which only check that the options are an object, without reading them.
 *
 * @see https://github.com/mysqljs/sql-escaper#options
 */
export type EscapeOptions = {
  /** The timezone dates are written in: `'local'` (the default), `'Z'`, or a UTC offset from `-23:59` to `+23:59` written as `'+02'`, `'+0200'`, or `'+02:00'`. Any other string throws a `TypeError`. */
  timezone?: Timezone;
  /** The SQL mode of the server that runs the query. */
  sqlMode?: SqlMode;
  /** Every use the package does not recommend is asked for here, by name. */
  unsafe?: UnsafeUses;
};

/** How `escapeId` quotes a name. Each call reads only the object's own properties, and a value of the wrong type or an unknown name throws a `TypeError`. */
export type EscapeIdOptions = {
  /** Every use the package does not recommend is asked for here, by name. */
  unsafe?: Pick<UnsafeUses, 'qualifiedNames'>;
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

/**
 * The `code` of every error the package throws, each one a `TypeError`, by who has to fix what:
 *
 * - `ERR_SQL_ESCAPER_INVALID_ARGUMENT`: an argument or an option of the call is wrong, so the call fails whatever the data.
 * - `ERR_SQL_ESCAPER_INVALID_VALUE`: a value has no SQL form, anywhere or where it was placed.
 * - `ERR_SQL_ESCAPER_AMBIGUOUS_SQL`: a position in the SQL text is one that servers or SQL modes would read differently, or one where the value would change how the text around it is read.
 *
 * An error thrown by the caller's own code, such as a `toString` method, passes through as it is, with no code.
 *
 * @see https://github.com/mysqljs/sql-escaper#errors
 */
export type ErrorCode =
  | 'ERR_SQL_ESCAPER_INVALID_ARGUMENT'
  | 'ERR_SQL_ESCAPER_INVALID_VALUE'
  | 'ERR_SQL_ESCAPER_AMBIGUOUS_SQL';

/** Any object received as options, before its settings are read. */
export type OptionsObject = Readonly<Record<PropertyKey, unknown>>;

/** Which options and unsafe uses a function takes, and how its errors list them. */
export type AcceptedOptions = {
  readonly names: number;
  readonly list: string;
  readonly uses: string;
};

/** What `createOptions` read from the options once: the flags of the calls that take them, and which options and unsafe uses were given. */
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

/** Takes either the options of `escapeId` or those of the other functions, which share only the unsafe use `qualifiedNames` with it. */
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

/** The built-ins that tell a Date, a Set, or a Map from a value that only passes for one, and the checks that refuse such a value. */
export type ImitationChecks = {
  readonly dateGetTime: (this: Date) => number;
  readonly setSize: (this: object) => number;
  readonly setValues: (this: object) => unknown;
  readonly mapEntries: (this: object) => unknown;
  readonly mapHas: (this: object, key?: unknown) => boolean;
  readonly mapGet: (this: object, key?: unknown) => unknown;
  readonly passesFor: (subject: string, builtIn: string) => string;
  readonly reject: (builtIn: string) => never;
  readonly isRefusalBy: (
    error: unknown,
    method: (this: object, key?: unknown) => unknown,
    value: object
  ) => boolean;
  readonly isRefusedAsSet: (error: unknown, set: object) => boolean;
  readonly isRefusedAsMap: (error: unknown, map: object) => boolean;
  readonly timeOfDate: (date: Date) => number;
  readonly valuesOf: (set: Set<SqlValue>) => SqlValue[];
  readonly isSetNotOneValue: (set: Set<SqlValue>) => boolean;
};

/**
 * A query `compile` read once, which writes it with each array of values it is given.
 *
 * @see https://github.com/mysqljs/sql-escaper#compile
 */
export type QueryPlan = {
  /** Writes the query with the values, as `format` writes it with the same values and the options `compile` read, or throws the error `format` throws for them. */
  readonly format: (values?: SqlValue[]) => string;
};

/** The characters around a placeholder that decide whether the text written there starts a comment, as codes: `NaN` past either end of the query. */
export type PlaceholderSurroundings = {
  readonly secondBefore: number;
  readonly before: number;
  readonly next: number;
  readonly afterNext: number;
};

/**
 * How `compile` read one query, so a plan writes it without reading the text again.
 *
 * The query alternates fixed text and placeholders: `starts` holds where each placeholder starts, `kinds` its kind and what the SET checks read around it, `commentPlaces` where it sits among the executable comments, `surroundings` the four characters around it, and `chunks` the fixed text before each placeholder and after the last. `ambiguousQuote` is where a scan under `noBackslashEscapes` stops, or -1, `ambiguousQuotePastOverlaps` the first such quote that a server reads as SQL past a point where it ends a comment and format reads the start of another, when a placeholder follows the quote in either mode, or -1, and `firstValueAtDollarQuotedText` the index of the first placeholder whose value servers would read differently around dollar-quoted text, or `placeholderCount`. The fields from `commentReader` on are kept or computed for the first value that needs them.
 */
export type SegmentMap = {
  readonly sql: string;
  readonly modeFlags: number;
  readonly firstExecutableCommentOpener: number;
  readonly placeholderCount: number;
  readonly starts: Int32Array;
  readonly kinds: Uint8Array;
  readonly commentPlaces: Uint8Array;
  readonly surroundings: Float64Array;
  readonly chunks: readonly string[];
  readonly ambiguousQuote: number;
  readonly ambiguousQuotePastOverlaps: number;
  readonly firstValueAtDollarQuotedText: number;
  readonly conflict: number;
  readonly conflictPosition: number;
  commentReader: CommentReader | undefined;
  setKeyword: number;
  setListPlacementAt: ((index: number) => number) | undefined;
  columnValueAt: ((index: number) => number) | undefined;
  commentClosesBeforeAt: ((index: number) => number) | undefined;
};

/** How far one SET or ON DUPLICATE KEY UPDATE clause has been read, from the end of its keyword up to `position`. */
export type SetListReader = {
  readonly setEnd: number;
  position: number;
  depth: number;
  sawContent: boolean;
  lastWasComma: boolean;
};

/** How far one SET or ON DUPLICATE KEY UPDATE clause has been read for the values of its assignments, from the end of its keyword up to `position`, and the part of its assignment that `position` is in. */
export type AssignmentReader = {
  readonly setEnd: number;
  position: number;
  depth: number;
  part: number;
};

/** How far the SET and ON DUPLICATE KEY UPDATE keywords of one query have been searched: `setIndex` ends the last one up to the placeholder placed last, and `nextSetIndex` the one after it. */
export type SetListSearch<Reader = SetListReader> = {
  readonly sql: string;
  readonly modeFlags: number;
  setIndex: number;
  nextSetIndex: number;
  list: Reader | undefined;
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
  stackedEnd: number;
  exposedPlaceholder: number;
};

/** How MySQL 8.1 and later read the dollar-quoted text of one query, up to `position`: `textStart` and `textEnd` bound the last text read, and `divergence` is the first point from which servers read the rest of the query differently, or -1, with the location it gives the placeholders from there. */
export type DollarQuoteReader = {
  readonly sql: string;
  readonly scanFlags: number;
  position: number;
  nextTag: number;
  textStart: number;
  textEnd: number;
  divergence: number;
  divergenceLocation: number;
};

/** Where `$tag$` occurs in a query, for one tag: `positions` holds the `$` that starts each occurrence, in order, and `next` the index of the first one a later search for the end of that tag's text can still take. */
export type DollarTagOccurrences = {
  readonly positions: number[];
  next: number;
};

/** What format and the servers read past the hidden comment ends of one comment reader: the first placeholder that a server reads there, or -1, and the readings of both families, kept from one end to the next. `readingsAt` holds MySQL's at each position and MariaDB's from `sql.length + 2` on: in the low 16 bits the readings that reached the position from every end read so far, none of which reached a placeholder, and in the high 16 bits those not yet followed. `occurrencesByTag` serves MySQL's dollar-quoted text that starts at `tagsReadFrom` or later. From `2 * (sql.length + 2)` on, `readingsAt` holds format's searches past the ends, in four parts of `sql.length`: of the query and of `plainMariaDbReading`, the query with each `/*M!` read as the plain comment that MySQL reads, under `noBackslashEscapes` and then without it. At each position a part holds the search that first read it, by its index in `formatFound` plus one, and `formatFound` holds what each search found. `marks`, when set, holds what the servers read of the query that toPositional returns, as `serverReading.search` marks it. */
export type ServerReadings = {
  placeholder: number;
  readonly readingsAt: Uint32Array;
  occurrencesByTag: Map<string, DollarTagOccurrences> | undefined;
  tagsReadFrom: number;
  plainMariaDbReading: string | undefined;
  readonly formatFound: number[];
  marks: Uint8Array | undefined;
};

/** What the checks for the ambiguous quotes of one query read as SQL, one array per reading they follow: from each position marked 1, that reading reaches the end of the query without a placeholder. `maskedWithBackslashEscapes` holds the query as a server that reads backslash escapes reads it past the end of a comment right before `*` or `/`, with that slash blanked. */
export type AmbiguousQuoteChecks = {
  readonly sql: string;
  readonly modeFlags: number;
  readonly maskedWithBackslashEscapes: string;
  readonly readWithCommentsAsSql: Uint8Array;
  readonly readWithBackslashEscapes: Uint8Array;
  readonly readMaskedWithBackslashEscapes: Uint8Array;
  readWithPlainMariaDbComments: Uint8Array | undefined;
  /** The first `$` at which the search stopped, from which servers read the rest of the query differently, or -1. */
  dollarStop: number;
  /** The first quote after an odd number of backslashes at which the search stopped, or -1. */
  quoteStop: number;
};
