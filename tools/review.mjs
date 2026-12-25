// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { audit } from '../check/audit.mjs';
import { session } from './session.mjs';

const base = fileURLToPath(new URL('../', import.meta.url));
const scratch = mkdtempSync(join(tmpdir(), 'cad-scale-'));
const env = { ...process.env, HOME: scratch, USERPROFILE: scratch, GROK_HOME: join(scratch, '.grok') };
const dest = join(base, 'evidence');
const build = process.argv.includes('--build');
const parse = file => JSON.parse(readFileSync(file, 'utf8'));
const record = (file, value) => writeFileSync(file, JSON.stringify(value, null, 2) + '\n');
function run(which, ...args) {
  const script = which === 'box' ? 'box/bin/knolo-box.mjs' : 'cli/bin/knolo.mjs';
  const stdout = execFileSync(process.execPath, [join(base, 'node_modules/@knolo', script), ...args],
    { cwd: scratch, env, encoding: 'utf8', timeout: 25000, stdio: ['ignore', 'pipe', 'pipe'] });
  return JSON.parse(stdout);
}
const cli = (...args) => run('cli', ...args);
const cases = [
  // fixture, expected status and scale, finding, evidence path, query
  ['unitless', 'inferred', 100, 'INFERRED_SCALE', 'calibration', 'unitless calibration'],
  ['stale-header', 'conflict', null, 'DECLARED_MISMATCH', 'header', 'declared mismatch'],
  ['stretch', 'conflict', null, 'AXIS_CONFLICT', 'axis', 'axis conflict stretching'],
  ['reversed', 'insufficient', null, 'NEED_SECOND_DIRECTION', 'direction', 'parallel controls'],
  ['boundary', 'consistent', 100, 'CONSISTENT_SCALE', 'tolerance', 'tolerance boundary'],
];

function compile() {
  const config = join(scratch, 'box.json');
  const skills = join(scratch, 'skills');
  const managed = join(scratch, 'managed');
  const out = join(scratch, 'out');
  for (const dir of [skills, managed, out]) mkdirSync(dir);
  // Only copy these five named public files. Do not scan the real user home.
  for (const [, , , , note] of cases) {
    mkdirSync(join(skills, note));
    copyFileSync(join(base, 'knowledge', note, 'SKILL.md'), join(skills, note, 'SKILL.md'));
  }
  const settings = run('box', 'init', '--config', config, '--skills', skills,
    '--managed-skills', managed, '--agent', 'cad-review');
  for (const scope of ['memory', 'transcripts', 'files']) assert.deepEqual(settings.scopes[scope].roots, []);
  run('box', 'build', '--config', config);
  const result = run('box', 'export', '--config', config, '--out', out, '--license', 'Apache-2.0');
  assert.equal(result.ok, true);
  assert.deepEqual(result.findings, []);
  assert.deepEqual(result.images.map(im => im.scope), ['skills']);
  const { sha256, stateRoot, chunks } = result.images[0];
  assert.equal(chunks, cases.length);
  const pin = { sha256, stateRoot, chunks };
  const bytes = readFileSync(join(out, 'skills.v5'));
  const policy = parse(join(settings.output, 'policy.json'));
  if (build) {
    mkdirSync(dest, {recursive:true});
    writeFileSync(join(dest, 'skills.v5'), bytes);
    record(join(dest, 'pin.json'), pin);
    record(join(dest, 'policy.json'), policy);
  } else {
    assert.deepEqual(pin, parse(join(dest, 'pin.json')), 'Rebuilt pin differs');
    assert.deepEqual(bytes, readFileSync(join(dest, 'skills.v5')), 'Rebuilt bytes differ');
    assert.deepEqual(policy, parse(join(dest, 'policy.json')));
  }
  return pin;
}

// A replayable receipt for a different question must not justify this case.
function bind(bundle, hit, query) {
  const qr = bundle.receipt.queryResult;
  assert.deepEqual(qr.plan.textQuery.terms.map(t => t.text), query.split(' '), 'Wrong question');
  assert.deepEqual(qr.hits, [{objectId:hit.objectId, kind:'chunk'}], 'Wrong evidence');
  assert.equal(qr.stateRoot, hit.stateRoot);
  assert.equal(qr.resultRoot, hit.resultRoot);
  assert.equal(qr.planRoot, hit.planRoot);
}

