import { migrationGuide } from './migrationGuide.ts';

export const columnsNotGiven = {
  name: 'TypeError',
  message: `argument options must name the columns to expand, such as { columns: ['name', 'email'] }, or ask for every own key with unsafe: { allColumns: true }, as the migration guide shows: ${migrationGuide}`,
};
