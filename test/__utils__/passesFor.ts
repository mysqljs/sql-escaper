const messages = {
  Date: 'a value passes for a Date but is not one, such as an object that names Date in Symbol.toStringTag: pass a real Date',
  Set: 'a value passes for a Set but is not one, such as an object that only inherits from Set.prototype: pass a real Set',
  Map: 'a value passes for a Map but is not one, such as an object that only inherits from Map.prototype: pass a real Map',
  'argument Map':
    'argument value passes for a Map but is not one, such as an object that only inherits from Map.prototype: pass a real Map',
} as const;

export const passesFor = (kind: keyof typeof messages) => ({
  name: 'TypeError',
  message: messages[kind],
});
