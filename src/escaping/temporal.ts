import type { TemporalValue } from '../types.js';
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
