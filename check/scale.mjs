// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs';
import { audit } from './audit.mjs';

try {
  if (process.argv.length !== 3) throw new Error('Usage: node check/scale.mjs <input.json|->');
  const input = readFileSync(process.argv[2] === '-' ? 0 : process.argv[2], 'utf8');
  const report = audit(JSON.parse(input));
  console.log(JSON.stringify(report, null, 2));
  process.exitCode = report.mmPerDrawingUnit === null ? 1 : 0;
} catch (error) {
  console.error(JSON.stringify({ error: error instanceof SyntaxError ? 'Invalid JSON' : error.message }));
  process.exitCode = 2;
}
