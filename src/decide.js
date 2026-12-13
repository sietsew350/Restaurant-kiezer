export function matches(restaurants, votes) {
  const people = Object.values(votes);
  if (people.length === 0) return [];
  return restaurants.filter((r) => people.every((v) => v[r.id] === true));
}

export function weight(r) {
  const quality = r.rating == null ? 1 : r.rating * Math.log10((r.ratingCount ?? 0) + 1) || 1;
  return quality / (1 + (r.distanceM ?? 0) / 1000);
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
