export type Callee = (...args: never[]) => unknown;

export const callWith =
  (callee: Callee, ...args: unknown[]) =>
  () =>
    Reflect.apply(callee, undefined, args);
