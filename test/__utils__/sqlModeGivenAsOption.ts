import { migrationGuide } from './migrationGuide.ts';

export const sqlModeGivenAsOption = (name: string) => ({
  name: 'TypeError',
  message: `${name} is not an option: set it inside sqlMode, such as { sqlMode: { ${name}: true } }, as the migration guide shows: ${migrationGuide}`,
});
