const PRICE = {
  PRICE_LEVEL_FREE: 0,
  PRICE_LEVEL_INEXPENSIVE: 1,
  PRICE_LEVEL_MODERATE: 2,
  PRICE_LEVEL_EXPENSIVE: 3,
  PRICE_LEVEL_VERY_EXPENSIVE: 4,
};

export function distanceM(a, b) {
  const R = 6371000;
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(h)));
}

export function normalizePlace(p, origin) {
  const loc = p.location;
  return {
    id: p.id,
    name: p.displayName?.text ?? 'Onbekend',
    rating: p.rating ?? null,
    ratingCount: p.userRatingCount ?? 0,
    priceLevel: PRICE[p.priceLevel] ?? null,
    distanceM: loc ? distanceM(origin, { lat: loc.latitude, lng: loc.longitude }) : null,
    cuisine: p.primaryTypeDisplayName?.text ?? 'Restaurant',
    types: p.types ?? [],
    openNow: p.currentOpeningHours?.openNow ?? null,
    servesFood: servesFood(p),
    priceRange: priceRange(p.priceRange),
    website: /^https?:\/\//i.test(p.websiteUri ?? '') ? p.websiteUri : null,
    summary: p.editorialSummary?.text ?? null,
    features: FEATURES.filter(([f]) => p[f] === true).map(([, label]) => label),
    address: p.formattedAddress ?? '',
    photoName: p.photos?.[0]?.name ?? null,
    mapsUrl: p.googleMapsUri ?? null,
    reviews: (p.reviews ?? []).slice(0, 3).map((r) => ({
      author: r.authorAttribution?.displayName ?? '',
      rating: r.rating ?? null,
      text: r.text?.text ?? r.originalText?.text ?? '',
    })),
  };
}

const FEATURES = [
  ['servesVegetarianFood', 'Vegetarisch'], ['servesBeer', 'Bier'], ['servesWine', 'Wijn'], ['servesCocktails', 'Cocktails'],
  ['servesDessert', 'Dessert'], ['servesCoffee', 'Koffie'], ['outdoorSeating', 'Terras'], ['goodForChildren', 'Kindvriendelijk'],
  ['reservable', 'Reserveren mogelijk'],
];

function priceRange(pr) {
  const from = Number(pr?.startPrice?.units);
  if (!Number.isFinite(from)) return null;
  const to = Number(pr.endPrice?.units);
  return { from, to: Number.isFinite(to) ? to : null, currency: pr.startPrice.currencyCode ?? 'EUR' };
}

function servesFood(p) {
  const v = [p.servesLunch, p.servesDinner, p.servesBrunch];
  if (v.some((x) => x === true)) return true;
  if (v.every((x) => x === false)) return false;
  return null;
}

export const score = (r) => (r.rating ?? 0) * Math.log10((r.ratingCount ?? 0) + 1);

export function selectTop(restaurants, { maxPrice = 4, excludeCuisines = [], excludeIds = [] } = {}, limit = 10) {
  const ex = excludeCuisines.map((c) => c.toLowerCase());
  return restaurants
    .filter((r) => r.priceLevel == null || r.priceLevel <= maxPrice)
    .filter((r) => !excludeIds.includes(r.id))
    .filter((r) => !(r.types ?? []).some((t) => ex.some((c) => t.includes(c))))
    .sort((a, b) => score(b) - score(a))
    .slice(0, limit);
}

const FIELDS = [
  'id', 'displayName', 'rating', 'userRatingCount', 'priceLevel', 'location', 'photos', 'reviews',
  'types', 'currentOpeningHours', 'googleMapsUri', 'primaryTypeDisplayName', 'formattedAddress',
  'servesLunch', 'servesDinner', 'servesBrunch', 'priceRange', 'websiteUri', 'editorialSummary',
  'servesVegetarianFood', 'servesBeer', 'servesWine', 'servesCocktails', 'servesDessert', 'servesCoffee',
  'outdoorSeating', 'goodForChildren', 'reservable',
].map((f) => 'places.' + f).join(',');

export async function searchNearby({ lat, lng, radius, openNow = false, includedTypes = ['restaurant'] }, { apiKey, fetchFn = fetch }) {
  const res = await fetchFn('https://places.googleapis.com/v1/places:searchNearby', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': apiKey, 'X-Goog-FieldMask': FIELDS },
    body: JSON.stringify({
      includedTypes,
      maxResultCount: 20,
      rankPreference: 'POPULARITY',
      languageCode: 'nl',
      locationRestriction: { circle: { center: { latitude: lat, longitude: lng }, radius } },
    }),
  });
  if (!res.ok) {
    const detail = res.text ? await res.text().catch(() => '') : '';
    throw new Error(`Places API ${res.status} ${detail}`.trim());
  }
  const data = await res.json();
  return (data.places ?? [])
    .map((p) => normalizePlace(p, { lat, lng }))
    .filter((r) => !openNow || r.openNow !== false);
}

export function photoUrl(photoName, { apiKey }) {
  return `https://places.googleapis.com/v1/${photoName}/media?maxWidthPx=800&key=${encodeURIComponent(apiKey)}`;
}

// Places where you can eat: restaurants, plus bars, pubs and cafés that Google says serve lunch, dinner or brunch.
// Two searches, so drinking places don't crowd restaurants out of the 20 results Google returns per search.
export const DRINK_TYPES = ['bar', 'pub', 'cafe', 'wine_bar'];
export async function searchFood(q, opts) {
  const [food, drink] = await Promise.all([
    searchNearby({ ...q, includedTypes: ['restaurant'] }, opts),
    searchNearby({ ...q, includedTypes: DRINK_TYPES }, opts),
  ]);
  const seen = new Set(food.map((r) => r.id));
  const extra = drink.filter((r) => !seen.has(r.id) && (r.types.includes('restaurant') || r.servesFood === true));
  return [...food, ...extra];
}
