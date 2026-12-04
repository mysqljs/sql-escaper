/** Owned by every value `raw()` creates, holding its SQL, and shared through the global registry by the CommonJS build, the ESM build, and every installed copy. */
export const RAW_SYMBOL: unique symbol = Symbol.for('sql-escaper.raw');
