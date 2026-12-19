export const missingValuesAt = (position: number, given: string) => ({
  name: 'TypeError',
  message: `argument sql has a placeholder at position ${position}, but argument values is ${given}: pass an object that holds the value of each placeholder`,
});
