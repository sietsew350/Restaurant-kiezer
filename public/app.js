import { ART, BG, artKey, TABLE } from './art.js';

const app = document.getElementById('app');
const toastEl = document.getElementById('toast');
const statusEl = document.getElementById('status');

const CUISINES = [
  ['pizza', 'Pizza'], ['italian', 'Italiaans'], ['sushi', 'Sushi'], ['hamburger', 'Burgers'],
  ['indian', 'Indiaas'], ['chinese', 'Chinees'], ['thai', 'Thais'], ['mexican', 'Mexicaans'],
  ['fast_food', 'Fastfood'], ['vegetarian', 'Vegetarisch'],
];
const RADII = [[500, '500 m'], [1000, '1 km'], [2000, '2 km']];
const BUDGET = [[1, '€', 'tot ongeveer €10'], [2, '€€', 'ongeveer €10 tot €25'], [3, '€€€', 'ongeveer €25 tot €45'], [4, '€€€€', 'vanaf ongeveer €45']];

let ws = null;
let state = null;
let connected = false;
let retry = 0;
let reconnectTimer = null;
let queue = []; // berichten die verstuurd worden zodra er weer verbinding is
let dragging = false;
let renderQueued = false;
let showInfo = false; // info-paneel open (swipen of uitslag)
let infoOpener = null;
let locError = null;
let busy = false;
let revealed = null; // winnaar waarvan de onthulling al gespeeld is
let shuffling = false;
let lastKey = null;
let lastEventN = null;
let lastProposal = null;
let autoJoin = false;
const calmQuery = matchMedia('(prefers-reduced-motion: reduce)');
const calm = () => calmQuery.matches;

const params = new URLSearchParams(location.search);
const urlCode = (params.get('code') || '').trim().toUpperCase().slice(0, 4);
const inviter = (params.get('van') || '').trim().slice(0, 30);

const saved = {
  get name() { return localStorage.getItem('ek_name') || ''; },
  set name(v) { localStorage.setItem('ek_name', v); },
  get pid() { return localStorage.getItem('ek_pid'); },
  get code() { return localStorage.getItem('ek_code'); },
  setSession(code, pid) { localStorage.setItem('ek_code', code); localStorage.setItem('ek_pid', pid); },
  clear() { localStorage.removeItem('ek_code'); localStorage.removeItem('ek_pid'); },
};
// Een uitnodigingslink gaat altijd voor op een oud etentje in deze browser.
if (urlCode && saved.code && urlCode !== saved.code) saved.clear();

/* ---------- kleine helpers ---------- */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = (n) => Number(n).toLocaleString('nl-BE');
const score = (r) => Number(r.rating).toFixed(1).replace('.', ',');
const euro = (l) => (l == null ? '' : l === 0 ? 'Gratis' : '€'.repeat(l));
const priceText = (r) => {
  const p = r.priceRange;
  if (!p) return euro(r.priceLevel);
  const c = p.currency === 'EUR' ? '€' : `${p.currency} `;
  return p.to ? `${c}${p.from}–${p.to} p.p.` : `vanaf ${c}${p.from} p.p.`;
};
// Hemelsbreed is korter dan de echte wandelroute: reken 25% omweg. Ver weg: alleen kilometers.
const walk = (m) => {
  if (m == null) return '';
  if (m > 2500) return `${(m / 1000).toFixed(1).replace('.', ',')} km`;
  return `${Math.max(1, Math.round((m * 1.25) / 80))} min lopen`;
};
const clock = (iso) => new Date(iso).toLocaleTimeString('nl-BE', { hour: '2-digit', minute: '2-digit' });
function openText(r) {
  if (r.openNow === false) return { text: 'Nu gesloten', warn: true };
  if (!r.closesAt) return null;
  const left = (Date.parse(r.closesAt) - Date.now()) / 60000;
  if (left <= 0 || left > 24 * 60) return null;
  return left <= 45 ? { text: `Sluit om ${clock(r.closesAt)}`, warn: true } : { text: `Open tot ${clock(r.closesAt)}` };
}
const directions = (r) => `https://www.google.com/maps/dir/?api=1&travelmode=walking&destination=${encodeURIComponent(`${r.name} ${r.address}`)}&destination_place_id=${encodeURIComponent(r.id)}`;
const me = () => state?.participants.find((p) => p.me);
const other = () => state?.participants.find((p) => !p.me);
const initial = (name) => esc(String(name).trim()[0]?.toUpperCase() || '?');

const ICON = {
  walk: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="13" cy="4" r="2"/><path d="M10 9l3-2 3 3 3 1M13 7l-1 6 3 3v5M12 13l-3 3-2 5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  star: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.8l2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17.2l-5.7 3.1 1.2-6.4-4.7-4.4 6.4-.8z"/></svg>',
  clock: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 7v5l3 2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  pin: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 22s7-6.3 7-12a7 7 0 10-14 0c0 5.7 7 12 7 12z" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="10" r="2.5"/></svg>',
  lock: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 018 0v3" fill="none" stroke="currentColor" stroke-width="2"/></svg>',
  share: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12M7 8l5-5 5 5M5 13v6a2 2 0 002 2h10a2 2 0 002-2v-6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  route: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 19c4 0 4-6 7-6s3-6 7-6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><circle cx="5" cy="19" r="2.2"/><circle cx="19" cy="7" r="2.2"/></svg>',
  phone: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6.6 3h3l1.5 4.5-2 1.3a11 11 0 005.1 5.1l1.3-2L20 13.4v3a2 2 0 01-2.2 2A16 16 0 014.6 5.2 2 2 0 016.6 3z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>',
};

