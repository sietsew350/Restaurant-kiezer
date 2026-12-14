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
function playRound(s, votesA, votesB, a, b) {
  for (const [rid, y] of Object.entries(votesA)) s.vote(a, rid, y, s.round);
  for (const [rid, y] of Object.entries(votesB)) s.vote(b, rid, y, s.round);
}

test('makeCode: 4 letters without I or O', () => {
  for (let i = 0; i < 200; i++) assert.match(makeCode(), /^[A-HJ-NP-Z]{4}$/);
});

test('create/get round trip and default filters', () => {
  const { store, s } = setup();
  assert.equal(store.get(s.code), s);
  assert.equal(store.get(s.code.toLowerCase()), s);
  assert.equal(s.phase, 'lobby');
  assert.deepEqual(s.filters, { radius: 1000, maxPrice: 4, openNow: true });
});

test('store refuses new sessions beyond its maximum', () => {
  const store = new SessionStore({ max: 2 });
  assert.ok(store.create(loc));
  assert.ok(store.create(loc));
  assert.equal(store.create(loc), null);
});

test('both participants may set filters; invalid values and non-objects are ignored', () => {
  const { s, b } = setup();
  s.setFilters(b, { radius: 2000, maxPrice: 2, openNow: false });
  assert.deepEqual(s.filters, { radius: 2000, maxPrice: 2, openNow: false });
  s.setFilters(b, { radius: 99999, maxPrice: 9, openNow: 'x' });
  s.setFilters(b, null);
  s.setFilters('stranger', { radius: 500 });
  assert.deepEqual(s.filters, { radius: 2000, maxPrice: 2, openNow: false });
});

test('setExclude keeps only known cuisine keys', () => {
  const { s, a } = setup();
  s.setExclude(a, ['pizza', '', 'restaurant', 'x'.repeat(1e5), 'sushi', 'pizza']);
  assert.deepEqual(s.publicState(a).myExclude, ['pizza', 'sushi']);
});

test('third participant refused; rejoin with pid keeps votes and caps name', () => {
  const { s, a } = setup();
  assert.equal(s.join('Derde'), null);
  s.startRound([R('x'), R('y')]);
  s.vote(a, 'x', true, s.round);
  assert.equal(s.join('y'.repeat(100), a), a);
  assert.equal(s.participants[0].name.length, 30);
  assert.equal(s.votes[a].x, true);
});

test('full session: same name may take over a seat that is offline', () => {
  const { s, b } = setup();
  assert.equal(s.join('bram ', undefined, (id) => id !== b), b);
  assert.equal(s.join('Bram', undefined, () => true), null);
});

test('vote needs the current round number; unvote removes a vote', () => {
  const { s, a } = setup();
  s.startRound([R('x'), R('y')]);
  s.vote(a, 'x', true, s.round - 1);
  assert.equal(s.votes[a]?.x, undefined);
  s.vote(a, 'zzz', true, s.round);
  s.vote(a, 'x', true, s.round);
  assert.equal(s.votes[a].x, true);
  s.unvote(a, 'x', s.round);
  assert.equal(s.votes[a].x, undefined);
});

test('publicState shows names, online and counts, never other ids or votes', () => {
  const { s, a, b } = setup();
  s.startRound([R('x'), R('y')]);
  s.vote(a, 'x', true, s.round);
  const st = s.publicState(b, (id) => id === a);
  const json = JSON.stringify(st);
  assert.equal(json.includes(a), false);
  assert.equal(json.includes('"x":true'), false);
  assert.deepEqual(st.participants, [
    { name: 'Anna', me: false, online: true, votedCount: 1 },
    { name: 'Bram', me: true, online: false, votedCount: 0 },
  ]);
  assert.equal(st.you, b);
});

