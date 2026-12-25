// SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { audit } from './audit.mjs';

const width = { id: 'w', from: [1, -1], to: [9, -1], known: 8000, unit: 'mm' };
const depth = { id: 'd', from: [-4, 0], to: [-4, 6], known: 6, unit: 'm' };
const controls = [width, depth];
const codes = r => r.findings.map(f => f.code);
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, [a, b].join(' vs '));

test('missing and unitless declarations produce a candidate, never a declared unit', () => {
  for (const input of [{ controls }, { controls, insunits: 0 }]) {
    const before = structuredClone(input);
    const r = audit(input);
    assert.equal(r.status, 'inferred');
    assert.equal(r.mmPerDrawingUnit, 1000);
    assert.equal(r.declaredMmPerDrawingUnit, null);
    assert.equal(r.insunits, input.insunits ?? null);
    assert.deepEqual(r.independentPair, ['w', 'd']);
    assert.deepEqual(input, before);
  }
});

test('preserve exact declaration where the measured median differs', () => {
  const sample = [width, { ...depth, known: 6.012 }];
  near(audit({ controls: sample }).mmPerDrawingUnit, 1001);
  const r = audit({ insunits: 6, controls: sample });
  assert.equal(r.status, 'consistent');
  assert.equal(r.mmPerDrawingUnit, 1000);
  near(r.controls[1].declaredGapPct, 0.2);
});

test('a scale mismatch wins even with just one reference', () => {
  const r = audit({ insunits: 4, controls: [width] });
  assert.equal(r.status, 'conflict');
  assert.equal(r.mmPerDrawingUnit, null);
  assert.equal(r.controls[0].declaredGapPct, 99900);
  assert.deepEqual(codes(r), ['DECLARED_MISMATCH', 'NEED_SECOND_DIRECTION']);
});

test('never average axis disagreement away', () => {
  const sample = [width, { ...depth, known: 6.6 }];
  for (const pair of [sample, [...sample].reverse()]) {
    const r = audit({ controls: pair });
    near(r.controlSpreadPct, 10);
    assert.equal(r.status, 'conflict');
    assert.equal(r.mmPerDrawingUnit, null);
    assert.deepEqual(codes(r), ['CONTROL_CONFLICT', 'AXIS_CONFLICT']);
  }
});

test('two individually acceptable measurements can still disagree with each other', () => {
  const r = audit({ insunits: 6, controls: [{ ...width, known: 7968 }, { ...depth, known: 6.024 }] });
  assert.equal(r.status, 'conflict');
  assert.ok(!codes(r).includes('DECLARED_MISMATCH'));
});

test('tolerance includes equality and rejects a larger gap', () => {
  const measure = known => audit({ controls: [{ ...width, known }, depth] });
  assert.equal(measure(8040).status, 'inferred');
  assert.equal(measure(8040.001).status, 'conflict');
});

test('a high outlier cannot be silently discarded by the median', () => {
  const diagonal = { id: 'third', from: [0, 0], to: [3, 4], known: 5.1, unit: 'm' };
  const r = audit({ controls: [...controls, diagonal] });
  assert.deepEqual(codes(r), ['CONTROL_CONFLICT']);
  assert.equal(r.mmPerDrawingUnit, null);
  near(audit({ controls: [...controls, { ...diagonal, known: 5.01 }] }).mmPerDrawingUnit, 1000);
});

test('a header, a single span, and a reversed span are insufficient', () => {
  const reversed = { ...width, id: 'back', from: width.to, to: width.from };
  for (const sample of [[], [width], [width, reversed]]) {
    const r = audit({ insunits: 6, controls: sample });
    assert.equal(r.status, 'insufficient');
    assert.equal(r.independentPair, null);
    assert.equal(r.mmPerDrawingUnit, null);
    assert.deepEqual(codes(r), [sample.length ? 'NEED_SECOND_DIRECTION' : 'NO_CONTROLS']);
  }
});

test('undirected 30-degree threshold and separation between non-first spans', () => {
  const ray = deg => {
    const t = deg * Math.PI / 180;
    return { id: String(deg), from: [0, 0], to: [Math.cos(t), Math.sin(t)], known: 1, unit: 'm' };
  };
  const check = (...angles) => audit({ controls: angles.map(ray) }).independentPair;
  assert.equal(check(0, 29.99), null);
  assert.equal(check(0, 150.01), null);
  assert.deepEqual(check(0, 150), ['0', '150']);
  assert.deepEqual(check(0, -20, 20), ['-20', '20']);
});

test('decimetres, inches and US survey foot retain distinct factors', () => {
  for (const [insunits, unit, expected] of [[14, 'dm', 100], [1, 'in', 25.4], [2, 'ft', 304.8], [10, 'yd', 914.4]]) {
    const sample = [{ ...width, known: 8, unit }, { ...depth, known: 6, unit }];
    assert.equal(audit({ controls: sample, insunits, tolerancePct: 0 }).mmPerDrawingUnit, expected);
  }
  const r = audit({ insunits: 21, controls: [{ ...width, known: 8, unit: 'ft' }], tolerancePct: 0.0001 });
  near(r.declaredMmPerDrawingUnit, 1200000 / 3937);
  assert.equal(r.status, 'conflict');
});

test('reject ambiguous fields, unsupported units, duplicate IDs and numeric errors', () => {
  for (const sample of [
    null, {}, { controls, insUnits: 4 }, { controls, insunits: 25 }, { controls, insunits: null },
    { controls, tolerancePct: -0.5 }, { controls, tolerancePct: 100 }, { controls: [width, width] },
    ...[{ known: '8' }, { id: '' }, { to: width.from }, { known: 0 }, { unit: 'constructor' },
        { to: [0, 3, 4] }, { to: [NaN, 0] }, { unit: 'm', known: Number.MAX_VALUE },
        { to: [Number.MAX_VALUE, 0], from: [-Number.MAX_VALUE, 0] }]
      .map(change => ({ controls: [{ ...width, ...change }] })),
  ]) assert.throws(() => audit(sample), TypeError);
});

test('CLI separates audit findings from invalid input on stdin', () => {
  const run = input => spawnSync(process.execPath, [fileURLToPath(new URL('scale.mjs', import.meta.url)), '-'],
    { input, encoding: 'utf8' });
  const ok = run(JSON.stringify({ controls }));
  assert.equal(ok.status, 0);
  assert.deepEqual(JSON.parse(ok.stdout), audit({ controls }));
  const stop = run('{"controls":[]}');
  assert.equal(stop.status, 1);
  assert.equal(JSON.parse(stop.stdout).status, 'insufficient');
  const invalid = run('{');
  assert.equal(invalid.status, 2);
  assert.equal(invalid.stdout, '');
  assert.equal(JSON.parse(invalid.stderr).error, 'Invalid JSON');
});