// Foto van Google (met de maker erbij, verplicht), of anders een tekening van de keuken.
function media(r, extra = '') {
  if (r.photoName) {
    const a = r.photoAuthor;
    const credit = a ? `<span class="credit">Foto: ${a.uri ? `<a href="${esc(a.uri)}" target="_blank" rel="noopener">${esc(a.name)}</a>` : esc(a.name)}</span>` : '';
    return `<div class="photo" style="background-image:url('/photo?name=${encodeURIComponent(r.photoName)}')">${credit}${extra}</div>`;
  }
  const k = artKey(r.types);
  return `<div class="photo art" style="background-color:${BG[k]}">${ART[k]}${extra}</div>`;
}

// De belangrijkste gegevens op één rij, zonder scheidingstekens: de witruimte scheidt ze.
function meta(r, { count = false } = {}) {
  const open = openText(r);
  const items = [
    r.rating != null
      ? `<li class="m-score">${ICON.star}<span>${score(r)}${count && r.ratingCount ? ` <small>(${num(r.ratingCount)} reviews)</small>` : ''}</span><span class="sr-only"> sterren</span></li>`
      : '<li class="m-new">Nog geen score</li>',
    priceText(r) ? `<li>${esc(priceText(r))}</li>` : '',
    r.distanceM != null ? `<li>${ICON.walk}${walk(r.distanceM)}</li>` : '',
    open ? `<li class="${open.warn ? 'm-warn' : ''}">${ICON.clock}${open.text}</li>` : '',
  ];
  return `<ul class="meta">${items.join('')}</ul>`;
}

// Alleen voor jou: valt deze zaak buiten wat jij koos?
function flags(r) {
  const f = state?.filters;
  if (!f) return '';
  const out = [];
  if (r.priceLevel != null && r.priceLevel > f.maxPrice) out.push('Boven jouw budget');
  if (r.distanceM != null && r.distanceM > f.radius) out.push('Verder dan jij wilde');
  return out.length ? `<p class="flags">${out.map((t) => `<span>${t}</span>`).join('')}</p>` : '';
}

const blurb = (r) => (r.summary ? `<p class="summary">${esc(r.summary)}</p>` : r.quote ? `<p class="summary quote">“${esc(r.quote)}”</p>` : '');

function announce(msg) {
  statusEl.textContent = '';
  setTimeout(() => { statusEl.textContent = msg; }, 60);
}

function toast(msg, kind = 'error') {
  toastEl.textContent = msg;
  toastEl.className = kind;
  toastEl.setAttribute('role', kind === 'error' ? 'alert' : 'status');
  toastEl.hidden = false;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => { toastEl.hidden = true; }, kind === 'error' ? 6000 : 4500);
}

/* ---------- verbinding ---------- */
function connect() {
  clearTimeout(reconnectTimer);
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  ws = new WebSocket(`${proto}://${location.host}/ws`);
  ws.onopen = () => {
    connected = true;
    retry = 0;
    // Eerst opnieuw aanmelden, zodat wachtende stemmen in het juiste etentje landen.
    if (saved.code && saved.pid) {
      autoJoin = true;
      ws.send(JSON.stringify({ type: 'join', code: saved.code, pid: saved.pid, name: saved.name }));
    }
    const q = queue; queue = [];
    for (const m of q) ws.send(JSON.stringify(m));
    render();
  };
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.type === 'pong') { clearTimeout(ping.t); return; }
    if (m.type === 'state') {
      busy = false;
      autoJoin = false;
      if (toastEl.className === 'info') toastEl.hidden = true;
      const prev = state;
      state = m.state;
      saved.setSession(state.code, m.pid);
      history.replaceState(null, '', `?code=${state.code}`);
      if (prev?.phase !== state.phase) showInfo = false;
      resendLostVotes();
      handleEvent();
      render();
    } else if (m.type === 'error') {
      busy = false;
      if (m.code === 'not_found' || m.code === 'full') {
        const wasAuto = autoJoin;
        saved.clear(); state = null; history.replaceState(null, '', location.pathname);
        render();
        return toast(wasAuto ? 'Dat etentje bestaat niet meer. Start een nieuw etentje.' : m.message);
      }
      toast(m.message);
    }
  };
  ws.onclose = () => {
    connected = false;
    render();
    reconnectTimer = setTimeout(connect, Math.min(8000, 500 * 2 ** retry++));
  };
}

function send(msg) {
  if (connected && ws?.readyState === 1) ws.send(JSON.stringify(msg));
  else queue.push(msg);
}

// Na slaap van de telefoon kan de verbinding half dood zijn: controleer en herstel meteen.
function ping() {
  if (!ws || ws.readyState === 3 || ws.readyState === 2) { retry = 0; return connect(); }
  if (ws.readyState !== 1) return;
  ws.send(JSON.stringify({ type: 'ping' }));
  clearTimeout(ping.t);
  ping.t = setTimeout(() => ws.close(), 4000);
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) ping(); });
addEventListener('online', ping);
addEventListener('pageshow', (e) => { if (e.persisted) ping(); });

