export const placeholderNextToDollarSignAt = (position: number) => ({
  name: 'TypeError',
  message: `argument sql has a placeholder at position ${position} next to a $, to a name that holds one, or to a dot right before one, so its value could decide whether MySQL 8.1 and later start dollar-quoted text there: separate them with a space or parentheses`,
});
