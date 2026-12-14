import { matches, pickWinner, nextRound } from './decide.js';
import { CUISINE_KEYS } from './places.js';

const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
export const RADII = [500, 1000, 2000];
export const MAX_PEOPLE = 2;
const IDLE_MS = 6 * 3600 * 1000;
const newId = () => globalThis.crypto.randomUUID();
const sameName = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();

export function makeCode(rng = Math.random) {
  let c = '';
  for (let i = 0; i < 4; i++) c += LETTERS[Math.floor(rng() * LETTERS.length)];
  return c;
}

export class Session {
  constructor(code, location) {
    this.code = code;
    this.location = location;
    this.phase = 'lobby'; // lobby | loading | swiping | result | empty
    this.participants = [];
    this.filters = { radius: 1000, maxPrice: 4, openNow: true };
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
    this.failReason = null;
    this.searchToken = 0;
    this.searches = 0;
    this.proposal = null; // { by, kind: 'again' | 'veto' }
    this.event = null; // { n, type, by, ... } last thing worth telling the other phone
    this.eventCount = 0;
    this.touchedAt = Date.now();
  }

  touch() { this.touchedAt = Date.now(); }
  has(pid) { return this.participants.some((p) => p.id === pid); }
  nameOf(pid) { return this.participants.find((p) => p.id === pid)?.name ?? ''; }
  notify(type, by, extra = {}) { this.event = { n: ++this.eventCount, type, by, ...extra }; }

  // Returns the participant id, or null when the session is full. A full session lets someone
  // with the same name take over a seat that is offline (e.g. link opened in another browser).
  join(name, pid, isOnline = () => false) {
    this.touch();
    const clean = String(name || 'Gast').slice(0, 30);
    if (pid && this.has(pid)) {
      if (name) this.participants.find((x) => x.id === pid).name = clean;
      return pid;
    }
    if (this.participants.length >= MAX_PEOPLE) {
      const seat = this.participants.find((p) => sameName(p.name, clean) && !isOnline(p.id));
      return seat ? seat.id : null;
    }
    const id = newId();
    this.participants.push({ id, name: clean });
    return id;
  }

  setFilters(pid, f) {
    if (!this.has(pid) || !f || typeof f !== 'object') return;
    this.touch();
    if (RADII.includes(f.radius)) this.filters.radius = f.radius;
    if (Number.isInteger(f.maxPrice) && f.maxPrice >= 1 && f.maxPrice <= 4) this.filters.maxPrice = f.maxPrice;
    if (typeof f.openNow === 'boolean') this.filters.openNow = f.openNow;
  }

  setExclude(pid, list) {
    if (!this.has(pid) || !Array.isArray(list)) return;
    this.touch();
    this.excludeCuisines[pid] = CUISINE_KEYS.filter((k) => list.includes(k));
  }

  allExcludes() { return [...new Set(Object.values(this.excludeCuisines).flat())]; }

  // A search runs between beginSearch and finishSearch/fail; a newer search or a move to the
  // lobby makes the token stale, so a slow result can't overwrite what happened meanwhile.
  beginSearch() {
    this.touch();
    this.phase = 'loading';
    this.proposal = null;
    this.searches += 1;
    return ++this.searchToken;
  }

  finishSearch(token, restaurants, type = 'fresh') {
    if (token !== this.searchToken || this.phase !== 'loading') return false;
    this.startRound(restaurants, type);
    return true;
  }

  fail(token, reason = 'network') {
    if (token !== this.searchToken || this.phase !== 'loading') return;
    this.phase = 'empty';
    this.failReason = reason;
  }

  startRound(restaurants, type = 'fresh') {
    this.touch();
    this.restaurants = restaurants;
    for (const r of restaurants) if (!this.seenIds.includes(r.id)) this.seenIds.push(r.id);
    this.votes = {};
    this.vetoes = {};
    this.vetoedIds = [];
    this.candidates = [];
    this.winnerId = null;
    this.proposal = null;
    this.round += 1;
    this.roundType = type;
    this.failReason = null;
    this.phase = restaurants.length ? 'swiping' : 'empty';
  }

