import type { SqlValue } from '../../src/index.ts';

export const listsNotOneValue: {
  name: string;
  list: SqlValue;
  written: string;
}[] = [
  { name: 'an empty array', list: [], written: '' },
  { name: 'an array of two values', list: ['a', 'b'], written: "'a', 'b'" },
  { name: 'an empty Set', list: new Set(), written: '' },
  {
    name: 'a Set of two values',
    list: new Set(['a', 'b']),
    written: "'a', 'b'",
  },
  {
    name: 'an array holding only an array of two values',
    list: [[1, 2]],
    written: '(1, 2)',
  },
  {
    name: 'an array holding only an empty array',
    list: [[]],
    written: '()',
  },
  {
    name: 'a Set holding only a Set of two values',
    list: new Set([new Set([1, 2])]),
    written: '(1, 2)',
  },
];
