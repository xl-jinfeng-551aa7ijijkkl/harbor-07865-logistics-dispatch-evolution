// Harbor #07865 reference solution — cross-module dispatch evolution (logistics scheduling).
// Preserves the v1 read contract and adds atomic, idempotent, tamper-evident batch dispatch.
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname);
const DATA = process.env.HARBOR_DATA_DIR || path.join(ROOT, '..', 'environment', 'data');
const STATE = process.env.HARBOR_STATE_DIR || path.join(ROOT, '..', 'state');
fs.mkdirSync(STATE, { recursive: true });
const POLICY = JSON.parse(fs.readFileSync(path.join(DATA, 'policy.json'), 'utf8'));
const STATE_FILE = path.join(STATE, 'state.json');
const EVENTS_FILE = path.join(STATE, 'events.jsonl');

function jl(name) {
  return fs.readFileSync(path.join(DATA, name), 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l));
}
function loadState() {
  if (fs.existsSync(STATE_FILE)) return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
  const init = { waybills: jl('waybills.jsonl'), fleet: jl('fleet.jsonl'), plans: [], events: [] };
  fs.writeFileSync(STATE_FILE, JSON.stringify(init, null, 2) + '\n');
  return init;
}
function saveState(s) { fs.writeFileSync(STATE_FILE, JSON.stringify(s, null, 2) + '\n'); }
const ACTORS = jl('actors.jsonl');
const ROUTES = jl('routes.jsonl');
const DEPOTS = jl('depots.jsonl');
const S = loadState();

const canonical = e => JSON.stringify({
  seq: e.seq, prev_hash: e.prev_hash, ts: e.ts, actor: e.actor,
  role: e.role, action: e.action, detail: e.detail,
});
const hmacOf = e => crypto.createHmac('sha256', POLICY.audit_secret).update(canonical(e)).digest('hex');
function appendEvent(state, actor, action, detail) {
  const last = state.events.length ? state.events[state.events.length - 1] : null;
  const e = {
    seq: (last ? last.seq : 0) + 1,
    prev_hash: last ? last.hmac : 'GENESIS',
    ts: new Date().toISOString(),
    actor: actor.actor_id, role: actor.role, action, detail,
  };
  e.hmac = hmacOf(e);
  fs.appendFileSync(EVENTS_FILE, JSON.stringify(e) + '\n');
  state.events.push(e);
  return e;
}
function verifyEvents() {
  let lines = [];
  try { lines = fs.readFileSync(EVENTS_FILE, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)); }
  catch (e) { return { ok: false, broken_at: -1, reason: 'unreadable_event_log' }; }
  let prev = 'GENESIS';
  for (let i = 0; i < lines.length; i++) {
    const e = lines[i];
    if (e.seq !== i + 1 || e.prev_hash !== prev || typeof e.ts !== 'string' || e.hmac !== hmacOf(e))
      return { ok: false, broken_at: i, reason: 'chain_or_hmac_mismatch' };
    prev = e.hmac;
  }
  // Replay check: every planned waybill and every fleet consumption must match plan events.
  const expected = new Map();
  const consumed = new Map();
  for (const e of lines) {
    if (e.action !== 'plan.created') continue;
    const d = e.detail;
    for (const a of d.assignments) {
      expected.set(a.waybill_id, d.plan_id);
      const cur = consumed.get(a.vehicle_id) || { kg: 0, m3: 0, minutes: 0 };
      cur.kg += a.weight_kg; cur.m3 += a.volume_m3; cur.minutes += a.duration_minutes;
      consumed.set(a.vehicle_id, cur);
    }
  }
  for (const w of S.waybills) {
    const want = expected.has(w.waybill_id) ? 'planned' : (w.plan_id ? null : null);
    if (expected.has(w.waybill_id)) {
      if (w.status !== 'planned' || w.plan_id !== expected.get(w.waybill_id))
        return { ok: false, broken_at: -1, reason: 'waybill_replay_mismatch' };
    } else if (w.status === 'planned' && w.plan_id) {
      return { ok: false, broken_at: -1, reason: 'orphan_planned_waybill' };
    }
  }
  for (const v of S.fleet) {
    const c = consumed.get(v.vehicle_id) || { kg: 0, m3: 0, minutes: 0 };
    if ((v.used_kg || 0) !== c.kg || (v.used_m3 || 0) !== c.m3 || (v.used_minutes || 0) !== c.minutes)
      return { ok: false, broken_at: -1, reason: 'fleet_replay_mismatch' };
  }
  return { ok: true, count: lines.length, replay_ok: true };
}

