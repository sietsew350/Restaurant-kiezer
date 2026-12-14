import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matches, pickWinner, nextRound, weight } from '../src/decide.js';

const R = (id, rating = 4, ratingCount = 100, distanceM = 0) => ({ id, rating, ratingCount, distanceM });
const list = [R('a'), R('b'), R('c')];

test('matches: only restaurants every participant liked', () => {
  const votes = { p1: { a: true, b: true, c: false }, p2: { a: true, b: false, c: false } };
  assert.deepEqual(matches(list, votes).map((r) => r.id), ['a']);
});

test('matches: empty when no votes', () => {
  assert.deepEqual(matches(list, {}), []);
});

test('weight favours rating and proximity, null rating counts as 1', () => {
  assert.ok(weight(R('x', 4.5, 100, 0)) > weight(R('y', 4.5, 100, 2000)));
  assert.ok(weight(R('x', 4.8, 100, 0)) > weight(R('y', 3.0, 100, 0)));
  assert.ok(weight({ id: 'n', rating: null, ratingCount: 0, distanceM: null }) > 0);
});

test('pickWinner with rng 0 picks highest weight first', () => {
  const c = [R('low', 3.0), R('high', 4.9)];
  assert.equal(pickWinner(c, [], () => 0).id, 'high');
});

test('pickWinner with rng near 1 picks the last in weight order', () => {
  const c = [R('low', 3.0), R('high', 4.9)];
  assert.equal(pickWinner(c, [], () => 0.9999).id, 'low');
});

test('pickWinner excludes vetoed', () => {
  const c = [R('low', 3.0), R('high', 4.9)];
  assert.equal(pickWinner(c, ['high'], () => 0).id, 'low');
});

test('pickWinner when all vetoed falls back to highest weight', () => {
  const c = [R('low', 3.0), R('high', 4.9)];
  assert.equal(pickWinner(c, ['low', 'high'], () => 0.9).id, 'high');
});

test('pickWinner empty -> null', () => {
  assert.equal(pickWinner([], [], Math.random), null);
});

test('nextRound retries with restaurants that got at least one yes', () => {
  const votes = { p1: { a: true, b: false, c: false }, p2: { a: false, b: false, c: true } };
  const n = nextRound(list, votes);
  assert.equal(n.type, 'retry');
  assert.deepEqual(n.restaurants.map((r) => r.id), ['a', 'c']);
});

test('nextRound fresh when nobody said yes', () => {
  const votes = { p1: { a: false, b: false, c: false }, p2: { a: false, b: false, c: false } };
  assert.deepEqual(nextRound(list, votes), { type: 'fresh' });
});

import { quality } from '../src/decide.js';

test('quality: unrated place gets a modest default instead of near zero', () => {
  const unrated = quality({ rating: null, ratingCount: 0 });
  const normal = quality({ rating: 4.3, ratingCount: 250 });
  assert.ok(unrated > normal / 4, `${unrated} vs ${normal}`);
  assert.ok(unrated < normal);
});

test('quality: rating with 0 or 1 reviews is not below an unrated place', () => {
  assert.ok(quality({ rating: 4, ratingCount: 1 }) >= quality({ rating: null, ratingCount: 0 }) * 0.9);
});

test('weight is always finite and positive', () => {
  for (const r of [{ rating: 4, ratingCount: Infinity, distanceM: 0 }, { rating: NaN, ratingCount: 3, distanceM: -5 }, { distanceM: null }]) {
    const w = weight(r);
    assert.ok(Number.isFinite(w) && w > 0, String(w));
  }
});

test('unknown distance counts as 500 m, not as 0', () => {
  assert.equal(weight({ rating: 4, ratingCount: 99, distanceM: null }), weight({ rating: 4, ratingCount: 99, distanceM: 500 }));
});
