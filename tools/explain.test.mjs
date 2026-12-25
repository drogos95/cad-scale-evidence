// SPDX-License-Identifier: Apache-2.0
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';

const run = input => spawnSync(process.execPath, [fileURLToPath(new URL('./explain.mjs',import.meta.url)), '-'],
  {input:JSON.stringify(input),encoding:'utf8',timeout:30000});

test('explanation for an unseen span with two problems omits names and endpoints', () => {
  const input = {insunits:4, controls:[{id:'private-control-name',from:[35781,6],to:[35789,6],known:8,unit:'m'}]};
  const out = run(input);
  assert.equal(out.status,1);
  assert(!out.stdout.includes('35781') && !out.stdout.includes('private-control-name'));
  const report = JSON.parse(out.stdout);
  assert.equal(report.mmPerDrawingUnit,null);
  assert.deepEqual(report.references.map(r => r.query),['declared mismatch','parallel controls']);
});

test('every demonstration issues a reference for each finding', () => {
  for (const [id, status, count] of [['unitless',0,1],['stale-header',1,1],['stretch',1,2],['reversed',1,1],['boundary',0,1]]) {
    const out = run(JSON.parse(readFileSync(new URL('../examples/'+id+'.json',import.meta.url),'utf8')));
    assert.equal(out.status,status);
    const report = JSON.parse(out.stdout);
    assert.equal(report.references.length,count);
    assert(report.references.some(r => r.file === 'evidence/'+id+'.receipt.json'));
  }
});

test('refuse invalid input without leaking the invalid field', () => {
  const out = run({sensitiveField:5});
  assert.equal(out.status,2);
  assert.equal(out.stdout,'');
  assert(!out.stderr.includes('sensitiveField'));
});
