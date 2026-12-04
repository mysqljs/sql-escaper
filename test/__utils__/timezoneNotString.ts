export const timezoneNotString = (received: string) => ({
  name: 'TypeError',
  message: `timezone must be a string such as 'local', 'Z', or '+02:00', received ${received}`,
});
