import { assert, describe, it } from 'poku';

describe('Exports: the package entry exports only what it documents', () => {
  it('should export the documented functions and the expand symbol, and nothing else', async () => {
    const entry = await import('../src/index.ts');
    const names = Object.keys(entry).sort();

    assert.deepStrictEqual(names, [
      'EXPAND_SYMBOL',
      'createOptions',
      'escape',
      'escapeId',
      'expand',
      'format',
      'isExpand',
      'prepare',
      'raw',
      'toPositional',
    ]);
  });
});
