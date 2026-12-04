import { migrationGuide } from './migrationGuide.ts';

export const stringifyObjectsRemoved = {
  name: 'TypeError',
  message: `stringifyObjects is not an option: an object not marked with expand() is written as a quoted string, as stringifyObjects: true wrote it, so leave the option out and mark each object to expand with expand(), or pass unsafe: { expandObjects: true } to keep expanding unmarked objects, as the migration guide shows: ${migrationGuide}`,
};
