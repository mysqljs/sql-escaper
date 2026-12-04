import type { EscapeOptions, TemporalValue } from '../types.js';
import {
  readOptions,
  rejectPositionalSettings,
  valueOptions,
} from '../options.js';
import { writeDate } from './date.js';
import { escapeText } from './string.js';

export const writeTemporal = (
  value: TemporalValue,
  modeFlags: number
): string => {
  if (typeof value.epochMilliseconds === 'number')
    return writeDate(new Date(value.epochMilliseconds), modeFlags);

  if (value[Symbol.toStringTag] === 'Temporal.PlainDateTime')
    return escapeText(value.toString().replace('T', ' '), modeFlags);

  return escapeText(value.toString(), modeFlags);
};

/** Writes a `Temporal` value as a quoted string: an instant in the timezone of the options, and a wall-clock value as it is. */
export const temporalToString: (
  value: TemporalValue,
  options?: Pick<EscapeOptions, 'timezone' | 'sqlMode'>
) => string = (value, options, positionalSqlMode?: unknown) => {
  if (positionalSqlMode !== undefined)
    rejectPositionalSettings(options, valueOptions);

  return writeTemporal(value, readOptions(options, valueOptions));
};