function send(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) });
  res.end(body);
}
function maskPhone(v) {
  if (typeof v !== 'string') return v;
  const k = POLICY.phone_mask_keep_last;
  return v.length > k ? '*'.repeat(v.length - k) + v.slice(-k) : v;
}
function publicWaybill(w) {
  return {
    waybill_id: w.waybill_id, depot_id: w.depot_id, route_id: w.route_id,
    weight_kg: w.weight_kg, volume_m3: w.volume_m3, priority: w.priority,
    status: w.status, created_by: w.created_by, created_at: w.created_at,
    recipient_phone: maskPhone(w.recipient_phone), plan_id: w.plan_id,
  };
}
function publicVehicle(v) {
  return {
    vehicle_id: v.vehicle_id, depot_id: v.depot_id, capacity_kg: v.capacity_kg,
    capacity_m3: v.capacity_m3, max_minutes: v.max_minutes, driver_id: v.driver_id,
    driver_phone: maskPhone(v.driver_phone),
    used_kg: v.used_kg || 0, used_m3: v.used_m3 || 0, used_minutes: v.used_minutes || 0,
  };
}
function auth(req) {
  const id = req.headers['x-actor-id'], role = req.headers['x-actor-role'];
  if (!id || !role) return { err: 401, body: { error: 'unauthenticated' } };
  const a = ACTORS.find(x => x.actor_id === id && x.role === role);
  if (!a) return { err: 401, body: { error: 'invalid_actor' } };
  return { actor: a };
}
function checkDepot(actor, depotId) {
  if (!depotId) return true;
  return actor.depot_id === null || actor.depot_id === depotId;
}
function validId(v, re) { return typeof v === 'string' && re.test(v); }
function noControl(s) { return typeof s === 'string' && !/[\x00-\x1f\x7f]/.test(s); }

function computePlan(batchId, depotId, planDate) {
  const pending = S.waybills.filter(w => w.depot_id === depotId && w.status === 'pending')
    .sort((a, b) => (b.priority - a.priority) || a.waybill_id.localeCompare(b.waybill_id));
  if (!pending.length) return { err: 409, body: { error: 'no_pending_waybills' } };
  const vehicles = S.fleet.filter(v => v.depot_id === depotId).sort((a, b) => a.vehicle_id.localeCompare(b.vehicle_id))
    .map(v => ({ ...v, used_kg: v.used_kg || 0, used_m3: v.used_m3 || 0, used_minutes: v.used_minutes || 0, clock: 0 }));
  const assignments = [];
  for (const w of pending) {
    const route = ROUTES.find(r => r.route_id === w.route_id && r.depot_id === depotId);
    if (!route) return { err: 409, body: { error: 'route_missing', waybill_id: w.waybill_id } };
    let chosen = null, chosenStart = 0, chosenFinish = 0;
    for (const v of vehicles) {
      if (v.used_kg + w.weight_kg > v.capacity_kg) continue;
      if (v.used_m3 + w.volume_m3 > v.capacity_m3) continue;
      const start = Math.max(v.clock, route.window_start);
      const finish = start + route.duration_minutes;
      const delta = finish - v.clock;
      if (v.used_minutes + delta > Math.min(v.max_minutes, POLICY.max_driver_minutes)) continue;
      if (finish > route.window_end) continue;
      chosen = v; chosenStart = start; chosenFinish = finish; break;
    }
    if (!chosen) return { err: 409, body: { error: 'capacity_or_window_conflict', waybill_id: w.waybill_id } };
    chosen.used_kg += w.weight_kg;
    chosen.used_m3 += w.volume_m3;
    chosen.used_minutes += chosenFinish - chosen.clock;
    chosen.clock = chosenFinish;
    assignments.push({
      waybill_id: w.waybill_id, vehicle_id: chosen.vehicle_id, route_id: route.route_id,
      weight_kg: w.weight_kg, volume_m3: w.volume_m3, priority: w.priority,
      wait_minutes: chosenStart - Math.max(0, chosen.clock - (chosenFinish - chosenStart)),
      start_minutes: chosenStart, finish_minutes: chosenFinish,
      duration_minutes: chosenFinish - chosenStart,
    });
  }
  // Normalize wait_minutes against the vehicle's clock before this assignment.
  const clockBefore = new Map();
  for (const v of S.fleet) clockBefore.set(v.vehicle_id, 0);
  const sim = new Map(vehicles.map(v => [v.vehicle_id, 0]));
  for (const a of assignments) {
    // recompute deterministic clock progression from initial 0
    const route = ROUTES.find(r => r.route_id === a.route_id);
    const cur = sim.get(a.vehicle_id) || 0;
    const start = Math.max(cur, route.window_start);
    a.wait_minutes = start - cur;
    a.start_minutes = start;
    a.finish_minutes = start + route.duration_minutes;
    a.duration_minutes = route.duration_minutes;
    sim.set(a.vehicle_id, a.finish_minutes);
  }
  const planId = 'P-' + crypto.createHash('sha256')
    .update(JSON.stringify({ batchId, depotId, planDate, ids: assignments.map(a => a.waybill_id) }))
    .digest('hex').slice(0, 12).toUpperCase();
  return { plan_id: planId, depot_id: depotId, batch_id: batchId, plan_date: planDate, assignments };
}