test('resolve: match -> result; retry with single yeses; retry without match -> fresh', () => {
  const { s, a, b } = setup();
  s.startRound([R('x'), R('y'), R('z')]);
  playRound(s, { x: true, y: false, z: false }, { x: false, y: true, z: false }, a, b);
  assert.equal(s.resolve(() => 0), 'retry');
  assert.deepEqual(s.restaurants.map((r) => r.id), ['x', 'y']);
  playRound(s, { x: true, y: false }, { x: false, y: true }, a, b);
  assert.equal(s.resolve(() => 0), 'fresh');
  s.startRound([R('p'), R('q')]);
  playRound(s, { p: true, q: true }, { p: true, q: false }, a, b);
  assert.equal(s.resolve(() => 0), 'result');
  assert.equal(s.winnerId, 'p');
});

test('loading: search token guards against stale results and lobby races', () => {
  const { s } = setup();
  const t1 = s.beginSearch();
  assert.equal(s.phase, 'loading');
  const t2 = s.beginSearch();
  assert.equal(s.finishSearch(t1, [R('old')]), false);
  assert.equal(s.finishSearch(t2, [R('new')]), true);
  assert.equal(s.restaurants[0].id, 'new');
  const t3 = s.beginSearch();
  s.fail(t3, 'google');
  assert.equal(s.phase, 'empty');
  assert.equal(s.publicState(null).failReason, 'google');
});

function toResult(cands) {
  const { s, a, b } = setup();
  s.startRound(cands);
  const yes = Object.fromEntries(cands.map((r) => [r.id, true]));
  playRound(s, yes, yes, a, b);
  s.resolve(() => 0);
  return { s, a, b };
}

test('veto with several matches re-picks, is used once and notifies the other', () => {
  const { s, a, b } = toResult([R('x', 4.9), R('y', 4.0)]);
  assert.equal(s.winnerId, 'x');
  assert.equal(s.veto(a, 'x', () => 0), 'veto');
  assert.equal(s.winnerId, 'y');
  assert.equal(s.veto(a, 'y', () => 0), null);
  const ev = s.publicState(b).event;
  assert.equal(ev.type, 'veto');
  assert.equal(ev.name, 'Anna');
  assert.equal(ev.mine, false);
});

test('veto for a winner that already changed is ignored (simultaneous veto)', () => {
  const { s, a, b } = toResult([R('x', 4.9), R('y', 4.0), R('z', 3.0)]);
  s.veto(a, 'x', () => 0);
  assert.equal(s.veto(b, 'x', () => 0), null);
  assert.equal(s.publicState(b).vetoUsed, false);
  assert.equal(s.winnerId, 'y');
});

test('veto that leaves no match turns into a proposal for a new round', () => {
  const { s, a, b } = toResult([R('x')]);
  assert.equal(s.veto(a, 'x', () => 0), 'proposal');
  assert.equal(s.publicState(a).vetoUsed, true);
  const st = s.publicState(b);
  assert.deepEqual(st.proposal, { kind: 'veto', name: 'Anna', mine: false });
  assert.equal(s.phase, 'result');
});

test('new round is a proposal the other must accept; proposer can cancel; decline notifies', () => {
  const { s, a, b } = toResult([R('x')]);
  assert.equal(s.propose(a), 'proposal');
  assert.equal(s.answer(a, true), null);
  assert.equal(s.answer(b, false), 'declined');
  assert.equal(s.publicState(a).proposal, null);
  assert.equal(s.publicState(a).event.type, 'declined');
  s.propose(a);
  s.cancel(a);
  assert.equal(s.publicState(b).proposal, null);
  s.propose(b);
  assert.equal(s.answer(a, true), 'fresh');
});

test('propose from the empty screen starts a fresh search straight away', () => {
  const { s, a } = setup();
  s.startRound([]);
  assert.equal(s.phase, 'empty');
  assert.equal(s.propose(a), 'fresh');
});

test('toLobby allowed from empty and result, resets seen restaurants', () => {
  const { s, a } = toResult([R('x')]);
  s.toLobby(a);
  assert.equal(s.phase, 'lobby');
  assert.deepEqual(s.seenIds, []);
});

test('sweep removes sessions idle > 6h', () => {
  const store = new SessionStore();
  const s = store.create(loc);
  s.touchedAt = 0;
  store.sweep(6 * 3600 * 1000 + 1);
  assert.equal(store.get(s.code), undefined);
});
