import { withoutPrototype } from './withoutPrototype.ts';

export const withoutStringForm: {
  name: string;
  value: Record<string, unknown>;
}[] = [
  { name: 'an object without a prototype', value: withoutPrototype({}) },
  {
    name: 'a JSON object whose toString is not a function',
    value: JSON.parse('{"toString":"x"}'),
  },
];
