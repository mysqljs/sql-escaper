export const withoutPrototype = (properties: object): Record<string, unknown> =>
  Object.assign(Object.create(null), properties);