// Stemmen die de server (nog) niet kent, opnieuw sturen.
const myVotes = {}; // round -> { rid: yes }
function resendLostVotes() {
  if (state.phase !== 'swiping') return;
  const mine = myVotes[state.round] ?? {};
  for (const [rid, yes] of Object.entries(mine)) {
    if (typeof state.myVotes[rid] !== 'boolean') send({ type: 'vote', rid, yes });
  }
  state.myVotes = { ...state.myVotes, ...mine };
}

const EVENT_TEXT = {
  veto: (n) => `${n} gebruikte een veto. De app koos een andere match.`,
  declined: (n) => `${n} wil liever bij deze keuze blijven.`,
  left: (n) => `${n} is gestopt met dit etentje.`,
  widened: () => 'Weinig gevonden in de buurt, dus we zochten wat verder.',
  repeat: () => 'Jullie hebben alles in de buurt gezien. Hier zijn ze opnieuw.',
};
function handleEvent() {
  const ev = state.event;
  if (lastEventN === null) { lastEventN = ev?.n ?? 0; lastProposal = !!state.proposal; return; }
  if (ev && ev.n !== lastEventN) {
    lastEventN = ev.n;
    if (!ev.mine && EVENT_TEXT[ev.type]) { const t = EVENT_TEXT[ev.type](esc(ev.name)); toast(t, 'info'); announce(t); }
  }
  const p = state.proposal;
  if (p && !p.mine && !lastProposal) announce(`${p.name} stelt een nieuwe ronde voor. Akkoord?`);
  lastProposal = !!p;
}

/* ---------- tekenen ---------- */
function focusKey(el) {
  if (!el || !app.contains(el)) return null;
  if (el.id) return `#${el.id}`;
  for (const a of ['radius', 'price', 'cuisine', 'choose']) if (el.dataset[a] != null) return `[data-${a}="${el.dataset[a]}"]`;
  return null;
}

function screenKey() {
  if (!state) return 'start';
  if (state.phase === 'swiping' && !state.restaurants.some((r) => typeof state.myVotes[r.id] !== 'boolean')) return 'waiting';
  return state.phase;
}

const TITLES = { start: 'Waar eten we?', lobby: 'Etentje', swiping: 'Swipen', waiting: 'Even wachten', result: 'Uitslag', empty: 'Niets gevonden' };

function render() {
  if (dragging || shuffling) { renderQueued = true; return; }
  renderQueued = false;
  const key = screenKey();
  const changed = key !== lastKey;
  const keep = changed ? null : focusKey(document.activeElement);
  lastKey = key;
  if (key === 'start') renderStart();
  else if (key === 'lobby') renderLobby();
  else if (key === 'swiping') renderSwipe();
  else if (key === 'waiting') renderWaiting();
  else if (key === 'result') renderResult();
  else renderEmpty();
  if (shuffling) return;
  app.dataset.screen = key;
  if (!connected && state) app.insertAdjacentHTML('afterbegin', '<p class="conn" role="status">Verbinding herstellen…</p>');
  if (state && key !== 'swiping') addLeave();
  if (showInfo) openInfo();
  document.title = key === 'start' ? 'Waar eten we?' : `${TITLES[key]} – Waar eten we?`;
  if (changed) {
    scrollTo(0, 0);
    const h = app.querySelector('h1');
    if (h && document.activeElement !== app.querySelector('input')) { h.setAttribute('tabindex', '-1'); if (state) h.focus({ preventScroll: true }); }
  } else if (keep && !showInfo) {
    app.querySelector(keep)?.focus({ preventScroll: true });
  }
}

function addLeave() {
  app.insertAdjacentHTML('beforeend', '<button class="leave" id="leave" type="button">Stoppen met dit etentje</button>');
  app.querySelector('#leave').onclick = () => {
    const o = other();
    if (!confirm(o ? `Stoppen? ${o.name} blijft dan alleen achter in dit etentje.` : 'Dit etentje stoppen?')) return;
    send({ type: 'leave' });
    saved.clear();
    state = null;
    lastEventN = null;
    history.replaceState(null, '', location.pathname);
    render();
  };
}

