export const unknownUnsafeUse = (name: string, uses: string) => ({
  name: 'TypeError',
  message: `unsafe.${name} is not an unsafe use: the unsafe uses are ${uses}`,
});
