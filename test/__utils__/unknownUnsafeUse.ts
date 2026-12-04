export const unknownUnsafeUse = (name: string) => ({
  name: 'TypeError',
  message: `unsafe.${name} is not an unsafe use: there is none to turn on, so leave unsafe out`,
});