/* ---------- start ---------- */
function renderStart() {
  const invited = !!urlCode;
  app.innerHTML = `
    <section class="start">
      <div class="hero">${TABLE}</div>
      <h1 class="brand">Waar eten we?</h1>
      <p class="lede">${invited
        ? (inviter ? `${esc(inviter)} wil samen met jou kiezen waar jullie eten.` : 'Je bent uitgenodigd om samen te kiezen waar jullie eten.')
        : 'Geen eindeloos "maakt mij niet uit" meer. Jullie swipen allebei op je eigen telefoon, de app kiest waar jullie het over eens zijn.'}</p>
      <div class="field">
        <label for="name">Je naam</label>
        <input id="name" type="text" autocomplete="given-name" maxlength="30" value="${esc(saved.name)}" placeholder="Hoe heet je?">
      </div>
      ${invited ? `
        <button class="btn" id="join">Meedoen</button>
        <p class="fine">Je kiest eerst je eigen voorkeuren. De ander ziet die niet.</p>
        <button class="textlink" id="new">Zelf een nieuw etentje starten</button>
      ` : `
        <button class="btn" id="new">Nieuw etentje starten</button>
        <p class="fine">We vragen je locatie om zaken in de buurt te vinden.</p>
        <div class="or"><span>of doe mee met een code</span></div>
        <div class="joinrow">
          <input id="code" class="code" type="text" maxlength="4" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="ABCD" aria-label="Code van het etentje (4 letters)">
          <button class="btn secondary" id="join">Meedoen</button>
        </div>
      `}
      ${locError ? `<p class="hint warn" role="alert">${locError}</p>` : ''}
    </section>
  `;
  const nameEl = app.querySelector('#name');
  const name = () => {
    const n = nameEl.value.trim();
    if (!n) { toast('Vul eerst je naam in.'); nameEl.focus(); } else saved.name = n;
    return n;
  };
  app.querySelector('#new').onclick = () => {
    if (!name() || busy) return;
    if (!window.isSecureContext || !navigator.geolocation) { locError = 'Deze browser kan je locatie niet bepalen. Open de app via https in Safari of Chrome.'; return renderStart(); }
    busy = true;
    toast('Locatie bepalen…', 'info');
    navigator.geolocation.getCurrentPosition(
      (pos) => { locError = null; saved.clear(); send({ type: 'create', name: saved.name, lat: pos.coords.latitude, lng: pos.coords.longitude }); },
      (err) => {
        busy = false;
        toastEl.hidden = true;
        locError = err.code === 1
          ? 'Je locatie is geblokkeerd. Tik op het slotje (of "aA") naast het webadres, kies Locatie en dan Toestaan. Probeer het daarna opnieuw.'
          : 'Je locatie kon niet bepaald worden. Controleer of locatie aan staat op je telefoon en probeer opnieuw.';
        renderStart();
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 },
    );
  };
  app.querySelector('#join').onclick = () => {
    if (!name()) return;
    const code = (urlCode || app.querySelector('#code').value).trim().toUpperCase();
    if (!/^[A-Z]{4}$/.test(code)) return toast('Een code bestaat uit 4 letters.');
    // Zelfde code als eerder: dan nemen we onze eigen plaats terug in plaats van een nieuwe.
    const pid = saved.code === code ? saved.pid : undefined;
    if (!pid) saved.clear();
    send({ type: 'join', code, name: saved.name, pid });
  };
  const codeEl = app.querySelector('#code');
  if (codeEl) codeEl.onkeydown = (e) => { if (e.key === 'Enter') app.querySelector('#join').click(); };
}

/* ---------- lobby ---------- */
function shareInvite() {
  const s = state;
  const link = `${location.origin}/?code=${s.code}&van=${encodeURIComponent(me()?.name ?? '')}`;
  const text = `${me()?.name ?? 'Ik'} wil samen met jou kiezen waar we eten. Swipe mee, de app kiest. Code ${s.code}:`;
  if (navigator.share) return navigator.share({ title: 'Waar eten we?', text, url: link }).catch(() => {});
  const done = () => toast('Link gekopieerd. Plak hem in een bericht aan je partner.', 'info');
  if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(link).then(done, () => prompt('Kopieer deze link:', link));
  prompt('Kopieer deze link:', link);
}

