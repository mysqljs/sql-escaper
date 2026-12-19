import type { SqlMode } from './types.js';

export const sqlModeFlag = {
  ansiQuotes: 1,
  noBackslashEscapes: 2,
} as const;

/** Not SQL modes: how a scan reads what servers read differently. At an ambiguous quote, `reportAmbiguousQuote` returns the bitwise NOT of its position instead of throwing, `reportAmbiguousCommentEnd` returns the bitwise NOT of the opener of a MariaDB comment that holds one and ends right before `*` only when that quote is read in the given mode, and `readAmbiguousQuoteInMode`, which takes precedence, reads on as a server in the given mode does. `skipDollarQuotedText` has a placeholder search read past dollar-quoted text as MySQL 8.1 and later do, and return the bitwise NOT of the `$` from which servers read the rest of the query differently, and has the servers' reading of the query that toPositional returns read MySQL as those versions do, and as older ones without it. `positionalReading` reads the executable comments as toPositional does: a comment reader keeps only the conflicts toPositional cannot read past, and a placeholder that a server reads after a comment ends inside quotes or a line comment may be a name or any `?`. `readPastPartingOverlap` has such a reader keep no end of a comment that format reads as the start of another. `rejectReadByServers` has the check for a placeholder past a hidden `*\/` throw for one that only the servers' own reading reads, and under `positionalReading` keep one past such a `*\/` in dollar-quoted text that format does not fill, and under `noBackslashEscapes` read past such a `*\/` in the default mode too. `rejectPastLaterOverlap` has that check also find one that a reading which passed such a `*\/` reads past a later `*\/*` or `/*\/`. `rejectPastDollarStop` has toPositional's search of a masked query throw for a placeholder past a `$` from which servers read the rest of the query differently, where it would read no further, and under `noBackslashEscapes` has that check read past the `$` in the default mode too. */
export const scanFlag = {
  reportAmbiguousQuote: 4,
  readAmbiguousQuoteInMode: 8,
  reportAmbiguousCommentEnd: 16,
  skipDollarQuotedText: 1 << 24,
  positionalReading: 1 << 25,
  readPastPartingOverlap: 1 << 26,
  rejectReadByServers: 1 << 27,
  rejectPastDollarStop: 1 << 28,
  rejectPastLaterOverlap: 1 << 29,
} as const;

/** Not SQL modes either: the options of the call. `utcOffset` writes dates at the offset held in the bits from `negativeOffset` up instead of local time. */
export const optionFlag = {
  expandObjects: 32,
  toSqlString: 64,
  utcOffset: 128,
  negativeOffset: 256,
  qualifiedNames: 1 << 23,
} as const;

const sqlModeMask = sqlModeFlag.ansiQuotes | sqlModeFlag.noBackslashEscapes;
const offsetHoursShift = 9;
const offsetMinutesShift = 16;
const offsetFieldMask = 127;

const sqlModeByFlags: readonly (Readonly<SqlMode> | undefined)[] = [
  undefined,
  Object.freeze({ ansiQuotes: true, noBackslashEscapes: false }),
  Object.freeze({ ansiQuotes: false, noBackslashEscapes: true }),
  Object.freeze({ ansiQuotes: true, noBackslashEscapes: true }),
];

export const sqlModeOf = (modeFlags: number): Readonly<SqlMode> | undefined =>
  sqlModeByFlags[modeFlags & sqlModeMask];

/** Holds an offset of up to 23 hours and 59 minutes, as `timezoneOffsetOf` reads it back. */
export const utcOffsetFlags = (
  negative: boolean,
  hours: number,
  minutes: number
): number =>
  optionFlag.utcOffset |
  (negative ? optionFlag.negativeOffset : 0) |
  (hours << offsetHoursShift) |
  (minutes << offsetMinutesShift);

/** The offset in minutes, in the floating-point arithmetic dates have always been written with: an offset such as `+00:31` comes out a fraction off a whole minute. */
export const timezoneOffsetOf = (modeFlags: number): number =>
  ((modeFlags & optionFlag.negativeOffset) === 0 ? 1 : -1) *
  (((modeFlags >>> offsetHoursShift) & offsetFieldMask) +
    ((modeFlags >>> offsetMinutesShift) & offsetFieldMask) / 60) *
  60;
