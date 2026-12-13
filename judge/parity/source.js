import { Buffer } from 'node:buffer';

const identifierName = /^[A-Za-z_$][\w$]*$/;
const wellKnownPrefix = 'Symbol.';

const symbolSource = (symbol) => {
  const key = Symbol.keyFor(symbol);

  if (key !== undefined) return `Symbol.for(${JSON.stringify(key)})`;
  if (symbol.description === undefined) return 'Symbol()';
  if (Symbol[symbol.description.slice(wellKnownPrefix.length)] === symbol)
    return symbol.description;

  return `Symbol(${JSON.stringify(symbol.description)})`;
};

const keySource = (key) => {
  if (typeof key === 'symbol') return `[${symbolSource(key)}]`;

  return identifierName.test(key) ? key : JSON.stringify(key);
};

const plainObjectSource = (object) => {
  const keys = Reflect.ownKeys(object);

  if (keys.length === 0) return '{}';

  const entries = keys.map(
    (key) => `${keySource(key)}: ${sourceOf(object[key])}`
  );

  return `{ ${entries.join(', ')} }`;
};

const objectSource = (value) => {
  if (value === null) return 'null';
  if (Array.isArray(value)) return `[${value.map(sourceOf).join(', ')}]`;
  if (value instanceof Date)
    return Number.isNaN(value.getTime())
      ? 'new Date(Number.NaN)'
      : `new Date(${JSON.stringify(value.toISOString())})`;
  if (Buffer.isBuffer(value)) return `Buffer.from([${value.join(', ')}])`;
  if (Object.getPrototypeOf(value) === Uint8Array.prototype)
    return `new Uint8Array([${value.join(', ')}])`;
  if (value instanceof Map)
    return `new Map([${Array.from(
      value,
      ([key, item]) => `[${sourceOf(key)}, ${sourceOf(item)}]`
    ).join(', ')}])`;
  if (value instanceof Set)
    return `new Set(${objectSource(Array.from(value))})`;
  if (value instanceof String)
    return `new String(${JSON.stringify(String(value))})`;
  if (value instanceof Number || value instanceof Boolean)
    return `new ${value.constructor.name}(${sourceOf(value.valueOf())})`;
  if (Object.getPrototypeOf(value) === Object.prototype)
    return plainObjectSource(value);

  throw new TypeError(
    `a corpus value of kind ${Object.prototype.toString.call(value)} needs a source written by hand`
  );
};

/** Writes a value as the JavaScript that creates it, for the reproductions the check prints. */
export const sourceOf = (value) => {
  switch (typeof value) {
    case 'string':
      return JSON.stringify(value);
    case 'number':
      return Object.is(value, -0) ? '-0' : String(value);
    case 'bigint':
      return `${value}n`;
    case 'symbol':
      return symbolSource(value);
    case 'function':
      return value.toString();
    case 'object':
      return objectSource(value);
    default:
      return String(value);
  }
};

/** Writes a call with its arguments, leaving out the trailing ones left undefined, as a call that omits them reads them. */
export const callSource = (name, argumentSources) => {
  let length = argumentSources.length;

  while (length > 0 && argumentSources[length - 1] === 'undefined') length--;

  return `${name}(${argumentSources.slice(0, length).join(', ')})`;
};