function renderLobby() {
  const s = state;
  const f = s.filters;
  const m = me();
  const o = other();
  const locked = !!m?.ready;
  const dis = locked ? 'disabled' : '';
  const seg = (attr, label, list, cur) => `
    <div class="setting" role="group" aria-labelledby="l-${attr}">
      <span id="l-${attr}">${label}</span>
      <div class="seg">${list.map(([v, l, d]) => `<button data-${attr}="${v}" aria-pressed="${cur === v}" ${d ? `aria-label="${l}, ${d}"` : ''} ${dis}>${l}</button>`).join('')}</div>
    </div>`;
  const person = (p, i) => `
    <li class="person">
      <span class="avatar a${i}">${initial(p.name)}</span>
      <span class="p-name">${esc(p.name)}${p.me ? ' <span class="muted">(jij)</span>' : ''}</span>
      ${p.ready ? '<span class="tag ok">klaar</span>' : !p.me && !p.online ? '<span class="tag">even offline</span>' : ''}
    </li>`;
  app.innerHTML = `
    <header class="ticket">
      <div>
        <h1 class="ticket-label">Jullie etentje</h1>
        <p class="ticket-code" aria-label="Code ${s.code.split('').join(' ')}">${s.code}</p>
      </div>
      <button class="icon-btn" id="share" aria-label="Partner uitnodigen">${ICON.share}</button>
    </header>
    <ul class="people">
      ${s.participants.map(person).join('')}
      ${o ? '' : '<li class="person empty"><span class="avatar">?</span><span class="p-name">Nog niemand. Stuur de link naar je partner.</span></li>'}
    </ul>
    <section class="panel ${locked ? 'locked' : ''}" aria-labelledby="pref-h">
      <div class="panel-head"><h2 id="pref-h">Jouw voorkeur</h2><span class="secret">${ICON.lock}Alleen jij ziet dit</span></div>
      ${seg('radius', 'Afstand', RADII, f.radius)}
      ${seg('price', 'Budget', BUDGET, f.maxPrice)}
      <p class="setting-note">${BUDGET.find(([v]) => v === f.maxPrice)?.[2] ?? ''} per persoon</p>
      <div class="setting toggle">
        <span id="l-open">Alleen zaken die nu open zijn</span>
        <button id="open" role="switch" aria-checked="${f.openNow}" aria-labelledby="l-open" ${dis}></button>
      </div>
      <p class="setting-note">Dit geldt voor jullie allebei.</p>
    </section>
    <fieldset class="nope" ${dis}>
      <legend>Waar heb je geen zin in?</legend>
      <div class="chips">${CUISINES.map(([k, l]) => { const a = artKey([k]); const on = s.myExclude.includes(k); return `<button class="chip" data-cuisine="${k}" aria-pressed="${on}" aria-label="${l} uitsluiten"><span class="mini" style="background:${BG[a]}" aria-hidden="true">${ART[a]}</span>${l}</button>`; }).join('')}</div>
    </fieldset>
    <div class="grow"></div>
    <div class="dock">${dock(m, o)}</div>
  `;
  app.querySelector('#share').onclick = shareInvite;
  const invite = app.querySelector('#invite');
  if (invite) invite.onclick = shareInvite;
  app.querySelectorAll('[data-radius]').forEach((b) => { b.onclick = () => send({ type: 'filters', filters: { radius: +b.dataset.radius } }); });
  app.querySelectorAll('[data-price]').forEach((b) => { b.onclick = () => send({ type: 'filters', filters: { maxPrice: +b.dataset.price } }); });
  app.querySelector('#open').onclick = () => send({ type: 'filters', filters: { openNow: !f.openNow } });
  app.querySelectorAll('[data-cuisine]').forEach((b) => {
    b.onclick = () => {
      const k = b.dataset.cuisine;
      send({ type: 'exclude', list: s.myExclude.includes(k) ? s.myExclude.filter((x) => x !== k) : [...s.myExclude, k] });
    };
  });
  const start = app.querySelector('#start');
  if (start) start.onclick = () => { busy = true; send({ type: 'start' }); render(); };
  const unready = app.querySelector('#unready');
  if (unready) unready.onclick = () => send({ type: 'unready' });
}

function dock(m, o) {
  if (!o) return '<button class="btn" id="invite">Nodig je partner uit</button><p class="fine center">Jullie kiezen samen, ieder op de eigen telefoon.</p>';
  if (m?.ready && o.ready) return '<button class="btn" disabled>Zaken zoeken…</button>';
  if (m?.ready) return `<p class="note">Je bent klaar. Wachten op ${esc(o.name)}…</p><button class="btn secondary" id="unready">Toch nog iets aanpassen</button>`;
  return `${o.ready ? `<p class="note good">${esc(o.name)} is klaar en wacht op jou.</p>` : ''}
    <button class="btn" id="start" ${busy ? 'disabled' : ''}>Klaar, zoek zaken</button>
    <p class="fine center">We zoeken pas als jullie allebei klaar zijn.</p>`;
}

/* ---------- swipen ---------- */
function renderSwipe() {
  const s = state;
  const todo = s.restaurants.filter((r) => typeof s.myVotes[r.id] !== 'boolean');
  const done = s.restaurants.length - todo.length;
  const r = todo[0];
  const retryRound = s.roundType === 'retry';
  app.innerHTML = `
    <header class="swipe-head">
      <h1>${retryRound ? 'Nog één kans' : 'Heb je hier zin in?'}</h1>
      <span class="count">${done + 1} van ${s.restaurants.length}</span>
    </header>
    <div class="segments" aria-hidden="true">${s.restaurants.map((_, i) => `<i class="${i < done ? 'done' : i === done ? 'now' : ''}"></i>`).join('')}</div>
    ${retryRound ? '<p class="hint">Geen match. Dit zijn de zaken waar één van jullie ja op zei.</p>'
      : done === 0 && s.round === 1 ? '<p class="hint first">Veeg naar rechts of tik ♥ als je er zin in hebt, naar links of ✕ als je dat niet hebt. De ander ziet je keuzes niet.</p>' : ''}
    <div class="stack">
      ${todo[1] ? `<div class="card behind" aria-hidden="true">${media(todo[1])}</div>` : ''}
      <article class="card" id="card" aria-label="${esc(r.name)}">
        ${media(r, '<span class="stamp yes" aria-hidden="true">JA</span><span class="stamp no" aria-hidden="true">NEE</span>')}
        <button class="info-btn" id="rev" aria-label="Menu, info en reviews van ${esc(r.name)}">i</button>
        <div class="shade">
          <h2>${esc(r.name)}</h2>
          <p class="kind">${esc(r.cuisine)}</p>
          ${blurb(r)}
          ${meta(r)}
          ${flags(r)}
        </div>
      </article>
    </div>
    <div class="vote">
      <button class="no" id="no" aria-label="Nee, geen zin in ${esc(r.name)}">✕</button>
      <button class="yes" id="yes" aria-label="Ja, zin in ${esc(r.name)}">♥</button>
    </div>
    <p class="attrib">Gegevens: Google Maps</p>
  `;
  const vote = (yes) => {
    showInfo = false;
    (myVotes[s.round] ??= {})[r.id] = yes;
    state.myVotes = { ...state.myVotes, [r.id]: yes };
    send({ type: 'vote', rid: r.id, yes });
    render();
    const again = app.querySelector(yes ? '#yes' : '#no');
    if (again && document.activeElement === document.body) again.focus({ preventScroll: true });
  };
  app.querySelector('#yes').onclick = () => vote(true);
  app.querySelector('#no').onclick = () => vote(false);
  app.querySelector('#rev').onclick = (e) => { infoOpener = '#rev'; showInfo = true; openInfo(e.currentTarget); };
  enableDrag(app.querySelector('#card'), vote);
}

