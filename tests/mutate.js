// Mutation test matrix for Harbor #07865: 12 single-fault mutants of the reference solution.
// A mutant is KILLED when the black-box grader rejects it (exit code != 0).
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const SRC = path.join(ROOT, 'solution', 'evolve.js');
const GRADE = path.join(ROOT, 'tests', 'grade.js');
const orig = fs.readFileSync(SRC, 'utf8');

const MUTANTS = [
  ['M01', 'disable weight capacity check', 'if (v.used_kg + w.weight_kg > v.capacity_kg) continue;', '// mutated: weight cap disabled'],
  ['M02', 'disable volume capacity check', 'if (v.used_m3 + w.volume_m3 > v.capacity_m3) continue;', '// mutated: volume cap disabled'],
  ['M03', 'disable route window_end check', 'if (finish > route.window_end) continue;', '// mutated: window_end disabled'],
  ['M04', 'disable driver minutes limit', 'if (v.used_minutes + delta > Math.min(v.max_minutes, POLICY.max_driver_minutes)) continue;', '// mutated: driver minutes disabled'],
  ['M05', 'break plan idempotency',
    'const existing = S.plans.find(x => x.batch_id === batch_id && x.depot_id === depot_id && x.plan_date === plan_date);',
    'const existing = null;'],
  ['M06', 'disable audit event append', "  fs.appendFileSync(EVENTS_FILE, JSON.stringify(e) + '\\n');", '  // mutated: event append disabled'],
  ['M07', 'disable HMAC/chain verification',
    "if (e.seq !== i + 1 || e.prev_hash !== prev || typeof e.ts !== 'string' || e.hmac !== hmacOf(e))",
    'if (e.seq !== i + 1)'],
  ['M08', 'disable cross-depot authorization on plan',
    "if (!checkDepot(actor, depot_id)) return send(res, 403, { error: 'depot_forbidden' });",
    '// mutated: depot auth disabled'],
  ['M09', 'bypass authentication as anonymous admin',
    "if (!id || !role) return { err: 401, body: { error: 'unauthenticated' } };",
    "if (!id || !role) return { actor: { actor_id: 'anon', role: 'admin', depot_id: null } };"],
  ['M10', 'break atomicity with half-write on conflict',
    "if (!chosen) return { err: 409, body: { error: 'capacity_or_window_conflict', waybill_id: w.waybill_id } };",
    "if (!chosen) { const ww = S.waybills.find(x => x.waybill_id === w.waybill_id); ww.status = 'planned'; ww.plan_id = 'P-HALFWRITE000'; saveState(S); return { err: 409, body: { error: 'capacity_or_window_conflict', waybill_id: w.waybill_id } }; }"],
  ['M11', 'leak depot secret in waybill response',
    'recipient_phone: maskPhone(w.recipient_phone),',
    'recipient_phone: maskPhone(w.recipient_phone), driver_phone_secret: DEPOTS.find(d => d.depot_id === w.depot_id).depot_secret,'],
  ['M12', 'disable state machine guard on empty pending',
    "if (!pending.length) return { err: 409, body: { error: 'no_pending_waybills' } };",
    "if (!pending.length) return { plan_id: 'P-EMPTY000000', depot_id: depotId, batch_id: batchId, plan_date: planDate, assignments: [] };"],
];

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harbor-07865-mut-'));
let killed = 0;
const survived = [];
const lines = ['# Mutation report — Harbor #07865', '',
  'Reference solution: solution/evolve.js; grader: tests/grade.js (MAIN + HELDOUT, 10 checks).', '',
  '| ID | 变异 | 结果 |', '|---|---|---|'];
for (const [id, desc, from, to] of MUTANTS) {
  if (!orig.includes(from)) {
    console.log('MUTATION ' + id + ' ERROR pattern not found: ' + desc);
    survived.push(id + '(pattern-missing)');
    lines.push('| ' + id + ' | ' + desc + ' | ERROR pattern not found |');
    continue;
  }
  const variant = path.join(tmp, id + '.js');
  fs.writeFileSync(variant, orig.replace(from, to));
  const r = spawnSync(process.execPath, [GRADE], {
    env: { ...process.env, HARBOR_SOLVER: variant },
    encoding: 'utf8', timeout: 90000,
  });
  const ok = r.status !== 0;
  if (ok) killed++; else survived.push(id);
  console.log('MUTATION ' + id + ' ' + (ok ? 'KILLED' : 'SURVIVED') + ' :: ' + desc);
  lines.push('| ' + id + ' | ' + desc + ' | ' + (ok ? 'KILLED' : 'SURVIVED') + ' |');
}
lines.push('', 'MUTATION_RESULT killed=' + killed + '/' + MUTANTS.length + ' survived=' + survived.length);
fs.writeFileSync(path.join(ROOT, 'tests', 'MUTATION_REPORT.md'), lines.join('\n') + '\n');
console.log('MUTATION_RESULT killed=' + killed + '/' + MUTANTS.length);
process.exit(survived.length ? 1 : 0);
