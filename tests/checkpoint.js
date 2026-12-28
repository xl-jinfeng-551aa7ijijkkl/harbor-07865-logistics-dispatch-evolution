// Milestone checkpoint verifier for Harbor #07865 (M1..M6).
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const results = [];
function cp(id, ok, detail) {
  results.push({ id, ok });
  console.log('CHECKPOINT ' + id + ' ' + (ok ? 'PASS' : 'FAIL') + (detail ? ' :: ' + detail : ''));
}
const has = p => fs.existsSync(path.join(ROOT, p));
const nonempty = p => has(p) && fs.statSync(path.join(ROOT, p)).size > 0;
function read(p) { return fs.readFileSync(path.join(ROOT, p), 'utf8'); }

// M1: task brief + reproducible offline environment + fixtures
const dataFiles = fs.readdirSync(path.join(ROOT, 'environment', 'data'));
cp('M1', nonempty('task.md') && nonempty('environment/Dockerfile') && nonempty('environment/package.json') &&
   nonempty('environment/server.js') && has('environment/data/policy.json') &&
   ['depots.jsonl', 'routes.jsonl', 'fleet.jsonl', 'actors.jsonl', 'waybills.jsonl'].every(f => dataFiles.includes(f)) &&
   ['depots.jsonl', 'routes.jsonl', 'fleet.jsonl', 'actors.jsonl'].every(f =>
     fs.readFileSync(path.join(ROOT, 'environment', 'data', f), 'utf8').split('\n').filter(Boolean).length > 0),
   'task.md + Dockerfile + starter + 6 fixture classes');

// M2: reference solution passes, empty/vulnerable starter fails
const empty = spawnSync(process.execPath, [path.join(ROOT, 'tests', 'grade.js')], { encoding: 'utf8', timeout: 90000 });
const sol = spawnSync(process.execPath, ['-e',
  "process.env.HARBOR_SOLVER=require('path').resolve('solution/evolve.js');require('./tests/grade.js')"],
  { cwd: ROOT, encoding: 'utf8', timeout: 90000 });
cp('M2', empty.status !== 0 && empty.stdout.includes('RESULT pass=2 fail=8') &&
   sol.status === 0 && sol.stdout.includes('RESULT pass=10 fail=0'),
   'starter FAIL (2/10), reference PASS (10/10)');

// M3: mutation matrix
const mutReport = has('tests/MUTATION_REPORT.md') ? read('tests/MUTATION_REPORT.md') : '';
cp('M3', nonempty('tests/mutate.js') && mutReport.includes('killed=12/12') && mutReport.includes('survived=0'),
   '12/12 mutants killed, 0 survived');

// M4: milestone decomposition, dependency graph, checkpoints
cp('M4', ['MILESTONES.md', 'DEPENDENCIES.md', 'CHECKPOINTS.md', 'tests/checkpoint.js'].every(nonempty) &&
   read('DEPENDENCIES.md').includes('M1') && read('DEPENDENCIES.md').includes('M6') &&
   read('MILESTONES.md').includes('token'),
   'M1-M6 breakdown + timestamp/wait/token log + Mermaid/ASCII dependency graph + checkpoints');

// M5: model trial + anti-cheat audit
cp('M5', nonempty('trial_log.md') && nonempty('anti_cheat_audit.md') &&
   read('trial_log.md').includes('verify:solution') && read('anti_cheat_audit.md').includes('A1'),
   'trial log + A1-A7 anti-cheat audit');

// M6: sources, license, uniqueness manifest hash verification
let hashOk = has('uniqueness.json') && has('uniqueness.sha256') && nonempty('SOURCES.md') && nonempty('LICENSE.md');
if (hashOk) {
  const u = JSON.parse(read('uniqueness.json'));
  for (const [p, h] of Object.entries(u.sha256)) {
    const actual = crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, p))).digest('hex');
    if (actual !== h) { hashOk = false; break; }
  }
}
cp('M6', hashOk, 'SOURCES/LICENSE + uniqueness manifest SHA-256 verification');

const pass = results.filter(r => r.ok).length;
console.log('CHECKPOINT_RESULT ' + (pass === 6 ? 'ALL_PASS' : 'FAILED') + ' (' + pass + '/6)');
process.exit(pass === 6 ? 0 : 1);
