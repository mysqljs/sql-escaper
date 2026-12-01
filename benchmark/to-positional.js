import { toPositional } from '../lib/index.mjs';
import { toPositionalCases } from './cases.js';

const { sql, values } = toPositionalCases[Number(process.env.CASE)];

for (let i = 0; i < 10_000; i++) toPositional(sql, values);
