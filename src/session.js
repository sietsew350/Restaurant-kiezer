import { randomUUID } from 'node:crypto';
import { matches, pickWinner, nextRound } from './decide.js';
import { CUISINE_KEYS } from './places.js';

const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
export const RADII = [500, 1000, 2000];
export const MAX_PEOPLE = 2;
const IDLE_MS = 6 * 3600 * 1000;

export function makeCode(rng = Math.random) {
  let c = '';
  for (let i = 0; i < 4; i++) c += LETTERS[Math.floor(rng() * LETTERS.length)];
  return c;
}

export class Session {
  constructor(code, location) {
    this.code = code;
    this.location = location;
    this.phase = 'lobby';
    this.participants = [];
    this.filters = { openNow: true }; // gedeeld
    this.prefs = {}; // per persoon: { radius, maxPrice }, blijft geheim voor de ander
    this.ready = {}; // wie heeft in de lobby op 'zoeken' gedrukt
    this.excludeCuisines = {};
    this.restaurants = [];
    this.seenIds = [];
    this.votes = {};
    this.vetoes = {};
    this.vetoedIds = [];
    this.candidates = [];
    this.winnerId = null;
    this.round = 0;
    this.roundType = 'fresh';
    this.failed = false;
    this.touchedAt = Date.now();
  }

  touch() { this.touchedAt = Date.now(); }
  isHost(pid) { return this.participants.some((p) => p.id === pid); } // iedereen mag filters zetten en starten
  has(pid) { return this.participants.some((p) => p.id === pid); }

  join(name, pid) {
    this.touch();
    if (pid && this.has(pid)) {
      const p = this.participants.find((x) => x.id === pid);
      if (name) p.name = String(name).slice(0, 30);
      return pid;
    }
    if (this.participants.length >= MAX_PEOPLE) return null;
    const id = randomUUID();
    this.participants.push({ id, name: String(name || 'Gast').slice(0, 30) });
    return id;
  }

  setFilters(pid, f = {}) {
    if (!this.isHost(pid)) return;
    this.touch();
    if (!f || typeof f !== 'object') return;
    const mine = this.prefsOf(pid);
    if (RADII.includes(f.radius)) mine.radius = f.radius;
    if (Number.isInteger(f.maxPrice) && f.maxPrice >= 1 && f.maxPrice <= 4) mine.maxPrice = f.maxPrice;
    if (typeof f.openNow === 'boolean') this.filters.openNow = f.openNow;
  }

  prefsOf(pid) { return (this.prefs[pid] ??= { radius: 1000, maxPrice: 4 }); }

  // Er wordt gezocht met de ruimste voorkeur van de twee; wie minder wil, ziet een label op de kaart.
  searchFilters() {
    const all = this.participants.map((p) => this.prefsOf(p.id));
    return {
      radius: Math.max(...all.map((x) => x.radius), RADII[0]),
      maxPrice: Math.max(...all.map((x) => x.maxPrice), 1),
      openNow: this.filters.openNow,
    };
  }

  setExclude(pid, list) {
    if (!this.has(pid) || !Array.isArray(list)) return;
    this.touch();
    this.excludeCuisines[pid] = list.filter((x) => CUISINE_KEYS.includes(x));
  }

  // Geeft true als iedereen klaar is en de zoektocht mag starten.
  setReady(pid, yes) {
    if (this.phase !== 'lobby' || !this.has(pid)) return false;
    this.touch();
    this.ready[pid] = yes === true;
    return this.participants.length >= 2 && this.participants.every((p) => this.ready[p.id]);
  }

  allExcludes() { return [...new Set(Object.values(this.excludeCuisines).flat())]; }

  startRound(restaurants, type = 'fresh') {
    this.touch();
    this.restaurants = restaurants;
    for (const r of restaurants) if (!this.seenIds.includes(r.id)) this.seenIds.push(r.id);
    this.votes = {};
    this.vetoes = {};
    this.vetoedIds = [];
    this.candidates = [];
    this.winnerId = null;
    this.round += 1;
    this.chosenBy = null;
    this.ready = {};
    this.roundType = type;
    this.failed = false;
    this.phase = restaurants.length ? 'swiping' : 'empty';
  }

  vote(pid, rid, yes) {
    if (this.phase !== 'swiping' || !this.has(pid)) return;
    if (!this.restaurants.some((r) => r.id === rid)) return;
    this.touch();
    (this.votes[pid] ??= {})[rid] = yes === true;
  }

  isDone() {
    if (this.phase !== 'swiping') return false;
    return this.participants.every((p) => this.restaurants.every((r) => typeof this.votes[p.id]?.[r.id] === 'boolean'));
  }

  // Returns 'result' | 'retry' | 'fresh' (caller must fetch new restaurants for 'fresh').
  resolve(rng = Math.random) {
    const m = matches(this.restaurants, this.votes);
    if (m.length) {
      this.candidates = m;
      this.winnerId = pickWinner(m, [], rng).id;
      this.phase = 'result';
      return 'result';
    }
    const next = nextRound(this.restaurants, this.votes);
    if (next.type === 'retry' && this.roundType !== 'retry') {
      this.startRound(next.restaurants, 'retry');
      return 'retry';
    }
    return 'fresh';
  }

  veto(pid, rng = Math.random) {
    if (this.phase !== 'result' || !this.has(pid) || this.vetoes[pid]) return;
    this.touch();
    this.vetoes[pid] = true;
    this.vetoedIds.push(this.winnerId);
    this.winnerId = pickWinner(this.candidates, this.vetoedIds, rng).id;
  }

  // Na overleg kiezen jullie zelf een van de matches.
  choose(pid, rid) {
    if (this.phase !== 'result' || !this.has(pid)) return;
    if (!this.candidates.some((r) => r.id === rid)) return;
    this.touch();
    this.winnerId = rid;
    this.chosenBy = this.participants.find((p) => p.id === pid).name;
  }

  publicState(pid) {
    return {
      code: this.code,
      phase: this.phase,
      you: pid,
      isHost: this.isHost(pid),
      participants: this.participants.map((p) => ({
        id: p.id,
        name: p.name,
        votedCount: Object.keys(this.votes[p.id] ?? {}).length,
        ready: !!this.ready[p.id],
      })),
      filters: { ...this.prefsOf(pid), openNow: this.filters.openNow },
      myExclude: this.excludeCuisines[pid] ?? [],
      restaurants: this.restaurants,
      myVotes: this.votes[pid] ?? {},
      round: this.round,
      roundType: this.roundType,
      failed: !!this.failed,
      failReason: this.failed || null,
      matchCount: this.phase === 'result' ? this.candidates.length : 0,
      winner: this.restaurants.find((r) => r.id === this.winnerId) ?? null,
      vetoUsed: !!this.vetoes[pid],
      matches: this.phase === 'result' ? this.candidates : [],
      chosenBy: this.chosenBy ?? null,
    };
  }
}

export class SessionStore {
  constructor() { this.sessions = new Map(); }

  create(location) {
    if (this.sessions.size >= 5000) return null;
    let code;
    let tries = 0;
    do { code = makeCode(); if (++tries > 200) return null; } while (this.sessions.has(code));
    const s = new Session(code, location);
    this.sessions.set(code, s);
    return s;
  }

  get(code) { return this.sessions.get(String(code || '').toUpperCase()); }

  sweep(now = Date.now()) {
    for (const [code, s] of this.sessions) if (now - s.touchedAt > IDLE_MS) this.sessions.delete(code);
  }
}
