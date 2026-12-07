export const valuesNotArray = (received: string) => ({
  name: 'TypeError',
  message: `argument values must be an array, or undefined for no values, received ${received}`,
});
