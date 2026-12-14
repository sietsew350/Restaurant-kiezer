import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { createServer } from '../server.js';

let srv, url;
const fixtureFetch = async () => (await import('../test/fixtures/places.json', { with: { type: 'json' } })).default;

before(async () => {
  srv = createServer({ searchFn: async ({ lat, lng }) => {
    const { normalizePlace } = await import('../src/places.js');
    return (await fixtureFetch()).places.map((p) => normalizePlace(p, { lat, lng }));
  } });
  await new Promise((r) => srv.listen(0, r));
  url = `ws://localhost:${srv.address().port}/ws`;
});
after(() => srv.close());

function client() {
  const ws = new WebSocket(url);
  const queue = [];
  let waiter = null;
  ws.on('message', (d) => {
    const m = JSON.parse(d);
    if (waiter && waiter.pred(m)) { const w = waiter; waiter = null; w.res(m); } else queue.push(m);
  });
  return {
    ws,
    open: () => new Promise((r) => ws.on('open', r)),
    send: (m) => ws.send(JSON.stringify(m)),
    until: (pred) => {
      const i = queue.findIndex(pred);
      if (i >= 0) return Promise.resolve(queue.splice(0, i + 1).pop());
      queue.length = 0;
      return new Promise((res) => { waiter = { pred, res }; });
    },
  };
}

test('two phones: create, join, start, vote, result; rejoin keeps votes', async () => {
  const a = client(); await a.open();
  a.send({ type: 'create', name: 'Anna', lat: 52.37, lng: 4.895 });
  const s1 = await a.until((m) => m.type === 'state');
  const code = s1.state.code;
  assert.match(code, /^[A-Z]{4}$/);

  const b = client(); await b.open();
  b.send({ type: 'join', code, name: 'Bram' });
  const sb = await b.until((m) => m.type === 'state');
  assert.equal(sb.state.participants.length, 2);

  b.send({ type: 'exclude', list: ['pizza'] });
  a.send({ type: 'filters', filters: { maxPrice: 4, openNow: true, radius: 1000 } });
  a.send({ type: 'start' });
  b.send({ type: 'start' });
  const started = await a.until((m) => m.type === 'state' && m.state.phase === 'swiping');
  const rs = started.state.restaurants;
  assert.ok(rs.length > 0 && rs.length <= 10);
  assert.ok(!rs.some((r) => r.types.includes('pizza_restaurant')));
  assert.ok(!rs.some((r) => r.openNow === false));

  const target = rs[0].id;
  for (const r of rs) a.send({ type: 'vote', rid: r.id, yes: r.id === target });

  // B reconnects mid-swipe with its pid and keeps state
  const bPid = sb.pid;
  b.send({ type: 'vote', rid: rs[0].id, yes: true });
  await b.until((m) => m.type === 'state' && m.state.myVotes[target] === true);
  b.ws.close();
  const b2 = client(); await b2.open();
  b2.send({ type: 'join', code, name: 'Bram', pid: bPid });
  const back = await b2.until((m) => m.type === 'state');
  assert.equal(back.pid, bPid);
  assert.equal(back.state.myVotes[target], true);
  assert.equal(back.state.participants.length, 2);

  for (const r of rs.slice(1)) b2.send({ type: 'vote', rid: r.id, yes: false });
  const res = await b2.until((m) => m.type === 'state' && m.state.phase === 'result');
  assert.equal(res.state.winner.id, target);
  a.ws.close(); b2.ws.close();
});

test('join unknown code gives Dutch error', async () => {
  const c = client(); await c.open();
  c.send({ type: 'join', code: 'ZZZZ', name: 'X' });
  const e = await c.until((m) => m.type === 'error');
  assert.match(e.message, /niet gevonden/);
  c.ws.close();
});

test('no restaurants -> phase empty (not failed)', async () => {
  const { s: srv2, a, b } = await pair(async () => []);
  a.send({ type: 'start' });
  b.send({ type: 'start' });
  const st = (await a.wait((m) => m.state?.phase === 'empty')).state;
  assert.equal(st.failed, false);
  a.ws.close(); b.ws.close(); srv2.close();
});

async function openClient(port) {
  const ws = new WebSocket(`ws://localhost:${port}/ws`);
  const msgs = [];
  ws.on('message', (d) => msgs.push(JSON.parse(d)));
  await new Promise((r) => ws.on('open', r));
  const wait = async (pred) => { for (let i = 0; i < 200; i++) { const m = msgs.find(pred); if (m) return m; await new Promise((r) => setTimeout(r, 10)); } throw new Error('timeout'); };
  return { ws, msgs, send: (m) => ws.send(JSON.stringify(m)), wait };
}

async function pair(searchFn) {
  const s = createServer({ searchFn });
  await new Promise((r) => s.listen(0, r));
  const port = s.address().port;
  const a = await openClient(port);
  a.send({ type: 'create', name: 'A', lat: 1, lng: 1 });
  const code = (await a.wait((m) => m.type === 'state')).state.code;
  const b = await openClient(port);
  b.send({ type: 'join', code, name: 'B' });
  await b.wait((m) => m.type === 'state');
  return { s, a, b, port, code };
}
const R = (id) => ({ id, rating: 4, ratingCount: 10, distanceM: 10, openNow: true, priceLevel: 1, types: [] });