  vote(pid, rid, yes, round) {
    if (this.phase !== 'swiping' || !this.has(pid) || round !== this.round) return;
    if (!this.restaurants.some((r) => r.id === rid)) return;
    this.touch();
    (this.votes[pid] ??= {})[rid] = yes === true;
  }

  unvote(pid, rid, round) {
    if (this.phase !== 'swiping' || round !== this.round || !this.votes[pid]) return;
    this.touch();
    delete this.votes[pid][rid];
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

  // Veto the current winner (winnerId guards against two vetoes crossing). Returns 'veto' when
  // another match was picked, 'proposal' when no match is left (then it asks for a new round).
  veto(pid, winnerId, rng = Math.random) {
    if (this.phase !== 'result' || !this.has(pid) || this.vetoes[pid] || winnerId !== this.winnerId) return null;
    this.touch();
    this.vetoes[pid] = true;
    this.vetoedIds.push(this.winnerId);
    const left = this.candidates.filter((r) => !this.vetoedIds.includes(r.id));
    if (!left.length) {
      this.proposal = { by: pid, kind: 'veto' };
      return 'proposal';
    }
    const from = this.winnerId;
    this.winnerId = pickWinner(left, [], rng).id;
    this.notify('veto', pid, { from });
    return 'veto';
  }

  // Ask for a new round. From the empty screen it just goes; otherwise the other must agree.
  propose(pid) {
    if (!this.has(pid)) return null;
    if (this.phase === 'empty') return 'fresh';
    if (this.phase !== 'result' || this.proposal) return null;
    this.touch();
    this.proposal = { by: pid, kind: 'again' };
    return 'proposal';
  }

  answer(pid, yes) {
    if (!this.proposal || !this.has(pid) || pid === this.proposal.by) return null;
    this.touch();
    if (yes === true) { this.proposal = null; return 'fresh'; }
    this.notify('declined', pid);
    this.proposal = null;
    return 'declined';
  }

  cancel(pid) {
    if (this.proposal?.by === pid) this.proposal = null;
  }

  toLobby(pid) {
    if (!this.has(pid) || !['empty', 'result'].includes(this.phase)) return;
    this.touch();
    this.phase = 'lobby';
    this.seenIds = [];
    this.proposal = null;
    this.searchToken += 1;
  }

  publicState(pid, isOnline = () => true) {
    const ev = this.event;
    return {
      code: this.code,
      phase: this.phase,
      you: pid,
      participants: this.participants.map((p) => ({
        name: p.name,
        me: p.id === pid,
        online: isOnline(p.id),
        votedCount: Object.keys(this.votes[p.id] ?? {}).length,
      })),
      filters: this.filters,
      myExclude: this.excludeCuisines[pid] ?? [],
      restaurants: this.restaurants,
      myVotes: this.votes[pid] ?? {},
      round: this.round,
      roundType: this.roundType,
      failReason: this.failReason,
      matchCount: this.phase === 'result' ? this.candidates.length : 0,
      winner: this.phase === 'result' ? this.restaurants.find((r) => r.id === this.winnerId) ?? null : null,
      vetoUsed: !!this.vetoes[pid],
      proposal: this.proposal ? { kind: this.proposal.kind, name: this.nameOf(this.proposal.by), mine: this.proposal.by === pid } : null,
      event: ev ? { n: ev.n, type: ev.type, name: this.nameOf(ev.by), mine: ev.by === pid } : null,
    };
  }
}

export class SessionStore {
  constructor({ max = 5000 } = {}) {
    this.sessions = new Map();
    this.max = max;
  }

  create(location) {
    if (this.sessions.size >= this.max) return null;
    for (let i = 0; i < 200; i++) {
      const code = makeCode();
      if (this.sessions.has(code)) continue;
      const s = new Session(code, location);
      this.sessions.set(code, s);
      return s;
    }
    return null;
  }

  get(code) { return this.sessions.get(String(code || '').toUpperCase()); }

  sweep(now = Date.now()) {
    const gone = [];
    for (const [code, s] of this.sessions) if (now - s.touchedAt > IDLE_MS) { this.sessions.delete(code); gone.push(code); }
    return gone;
  }
}
