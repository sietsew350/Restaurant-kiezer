import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHub } from '../src/hub.js';

const R = (id, extra = {}) => ({ id, name: id, rating: 4, ratingCount: 100, distanceM: 100, openNow: true, priceLevel: 1, types: ['restaurant'], photoName: `places/${id}/photos/p`, ...extra });
const tick = () => new Promise((r) => setTimeout(r, 0));

function phone(hub) {
  const msgs = [];
  const c = hub.connect((m) => msgs.push(m));
  return {
    msgs,
    send: async (m) => { c.receive(m); await tick(); await tick(); },
    close: () => c.close(),
    state: () => [...msgs].reverse().find((m) => m.type === 'state')?.state,
    pid: () => [...msgs].reverse().find((m) => m.type === 'state')?.pid,
    error: () => [...msgs].reverse().find((m) => m.type === 'error'),
  };
}

async function pair(search, opts = {}) {
  const hub = createHub({ search, rng: () => 0, ...opts });
  const a = phone(hub);
  await a.send({ type: 'create', name: 'Anna', lat: 52, lng: 4 });
  const code = a.state().code;
  const b = phone(hub);
  await b.send({ type: 'join', code, name: 'Bram' });
  return { hub, a, b, code };
}
async function voteAll(p, yesIds) {
  const s = p.state();
  for (const r of s.restaurants) await p.send({ type: 'vote', rid: r.id, yes: yesIds.includes(r.id), round: s.round });
}

test('garbage messages are ignored, never throw', async () => {
  const hub = createHub({ search: async () => [] });
  const p = phone(hub);
  for (const m of [null, 5, 'x', [], { type: 5 }, { type: 'filters', filters: null }, { type: 'vote' }, { type: 'join', code: { a: 1 } }]) {
    assert.doesNotThrow(() => hub.connect(() => {}).receive(m));
    await p.send(m);
  }
});

test('create needs a valid location and is rate limited per phone', async () => {
  const hub = createHub({ search: async () => [] });
  const p = phone(hub);
  await p.send({ type: 'create', name: 'A', lat: 'x', lng: 4 });
  assert.equal(p.error().code, 'invalid');
  for (let i = 0; i < 6; i++) await p.send({ type: 'create', name: 'A', lat: 52, lng: 4 });
  assert.equal(p.error().code, 'rate');
  assert.equal(hub.store.sessions.size, 5);
});

test('full flow: start, vote, result for both phones', async () => {
  const { a, b } = await pair(async () => [R('x'), R('y')]);
  await b.send({ type: 'start' });
  assert.equal(a.state().phase, 'swiping');
  await voteAll(a, ['x']);
  await voteAll(b, ['x', 'y']);
  assert.equal(a.state().winner.id, 'x');
  assert.equal(b.state().winner.id, 'x');
});

test('start needs two people', async () => {
  const hub = createHub({ search: async () => [R('x')] });
  const a = phone(hub);
  await a.send({ type: 'create', name: 'A', lat: 1, lng: 1 });
  await a.send({ type: 'start' });
  assert.equal(a.state().phase, 'lobby');
});

test('unknown code and full session give clear errors', async () => {
  const { hub, code } = await pair(async () => []);
  const c = phone(hub);
  await c.send({ type: 'join', code: 'ZZZZ', name: 'C' });
  assert.equal(c.error().code, 'not_found');
  await c.send({ type: 'join', code, name: 'C' });
  assert.equal(c.error().code, 'full');
});

test('same name may take over an offline seat (other browser)', async () => {
  const { hub, b, code } = await pair(async () => []);
  b.close();
  const b2 = phone(hub);
  await b2.send({ type: 'join', code, name: 'bram' });
  assert.equal(b2.state().participants.find((p) => p.me).name, 'Bram');
});

test('online status reaches the other phone', async () => {
  const { a, b } = await pair(async () => []);
  b.close();
  await tick();
  assert.equal(a.state().participants.find((p) => !p.me).online, false);
});