const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://127.0.0.1');
  const a = auth(req);
  if (a.err) return send(res, a.err, a.body);
  const actor = a.actor;
  const p = u.pathname;

  if (req.method === 'GET' && p === '/api/health') return send(res, 200, { ok: true, task: POLICY.task_code });
  if (req.method === 'GET' && p === '/api/waybills') {
    const dep = u.searchParams.get('depot'), st = u.searchParams.get('status');
    const sort = u.searchParams.get('sort') || 'waybill_id', order = u.searchParams.get('order') || 'asc';
    if (dep !== null && !validId(dep, new RegExp(POLICY.depot_id_pattern))) return send(res, 400, { error: 'invalid_depot' });
    if (st !== null && !['pending', 'planned', 'in_transit'].includes(st)) return send(res, 400, { error: 'invalid_status' });
    if (!['waybill_id', 'weight_kg', 'volume_m3', 'priority'].includes(sort) || !['asc', 'desc'].includes(order))
      return send(res, 400, { error: 'invalid_sort' });
    if (!checkDepot(actor, dep)) return send(res, 403, { error: 'depot_forbidden' });
    let rows = S.waybills.filter(w => (dep === null || w.depot_id === dep) && (st === null || w.status === st));
    rows = rows.slice().sort((x, y) => {
      const c = typeof x[sort] === 'number' ? x[sort] - y[sort] : String(x[sort]).localeCompare(String(y[sort]));
      return order === 'asc' ? c : -c;
    });
    return send(res, 200, { items: rows.map(publicWaybill), count: rows.length });
  }
  if (req.method === 'GET' && p.startsWith('/api/waybills/')) {
    const id = decodeURIComponent(p.slice('/api/waybills/'.length));
    if (!validId(id, /^WB-\d{5}$/)) return send(res, 400, { error: 'invalid_waybill_id' });
    const w = S.waybills.find(x => x.waybill_id === id);
    if (!w) return send(res, 404, { error: 'not_found' });
    if (!checkDepot(actor, w.depot_id)) return send(res, 403, { error: 'depot_forbidden' });
    return send(res, 200, publicWaybill(w));
  }
  if (req.method === 'GET' && p === '/api/fleet') {
    const dep = u.searchParams.get('depot');
    if (dep !== null && !validId(dep, new RegExp(POLICY.depot_id_pattern))) return send(res, 400, { error: 'invalid_depot' });
    if (!checkDepot(actor, dep)) return send(res, 403, { error: 'depot_forbidden' });
    return send(res, 200, { items: S.fleet.filter(v => dep === null || v.depot_id === dep).map(publicVehicle), count: S.fleet.filter(v => dep === null || v.depot_id === dep).length });
  }
  if (req.method === 'GET' && p === '/api/routes') {
    const dep = u.searchParams.get('depot');
    if (dep !== null && !validId(dep, new RegExp(POLICY.depot_id_pattern))) return send(res, 400, { error: 'invalid_depot' });
    if (!checkDepot(actor, dep)) return send(res, 403, { error: 'depot_forbidden' });
    const rows = ROUTES.filter(r => dep === null || r.depot_id === dep);
    return send(res, 200, { items: rows, count: rows.length });
  }
  if (req.method === 'GET' && p === '/api/events') {
    const lim = Math.min(100, Math.max(1, Number(u.searchParams.get('limit') || 50)));
    return send(res, 200, { items: S.events.slice(-lim), count: S.events.length });
  }
  if (req.method === 'GET' && p === '/api/events/verify') return send(res, 200, verifyEvents());
  if (req.method === 'GET' && p.startsWith('/api/dispatch/plan/')) {
    const id = decodeURIComponent(p.slice('/api/dispatch/plan/'.length));
    if (!validId(id, /^P-[A-F0-9]{12}$/)) return send(res, 400, { error: 'invalid_plan_id' });
    const plan = S.plans.find(x => x.plan_id === id);
    if (!plan) return send(res, 404, { error: 'not_found' });
    if (!checkDepot(actor, plan.depot_id)) return send(res, 403, { error: 'depot_forbidden' });
    return send(res, 200, plan);
  }

  let body = null;
  if (req.method === 'POST') {
    let raw = '';
    req.on('data', d => { raw += d; if (raw.length > 65536) req.destroy(); });
    req.on('end', () => {
      try { body = raw ? JSON.parse(raw) : {}; } catch (e) { return send(res, 400, { error: 'invalid_json' }); }
      handlePost(req, res, actor, p, body);
    });
    return;
  }
  return send(res, 404, { error: 'not_found' });
});

