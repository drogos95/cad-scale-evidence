// SPDX-License-Identifier: Apache-2.0
// Report only a decision and public rule references. No measurement data goes to MCP.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { audit } from '../check/audit.mjs';

const base = fileURLToPath(new URL('../', import.meta.url));
const dir = join(base, 'evidence');
const image = join(dir, 'skills.v5');
const cli = join(base,'node_modules/@knolo/cli/bin/knolo.mjs');
const read = file => JSON.parse(readFileSync(file,'utf8'));
const routes = {
  DECLARED_MISMATCH: ['stale-header','declared mismatch'],
  INFERRED_SCALE: ['unitless','unitless calibration'],
  NEED_SECOND_DIRECTION: ['reversed','parallel controls'],
  NO_CONTROLS: ['reversed','parallel controls'],
  AXIS_CONFLICT: ['stretch','axis conflict stretching'],
  CONSISTENT_SCALE: ['boundary','tolerance boundary'],
  CONTROL_CONFLICT: ['boundary','tolerance boundary'],
};

function checkRule([id, query]) {
  const file = join(dir, id + '.receipt.json');
  const pin = read(join(dir, 'pin.json'));
  const call = action => JSON.parse(execFileSync(process.execPath,
    [cli, 'receipt', action, file, '--pack', image], { encoding:'utf8',timeout:15000,stdio:['ignore','pipe','pipe'] }));
  const v = call('verify');
  const citation = call('cite');
  assert.equal(v.ok, true);
  assert.equal(v.decision, 'allow');
  assert.equal(v.integrity, 'record-and-replay');
  assert.equal(v.byteSha256, pin.sha256);
  assert.equal(v.stateRoot, pin.stateRoot);
  assert.deepEqual(citation, read(join(dir, id+'.cite.json')));
  const result = read(file).receipt.queryResult;
  assert.deepEqual(result.plan.textQuery.terms.map(t => t.text), query.split(' '));
  assert.equal(result.hits.length, 1);
  return { query, objectId:result.hits[0].objectId, file:'evidence/'+id+'.receipt.json',
    receiptId:v.receiptId, bundleSha256:citation.bundleSha256, stateRoot:v.stateRoot };
}

try {
  if (process.argv.length !== 3) throw new Error('Usage: node tools/explain.mjs <measurements.json|->');
  const data = read(process.argv[2] === '-' ? 0 : process.argv[2]);
  const { status, mmPerDrawingUnit, findings } = audit(data);
  const codes = findings.map(f => f.code);
  const references = codes.map(code => ({code, ...checkRule(routes[code])}));
  console.log(JSON.stringify({status, mmPerDrawingUnit, references,
    scope:'Receipts verify the guidance retrieved. Measurements and the computed decision remain separate.'},null,2));
  process.exitCode = mmPerDrawingUnit === null ? 1 : 0;
} catch {
  console.error('No report issued. Check the JSON with check/scale.mjs and the pack with npm test.');
  process.exitCode = 2;
}
