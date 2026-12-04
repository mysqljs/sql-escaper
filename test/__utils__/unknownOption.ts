export const unknownOption = (name: string, options: string) => ({
  name: 'TypeError',
  message: `${name} is not an option: the options are ${options}`,
});