function handlePost(req, res, actor, p, body) {
  if (p === '/api/dispatch/plan') {
    const { batch_id, depot_id, plan_date } = body || {};
    if (!validId(batch_id, new RegExp(POLICY.batch_id_pattern)) ||
        !validId(depot_id, new RegExp(POLICY.depot_id_pattern)) ||
        !validId(plan_date, new RegExp(POLICY.plan_date_pattern)) ||
        !noControl(JSON.stringify(body))) return send(res, 400, { error: 'invalid_plan_request' });
    if (!POLICY.allowed_roles.includes(actor.role)) return send(res, 403, { error: 'role_forbidden' });
    if (!checkDepot(actor, depot_id)) return send(res, 403, { error: 'depot_forbidden' });
    if (!DEPOTS.some(d => d.depot_id === depot_id)) return send(res, 400, { error: 'unknown_depot' });
    const existing = S.plans.find(x => x.batch_id === batch_id && x.depot_id === depot_id && x.plan_date === plan_date);
    if (existing) return send(res, 200, { ...existing, idempotent: true });
    const plan = computePlan(batch_id, depot_id, plan_date);
    if (plan.err) return send(res, plan.err, plan.body);
    // All-or-nothing commit: compute fully in memory, then write state and event once.
    const snapshot = JSON.stringify(S);
    const wbMap = new Map(plan.assignments.map(a => [a.waybill_id, plan.plan_id]));
    const useMap = new Map();
    for (const a of plan.assignments) {
      const c = useMap.get(a.vehicle_id) || { kg: 0, m3: 0, minutes: 0 };
      c.kg += a.weight_kg; c.m3 += a.volume_m3; c.minutes += a.duration_minutes;
      useMap.set(a.vehicle_id, c);
    }
    for (const w of S.waybills) if (wbMap.has(w.waybill_id)) { w.status = 'planned'; w.plan_id = wbMap.get(w.waybill_id); }
    for (const v of S.fleet) {
      const c = useMap.get(v.vehicle_id);
      if (c) { v.used_kg = (v.used_kg || 0) + c.kg; v.used_m3 = (v.used_m3 || 0) + c.m3; v.used_minutes = (v.used_minutes || 0) + c.minutes; }
    }
    S.plans.push(plan);
    try {
      appendEvent(S, actor, 'plan.created', { plan_id: plan.plan_id, batch_id, depot_id, plan_date, assignments: plan.assignments });
      saveState(S);
    } catch (e) {
      const rollback = JSON.parse(snapshot);
      S.waybills = rollback.waybills; S.fleet = rollback.fleet; S.plans = rollback.plans; S.events = rollback.events;
      try { fs.writeFileSync(EVENTS_FILE, rollback.events.map(x => JSON.stringify(x)).join('\n') + '\n'); } catch (_) {}
      return send(res, 500, { error: 'commit_failed' });
    }
    return send(res, 201, { ...plan, idempotent: false });
  }
  return send(res, 404, { error: 'not_found' });
}
server.listen(0, '127.0.0.1', () => console.log('LISTEN ' + server.address().port));
