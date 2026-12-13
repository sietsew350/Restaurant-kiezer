import { readFileSync, writeFileSync } from 'node:fs';
const R = new URL('../', import.meta.url).pathname;
const strip = (f) => readFileSync(R + f, 'utf8')
  .replace(/^import .*$/gm, '')
  .replace(/^export (?=(async )?function|const|class)/gm, '');
const css = readFileSync(R + 'public/style.css', 'utf8');
const fixture = readFileSync(R + 'test/fixtures/places.json', 'utf8');
let app = readFileSync(R + 'public/app.js', 'utf8').replace(/^import .*$/m, '');
const art = strip('public/art.js');

const fake = `
const randomUUID = () => (self.crypto?.randomUUID?.() ?? String(Math.random()).slice(2));
${strip('src/places.js')}
${strip('src/decide.js')}
${strip('src/session.js')}
const FIXTURE = ${fixture};
const HERE = { lat: 52.3702, lng: 4.8952 };
const store = new SessionStore();
const BOT = 'Partner (demo)';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class FakeSocket {
  constructor() {
    this.readyState = 0;
    setTimeout(() => { this.readyState = 1; this.onopen?.(); }, 50);
  }
  close() {}
  emit(msg) { setTimeout(() => this.onmessage?.({ data: JSON.stringify(msg) }), 30); }
  state() { this.emit({ type: 'state', pid: this.pid, state: this.s.publicState(this.pid) }); }
  changed() { this.state(); bot(this.s, this); }
  fresh() {
    const s = this.s;
    const all = FIXTURE.places.map((p) => normalizePlace(p, HERE));
    const open = s.filters.openNow ? all.filter((r) => r.openNow !== false) : all;
    const top = selectTop(open.filter((r) => r.distanceM == null || r.distanceM <= s.filters.radius),
      { maxPrice: s.filters.maxPrice, excludeCuisines: s.allExcludes(), excludeIds: s.seenIds });
    s.startRound(top, 'fresh');
    this.changed();
  }
  send(raw) {
    const m = JSON.parse(raw);
    if (m.type === 'create') {
      const s = store.create(HERE); this.s = s; this.pid = s.join(m.name);
      s.botPid = null;
      this.changed();
      setTimeout(() => { s.botPid = s.join(BOT); s.setExclude(s.botPid, ['fast_food']); this.changed(); }, 1800);
      return;
    }
    if (m.type === 'join') {
      const s = store.get(m.code);
      if (!s) return this.emit({ type: 'error', code: 'not_found', message: 'Etentje niet gevonden. In de demo kun je alleen zelf een etentje starten.' });
      this.s = s; this.pid = s.join(m.name, m.pid); return this.changed();
    }
    const s = this.s; if (!s) return; const pid = this.pid;
    switch (m.type) {
      case 'filters': s.setFilters(pid, m.filters); break;
      case 'exclude': s.setExclude(pid, m.list); break;
      case 'start': if (s.phase !== 'lobby' || s.participants.length < 2) break; return setTimeout(() => this.fresh(), 600);
      case 'again': if (s.phase !== 'result' && s.phase !== 'empty') break; return setTimeout(() => this.fresh(), 600);
      case 'lobby': s.phase = 'lobby'; s.seenIds = []; break;
      case 'vote':
        s.vote(pid, m.rid, m.yes);
        if (s.isDone()) { if (s.resolve() === 'fresh') return this.fresh(); }
        break;
      case 'veto': s.veto(pid); break;
    }
    this.changed();
  }
}

// The simulated partner swipes at its own pace, about 60% yes.
async function bot(s, sock) {
  if (!s.botPid || s.phase !== 'swiping' || s.botRound === s.round) return;
  const round = (s.botRound = s.round);
  for (const r of s.restaurants) {
    await sleep(500 + Math.random() * 700);
    if (s.round !== round || s.phase !== 'swiping') return;
    s.vote(s.botPid, r.id, Math.random() < 0.6 || (r.rating ?? 0) >= 4.7);
    if (s.isDone()) { if (s.resolve() === 'fresh') return sock.fresh(); return sock.changed(); }
    sock.state();
  }
}
`;
// fresh after bot finishes last: handle by letting FakeSocket redo search
const shims = `
const mem = {}; const localStorage = { getItem: (k) => mem[k] ?? null, setItem: (k, v) => { mem[k] = String(v); }, removeItem: (k) => { delete mem[k]; } };
const history = { replaceState() {} };
const WebSocket = FakeSocket;
const navigator = {
  geolocation: { getCurrentPosition: (ok) => setTimeout(() => ok({ coords: { latitude: HERE.lat, longitude: HERE.lng } }), 300) },
  clipboard: self.navigator.clipboard,
};
`;
app = app.replace("const proto = location.protocol === 'https:' ? 'wss' : 'ws';\n", '')
  .replace('new WebSocket(`${proto}://${location.host}/ws`)', 'new WebSocket()')
  .replace("const link = `${location.origin}/?code=${s.code}`;", "const link = `(demo) code ${s.code}`;")
  .replace("new URLSearchParams(location.search).get('code') || ''", "''");

const html = `<!DOCTYPE html>
<html lang="nl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>Restaurant-kiezer demo</title>
<meta name="claude:search" content="Demo van een app waarmee twee mensen samen kiezen waar ze gaan eten. Je swipet ja of nee door tien restaurants in de buurt, een nagebootste partner doet mee, en de app kiest uit de matches. Donkerpaarse, mobiele interface met restaurantkaarten, vergelijkbaar met een swipe-app.">
<meta name="theme-color" content="#2B1633">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,400;12..96,600;12..96,800&display=swap" rel="stylesheet">
<style>${css}
.demo-bar { background: var(--candle); color: var(--plum); text-align: center; font-size: 14px; font-weight: 600; padding: 8px 12px; }
</style>
</head>
<body>
<div class="demo-bar">Demo: verzonnen restaurants in Amsterdam, je partner wordt nagebootst</div>
<main id="app" aria-live="polite"></main>
<div id="toast" role="alert" hidden></div>
<script>
{
${fake}
${shims}
${art}
{
${app}
}
}
</script>
</body>
</html>`;
writeFileSync(R + 'demo/index.html', html);
console.log('bytes', html.length, 'replaced ws:', !html.includes('${proto}'));
