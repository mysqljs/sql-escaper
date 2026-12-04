import type { SqlMode } from './types.js';

export const sqlModeFlag = {
  ansiQuotes: 1,
  noBackslashEscapes: 2,
} as const;

/** Not SQL modes: what a scan does at an ambiguous quote instead of throwing. `reportAmbiguousQuote` returns the bitwise NOT of its position, `reportAmbiguousCommentEnd` returns the bitwise NOT of the opener of a MariaDB comment that holds one and ends right before `*` only when that quote is read in the given mode, and `readAmbiguousQuoteInMode`, which takes precedence, reads on as a server in the given mode does. */
export const scanFlag = {
  reportAmbiguousQuote: 4,
  readAmbiguousQuoteInMode: 8,
  reportAmbiguousCommentEnd: 16,
} as const;

/** Not SQL modes either: the options of the call. `stringifyObjectsGiven` is set when `stringifyObjects` is `true` or `false`, and `utcOffset` writes dates at the offset held in the bits from `negativeOffset` up instead of local time. */
export const optionFlag = {
  stringifyObjects: 32,
  stringifyObjectsGiven: 64,
  utcOffset: 128,
  negativeOffset: 256,
  forbidQualified: 1 << 23,
} as const;

const sqlModeFlags = sqlModeFlag.ansiQuotes | sqlModeFlag.noBackslashEscapes;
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
  sqlModeByFlags[modeFlags & sqlModeFlags];

/** Holds an offset of up to 99 hours and 99 minutes, as `timezoneOffsetOf` reads it back. */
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
