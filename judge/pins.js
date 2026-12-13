import { readFile, writeFile } from 'node:fs/promises';

export const isRecordOf = (value, isItem) =>
  typeof value === 'object' &&
  value !== null &&
  !Array.isArray(value) &&
  Object.values(value).every(isItem);

/** Reads what a file of pinned counts holds, or says why it cannot: `name` names the file, and `shape` describes what it must hold. */
export const readPins = async (file, name, isPinned, shape) => {
  let text;

  try {
    text = await readFile(file, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT')
      return { pinned: undefined, problem: `${name} is missing` };

    throw error;
  }

  let pinned;

  try {
    pinned = JSON.parse(text);
  } catch {
    pinned = undefined;
  }

  return isPinned(pinned)
    ? { pinned, problem: undefined }
    : { pinned: undefined, problem: `${name} is not ${shape}` };
};

/** Returns each key whose value differs between the pinned and the counted map, reading a key one of them lacks as `absent` there. */
export const findChanged = (pinned, counted, absent) =>
  Array.from(new Set([...pinned.keys(), ...counted.keys()]), (key) => ({
    key,
    pinned: pinned.get(key) ?? absent,
    counted: counted.get(key) ?? absent,
  })).filter((change) => change.pinned !== change.counted);

export const writePins = (file, counts) =>
  writeFile(file, `${JSON.stringify(counts, null, 2)}\n`);