function enableDrag(card, vote) {
  const yes = card.querySelector('.stamp.yes');
  const no = card.querySelector('.stamp.no');
  let x0 = null, dx = 0;
  card.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button, a')) return;
    x0 = e.clientX; dx = 0; dragging = true;
    card.setPointerCapture(e.pointerId);
    card.style.transition = 'none';
  });
  card.addEventListener('pointermove', (e) => {
    if (x0 == null) return;
    dx = e.clientX - x0;
    card.style.transform = `translateX(${dx}px) rotate(${dx / 18}deg)`;
    yes.style.opacity = Math.max(0, Math.min(1, dx / 90));
    no.style.opacity = Math.max(0, Math.min(1, -dx / 90));
  });
  const end = () => {
    if (x0 == null) return;
    x0 = null;
    dragging = false;
    card.style.transition = 'transform .25s ease';
    if (Math.abs(dx) > 100) {
      card.style.transform = `translateX(${Math.sign(dx) * 600}px) rotate(${dx / 8}deg)`;
      setTimeout(() => vote(dx > 0), 180);
    } else {
      card.style.transform = '';
      yes.style.opacity = 0; no.style.opacity = 0;
      if (renderQueued) render();
    }
  };
  card.addEventListener('pointerup', end);
  card.addEventListener('pointercancel', end);
}

