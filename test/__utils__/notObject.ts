export const notObject = (path: string, received: string) => ({
  name: 'TypeError',
  message: `${path} must be an object, received ${received}`,
});
