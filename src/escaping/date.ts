import type { SqlMode, Timezone } from '../types.js';
import { toModeFlags } from '../mode-flags.js';
import { escapeText } from './string.js';

const regex = {
  timezone: /([+\-\s])(\d\d):?(\d\d)?/,
} as const;

const pad2 = (value: number): string => (value < 10 ? '0' + value : '' + value);

const pad3 = (value: number): string =>
  value < 10 ? '00' + value : value < 100 ? '0' + value : '' + value;

const pad4 = (value: number): string =>
  value < 10
    ? '000' + value
    : value < 100
      ? '00' + value
      : value < 1000
        ? '0' + value
        : '' + value;

const convertTimezone = (timezone: Timezone): number | false => {
  if (timezone === 'Z') return 0;

  const timezoneMatch = timezone.match(regex.timezone);

  if (timezoneMatch)
    return (
      (timezoneMatch[1] === '-' ? -1 : 1) *
      (Number.parseInt(timezoneMatch[2]!, 10) +
        (timezoneMatch[3] ? Number.parseInt(timezoneMatch[3], 10) : 0) / 60) *
      60
    );

  return false;
};

export const writeDate = (
  date: Date,
  timezone: Timezone,
  modeFlags: number
): string => {
  if (Number.isNaN(date.getTime())) return 'NULL';

  let year: number;
  let month: number;
  let day: number;
  let hour: number;
  let minute: number;
  let second: number;
  let millisecond: number;

  if (timezone === 'local') {
    year = date.getFullYear();
    month = date.getMonth() + 1;
    day = date.getDate();
    hour = date.getHours();
    minute = date.getMinutes();
    second = date.getSeconds();
    millisecond = date.getMilliseconds();
  } else {
    const timezoneOffsetMinutes = convertTimezone(timezone);
    let time = date.getTime();

    if (timezoneOffsetMinutes !== false && timezoneOffsetMinutes !== 0)
      time += timezoneOffsetMinutes * 60000;

    const adjustedDate = new Date(time);

    year = adjustedDate.getUTCFullYear();
    month = adjustedDate.getUTCMonth() + 1;
    day = adjustedDate.getUTCDate();
    hour = adjustedDate.getUTCHours();
    minute = adjustedDate.getUTCMinutes();
    second = adjustedDate.getUTCSeconds();
    millisecond = adjustedDate.getUTCMilliseconds();
  }

  return escapeText(
    pad4(year) +
      '-' +
      pad2(month) +
      '-' +
      pad2(day) +
      ' ' +
      pad2(hour) +
      ':' +
      pad2(minute) +
      ':' +
      pad2(second) +
      '.' +
      pad3(millisecond),
    modeFlags
  );
};

export const dateToString = (
  date: Date,
  timezone: Timezone,
  sqlMode?: SqlMode
): string => writeDate(date, timezone, toModeFlags(sqlMode));
