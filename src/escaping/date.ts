import type { EscapeOptions } from '../types.js';
import { optionFlag, timezoneOffsetOf } from '../mode-flags.js';
import {
  readOptions,
  rejectPositionalSettings,
  valueOptions,
} from '../options.js';
import { escapeText } from './string.js';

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

export const writeDate = (date: Date, modeFlags: number): string => {
  if (Number.isNaN(date.getTime())) return 'NULL';

  let year: number;
  let month: number;
  let day: number;
  let hour: number;
  let minute: number;
  let second: number;
  let millisecond: number;

  if ((modeFlags & optionFlag.utcOffset) === 0) {
    year = date.getFullYear();
    month = date.getMonth() + 1;
    day = date.getDate();
    hour = date.getHours();
    minute = date.getMinutes();
    second = date.getSeconds();
    millisecond = date.getMilliseconds();
  } else {
    const timezoneOffsetMinutes = timezoneOffsetOf(modeFlags);
    let time = date.getTime();

    if (timezoneOffsetMinutes !== 0) time += timezoneOffsetMinutes * 60000;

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

/** Writes a date as a quoted `YYYY-MM-DD HH:mm:ss.sss` string, or `NULL` for an invalid date. */
export const dateToString: (
  date: Date,
  options?: Pick<EscapeOptions, 'timezone' | 'sqlMode'>
) => string = (date, options, positionalSqlMode?: unknown) => {
  if (positionalSqlMode !== undefined)
    rejectPositionalSettings(options, valueOptions);

  return writeDate(date, readOptions(options, valueOptions));
};
