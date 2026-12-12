import type { TemporalValue } from '../types.js';
import { writeDate } from './date.js';
import { escapeText } from './string.js';

const readText = (value: TemporalValue): string => {
  const text: unknown = value.toString();

  return typeof text === 'string' ? text : String(text);
};

export const writeTemporal = (
  value: TemporalValue,
  modeFlags: number
): string => {
  if (typeof value.epochMilliseconds === 'number')
    return writeDate(new Date(value.epochMilliseconds), modeFlags);

  if (value[Symbol.toStringTag] === 'Temporal.PlainDateTime')
    return escapeText(readText(value).replace('T', ' '), modeFlags);

  return escapeText(readText(value), modeFlags);
};
