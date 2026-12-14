import { test } from 'node:test';
import assert from 'node:assert/strict';
import { searchNearby, photoUrl } from '../src/places.js';

const okFetch = (body, calls) => async (url, init) => {
  calls.push({ url, init });
  return { ok: true, status: 200, json: async () => body };
};

test('searchNearby calls Places API (New) with key, field mask and circle', async () => {
  const calls = [];
  await searchNearby({ lat: 52.1, lng: 4.3, radius: 1000, openNow: false }, { apiKey: 'K', fetchFn: okFetch({ places: [] }, calls) });
  assert.equal(calls[0].url, 'https://places.googleapis.com/v1/places:searchNearby');
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.headers['X-Goog-Api-Key'], 'K');
  const mask = calls[0].init.headers['X-Goog-FieldMask'];
  for (const f of ['places.id', 'places.displayName', 'places.rating', 'places.userRatingCount', 'places.priceLevel', 'places.location', 'places.photos', 'places.reviews', 'places.types', 'places.currentOpeningHours', 'places.googleMapsUri', 'places.primaryTypeDisplayName', 'places.formattedAddress']) {
    assert.ok(mask.includes(f), f);
  }
  const body = JSON.parse(calls[0].init.body);
  assert.deepEqual(body.includedTypes, ['restaurant']);
  assert.equal(body.maxResultCount, 20);
  assert.equal(body.rankPreference, 'POPULARITY');
  assert.equal(body.languageCode, 'nl');
  assert.deepEqual(body.locationRestriction, { circle: { center: { latitude: 52.1, longitude: 4.3 }, radius: 1000 } });
});

test('searchNearby normalizes results and drops closed places when openNow', async () => {
  const places = [
    { id: 'a', currentOpeningHours: { openNow: true }, location: { latitude: 52.1, longitude: 4.3 } },
    { id: 'b', currentOpeningHours: { openNow: false } },
    { id: 'c' },
  ];
  const r = await searchNearby({ lat: 52.1, lng: 4.3, radius: 500, openNow: true }, { apiKey: 'K', fetchFn: okFetch({ places }, []) });
  assert.deepEqual(r.map((x) => x.id), ['a', 'c']);
  assert.equal(r[0].distanceM, 0);
});

test('searchNearby returns [] for empty response', async () => {
  const r = await searchNearby({ lat: 0, lng: 0, radius: 500 }, { apiKey: 'K', fetchFn: okFetch({}, []) });
  assert.deepEqual(r, []);
});

test('searchNearby throws with status on non-2xx', async () => {
  const fetchFn = async () => ({ ok: false, status: 403, json: async () => ({}), text: async () => 'denied' });
  await assert.rejects(searchNearby({ lat: 0, lng: 0, radius: 500 }, { apiKey: 'K', fetchFn }), /403/);
});

test('photoUrl builds media URL', () => {
  assert.equal(photoUrl('places/a/photos/p', { apiKey: 'K' }), 'https://places.googleapis.com/v1/places/a/photos/p/media?maxWidthPx=800&key=K');
});

import { searchFood, normalizePlace } from '../src/places.js';

test('normalizePlace sets servesFood from servesLunch/Dinner/Brunch', () => {
  const o = { lat: 0, lng: 0 };
  assert.equal(normalizePlace({ id: 'a', servesDinner: true }, o).servesFood, true);
  assert.equal(normalizePlace({ id: 'a', servesLunch: false, servesDinner: false, servesBrunch: false }, o).servesFood, false);
  assert.equal(normalizePlace({ id: 'a' }, o).servesFood, null);
});

test('searchNearby asks for serves* fields and accepts includedTypes', async () => {
  const calls = [];
  await searchNearby({ lat: 1, lng: 1, radius: 500, includedTypes: ['bar', 'pub'] }, { apiKey: 'K', fetchFn: okFetch({}, calls) });
  const mask = calls[0].init.headers['X-Goog-FieldMask'];
  for (const f of ['places.servesLunch', 'places.servesDinner', 'places.servesBrunch']) assert.ok(mask.includes(f), f);
  assert.deepEqual(JSON.parse(calls[0].init.body).includedTypes, ['bar', 'pub']);
});

test('searchFood merges restaurants with bars/pubs/cafes that serve food', async () => {
  const calls = [];
  const fetchFn = async (url, init) => {
    const types = JSON.parse(init.body).includedTypes;
    calls.push(types);
    const places = types.includes('restaurant')
      ? [{ id: 'r1', types: ['restaurant'] }, { id: 'both', types: ['pub', 'restaurant'] }]
      : [
        { id: 'pubfood', types: ['pub', 'bar'], servesDinner: true },
        { id: 'cocktails', types: ['bar'], servesLunch: false, servesDinner: false },
        { id: 'unknown', types: ['cafe'] },
        { id: 'both', types: ['pub', 'restaurant'] },
      ];
    return { ok: true, status: 200, json: async () => ({ places }) };
  };
  const r = await searchFood({ lat: 0, lng: 0, radius: 500 }, { apiKey: 'K', fetchFn });
  assert.deepEqual(calls, [['restaurant'], ['bar', 'pub', 'cafe', 'wine_bar']]);
  assert.deepEqual(r.map((x) => x.id).sort(), ['both', 'pubfood', 'r1', 'unknown']); // onbekend eten = meenemen (veel Belgische cafés)
});

test('field mask includes price range, website, summary and feature fields', async () => {
  const calls = [];
  await searchNearby({ lat: 1, lng: 1, radius: 500 }, { apiKey: 'K', fetchFn: okFetch({}, calls) });
  const mask = calls[0].init.headers['X-Goog-FieldMask'];
  for (const f of ['priceRange', 'websiteUri', 'editorialSummary', 'servesVegetarianFood', 'servesBeer', 'servesWine', 'servesCocktails', 'servesDessert', 'servesCoffee', 'outdoorSeating', 'goodForChildren', 'reservable']) {
    assert.ok(mask.includes('places.' + f), f);
  }
});

test('searchNearby passes an abort signal (timeout) to fetch', async () => {
  const calls = [];
  await searchNearby({ lat: 1, lng: 1, radius: 500 }, { apiKey: 'K', fetchFn: okFetch({}, calls) });
  assert.ok(calls[0].init.signal instanceof AbortSignal);
});

test('searchNearby error carries the HTTP status', async () => {
  const fetchFn = async () => ({ ok: false, status: 429, text: async () => 'quota' });
  await assert.rejects(searchNearby({ lat: 0, lng: 0, radius: 500 }, { apiKey: 'K', fetchFn }), (e) => e.status === 429);
});

test('field mask asks for photo/review attribution fields', async () => {
  const calls = [];
  await searchNearby({ lat: 1, lng: 1, radius: 500 }, { apiKey: 'K', fetchFn: okFetch({}, calls) });
  assert.ok(calls[0].init.headers['X-Goog-FieldMask'].includes('places.photos'));
});

test('photoUrl uses 800px width', () => {
  assert.match(photoUrl('places/a/photos/p', { apiKey: 'K' }), /maxWidthPx=800/);
});
