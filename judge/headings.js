import { readFile } from 'node:fs/promises';

const heading = /^#{1,6} (.+)$/gm;

/** Returns the headings of the migration guide, the names the checks give its entries. */
export const readGuideHeadings = async () => {
  const guide = await readFile(
    new URL('../MIGRATION.md', import.meta.url),
    'utf8'
  );

  return new Set(Array.from(guide.matchAll(heading), (match) => match[1]));
};
