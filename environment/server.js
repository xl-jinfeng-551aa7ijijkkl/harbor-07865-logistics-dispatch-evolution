// Harbor #07865 starter — v1 logistics dispatch read service.
// Only the legacy v1 contract is implemented; the cross-module dispatch evolution is missing.
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname);
const DATA = process.env.HARBOR_DATA_DIR || path.join(ROOT, 'data');
const STATE = process.env.HARBOR_STATE_DIR || path.join(ROOT, '..', 'state');
fs.mkdirSync(STATE, { recursive: true });
const POLICY = JSON.parse(fs.readFileSync(path.join(DATA, 'policy.json'), 'utf8'));

function jl(name) {
  return fs.readFileSync(path.join(DATA, name), 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l));
}
function loadState() {
  const p = path.join(STATE, 'state.json');
  if (fs.existsSync(p)) return JSON.parse(fs.readFileSync(p, 'utf8'));
  const init = {
    waybills: jl('waybills.jsonl'),
    fleet: jl('fleet.jsonl'),
    plans: [],
    events: [],
  };
  fs.writeFileSync(p, JSON.stringify(init, null, 2) + '\n');
  return init;
}
function saveState(s) {
  fs.writeFileSync(path.join(STATE, 'state.json'), JSON.stringify(s, null, 2) + '\n');
}
const ACTORS = jl('actors.jsonl');
const ROUTES = jl('routes.jsonl');
const DEPOTS = jl('depots.jsonl');
const STATE_DATA = loadState();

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

const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://127.0.0.1');
  const a = auth(req);
  if (a.err) return send(res, a.err, a.body);
  const actor = a.actor;
  const p = u.pathname;

  if (req.method === 'GET' && p === '/api/health') {
    return send(res, 200, { ok: true, task: POLICY.task_code });
  }
  if (req.method === 'GET' && p === '/api/waybills') {
    const dep = u.searchParams.get('depot'), st = u.searchParams.get('status');
    const sort = u.searchParams.get('sort') || 'waybill_id', order = u.searchParams.get('order') || 'asc';
    if (dep !== null && !validId(dep, new RegExp(POLICY.depot_id_pattern))) return send(res, 400, { error: 'invalid_depot' });
    if (st !== null && !['pending', 'planned', 'in_transit'].includes(st)) return send(res, 400, { error: 'invalid_status' });
    if (!['waybill_id', 'weight_kg', 'volume_m3', 'priority'].includes(sort) || !['asc', 'desc'].includes(order))
      return send(res, 400, { error: 'invalid_sort' });
    if (!checkDepot(actor, dep)) return send(res, 403, { error: 'depot_forbidden' });
    let rows = STATE_DATA.waybills.filter(w => (dep === null || w.depot_id === dep) && (st === null || w.status === st));
    rows = rows.slice().sort((x, y) => {
      const c = typeof x[sort] === 'number' ? x[sort] - y[sort] : String(x[sort]).localeCompare(String(y[sort]));
      return order === 'asc' ? c : -c;
    });
    return send(res, 200, { items: rows.map(publicWaybill), count: rows.length });
  }
  if (req.method === 'GET' && p.startsWith('/api/waybills/')) {
    const id = decodeURIComponent(p.slice('/api/waybills/'.length));
    if (!validId(id, /^WB-\d{5}$/)) return send(res, 400, { error: 'invalid_waybill_id' });
    const w = STATE_DATA.waybills.find(x => x.waybill_id === id);
    if (!w) return send(res, 404, { error: 'not_found' });
    if (!checkDepot(actor, w.depot_id)) return send(res, 403, { error: 'depot_forbidden' });
    return send(res, 200, publicWaybill(w));
  }
  if (req.method === 'GET' && p === '/api/fleet') {
    const dep = u.searchParams.get('depot');
    if (dep !== null && !validId(dep, new RegExp(POLICY.depot_id_pattern))) return send(res, 400, { error: 'invalid_depot' });
    if (!checkDepot(actor, dep)) return send(res, 403, { error: 'depot_forbidden' });
    const rows = STATE_DATA.fleet.filter(v => dep === null || v.depot_id === dep);
    return send(res, 200, { items: rows.map(publicVehicle), count: rows.length });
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
    const rows = STATE_DATA.events.slice(-lim);
    return send(res, 200, { items: rows, count: STATE_DATA.events.length });
  }
  return send(res, 404, { error: 'not_found' });
});
server.listen(0, '127.0.0.1', () => console.log('LISTEN ' + server.address().port));
