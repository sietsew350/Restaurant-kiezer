import { quality } from './decide.js';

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

// Google geeft vaak alleen "Een Indisch restaurant." Dat zegt niets: weglaten.
function usefulSummary(text) {
  const t = (text ?? '').trim();
  return t.split(/\s+/).length >= 4 ? t : null;
}

// Een kort stukje uit de eerste review met echte inhoud.
function reviewQuote(reviews = []) {
  const t = reviews.map((r) => (r.text?.text ?? r.originalText?.text ?? '').replace(/\s+/g, ' ').trim()).find((x) => x.length >= 40);
  if (!t) return null;
  if (t.length <= 140) return t;
  return t.slice(0, 140).replace(/\s+\S*$/, '') + '…';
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
    cuisine: p.primaryTypeDisplayName?.text ?? kind(p.types),
    types: p.types ?? [],
    openNow: p.currentOpeningHours?.openNow ?? null,
    closesAt: isoOrNull(p.currentOpeningHours?.nextCloseTime),
    hoursToday: todayHours(p.currentOpeningHours?.weekdayDescriptions),
    phone: typeof p.nationalPhoneNumber === 'string' ? p.nationalPhoneNumber.slice(0, 30) : null,
    servesFood: servesFood(p),
    priceRange: priceRange(p.priceRange),
    website: /^https?:\/\//i.test(p.websiteUri ?? '') ? p.websiteUri : null,
    summary: usefulSummary(p.editorialSummary?.text),
    quote: reviewQuote(p.reviews),
    features: FEATURES.filter(([f]) => p[f] === true).map(([, label]) => label),
    address: p.formattedAddress ?? '',
    photoName: p.photos?.[0]?.name ?? null,
    mapsUrl: /^https:\/\//i.test(p.googleMapsUri ?? '') ? p.googleMapsUri : null,
    photoAuthor: author(p.photos?.[0]?.authorAttributions?.[0]),
    reviews: (p.reviews ?? []).slice(0, 3).map((r) => ({
      author: r.authorAttribution?.displayName ?? '',
      authorUri: author(r.authorAttribution)?.uri ?? null,
      rating: r.rating ?? null,
      text: r.text?.text ?? r.originalText?.text ?? '',
      when: r.relativePublishTimeDescription ?? null,
    })),
  };
}

function kind(types = []) {
  if (types.includes('pub') || types.includes('bar')) return 'Café';
  if (types.includes('cafe')) return 'Koffiehuis';
  return 'Restaurant';
}

function isoOrNull(s) {
  return typeof s === 'string' && !Number.isNaN(Date.parse(s)) ? s : null;
}

// Google geeft de uren per weekdag, maandag eerst: "maandag: 11:30–22:00".
function todayHours(list, now = new Date()) {
  if (!Array.isArray(list) || list.length !== 7) return null;
  const line = list[(now.getDay() + 6) % 7];
  return typeof line === 'string' ? line.replace(/^[^:]+:\s*/, '') : null;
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

function author(a) {
  if (!a?.displayName) return null;
  return { name: a.displayName, uri: /^https:\/\//i.test(a.uri ?? '') ? a.uri : null };
}

function servesFood(p) {
  const v = [p.servesLunch, p.servesDinner, p.servesBrunch];
  if (v.some((x) => x === true)) return true;
  if (v.some((x) => x === false)) return false; // Google zegt uitdrukkelijk: geen lunch/diner
  return null;
}

// The 'geen zin in' choices; anything else a client sends is ignored.
export const CUISINE_KEYS = ['pizza', 'italian', 'sushi', 'hamburger', 'indian', 'chinese', 'thai', 'mexican', 'fast_food', 'vegetarian'];

export function selectTop(restaurants, { maxPrice = 4, excludeCuisines = [], excludeIds = [] } = {}, limit = 10) {
  const ex = excludeCuisines.filter((c) => CUISINE_KEYS.includes(c));
  return restaurants
    .filter((r) => r.priceLevel == null || r.priceLevel <= maxPrice)
    .filter((r) => !excludeIds.includes(r.id))
    .filter((r) => !(r.types ?? []).some((t) => ex.some((c) => t.includes(c))))
    .sort((a, b) => quality(b) - quality(a))
    .slice(0, limit);
}

const FIELDS = [
  'id', 'displayName', 'rating', 'userRatingCount', 'priceLevel', 'location', 'photos', 'reviews',
  'types', 'currentOpeningHours', 'googleMapsUri', 'primaryTypeDisplayName', 'formattedAddress',
  'servesLunch', 'servesDinner', 'servesBrunch', 'priceRange', 'websiteUri', 'editorialSummary',
  'servesVegetarianFood', 'servesBeer', 'servesWine', 'servesCocktails', 'servesDessert', 'servesCoffee',
  'outdoorSeating', 'goodForChildren', 'reservable', 'nationalPhoneNumber',
].map((f) => 'places.' + f).join(',');

export async function searchNearby({ lat, lng, radius, openNow = false, includedTypes = ['restaurant'] }, { apiKey, fetchFn = fetch }) {
  const res = await fetchFn('https://places.googleapis.com/v1/places:searchNearby', {
    method: 'POST',
    signal: AbortSignal.timeout(8000),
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
    const err = new Error(`Places API ${res.status} ${detail}`.trim());
    err.status = res.status;
    throw err;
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
  const extra = drink.filter((r) => !seen.has(r.id) && (r.types.includes('restaurant') || r.servesFood !== false));
  return [...food, ...extra];
}
