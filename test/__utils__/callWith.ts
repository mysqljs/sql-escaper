export type Callee = (...argumentList: never[]) => unknown;

export const callWith =
  (callee: Callee, ...argumentList: unknown[]) =>
  () =>
    Reflect.apply(callee, undefined, argumentList);
