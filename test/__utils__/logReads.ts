const nameOf = (key: PropertyKey): string =>
  typeof key === 'symbol' ? `[${key.description}]` : String(key);

// The methods and the size of a Set read slots that a proxy of it lacks
const receiverOf = (target: object, receiver: unknown): unknown =>
  target instanceof Set ? target : receiver;

/** Returns the value behind a proxy that logs, under the name given, each read and call on it and each lookup of its keys or its prototype. */
export const logReads = <Value extends object>(
  value: Value,
  name: string,
  log: string[]
): Value =>
  new Proxy(value, {
    get: (target, key, receiver) => {
      const thisValue = receiverOf(target, receiver);

      log.push(`${name}: get ${nameOf(key)}`);

      const read: unknown = Reflect.get(target, key, thisValue);

      if (typeof read !== 'function') return read;

      return (...argumentList: unknown[]): unknown => {
        log.push(`${name}: call ${nameOf(key)}`);

        return Reflect.apply(read, thisValue, argumentList);
      };
    },
    has: (target, key) => {
      log.push(`${name}: has ${nameOf(key)}`);

      return Reflect.has(target, key);
    },
    getOwnPropertyDescriptor: (target, key) => {
      log.push(`${name}: own ${nameOf(key)}`);

      return Reflect.getOwnPropertyDescriptor(target, key);
    },
    ownKeys: (target) => {
      log.push(`${name}: own keys`);

      return Reflect.ownKeys(target);
    },
    getPrototypeOf: (target) => {
      log.push(`${name}: prototype`);

      return Reflect.getPrototypeOf(target);
    },
  });