/* ---------- info-paneel (onderblad) ---------- */
function infoPanel(r) {
  const open = openText(r);
  return `
    <div class="grip" aria-hidden="true"></div>
    <div class="sheet-media">${media(r)}</div>
    <h2 id="sheet-h">${esc(r.name)}</h2>
    <p class="kind">${esc(r.cuisine)}</p>
    ${r.summary ? `<p>${esc(r.summary)}</p>` : ''}
    ${meta(r, { count: true })}
    ${flags(r)}
    ${r.hoursToday ? `<p class="hours">${ICON.clock}<span><strong>Vandaag</strong> ${esc(r.hoursToday)}${open && !open.warn ? '' : ''}</span></p>` : ''}
    ${r.address ? `<p class="hours">${ICON.pin}<span>${esc(r.address)}</span></p>` : ''}
    ${r.features?.length ? `<ul class="features">${r.features.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
    <div class="links">
      ${r.website ? `<a class="btn" href="${esc(r.website)}" target="_blank" rel="noopener">Website en menukaart</a>` : ''}
      ${r.phone ? `<a class="btn secondary" href="tel:${esc(r.phone.replace(/[^\d+]/g, ''))}">${ICON.phone}Bellen: ${esc(r.phone)}</a>` : ''}
      ${r.mapsUrl ? `<a class="btn secondary" href="${esc(r.mapsUrl)}" target="_blank" rel="noopener">Foto's en menu op Google Maps</a>` : ''}
    </div>
    ${r.reviews?.length ? `<h3>Reviews op Google</h3>${r.reviews.map((v) => `
      <blockquote>
        <p>${esc(v.text)}</p>
        <cite>${v.authorUri ? `<a href="${esc(v.authorUri)}" target="_blank" rel="noopener">${esc(v.author)}</a>` : esc(v.author)}${v.rating ? `<span>${v.rating} van 5 sterren</span>` : ''}${v.when ? `<span>${esc(v.when)}</span>` : ''}</cite>
      </blockquote>`).join('')}` : ''}
    <p class="attrib dark">Gegevens: Google Maps</p>`;
}

function openInfo(opener) {
  const r = state?.phase === 'result' ? state.winner : state?.restaurants.find((x) => typeof state.myVotes[x.id] !== 'boolean');
  if (!r) { showInfo = false; return; }
  app.querySelector('.sheet')?.remove();
  for (const el of app.children) el.inert = true;
  app.insertAdjacentHTML('beforeend', `
    <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-h">
      <div class="sheet-card">${infoPanel(r)}<div class="sheet-foot"><button class="btn" id="sheetclose">Terug</button></div></div>
    </div>`);
  const sheet = app.querySelector('.sheet');
  sheet.onclick = (e) => { if (e.target === sheet) closeInfo(); };
  sheet.querySelector('#sheetclose').onclick = closeInfo;
  if (opener) sheet.querySelector('#sheetclose').focus({ preventScroll: true });
  else if (!sheet.contains(document.activeElement)) sheet.querySelector('#sheetclose').focus({ preventScroll: true });
}

function closeInfo() {
  showInfo = false;
  app.querySelector('.sheet')?.remove();
  for (const el of app.children) el.inert = false;
  if (infoOpener) app.querySelector(infoOpener)?.focus({ preventScroll: true });
}
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && showInfo) closeInfo(); });

/* ---------- wachten ---------- */
function renderWaiting() {
  const s = state;
  const o = other();
  const total = s.restaurants.length;
  const n = o ? Math.min(o.votedCount, total) : 0;
  app.innerHTML = `
    <section class="center waiting">
      <div class="mini-hero" aria-hidden="true">${TABLE}</div>
      <h1>Jij bent klaar</h1>
      ${o ? `
        <div class="progress-card">
          <span class="avatar a1">${initial(o.name)}</span>
          <div>
            <p><strong>${esc(o.name)}</strong> is bij ${n} van ${total}${o.online ? '' : ' <span class="muted">(even offline)</span>'}</p>
            <div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${n}" aria-label="Voortgang van ${esc(o.name)}"><i style="width:${(n / total) * 100}%"></i></div>
          </div>
        </div>` : ''}
      <p class="muted">De uitslag verschijnt vanzelf zodra jullie allebei klaar zijn.</p>
    </section>
  `;
}

/* ---------- uitslag ---------- */
function renderResult() {
  const s = state;
  const w = s.winner;
  if (!w) return renderEmpty();
  if (s.chosenBy || s.event?.type === 'veto') revealed = w.id; // zelf gekozen of veto: geen trommelroffel
  if (revealed !== w.id && !calm()) return shuffleTo(w);
  const fresh = app.dataset.shown !== w.id;
  app.dataset.shown = w.id;
  const many = s.matches.length > 1;
  const label = s.chosenBy ? (s.chosenBy === me()?.name ? 'Jij koos' : `${esc(s.chosenBy)} koos`) : many ? 'Het wordt…' : 'Jullie zijn het eens!';
  const p = s.proposal;
  app.innerHTML = `
    ${p ? proposalBanner(p) : ''}
    <p class="reveal-label">${label}</p>
    <article class="winner ${fresh && !calm() ? 'flip' : ''}">
      ${media(w, s.chosenBy ? '' : '<span class="ribbon">Winnaar</span>')}
      <div class="body">
        <h1>${esc(w.name)}</h1>
        <p class="kind">${esc(w.cuisine)}</p>
        ${blurb(w)}
        ${meta(w)}
        ${flags(w)}
        ${w.address ? `<p class="address">${ICON.pin}<span>${esc(w.address)}</span></p>` : ''}
        <button class="textlink dark" id="info">Menu, info en reviews</button>
      </div>
    </article>
    <div class="actions">
      <a class="btn" id="route" href="${esc(directions(w))}" target="_blank" rel="noopener">${ICON.route}Route openen</a>
      ${w.phone ? `<a class="btn secondary" href="tel:${esc(w.phone.replace(/[^\d+]/g, ''))}">${ICON.phone}Bellen${w.features?.includes('Reserveren mogelijk') ? ' om te reserveren' : ''}</a>` : ''}
      <div class="pills">
        ${s.vetoUsed ? '<span class="pill-note">Veto gebruikt</span>' : `<button class="pill-btn" id="veto" ${p ? 'disabled' : ''}>Liever niet: veto</button>`}
        <button class="pill-btn" id="again" ${p ? 'disabled' : ''}>Nieuwe ronde</button>
      </div>
      <p class="fine center">${s.vetoUsed ? 'Je hebt je veto gebruikt.' : many ? 'Met je veto kiest de app een andere match. Je hebt er één.' : 'Met je veto stel je een nieuwe ronde voor. Je hebt er één.'}</p>
    </div>
    ${many ? `
      <section class="matches" aria-labelledby="m-h">
        <h2 id="m-h">Jullie matches (${s.matches.length})</h2>
        <p class="muted">Toch liever een andere? Overleg en tik hem aan.</p>
        <ul>${s.matches.map((r) => {
          const vetoed = s.vetoedIds.includes(r.id);
          return `<li><button class="match ${r.id === w.id ? 'on' : ''}" data-choose="${esc(r.id)}" aria-pressed="${r.id === w.id}" ${vetoed ? 'disabled' : ''}>
            ${media(r)}
            <span class="m-text"><strong>${esc(r.name)}</strong>${meta(r)}</span>
            ${r.id === w.id ? '<span class="m-tag">gekozen</span>' : vetoed ? '<span class="m-tag off">veto</span>' : ''}
          </button></li>`;
        }).join('')}</ul>
      </section>` : ''}
    <p class="attrib">Gegevens: Google Maps</p>
  `;
  app.querySelectorAll('[data-choose]').forEach((b) => {
    b.onclick = () => {
      if (b.dataset.choose === w.id) return;
      send({ type: 'choose', rid: b.dataset.choose });
      scrollTo({ top: 0, behavior: calm() ? 'auto' : 'smooth' });
    };
  });
  app.querySelector('#info').onclick = (e) => { infoOpener = '#info'; showInfo = true; openInfo(e.currentTarget); };
  const veto = app.querySelector('#veto');
  if (veto) veto.onclick = () => send({ type: 'veto' });
  app.querySelector('#again').onclick = () => send({ type: 'again' });
  bindProposal();
  if (fresh) {
    announce(`${s.chosenBy ? label : 'Het wordt'} ${w.name}`);
    if (!calm() && !s.chosenBy && s.event?.type !== 'veto') confetti();
  }
}

function proposalBanner(p) {
  const o = other();
  if (p.mine) {
    return `<div class="banner" role="status">
      <p>Wachten tot ${esc(o?.name ?? 'de ander')} akkoord gaat met een nieuwe ronde…</p>
      <button class="pill-btn" id="cancel">Annuleren</button>
    </div>`;
  }
  return `<div class="banner ask" role="group" aria-labelledby="ask-t">
    <p id="ask-t"><strong>${esc(p.name)}</strong> ${p.kind === 'veto' ? 'wil hier liever niet heen en stelt een nieuwe ronde voor.' : 'wil een nieuwe ronde.'} Akkoord?</p>
    <div class="row"><button class="btn" id="yesround">Ja, nieuwe ronde</button><button class="btn secondary" id="noround">Nee, blijven</button></div>
  </div>`;
}

function bindProposal() {
  const c = app.querySelector('#cancel');
  if (c) c.onclick = () => send({ type: 'cancel' });
  const y = app.querySelector('#yesround');
  if (y) y.onclick = () => send({ type: 'answer', yes: true });
  const n = app.querySelector('#noround');
  if (n) n.onclick = () => send({ type: 'answer', yes: false });
}

// Trommelroffel: de zaken waar je ja op zei flitsen voorbij, steeds trager, en eindigen op de winnaar.
function shuffleTo(w) {
  shuffling = true;
  const liked = state.restaurants.filter((r) => state.myVotes[r.id] === true && r.id !== w.id);
  const pool = liked.length ? liked : state.restaurants.filter((r) => r.id !== w.id);
  app.dataset.screen = 'shuffle';
  app.innerHTML = `
    <section class="center shuffle">
      <p class="reveal-label">De app kiest…</p>
      <div class="slot" id="slot" aria-hidden="true"></div>
    </section>`;
  announce('De app kiest…');
  const slot = app.querySelector('#slot');
  const show = (r, final = false) => {
    slot.innerHTML = `<div class="slot-card ${final ? 'final' : ''}">${media(r)}</div><p class="slot-name ${final ? 'final' : ''}">${esc(r.name)}</p>`;
  };
  const steps = pool.length ? 12 : 0;
  let n = 0;
  const tick = () => {
    if (n < steps) {
      show(pool[n % pool.length]);
      n++;
      setTimeout(tick, 70 + n * n * 2.2);
    } else {
      show(state.winner ?? w, true);
      setTimeout(() => {
        shuffling = false;
        revealed = state.winner?.id ?? w.id;
        render();
      }, 900);
    }
  };
  tick();
}

function confetti() {
  const box = document.createElement('div');
  box.className = 'confetti';
  box.setAttribute('aria-hidden', 'true');
  const colors = ['#F6C453', '#E8553D', '#6E9A5B', '#FBF5EC', '#D98A94', '#3E7C8C'];
  box.innerHTML = Array.from({ length: 60 }, (_, i) => {
    const x = Math.random() * 100;
    const d = (Math.random() * 0.4).toFixed(2);
    const t = (1.4 + Math.random() * 0.8).toFixed(2);
    const drift = Math.round((Math.random() - 0.5) * 160);
    return `<i style="left:${x}%;background:${colors[i % colors.length]};animation-delay:${d}s;animation-duration:${t}s;--drift:${drift}px;${i % 3 ? '' : 'border-radius:50%;'}"></i>`;
  }).join('');
  document.body.appendChild(box);
  setTimeout(() => box.remove(), 2600);
}

/* ---------- niets gevonden / fout ---------- */
function renderEmpty() {
  const s = state;
  const kind = s.failReason === 'limit' ? 'limit' : s.failed ? 'failed' : 'empty';
  const text = {
    limit: ['Even pauze', 'Het maximum aantal zoekopdrachten voor vandaag is bereikt. Dat is een vangnet tegen kosten. Morgen kan het weer.'],
    failed: ['Zaken ophalen lukte niet', 'Controleer je internetverbinding en probeer het opnieuw.'],
    empty: ['Niets gevonden in de buurt', 'Probeer een grotere afstand of een hoger budget, of zet "alleen nu open" uit.'],
  }[kind];
  app.innerHTML = `
    <section class="center empty">
      <div class="plate" aria-hidden="true">${ART.plate}</div>
      <h1>${text[0]}</h1>
      <p class="muted">${text[1]}</p>
      ${kind === 'limit' ? '' : `
        <button class="btn" id="lobby">Voorkeuren aanpassen</button>
        <button class="btn secondary" id="retry">${kind === 'failed' ? 'Opnieuw proberen' : 'Opnieuw zoeken'}</button>`}
    </section>
  `;
  const b = app.querySelector('#lobby');
  if (b) b.onclick = () => send({ type: 'lobby' });
  const r = app.querySelector('#retry');
  if (r) r.onclick = () => send({ type: 'again' });
}

render();
connect();