test('a hanging search times out into a retryable empty screen', async () => {
  let calls = 0;
  const { a, b } = await pair(() => { calls++; return calls === 1 ? new Promise(() => {}) : Promise.resolve([R('x')]); }, { timeoutMs: 20 });
  await a.send({ type: 'start' });
  assert.equal(a.state().phase, 'loading');
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(a.state().phase, 'empty');
  assert.equal(a.state().failReason, 'network');
  await b.send({ type: 'again' });
  assert.equal(b.state().phase, 'swiping');
});

test('a Google error (status) is reported as google', async () => {
  const { a } = await pair(async () => { const e = new Error('quota'); e.status = 429; throw e; });
  await a.send({ type: 'start' });
  assert.equal(a.state().failReason, 'google');
});

test('nothing left nearby: radius widens automatically, then seen places come back', async () => {
  const calls = [];
  const { a, b } = await pair(async (q) => { calls.push(q.radius); return q.radius >= 2000 ? [R('far')] : []; });
  await a.send({ type: 'start' });
  assert.deepEqual(calls, [1000, 2000]);
  assert.equal(a.state().filters.radius, 2000);
  assert.equal(a.state().event.type, 'widened');
  await voteAll(a, []);
  await voteAll(b, []);
  assert.equal(a.state().phase, 'swiping');
  assert.equal(a.state().restaurants[0].id, 'far');
  assert.equal(a.state().event.type, 'repeat');
});

test('votes for an old round are ignored; unvote works', async () => {
  const { a } = await pair(async () => [R('x'), R('y')]);
  await a.send({ type: 'start' });
  const round = a.state().round;
  await a.send({ type: 'vote', rid: 'x', yes: true, round: round + 5 });
  assert.deepEqual(a.state().myVotes, {});
  await a.send({ type: 'vote', rid: 'x', yes: true, round });
  await a.send({ type: 'unvote', rid: 'x', round });
  assert.deepEqual(a.state().myVotes, {});
});

test('new round needs the partner to agree', async () => {
  let n = 0;
  const { a, b } = await pair(async () => { n++; return [R('x' + n)]; });
  await a.send({ type: 'start' });
  await voteAll(a, ['x1']);
  await voteAll(b, ['x1']);
  await a.send({ type: 'again' });
  assert.equal(b.state().proposal.name, 'Anna');
  assert.equal(n, 1);
  await b.send({ type: 'answer', yes: true });
  assert.equal(n, 2);
  assert.equal(a.state().phase, 'swiping');
});

test('veto carries the winner id; crossing vetoes do not undo each other', async () => {
  const { a, b } = await pair(async () => [R('x', { rating: 4.9 }), R('y'), R('z', { rating: 3 })]);
  await a.send({ type: 'start' });
  await voteAll(a, ['x', 'y', 'z']);
  await voteAll(b, ['x', 'y', 'z']);
  const w = a.state().winner.id;
  a.send({ type: 'veto', winnerId: w });
  await b.send({ type: 'veto', winnerId: w });
  assert.notEqual(a.state().winner.id, w);
  assert.equal(b.state().vetoUsed, false);
  assert.equal(b.state().event.type, 'veto');
});

test('lobby during a search: the late result is dropped', async () => {
  let release;
  const { a } = await pair(() => new Promise((r) => { release = r; }));
  await a.send({ type: 'start' });
  a.send({ type: 'lobby' });
  await a.send({ type: 'filters', filters: { radius: 500 } });
  assert.equal(a.state().phase, 'loading');
});

test('knownPhoto only allows photos of restaurants in a live session', async () => {
  const { hub, a } = await pair(async () => [R('x')]);
  await a.send({ type: 'start' });
  assert.equal(hub.knownPhoto('places/x/photos/p'), true);
  assert.equal(hub.knownPhoto('places/other/photos/p'), false);
});

test('ping gets pong', async () => {
  const hub = createHub({ search: async () => [] });
  const p = phone(hub);
  await p.send({ type: 'ping' });
  assert.equal(p.msgs.at(-1).type, 'pong');
});
