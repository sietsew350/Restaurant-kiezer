import http from 'node:http';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import express from 'express';
import { WebSocketServer } from 'ws';
import { SessionStore } from './src/session.js';
import { searchNearby, selectTop, normalizePlace, photoUrl } from './src/places.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));

function fixtureSearch({ lat, lng }) {
  const data = JSON.parse(readFileSync(path.join(ROOT, 'test/fixtures/places.json'), 'utf8'));
  return data.places.map((p) => normalizePlace(p, { lat, lng }));
}

export function createServer({ apiKey = process.env.GOOGLE_MAPS_API_KEY, searchFn, fetchFn = fetch } = {}) {
  const search = searchFn
    ?? (process.env.FAKE_PLACES === '1' ? async (q) => fixtureSearch(q) : (q) => searchNearby(q, { apiKey }));
  const store = new SessionStore();
  const sockets = new Map(); // code -> Set<ws>

  const app = express();
  app.get('/health', (_req, res) => res.type('text').send('ok'));
  app.get('/photo', async (req, res) => {
    const name = String(req.query.name || '');
    if (!/^places\/[\w-]+\/photos\/[\w-]+$/.test(name) || !apiKey) return res.status(404).end();
    try {
      const r = await fetchFn(photoUrl(name, { apiKey }));
      if (!r.ok) return res.status(502).end();
      res.set('Content-Type', r.headers.get('content-type') || 'image/jpeg');
      res.set('Cache-Control', 'public, max-age=86400');
      res.send(Buffer.from(await r.arrayBuffer()));
    } catch {
      res.status(502).end();
    }
  });
  app.use(express.static(path.join(ROOT, 'public')));

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  const send = (ws, msg) => ws.readyState === 1 && ws.send(JSON.stringify(msg));
  const broadcast = (s) => {
    for (const ws of sockets.get(s.code) ?? []) send(ws, { type: 'state', pid: ws.pid, state: s.publicState(ws.pid) });
  };
  
  async function freshRound(s) {
    if (s.loading) return;
    s.loading = true;
    try {
      const all = await search({ ...s.location, radius: s.filters.radius, openNow: s.filters.openNow });
      const open = s.filters.openNow ? all.filter((r) => r.openNow !== false) : all;
      const top = selectTop(open, { maxPrice: s.filters.maxPrice, excludeCuisines: s.allExcludes(), excludeIds: s.seenIds });
      s.startRound(top, 'fresh');
    } catch (e) {
      console.error(e);
      s.phase = 'empty';
      s.failed = true;
    } finally {
      s.loading = false;
    }
    broadcast(s);
  }

  function attach(ws, s, pid) {
    if (ws.session && ws.session !== s) sockets.get(ws.session.code)?.delete(ws);
    ws.session = s;
    ws.pid = pid;
    if (!sockets.has(s.code)) sockets.set(s.code, new Set());
    sockets.get(s.code).add(ws);
  }

  wss.on('connection', (ws) => {
    ws.on('close', () => ws.session && sockets.get(ws.session.code)?.delete(ws));
    ws.on('message', async (raw) => {
      let m;
      try { m = JSON.parse(raw); } catch { return; }
      if (m.type === 'create') {
        if (typeof m.lat !== 'number' || typeof m.lng !== 'number') return send(ws, { type: 'error', message: 'Locatie ontbreekt.' });
        const s = store.create({ lat: m.lat, lng: m.lng });
        attach(ws, s, s.join(m.name));
        return broadcast(s);
      }
      if (m.type === 'join') {
        const s = store.get(m.code);
        if (!s) return send(ws, { type: 'error', message: 'Etentje niet gevonden. Klopt de code?', code: 'not_found' });
        const pid = s.join(m.name, m.pid);
        if (!pid) return send(ws, { type: 'error', message: 'Dit etentje is al vol. Start zelf een nieuw etentje.', code: 'full' });
        attach(ws, s, pid);
        return broadcast(s);
      }
      const s = ws.session;
      if (!s) return;
      const pid = ws.pid;
      switch (m.type) {
        case 'filters': s.setFilters(pid, m.filters); break;
        case 'exclude': s.setExclude(pid, m.list); break;
        case 'start':
          if (s.phase !== 'lobby' || !s.isHost(pid) || s.participants.length < 2) break;
          return freshRound(s);
        case 'again':
          if (s.phase !== 'result' && s.phase !== 'empty') break;
          return freshRound(s);
        case 'lobby':
          if (s.isHost(pid)) { s.phase = 'lobby'; s.seenIds = []; }
          break;
        case 'vote':
          s.vote(pid, m.rid, m.yes);
          if (s.isDone()) {
            const outcome = s.resolve();
            if (outcome === 'fresh') { broadcast(s); return freshRound(s); }
          }
          break;
        case 'veto': s.veto(pid); break;
        default: return;
      }
      broadcast(s);
    });
  });

  const sweeper = setInterval(() => store.sweep(), 10 * 60 * 1000);
  sweeper.unref();
  server.on('close', () => clearInterval(sweeper));
  return server;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (!process.env.GOOGLE_MAPS_API_KEY && process.env.FAKE_PLACES !== '1') {
    console.warn('Let op: GOOGLE_MAPS_API_KEY ontbreekt (of zet FAKE_PLACES=1 voor testdata).');
  }
  const port = Number(process.env.PORT) || 3000;
  createServer().listen(port, () => console.log(`Eetkeuze draait op http://localhost:${port}`));
}