async function review() {
  const pin = compile();
  const image = join(dest, 'skills.v5');
  const config = join(scratch, 'mcp.json');
  const auditDir = join(scratch, 'audit');
  mkdirSync(auditDir);
  const mount = cli('mount', 'add', 'sha256:' + pin.sha256, '--path', image, '--policy',
    join(dest, 'policy.json'), '--config', config, '--id', 'cad-scale', '--agent', 'reviewer', '--audit-dir', auditDir);
  assert.equal(mount.stateRoot, pin.stateRoot);
  const collected = [];
  await session(config, env, async tool => {
    const { results: [v] } = await tool('knolo_verify');
    assert(v.valid && v.stateRoot === pin.stateRoot && v.byteSha256 === pin.sha256);
    for (const [id, status, scale, code, note, query] of cases) {
      const report = audit(parse(join(base, 'examples', id + '.json')));
      assert.equal(report.status, status);
      assert.equal(report.mmPerDrawingUnit, scale);
      assert(report.findings.some(f => f.code === code));
      const { hits } = await tool('knolo_search', { query });
      assert.equal(hits.length, 1, 'Expected one note for ' + query);
      const hit = hits[0];
      const { imageId, objectId, stateRoot, receiptId } = hit;
      assert.equal(stateRoot, pin.stateRoot);
      const evidence = await tool('knolo_get', {imageId, objectId, stateRoot});
      const source = readFileSync(join(base, 'knowledge', note, 'SKILL.md'), 'utf8').trim();
      assert(evidence.content.trim().endsWith(source), 'Unexpected note for ' + id);
      const paths = suffix => join(dest, id + '.' + suffix + '.json');
      const file = paths('receipt');
      const fresh = join(scratch, id + '.json');
      assert(cli('receipt','export',receiptId,'--config',config,'--redact','--out',fresh).ok);
      bind(parse(fresh), hit, query);
      if (build) copyFileSync(fresh, file);
      else assert(cli('receipt','verify',fresh,'--pack',image).ok);
      const bundle = parse(file);
      const checked = cli('receipt','verify',file,'--pack',image);
      assert(checked.ok && checked.redactedCaller && checked.decision === 'allow');
      assert.equal(checked.integrity,'record-and-replay');
      assert.equal(checked.stateRoot, pin.stateRoot);
      assert.equal(checked.byteSha256, pin.sha256);
      bind(bundle, hit, query);
      const cited = cli('receipt','cite',file,'--pack',image);
      assert.equal(cited.version, 'knolo-verified-answer-v1');
      assert.deepEqual(cited.pack, bundle.pack);
      if (build) {
        record(paths('verify'),checked);
        record(paths('cite'),cited);
      } else {
        assert.deepEqual(checked, parse(paths('verify')));
        assert.deepEqual(cited, parse(paths('cite')));
      }
      collected.push({bundle, hit, query});
      console.log('PASS',id,status,scale ?? 'withheld',note,checked.integrity);
    }
    const miss = await tool('knolo_search',{query:'bathymetric dredging'});
    assert.equal(miss.hits.length,0);
  });
  for (let a = 0; a < collected.length; a++) {
    const { hit, query } = collected[a];
    for (const b of collected) if (collected[a] !== b) {
      assert.throws(() => bind(b.bundle,hit,query), /Wrong question/);
    }
  }
  const altered = join(scratch, 'changed.v5');
  const bytes = readFileSync(image);
  bytes[bytes.length-1] ^= 1;
  writeFileSync(altered, bytes);
  for (const action of ['verify', 'cite']) {
    assert.throws(() => cli('receipt',action,join(dest,'unitless.receipt.json'),'--pack',altered),
      err => err.status > 0 && err.stdout.trim() === '');
  }
  assert(!existsSync(join(scratch,'.knolo','box','memory.v5')));
  console.log('PASS 20 swapped receipts, unrelated query, changed image refused by verify and cite');
}

try { await review(); } finally { rmSync(scratch, { recursive:true, force:true }); }
