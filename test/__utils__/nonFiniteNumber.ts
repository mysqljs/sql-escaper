export type NonFiniteNumber = 'NaN' | 'Infinity' | '-Infinity';

export const nonFiniteNumber = (number: NonFiniteNumber) => ({
  name: 'TypeError',
  message: `a value is the number ${number}, which has no SQL literal: pass a finite number, or null for no value`,
});
