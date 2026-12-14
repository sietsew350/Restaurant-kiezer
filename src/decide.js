export function matches(restaurants, votes) {
  const people = Object.values(votes);
  if (people.length === 0) return [];
  return restaurants.filter((r) => people.every((v) => v[r.id] === true));
}

const finite = (x, d) => (Number.isFinite(x) ? x : d);

// How good a place looks: rating times (dampened) number of reviews. Unrated places count as a
// modest 4 stars and few-review places as 5 reviews, so they are not buried.
export function quality(r) {
  const rating = Math.min(5, Math.max(1, finite(r.rating, 4)));
  const count = Math.min(1e6, Math.max(5, finite(r.ratingCount, 0)));
  return rating * Math.log10(count + 1);
}

// Chance weight for the draw: quality, a bit less the further you have to walk (unknown = 500 m).
export function weight(r) {
  const d = Math.min(20000, Math.max(0, finite(r.distanceM, 500)));
  return quality(r) / (1 + d / 1000);
}

export function pickWinner(candidates, vetoedIds = [], rng = Math.random) {
  if (candidates.length === 0) return null;
  const sorted = [...candidates].sort((a, b) => weight(b) - weight(a));
  const pool = sorted.filter((r) => !vetoedIds.includes(r.id));
  if (pool.length === 0) return sorted[0];
  const total = pool.reduce((s, r) => s + weight(r), 0);
  let x = rng() * total;
  for (const r of pool) {
    x -= weight(r);
    if (x < 0) return r;
  }
  return pool[pool.length - 1];
}

export function nextRound(restaurants, votes) {
  const people = Object.values(votes);
  const liked = restaurants.filter((r) => people.some((v) => v[r.id] === true));
  return liked.length > 0 ? { type: 'retry', restaurants: liked } : { type: 'fresh' };
}
