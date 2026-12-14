import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizePlace, selectTop, distanceM } from '../src/places.js';

const origin = { lat: 52.3676, lng: 4.9041 };

const apiPlace = {
  id: 'abc',
  displayName: { text: 'Trattoria Roma' },
  rating: 4.6,
  userRatingCount: 812,
  priceLevel: 'PRICE_LEVEL_MODERATE',
  currentOpeningHours: { openNow: true },
  photos: [{ name: 'places/abc/photos/p1' }],
  googleMapsUri: 'https://maps.google.com/?cid=1',
  primaryTypeDisplayName: { text: 'Italiaans restaurant' },
  types: ['italian_restaurant', 'restaurant'],
  formattedAddress: 'Straat 1, Amsterdam',
  location: { latitude: 52.3686, longitude: 4.9041 },
  reviews: [1, 2, 3, 4].map((i) => ({
    authorAttribution: { displayName: 'R' + i },
    rating: 5,
    text: { text: 'Lekker ' + i },
  })),
};

test('normalizePlace maps Places API fields', () => {
  const r = normalizePlace(apiPlace, origin);
  assert.equal(r.id, 'abc');
  assert.equal(r.name, 'Trattoria Roma');
  assert.equal(r.rating, 4.6);
  assert.equal(r.ratingCount, 812);
  assert.equal(r.priceLevel, 2);
  assert.equal(r.openNow, true);
  assert.equal(r.photoName, 'places/abc/photos/p1');
  assert.equal(r.mapsUrl, 'https://maps.google.com/?cid=1');
  assert.equal(r.cuisine, 'Italiaans restaurant');
  assert.equal(r.address, 'Straat 1, Amsterdam');
  assert.deepEqual(r.types, ['italian_restaurant', 'restaurant']);
  assert.ok(r.distanceM > 100 && r.distanceM < 120);
  assert.equal(r.reviews.length, 3);
  assert.deepEqual(r.reviews[0], { author: 'R1', authorUri: null, rating: 5, text: 'Lekker 1', when: null });
});

test('normalizePlace tolerates missing fields', () => {
  const r = normalizePlace({ id: 'x' }, origin);
  assert.equal(r.name, 'Onbekend');
  assert.equal(r.rating, null);
  assert.equal(r.ratingCount, 0);
  assert.equal(r.priceLevel, null);
  assert.equal(r.openNow, null);
  assert.equal(r.photoName, null);
  assert.equal(r.distanceM, null);
  assert.deepEqual(r.reviews, []);
  assert.deepEqual(r.types, []);
});

test('normalizePlace maps all price levels', () => {
  const lv = ['PRICE_LEVEL_FREE', 'PRICE_LEVEL_INEXPENSIVE', 'PRICE_LEVEL_MODERATE', 'PRICE_LEVEL_EXPENSIVE', 'PRICE_LEVEL_VERY_EXPENSIVE'];
  assert.deepEqual(lv.map((p) => normalizePlace({ id: 'x', priceLevel: p }, origin).priceLevel), [0, 1, 2, 3, 4]);
});

test('distanceM is haversine in whole metres', () => {
  assert.equal(distanceM({ lat: 0, lng: 0 }, { lat: 0, lng: 0 }), 0);
  const d = distanceM({ lat: 52.0, lng: 4.0 }, { lat: 52.01, lng: 4.0 });
  assert.ok(Math.abs(d - 1112) <= 2, String(d));
  assert.ok(Number.isInteger(d));
});

const mk = (id, rating, ratingCount, priceLevel = 1, types = ['restaurant']) => ({ id, rating, ratingCount, priceLevel, types });

test('selectTop filters by price, cuisine and ids, sorts by score, limits', () => {
  const list = [
    mk('a', 4.0, 10),
    mk('b', 4.8, 1000),
    mk('c', 4.9, 2000, 4),
    mk('d', 4.5, 500, null),
    mk('e', 4.7, 900, 1, ['pizza_restaurant', 'restaurant']),
    mk('f', 4.4, 300),
  ];
  const top = selectTop(list, { maxPrice: 2, excludeCuisines: ['pizza'], excludeIds: ['f'] }, 2);
  assert.deepEqual(top.map((r) => r.id), ['b', 'd']);
});

test('selectTop default limit 10 and empty input', () => {
  const many = Array.from({ length: 15 }, (_, i) => mk('r' + i, 4, 10 + i));
  assert.equal(selectTop(many, { maxPrice: 4 }).length, 10);
  assert.deepEqual(selectTop([], { maxPrice: 4 }), []);
});

test('selectTop returns fewer than 10 when that is all there is', () => {
  assert.equal(selectTop([mk('a', 4, 1), mk('b', 3, 1)], { maxPrice: 4 }).length, 2);
});

import { artKey } from '../public/art.js';
test('artKey maps bars and pubs to beer, cafes to croissant', () => {
  assert.equal(artKey(['pub', 'bar']), 'beer');
  assert.equal(artKey(['wine_bar']), 'beer');
  assert.equal(artKey(['cafe']), 'croissant');
  assert.equal(artKey(['restaurant']), 'plate');
});

