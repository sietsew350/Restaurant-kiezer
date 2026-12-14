import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SessionStore, makeCode } from '../src/session.js';

const R = (id, rating = 4) => ({ id, rating, ratingCount: 100, distanceM: 100 });
const loc = { lat: 52, lng: 4 };

function setup() {
  const store = new SessionStore();
  const s = store.create(loc);
  const a = s.join('Anna');
  const b = s.join('Bram');
  return { store, s, a, b };
}

test('makeCode: 4 letters without I or O', () => {
  for (let i = 0; i < 200; i++) assert.match(makeCode(), /^[A-HJ-NP-Z]{4}$/);
});

test('create/get round trip and default filters', () => {
  const { store, s } = setup();
  assert.equal(store.get(s.code), s);
  assert.equal(store.get(s.code.toLowerCase()), s);
  assert.equal(s.phase, 'lobby');
  assert.deepEqual(s.filters, { openNow: true });
});

test('budget and distance are per person; search uses the widest; open-now is shared', () => {
  const { s, a, b } = setup();
  s.setFilters(a, { radius: 500, maxPrice: 2 });
  s.setFilters(b, { radius: 2000, maxPrice: 3, openNow: false });
  assert.deepEqual(s.publicState(a).filters, { radius: 500, maxPrice: 2, openNow: false });
  assert.deepEqual(s.publicState(b).filters, { radius: 2000, maxPrice: 3, openNow: false });
  assert.equal(JSON.stringify(s.publicState(a)).includes('2000'), false); // de keuze van de ander blijft geheim
  assert.deepEqual(s.searchFilters(), { radius: 2000, maxPrice: 3, openNow: false });
  s.setFilters('stranger', { radius: 1000 });
  s.setFilters(a, { radius: 99999, maxPrice: 9 });
  s.setFilters(a, null);
  assert.deepEqual(s.publicState(a).filters, { radius: 500, maxPrice: 2, openNow: false });
});

test('rejoin with existing pid keeps votes', () => {
  const { s, a } = setup();
  s.startRound([R('x'), R('y')]);
  s.vote(a, 'x', true);
  assert.equal(s.join('Anna', a), a);
  assert.equal(s.participants.length, 2);
  assert.equal(s.votes[a].x, true);
});

test('vote ignores unknown restaurant and wrong phase', () => {
  const { s, a } = setup();
  s.vote(a, 'x', true);
  assert.deepEqual(s.votes[a] ?? {}, {});
  s.startRound([R('x')]);
  s.vote(a, 'zzz', true);
  assert.deepEqual(s.votes[a] ?? {}, {});
});

test('publicState hides other participants votes', () => {
  const { s, a, b } = setup();
  s.startRound([R('x'), R('y')]);
  s.vote(a, 'x', true);
  const st = s.publicState(b);
  assert.deepEqual(st.myVotes, {});
  assert.equal(JSON.stringify(st).includes('"x":true'), false);
  const anna = st.participants.find((p) => p.id === a);
  assert.equal(anna.votedCount, 1);
  assert.equal(st.isHost, true);
  assert.equal(s.publicState(a).isHost, true);
});

test('isDone only when everyone voted on everything', () => {
  const { s, a, b } = setup();
  s.startRound([R('x')]);
  s.vote(a, 'x', true);
  assert.equal(s.isDone(), false);
  s.vote(b, 'x', true);
  assert.equal(s.isDone(), true);
});

test('resolve with a match -> result and winner', () => {
  const { s, a, b } = setup();
  s.startRound([R('x'), R('y')]);
  for (const p of [a, b]) { s.vote(p, 'x', true); s.vote(p, 'y', false); }
  assert.equal(s.resolve(() => 0), 'result');
  assert.equal(s.phase, 'result');
  assert.equal(s.winnerId, 'x');
});