test('search failure after a no-match round lands on a recoverable empty screen', async () => {
  let call = 0;
  const { s, a, b } = await pair(async () => { call++; if (call > 1) throw new Error('quota'); return [R('x')]; });
  a.send({ type: 'start' });
  b.send({ type: 'start' });
  await a.wait((m) => m.state?.phase === 'swiping');
  a.send({ type: 'vote', rid: 'x', yes: false });
  b.send({ type: 'vote', rid: 'x', yes: false });
  const st = await a.wait((m) => m.state?.phase === 'empty');
  assert.equal(st.state.failed, true);
  a.ws.close(); b.ws.close(); s.close();
});

test('third participant gets a Dutch "vol" error', async () => {
  const { s, a, b, port, code } = await pair(async () => [R('x')]);
  const c = await openClient(port);
  c.send({ type: 'join', code, name: 'C' });
  const e = await c.wait((m) => m.type === 'error');
  assert.match(e.message, /vol/);
  a.ws.close(); b.ws.close(); c.ws.close(); s.close();
});

test('start requires two participants', async () => {
  const s = createServer({ searchFn: async () => [R('x')] });
  await new Promise((r) => s.listen(0, r));
  const a = await openClient(s.address().port);
  a.send({ type: 'create', name: 'A', lat: 1, lng: 1 });
  await a.wait((m) => m.type === 'state');
  a.send({ type: 'start' });
  await new Promise((r) => setTimeout(r, 100));
  assert.ok(!a.msgs.some((m) => m.state?.phase === 'swiping'));
  a.ws.close(); s.close();
});

test('again is ignored during swiping', async () => {
  let call = 0;
  const { s, a, b } = await pair(async () => { call++; return [R('x' + call)]; });
  a.send({ type: 'start' });
  b.send({ type: 'start' });
  await a.wait((m) => m.state?.phase === 'swiping');
  const before = call;
  a.send({ type: 'again' });
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(call, before);
  a.ws.close(); b.ws.close(); s.close();
});

test('garbage messages do not crash the server', async () => {
  const { s, a, b } = await pair(async () => [R('x')]);
  for (const raw of ['null', '5', '[]', '"x"', '{"type":5}', '{"type":"filters","filters":null}', '{"type":"join","code":{"a":1}}', '{"type":"create","lat":1e308,"lng":1}']) a.ws.send(raw);
  a.ws.send('x'.repeat(20000)); // te groot: verbinding wordt gesloten, server blijft draaien
  await new Promise((r) => setTimeout(r, 100));
  b.send({ type: 'start' });
  const c = await openClient(s.address().port);
  c.send({ type: 'create', name: 'C', lat: 1, lng: 1 });
  await c.wait((m) => m.type === 'state');
  a.ws.close(); b.ws.close(); c.ws.close(); s.close();
});

test('one phone cannot create endless sessions', async () => {
  const s = createServer({ searchFn: async () => [] });
  await new Promise((r) => s.listen(0, r));
  const a = await openClient(s.address().port);
  for (let i = 0; i < 8; i++) a.send({ type: 'create', name: 'A', lat: 1, lng: 1 });
  await a.wait((m) => m.type === 'error' && /te veel/.test(m.message));
  assert.equal(a.msgs.filter((m) => m.type === 'state').length, 5);
  a.ws.close(); s.close();
});

test('searches per session are capped (cost safety net)', async () => {
  let calls = 0;
  const { s, a, b } = await pair(async () => { calls++; return []; });
  a.send({ type: 'start' }); b.send({ type: 'start' });
  for (let i = 0; i < 40; i++) { a.send({ type: 'again' }); await new Promise((r) => setTimeout(r, 5)); }
  await a.wait((m) => m.state?.failReason === 'limit');
  assert.equal(calls, 20);
  a.ws.close(); b.ws.close(); s.close();
});

test('few results: the server searches wider once and says so', async () => {
  const radii = [];
  const { s, a, b } = await pair(async (q) => { radii.push(q.radius); return q.radius > 1000 ? [R('a1'), R('a2'), R('a3'), R('a4'), R('a5'), R('a6'), R('a7')] : [R('a1')]; });
  a.send({ type: 'start' }); b.send({ type: 'start' });
  const st = (await a.wait((m) => m.state?.phase === 'swiping')).state;
  assert.deepEqual(radii, [1000, 2500]);
  assert.equal(st.restaurants.length, 7);
  assert.equal(st.event.type, 'widened');
  a.ws.close(); b.ws.close(); s.close();
});

test('leave frees the seat for someone else', async () => {
  const { s, a, b, port, code } = await pair(async () => [R('x')]);
  b.send({ type: 'leave' });
  await a.wait((m) => m.state?.event?.type === 'left');
  const c = await openClient(port);
  c.send({ type: 'join', code, name: 'C' });
  await c.wait((m) => m.type === 'state');
  a.ws.close(); b.ws.close(); c.ws.close(); s.close();
});