test('normalizePlace reads price range, website, summary and features', () => {
  const r = normalizePlace({
    id: 'p',
    priceRange: { startPrice: { currencyCode: 'EUR', units: '20' }, endPrice: { currencyCode: 'EUR', units: '30' } },
    websiteUri: 'https://voorbeeld.be',
    editorialSummary: { text: 'Gezellig eetcafé met Belgische klassiekers.' },
    servesVegetarianFood: true, servesBeer: true, servesWine: false, servesCocktails: true,
    servesDessert: true, servesCoffee: false, outdoorSeating: true, goodForChildren: true, reservable: true,
  }, origin);
  assert.deepEqual(r.priceRange, { from: 20, to: 30, currency: 'EUR' });
  assert.equal(r.website, 'https://voorbeeld.be');
  assert.equal(r.summary, 'Gezellig eetcafé met Belgische klassiekers.');
  assert.deepEqual(r.features, ['Vegetarisch', 'Bier', 'Cocktails', 'Dessert', 'Terras', 'Kindvriendelijk', 'Reserveren mogelijk']);
});

test('normalizePlace price range without end and missing extras', () => {
  const r = normalizePlace({ id: 'p', priceRange: { startPrice: { currencyCode: 'EUR', units: '40' } } }, origin);
  assert.deepEqual(r.priceRange, { from: 40, to: null, currency: 'EUR' });
  const e = normalizePlace({ id: 'q' }, origin);
  assert.equal(e.priceRange, null);
  assert.equal(e.website, null);
  assert.equal(e.summary, null);
  assert.deepEqual(e.features, []);
});

test('normalizePlace ignores non-http websites', () => {
  assert.equal(normalizePlace({ id: 'x', websiteUri: 'javascript:alert(1)' }, origin).website, null);
});

test('selectTop ranks with the shared quality score (unrated not always last)', () => {
  const top = selectTop([mk('rated', 2.0, 3), mk('unrated', null, 0)], { maxPrice: 4 });
  assert.equal(top[0].id, 'unrated');
});

test('selectTop ignores unknown cuisine keys (empty string excludes nothing)', () => {
  assert.equal(selectTop([mk('a', 4, 10)], { maxPrice: 4, excludeCuisines: ['', 'restaurant'] }).length, 1);
});

test('normalizePlace only keeps https Google Maps links', () => {
  assert.equal(normalizePlace({ id: 'x', googleMapsUri: 'javascript:alert(1)' }, origin).mapsUrl, null);
  assert.equal(normalizePlace({ id: 'x', googleMapsUri: 'https://maps.google.com/?cid=1' }, origin).mapsUrl, 'https://maps.google.com/?cid=1');
});

test('normalizePlace keeps photo and review attribution', () => {
  const r = normalizePlace({
    id: 'x',
    photos: [{ name: 'places/x/photos/p', authorAttributions: [{ displayName: 'Ann', uri: 'https://maps.google.com/contrib/1' }] }],
    reviews: [{ authorAttribution: { displayName: 'Bo', uri: 'https://maps.google.com/contrib/2' }, rating: 5, text: { text: 'Top' }, relativePublishTimeDescription: '2 weken geleden' }],
  }, origin);
  assert.deepEqual(r.photoAuthor, { name: 'Ann', uri: 'https://maps.google.com/contrib/1' });
  assert.deepEqual(r.reviews[0], { author: 'Bo', authorUri: 'https://maps.google.com/contrib/2', rating: 5, text: 'Top', when: '2 weken geleden' });
});

test('generic Google one-liners are dropped; a review snippet is offered instead', async () => {
  const { normalizePlace } = await import('../src/places.js');
  const o = { lat: 0, lng: 0 };
  const long = 'Heerlijke curry, vriendelijke bediening en de naan is vers uit de oven. Wij komen zeker terug want het was echt een topavond met de hele familie samen.';
  const p = normalizePlace({ id: 'a', editorialSummary: { text: 'Een Indisch restaurant.' }, reviews: [{ text: { text: 'Top!' } }, { text: { text: long } }] }, o);
  assert.equal(p.summary, null);
  assert.ok(p.quote.startsWith('Heerlijke curry'));
  assert.ok(p.quote.length <= 141 && p.quote.endsWith('…'));
  const q = normalizePlace({ id: 'b', editorialSummary: { text: 'Gezellige bruine kroeg met Belgische bieren en dagschotels aan de Markt.' } }, o);
  assert.match(q.summary, /bruine kroeg/);
  assert.equal(q.quote, null);
});

test('opening hours, phone and a Dutch kind for cafés without a type label', async () => {
  const { normalizePlace } = await import('../src/places.js');
  const days = ['maandag: 9–17', 'dinsdag: 9–17', 'woensdag: 9–17', 'donderdag: 9–17', 'vrijdag: 9–17', 'zaterdag: 9–17', 'zondag: Gesloten'];
  const p = normalizePlace({ id: 'a', types: ['pub', 'bar'], nationalPhoneNumber: '050 12 34 56', currentOpeningHours: { openNow: true, nextCloseTime: '2026-12-14T22:00:00Z', weekdayDescriptions: days } }, { lat: 0, lng: 0 });
  assert.equal(p.cuisine, 'Café');
  assert.equal(p.phone, '050 12 34 56');
  assert.equal(p.closesAt, '2026-12-14T22:00:00Z');
  assert.ok(typeof p.hoursToday === 'string' && !p.hoursToday.includes(':  '));
  assert.equal(normalizePlace({ id: 'b', currentOpeningHours: { nextCloseTime: 'nonsens' } }, { lat: 0, lng: 0 }).closesAt, null);
});
