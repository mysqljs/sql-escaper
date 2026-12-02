import type { SqlValue } from '../../src/index.ts';
import { raw } from '../../src/index.ts';

export const listsOfOneValue: {
  name: string;
  list: SqlValue;
  written: string;
}[] = [
  { name: 'an array of one value', list: ['a'], written: "'a'" },
  { name: 'a Set of one value', list: new Set(['a']), written: "'a'" },
  {
    name: 'an array holding only an array of one value',
    list: [[1]],
    written: '(1)',
  },
  { name: 'an array of one null', list: [null], written: 'NULL' },
  { name: 'an array of one raw value', list: [raw('NOW()')], written: 'NOW()' },
];
