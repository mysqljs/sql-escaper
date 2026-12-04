export const unknownSqlMode = (name: string) => ({
  name: 'TypeError',
  message: `sqlMode.${name} is not a SQL mode: the SQL modes are ansiQuotes and noBackslashEscapes`,
});
