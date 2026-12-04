import { format } from '../lib/index.mjs';
import { cases } from './cases.js';

const { sql, values } = cases[Number(process.env.CASE)];
const options = { unsafe: { expandObjects: true } };

for (let i = 0; i < 10_000; i++) format(sql, values, options);
