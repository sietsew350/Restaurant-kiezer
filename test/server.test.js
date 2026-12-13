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

test('no restaurants -> phase empty', async () => {
  const s = createServer({ searchFn: async () => [] });
  await new Promise((r) => s.listen(0, r));
  const ws = new WebSocket(`ws://localhost:${s.address().port}/ws`);
  await new Promise((r) => ws.on('open', r));
  const got = new Promise((res) => ws.on('message', (d) => { const m = JSON.parse(d); if (m.state?.phase === 'empty') res(m); }));
  ws.send(JSON.stringify({ type: 'create', name: 'A', lat: 1, lng: 1 }));
  ws.send(JSON.stringify({ type: 'start' }));
  assert.equal((await got).state.phase, 'empty');
  ws.close(); s.close();
});
