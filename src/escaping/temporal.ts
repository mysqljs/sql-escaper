import type { SqlMode, TemporalValue, Timezone } from '../types.js';
import { toModeFlags } from '../mode-flags.js';
import { writeDate } from './date.js';
import { escapeText } from './string.js';

export const writeTemporal = (
  value: TemporalValue,
  timezone: Timezone | undefined,
  modeFlags: number
): string => {
  if (typeof value.epochMilliseconds === 'number')
    return writeDate(
      new Date(value.epochMilliseconds),
      timezone || 'local',
      modeFlags
    );

  if (value[Symbol.toStringTag] === 'Temporal.PlainDateTime')
    return escapeText(`${value.toString()}`.replace('T', ' '), modeFlags);

  return escapeText(`${value.toString()}`, modeFlags);
};

export const temporalToString = (
  value: TemporalValue,
  timezone?: Timezone,
  sqlMode?: SqlMode
): string => writeTemporal(value, timezone, toModeFlags(sqlMode));
