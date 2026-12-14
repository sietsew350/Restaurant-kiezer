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
  const anna = st.participants.find((p) => p.name === 'Anna');
  assert.equal(anna.votedCount, 1);
  assert.equal(anna.me, false);
  assert.equal(JSON.stringify(st).includes(a), false); // de geheime id van de ander lekt niet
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

function toResult(ids, likedByBoth) {
  const { s, a, b } = setup();
  s.startRound(ids.map((id) => R(id)));
  for (const p of [a, b]) for (const id of ids) s.vote(p, id, likedByBoth.includes(id));
  s.resolve(() => 0);
  return { s, a, b };
}

test('veto picks another match, tells the other, and the vetoed one cannot be chosen again', () => {
  const { s, a, b } = toResult(['x', 'y'], ['x', 'y']);
  const first = s.winnerId;
  s.veto(a, () => 0);
  assert.notEqual(s.winnerId, first);
  assert.deepEqual(s.publicState(b).event && { type: s.publicState(b).event.type, name: s.publicState(b).event.name }, { type: 'veto', name: 'Anna' });
  s.choose(b, first);
  assert.notEqual(s.winnerId, first);
});

test('veto with no other match becomes a proposal; declining gives the veto back', () => {
  const { s, a, b } = toResult(['x', 'y'], ['x']);
  s.veto(a);
  assert.equal(s.winnerId, 'x');
  assert.deepEqual(s.publicState(b).proposal, { kind: 'veto', mine: false, name: 'Anna' });
  assert.equal(s.answer(a, true), false); // je kunt je eigen voorstel niet goedkeuren
  assert.equal(s.answer(b, false), false);
  assert.equal(s.publicState(a).vetoUsed, false);
  assert.equal(s.publicState(a).event.type, 'declined');
});

test('new round from the result needs the other to agree', () => {
  const { s, a, b } = toResult(['x'], ['x']);
  s.propose(a);
  assert.equal(s.publicState(b).proposal.kind, 'again');
  assert.equal(s.answer(b, true), true);
  assert.equal(s.proposal, null);
  s.propose(b);
  s.cancel(b);
  assert.equal(s.proposal, null);
});

test('leaving frees the seat and tells the other', () => {
  const { s, a, b } = toResult(['x'], ['x']);
  s.leave(b);
  assert.equal(s.participants.length, 1);
  assert.equal(s.phase, 'lobby');
  assert.equal(s.publicState(a).event.type, 'left');
  assert.ok(s.join('Nieuw'));
});

test('filters and exclusions are locked while you are ready', () => {
  const { s, a } = setup();
  s.setReady(a, true);
  s.setFilters(a, { radius: 2000 });
  s.setExclude(a, ['pizza']);
  assert.equal(s.publicState(a).filters.radius, 1000);
  assert.deepEqual(s.publicState(a).myExclude, []);
});