test('resolve with no match but a yes -> retry round with those, votes cleared', () => {
  const { s, a, b } = setup();
  s.startRound([R('x'), R('y'), R('z')]);
  s.vote(a, 'x', true); s.vote(a, 'y', false); s.vote(a, 'z', false);
  s.vote(b, 'x', false); s.vote(b, 'y', true); s.vote(b, 'z', false);
  assert.equal(s.resolve(() => 0), 'retry');
  assert.equal(s.phase, 'swiping');
  assert.deepEqual(s.restaurants.map((r) => r.id), ['x', 'y']);
  assert.deepEqual(s.votes, {});
  assert.equal(s.round, 2);
  assert.equal(s.roundType, 'retry');
});

test('resolve in a retry round without match -> fresh (no endless retry)', () => {
  const { s, a, b } = setup();
  s.startRound([R('x'), R('y')], 'retry');
  s.vote(a, 'x', true); s.vote(a, 'y', false);
  s.vote(b, 'x', false); s.vote(b, 'y', true);
  assert.equal(s.resolve(() => 0), 'fresh');
});

test('resolve with nobody saying yes -> fresh; seenIds accumulate', () => {
  const { s, a, b } = setup();
  s.startRound([R('x')]);
  s.vote(a, 'x', false); s.vote(b, 'x', false);
  assert.equal(s.resolve(() => 0), 'fresh');
  assert.deepEqual(s.seenIds, ['x']);
});

test('veto re-picks another match once per person', () => {
  const { s, a, b } = setup();
  s.startRound([R('x', 4.9), R('y', 4.0)]);
  for (const p of [a, b]) { s.vote(p, 'x', true); s.vote(p, 'y', true); }
  s.resolve(() => 0);
  assert.equal(s.winnerId, 'x');
  s.veto(a, () => 0);
  assert.equal(s.winnerId, 'y');
  s.veto(a, () => 0);
  assert.equal(s.winnerId, 'y');
  assert.equal(s.publicState(a).vetoUsed, true);
  assert.equal(s.publicState(b).vetoUsed, false);
});

test('veto when only one match keeps it (nothing else to pick) and uses veto', () => {
  const { s, a, b } = setup();
  s.startRound([R('x')]);
  s.vote(a, 'x', true); s.vote(b, 'x', true);
  s.resolve(() => 0);
  s.veto(a, () => 0);
  assert.equal(s.winnerId, 'x');
});

test('sweep removes sessions idle > 6h', () => {
  const store = new SessionStore();
  const s = store.create(loc);
  s.touchedAt = 0;
  store.sweep(6 * 3600 * 1000 + 1);
  assert.equal(store.get(s.code), undefined);
});

test('join refuses a third participant (returns null) but allows rejoin', () => {
  const { s, a } = setup();
  assert.equal(s.join('Derde'), null);
  assert.equal(s.participants.length, 2);
  assert.equal(s.join('Anna', a), a);
});

test('rejoin name is capped to 30 chars', () => {
  const { s, a } = setup();
  s.join('x'.repeat(100), a);
  assert.equal(s.participants[0].name.length, 30);
});

test('search only starts when both are ready; ready can be withdrawn', () => {
  const { s, a, b } = setup();
  assert.equal(s.setReady(a, true), false);
  assert.equal(s.publicState(b).participants.find((p) => p.name === 'Anna').ready, true);
  s.setReady(a, false);
  assert.equal(s.setReady(b, true), false);
  assert.equal(s.setReady(a, true), true);
  s.startRound([R('x')]);
  assert.equal(s.participants.some((p) => s.publicState(a).participants.find((q) => q.name === p.name).ready), false);
});

test('all matches are shown and either partner can choose one of them', () => {
  const { s, a, b } = setup();
  s.startRound([R('x'), R('y'), R('z')]);
  for (const p of [a, b]) { s.vote(p, 'x', true); s.vote(p, 'y', true); s.vote(p, 'z', false); }
  s.resolve(() => 0);
  assert.deepEqual(s.publicState(a).matches.map((r) => r.id).sort(), ['x', 'y']);
  const other = s.publicState(a).winner.id === 'x' ? 'y' : 'x';
  s.choose(b, 'z');
  assert.notEqual(s.publicState(a).winner.id, 'z');
  s.choose(b, other);
  assert.equal(s.publicState(a).winner.id, other);
  assert.equal(s.publicState(a).chosenBy, 'Bram');
});
