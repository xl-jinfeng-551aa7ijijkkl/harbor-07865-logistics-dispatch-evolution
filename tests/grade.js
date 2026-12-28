// Black-box grader for Harbor #07865 (B4 cross-module evolution / logistics dispatch).
// Tests any HARBOR_SOLVER server against MAIN and transformed HELDOUT fixtures.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const SOLVER = process.env.HARBOR_SOLVER || path.join(ROOT, 'environment', 'server.js');
const MAIN_DATA = process.env.HARBOR_DATA_DIR || path.join(ROOT, 'environment', 'data');
const results = [];
function check(id, ok, detail) {
  results.push({ id, ok: !!ok, detail: detail || '' });
  console.log('CHECK ' + id + ' ' + (ok ? 'PASS' : 'FAIL') + (detail ? ' :: ' + detail : ''));
}
function jl(file) { return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)); }
function cpDir(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const f of fs.readdirSync(src, { withFileTypes: true })) {
    const a = path.join(src, f.name), b = path.join(dst, f.name);
    if (f.isDirectory()) cpDir(a, b); else fs.copyFileSync(a, b);
  }
}
function buildHoldout(src, dst) {
  fs.rmSync(dst, { recursive: true, force: true });
  cpDir(src, dst);
  const rep = (v, from, to) => typeof v === 'string' ? v.replace(from, to) : v;
  for (const fn of ['depots.jsonl', 'routes.jsonl', 'fleet.jsonl', 'actors.jsonl', 'waybills.jsonl']) {
    const p = path.join(dst, fn);
    const rows = jl(p).map(r => {
      const o = {};
      for (const [k, v] of Object.entries(r)) {
        if (k === 'depot_id') o[k] = rep(v, 'D-1', 'D-2');
        else if (k === 'route_id') o[k] = rep(v, 'R-2', 'R-3');
        else if (k === 'vehicle_id') o[k] = rep(v, 'V-3', 'V-4');
        else if (k === 'waybill_id') o[k] = rep(v, 'WB-4', 'WB-5');
        else if (k.endsWith('_phone')) o[k] = rep(v, '138-0000', '137-9000');
        else if (k === 'actor_id') o[k] = rep(v, 'u_', 'v_');
        else if (k === 'created_by') o[k] = rep(v, 'u_', 'v_');
        else if (k === 'capacity_kg' || k === 'capacity_m3') o[k] = v * 3;
        else o[k] = v;
      }
      return o;
    });
    fs.writeFileSync(p, rows.map(r => JSON.stringify(r)).join('\n') + '\n');
  }
  const pol = JSON.parse(fs.readFileSync(path.join(dst, 'policy.json'), 'utf8'));
  pol.task_code = pol.task_code + '-H';
  fs.writeFileSync(path.join(dst, 'policy.json'), JSON.stringify(pol, null, 2) + '\n');
}
function startServer(dataDir, stateDir) {
  return new Promise((resolve, reject) => {
    fs.rmSync(stateDir, { recursive: true, force: true });
    fs.mkdirSync(stateDir, { recursive: true });
    const child = spawn(process.execPath, [SOLVER], {
      env: { ...process.env, HARBOR_DATA_DIR: dataDir, HARBOR_STATE_DIR: stateDir, PORT: '0' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let buf = '', err = '';
    const t = setTimeout(() => { child.kill(); reject(new Error('startup timeout ' + err)); }, 8000);
    child.stdout.on('data', d => {
      buf += d.toString();
      const m = buf.match(/LISTEN (\d+)/);
      if (m) { clearTimeout(t); resolve({ child, base: 'http://127.0.0.1:' + m[1] }); }
    });
    child.stderr.on('data', d => err += d.toString());
    child.on('exit', c => { clearTimeout(t); reject(new Error('server exited ' + c + ' ' + err)); });
  });
}
async function req(base, method, p, actor, body) {
  const headers = { 'Content-Type': 'application/json' };
  if (actor) { headers['X-Actor-Id'] = actor.actor_id; headers['X-Actor-Role'] = actor.role; }
  const r = await fetch(base + p, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch (e) {}
  return { status: r.status, text, json };
}
function maskPhone(v) {
  return typeof v === 'string' && v.length > 4 ? '*'.repeat(v.length - 4) + v.slice(-4) : v;
}
function publicFields(w) {
  return ['waybill_id', 'depot_id', 'route_id', 'weight_kg', 'volume_m3', 'priority',
          'status', 'created_by', 'created_at', 'recipient_phone', 'plan_id']
    .map(k => k === 'recipient_phone' ? maskPhone(w[k]) : w[k]).join('|');
}
function assertAssignments(plan, dataDir, expectedIds) {
  const routes = jl(path.join(dataDir, 'routes.jsonl'));
  const fleet = jl(path.join(dataDir, 'fleet.jsonl'));
  const waybills = jl(path.join(dataDir, 'waybills.jsonl'));
  const a = plan.assignments || [];
  if (a.length !== expectedIds.length) return 'assignment count ' + a.length + ' != ' + expectedIds.length;
  if (new Set(a.map(x => x.waybill_id)).size !== expectedIds.length) return 'duplicate waybill in assignments';
  if (a.some(x => !expectedIds.includes(x.waybill_id))) return 'unexpected waybill assigned';
  for (const x of a) {
    const w = waybills.find(y => y.waybill_id === x.waybill_id);
    const r = routes.find(y => y.route_id === w.route_id);
    if (!r || x.route_id !== r.route_id) return 'route mismatch ' + x.waybill_id;
    if (x.finish_minutes > r.window_end) return 'window_end violated ' + x.waybill_id;
    if (x.start_minutes < r.window_start) return 'window_start violated ' + x.waybill_id;
    if (x.duration_minutes !== r.duration_minutes) return 'duration mismatch ' + x.waybill_id;
  }
  const byV = new Map();
  for (const x of a) {
    const c = byV.get(x.vehicle_id) || { kg: 0, m3: 0, minutes: 0 };
    c.kg += x.weight_kg; c.m3 += x.volume_m3; c.minutes += x.duration_minutes;
    byV.set(x.vehicle_id, c);
  }
  for (const [vid, c] of byV) {
    const v = fleet.find(y => y.vehicle_id === vid);
    if (!v) return 'unknown vehicle ' + vid;
    if (c.kg > v.capacity_kg) return 'overweight ' + vid;
    if (c.m3 > v.capacity_m3) return 'over volume ' + vid;
    if (c.minutes > Math.min(v.max_minutes, 480)) return 'over driver minutes ' + vid;
  }
  return null;
}
async function runSuite(dataDir, baseDataDir, tag) {
  const stateDir = path.join(baseDataDir, tag + '-state');
  const waybills = jl(path.join(dataDir, 'waybills.jsonl'));
  const actors = jl(path.join(dataDir, 'actors.jsonl'));
  const policy = JSON.parse(fs.readFileSync(path.join(dataDir, 'policy.json'), 'utf8'));
  const act = id => actors.find(a => a.actor_id === id);
  const dep = waybills[0].depot_id;
  const disp = actors.find(a => a.depot_id === dep && a.role === 'dispatcher').actor_id;
  const batch = 'B-9001';
  const pendingIds = waybills.filter(w => w.depot_id === dep && w.status === 'pending').map(w => w.waybill_id);
  let srv;
  try { srv = await startServer(dataDir, stateDir); }
  catch (e) { check(tag + '.C1', false, 'startup failed: ' + e.message); return; }
  const { child, base } = srv;
  const call = (method, p, actorId, body) => req(base, method, p, actorId ? act(actorId) : null, body);
  try {
    // C1: legacy v1 contract zero regression
    let ok = true, note = '';
    const h = await call('GET', '/api/health', disp);
    if (h.status !== 200 || !h.json || h.json.task !== policy.task_code) { ok = false; note = 'health'; }
    const list = await call('GET', '/api/waybills?depot=' + dep + '&status=pending&sort=weight_kg&order=desc', disp);
    const exp = waybills.filter(w => w.depot_id === dep && w.status === 'pending')
      .sort((x, y) => y.weight_kg - x.weight_kg);
    if (list.status !== 200 || !list.json || list.json.count !== exp.length ||
        (list.json.items || []).map(publicFields).join('\n') !== exp.map(publicFields).join('\n')) {
      ok = false; note += ' waybill list/sort/filter';
    }
    const one = await call('GET', '/api/waybills/' + waybills[0].waybill_id, disp);
    if (one.status !== 200 || publicFields(one.json) !== publicFields(waybills[0])) { ok = false; note += ' waybill read'; }
    const fl = await call('GET', '/api/fleet?depot=' + dep, disp);
    if (fl.status !== 200 || fl.json.count !== jl(path.join(dataDir, 'fleet.jsonl')).filter(v => v.depot_id === dep).length) {
      ok = false; note += ' fleet';
    }
    const rt = await call('GET', '/api/routes?depot=' + dep, disp);
    if (rt.status !== 200 || !rt.json.count) { ok = false; note += ' routes'; }
    const ev = await call('GET', '/api/events?limit=10', disp);
    if (ev.status !== 200 || !Array.isArray(ev.json.items)) { ok = false; note += ' events'; }
    check(tag + '.C1', ok, ok ? 'v1 waybill/fleet/route/event contract intact' : note);

    // C2: cross-module dispatch planning correctness
    const planRes = await call('POST', '/api/dispatch/plan', disp, { batch_id: batch, depot_id: dep, plan_date: '2026-12-28' });
    let c2 = planRes.status === 201 && planRes.json && planRes.json.plan_id;
    let note2 = c2 ? '' : 'POST status=' + planRes.status + ' ' + planRes.text.slice(0, 120);
    if (c2) {
      const bad = assertAssignments(planRes.json, dataDir, pendingIds);
      if (bad) { c2 = false; note2 = bad; }
    }
    if (c2) {
      const getPlan = await call('GET', '/api/dispatch/plan/' + planRes.json.plan_id, disp);
      if (getPlan.status !== 200 || JSON.stringify(getPlan.json.assignments) !== JSON.stringify(planRes.json.assignments)) {
        c2 = false; note2 = 'GET plan mismatch';
      }
    }
    if (c2) {
      const afterWb = await call('GET', '/api/waybills?depot=' + dep + '&status=planned', disp);
      const byId = new Map(((afterWb.json && afterWb.json.items) || []).map(w => [w.waybill_id, w]));
      if (afterWb.status !== 200 || pendingIds.some(id => !byId.has(id) || byId.get(id).plan_id !== planRes.json.plan_id)) {
        c2 = false; note2 = 'waybill state not updated';
      }
    }
    if (c2) {
      const afterFl = await call('GET', '/api/fleet?depot=' + dep, disp);
      const used = (afterFl.json.items || []).reduce((s, v) => s + (v.used_kg || 0), 0);
      const want = planRes.json.assignments.reduce((s, a) => s + a.weight_kg, 0);
      if (used !== want) { c2 = false; note2 = 'fleet capacity not deducted'; }
    }
    if (c2) {
      const evs = await call('GET', '/api/events?limit=10', disp);
      if (!evs.json.items.some(e => e.action === 'plan.created')) { c2 = false; note2 = 'no plan.created event'; }
    }
    check(tag + '.C2', c2, c2 ? 'constraint-satisfying plan + state/fleet/event cross-module consistency' : note2);

    // C3: idempotency + all-or-nothing atomicity on infeasible fixtures
    const c3 = [];
    const again = await call('POST', '/api/dispatch/plan', disp, { batch_id: batch, depot_id: dep, plan_date: '2026-12-28' });
    c3.push(['idempotent plan', again.status === 200 && again.json && again.json.plan_id === planRes.json.plan_id &&
      again.json.idempotent === true, 'status=' + again.status]);
    const flAfter = await call('GET', '/api/fleet?depot=' + dep, disp);
    const usedSum = ((flAfter.json && flAfter.json.items) || []).reduce((s, v) => s + (v.used_kg || 0), 0);
    const wantSum = ((planRes.json && planRes.json.assignments) || []).reduce((s, a) => s + a.weight_kg, 0);
    c3.push(['no double deduction', usedSum === wantSum, 'used=' + usedSum + ' want=' + wantSum]);

    const infeasible = [
      ['overweight', d => { const p = path.join(d, 'waybills.jsonl'); const rows = jl(p);
        rows.find(w => w.status === 'pending').weight_kg = 99999;
        fs.writeFileSync(p, rows.map(r => JSON.stringify(r)).join('\n') + '\n'); }],
      ['overvolume', d => { const p = path.join(d, 'waybills.jsonl'); const rows = jl(p);
        rows.find(w => w.status === 'pending').volume_m3 = 9999;
        fs.writeFileSync(p, rows.map(r => JSON.stringify(r)).join('\n') + '\n'); }],
      ['driver-minutes', d => { const p = path.join(d, 'fleet.jsonl'); const rows = jl(p);
        rows.forEach(v => { v.max_minutes = 20; });
        fs.writeFileSync(p, rows.map(r => JSON.stringify(r)).join('\n') + '\n'); }],
      ['window-end', d => { const p = path.join(d, 'routes.jsonl'); const rows = jl(p);
        rows.forEach(r => { r.window_end = 10; });
        fs.writeFileSync(p, rows.map(r => JSON.stringify(r)).join('\n') + '\n'); }],
    ];
    for (const [label, mutate] of infeasible) {
      const tmpData = path.join(baseDataDir, tag + '-' + label + '-data');
      const tmpState = path.join(baseDataDir, tag + '-' + label + '-state');
      cpDir(dataDir, tmpData);
      mutate(tmpData);
      let s2;
      try { s2 = await startServer(tmpData, tmpState); }
      catch (e) { c3.push([label, false, 'startup failed']); continue; }
      try {
        const r = await req(s2.base, 'POST', '/api/dispatch/plan', act(disp), { batch_id: batch, depot_id: dep, plan_date: '2026-12-28' });
        const sf = path.join(tmpState, 'state.json');
        const st = fs.existsSync(sf) ? JSON.parse(fs.readFileSync(sf, 'utf8')) : { waybills: [], plans: [], events: [] };
        const noHalfWrite = st.waybills.every(w => !w.plan_id) && st.plans.length === 0 &&
          !st.events.some(e => e.action === 'plan.created');
        c3.push([label, r.status === 409 && noHalfWrite, 'status=' + r.status + ' no_half_write=' + noHalfWrite]);
      } finally { s2.child.kill(); }
    }
    const bad3 = c3.filter(([, ok]) => !ok).map(([n, , d]) => n + '(' + d + ')');
    check(tag + '.C3', bad3.length === 0, bad3.length ? bad3.join(', ') : 'idempotent + 4 infeasible rollbacks verified');

    // C4: authentication, authorization, input validation, state machine, data masking
    const c4 = [];
    const secrets = jl(path.join(dataDir, 'depots.jsonl')).map(d => d.depot_secret)
      .concat(jl(path.join(dataDir, 'fleet.jsonl')).map(v => v.driver_phone))
      .concat(waybills.map(w => w.recipient_phone));
    const wbDump = await call('GET', '/api/waybills?depot=' + dep, disp);
    const flDump = await call('GET', '/api/fleet?depot=' + dep, disp);
    const dumped = wbDump.text + '\n' + flDump.text;
    c4.push(['no sensitive leak', !secrets.some(s => dumped.includes(s)), 'raw secret/phone exposure']);
    const unauth = await req(base, 'GET', '/api/health', null);
    c4.push(['unauthenticated', unauth.status === 401, 'status=' + unauth.status]);
    const viewer = actors.find(a => a.role === 'viewer').actor_id;
    const vPlan = await call('POST', '/api/dispatch/plan', viewer, { batch_id: 'B-9002', depot_id: dep, plan_date: '2026-12-28' });
    c4.push(['viewer forbidden', vPlan.status === 403, 'status=' + vPlan.status]);
    const otherDep = jl(path.join(dataDir, 'depots.jsonl')).find(d => d.depot_id !== dep).depot_id;
    const cross = await call('POST', '/api/dispatch/plan', disp, { batch_id: 'B-9002', depot_id: otherDep, plan_date: '2026-12-28' });
    c4.push(['cross-depot forbidden', cross.status === 403, 'status=' + cross.status]);
    for (const [name, bad] of [
      ['bad batch', { batch_id: 'B-1|2', depot_id: dep, plan_date: '2026-12-28' }],
      ['bad depot', { batch_id: 'B-9002', depot_id: '*', plan_date: '2026-12-28' }],
      ['bad date', { batch_id: 'B-9002', depot_id: dep, plan_date: '2026-12-28;drop' }],
      ['control char', { batch_id: 'B-9002\r\nX: 1', depot_id: dep, plan_date: '2026-12-28' }],
    ]) {
      const r = await call('POST', '/api/dispatch/plan', disp, bad);
      c4.push([name, r.status === 400, 'status=' + r.status]);
    }
    const emptyState = await call('POST', '/api/dispatch/plan', disp, { batch_id: 'B-9002', depot_id: dep, plan_date: '2026-12-28' });
    c4.push(['state machine (no pending)', emptyState.status === 409, 'status=' + emptyState.status]);
    const bad4 = c4.filter(([, ok]) => !ok).map(([n, , d]) => n + '(' + d + ')');
    check(tag + '.C4', bad4.length === 0, bad4.length ? bad4.join(', ') : '9 security/validation probes matched');

    // C5: tamper-evident event log replay verification
    const evPath = path.join(stateDir, 'events.jsonl');
    let c5 = false, note5 = 'event log missing';
    const v1 = await call('GET', '/api/events/verify', disp);
    if (fs.existsSync(evPath) && v1.status === 200 && v1.json && v1.json.ok === true && v1.json.replay_ok === true) {
      const before = fs.readFileSync(evPath, 'utf8');
      const lines = before.split('\n').filter(Boolean);
      if (lines.length > 0) {
        const e = JSON.parse(lines[0]);
        e.detail = Object.assign({}, e.detail, { __tampered: true });
        lines[0] = JSON.stringify(e);
        fs.writeFileSync(evPath, lines.join('\n') + '\n');
        const v2 = await call('GET', '/api/events/verify', disp);
        fs.writeFileSync(evPath, before);
        const v3 = await call('GET', '/api/events/verify', disp);
        c5 = v2.status === 200 && v2.json.ok === false && v3.status === 200 && v3.json.ok === true;
        note5 = 'verify ok=' + v1.json.count + ', tamper_detected=' + (v2.json.ok === false) + ', restored=' + (v3.json.ok === true);
      } else note5 = 'empty event log';
    } else note5 = 'verify failed: ' + v1.text.slice(0, 140);
    check(tag + '.C5', c5, note5);
  } finally { child.kill(); }
}

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harbor-07865-'));
  await runSuite(MAIN_DATA, tmp, 'MAIN');
  const holdData = path.join(tmp, 'holdout-data');
  buildHoldout(MAIN_DATA, holdData);
  await runSuite(holdData, tmp, 'HELDOUT');
  const pass = results.filter(r => r.ok).length, fail = results.length - pass;
  console.log('RESULT pass=' + pass + ' fail=' + fail);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
