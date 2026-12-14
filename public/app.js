import { ART, BG, artKey, TABLE } from './art.js';

const app = document.getElementById('app');
const toastEl = document.getElementById('toast');

const CUISINES = [
  ['pizza', 'Pizza'], ['italian', 'Italiaans'], ['sushi', 'Sushi'], ['hamburger', 'Burgers'],
  ['indian', 'Indiaas'], ['chinese', 'Chinees'], ['thai', 'Thais'], ['mexican', 'Mexicaans'],
  ['fast_food', 'Fastfood'], ['vegetarian', 'Vegetarisch'],
];
const RADII = [[500, '500 m'], [1000, '1 km'], [2000, '2 km']];

let ws = null;
let state = null;
let connected = false;
let retry = 0;
let queue = []; // messages to send once (re)connected
let dragging = false;
let renderQueued = false;
let showReviews = false;
let locError = false;
let busy = false;
let revealed = null; // winner id whose reveal animation has played
let shuffling = false;
let showWinnerInfo = false;
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

const saved = {
  get name() { return localStorage.getItem('ek_name') || ''; },
  set name(v) { localStorage.setItem('ek_name', v); },
  get pid() { return localStorage.getItem('ek_pid'); },
  get code() { return localStorage.getItem('ek_code'); },
  setSession(code, pid) { localStorage.setItem('ek_code', code); localStorage.setItem('ek_pid', pid); },
  clear() { localStorage.removeItem('ek_code'); localStorage.removeItem('ek_pid'); },
};

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const price = (l) => (l == null ? '' : l === 0 ? 'Gratis' : '€'.repeat(l));
const dist = (m) => (m == null ? '' : m < 1000 ? `${m} m` : `${(m / 1000).toFixed(1).replace('.', ',')} km`);
const priceText = (r) => {
  const p = r.priceRange;
  if (!p) return price(r.priceLevel);
  const c = p.currency === 'EUR' ? '€' : `${p.currency} `;
  return p.to ? `${c}${p.from}–${p.to} p.p.` : `vanaf ${c}${p.from} p.p.`;
};
const walk = (m) => (m == null ? '' : `${Math.max(1, Math.round(m / 80))} min lopen`);
const photo = (r) => (r.photoName ? `url('/photo?name=${encodeURIComponent(r.photoName)}')` : '');
// Photo when Google has one, otherwise an illustration of the kitchen on its own colour.
function media(r, extra = '') {
  if (r.photoName) return `<div class="photo" style="background-image:${photo(r)}">${extra}</div>`;
  const k = artKey(r.types);
  return `<div class="photo art" style="background-color:${BG[k]}">${ART[k]}${extra}</div>`;
}
const WALK = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="13" cy="4" r="2"/><path d="M10 9l3-2 3 3 3 1M13 7l-1 6 3 3v5M12 13l-3 3-2 5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
function facts(r, withCount = true) {
  const mine = state?.filters;
  return `<p class="facts">
    ${r.rating != null ? `<span class="pill rating">★ ${String(r.rating).replace('.', ',')}${withCount ? ` <small>${r.ratingCount}</small>` : ''}</span>` : '<span class="pill">Nog geen beoordeling</span>'}
    ${priceText(r) ? `<span class="pill">${esc(priceText(r))}</span>` : ''}
    ${r.distanceM != null ? `<span class="pill">${WALK}${walk(r.distanceM)}</span>` : ''}
    ${r.openNow === false ? '<span class="pill closed">Nu gesloten</span>' : ''}
    ${mine && r.priceLevel != null && r.priceLevel > mine.maxPrice ? '<span class="pill over">Boven jouw budget</span>' : ''}
    ${mine && r.distanceM != null && r.distanceM > mine.radius ? '<span class="pill over">Verder dan jij wilde</span>' : ''}
  </p>`;
}
const AV = ['#F6C453', '#D98A94', '#6E9A5B', '#3E7C8C'];

function toast(msg, info = false) {
  toastEl.textContent = msg;
  toastEl.classList.toggle('info', info);
  toastEl.hidden = false;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => { toastEl.hidden = true; }, 4000);
}

/* ---------- connection ---------- */
function connect() {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  ws = new WebSocket(`${proto}://${location.host}/ws`);
  ws.onopen = () => {
    connected = true;
    retry = 0;
    // Always rejoin first, so queued votes land in the right session.
    if (saved.code && saved.pid) ws.send(JSON.stringify({ type: 'join', code: saved.code, pid: saved.pid, name: saved.name }));
    const q = queue; queue = [];
    for (const m of q) ws.send(JSON.stringify(m));
    render();
  };
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.type === 'state') {
      busy = false;
      toastEl.hidden = true;
      state = m.state;
      saved.setSession(state.code, m.pid);
      history.replaceState(null, '', `?code=${state.code}`);
      if (state.phase !== 'swiping') showReviews = false;
      render();
    } else if (m.type === 'error') {
      busy = false;
      if (m.code === 'not_found' || m.code === 'full') { saved.clear(); state = null; history.replaceState(null, '', location.pathname); render(); }
      toast(m.message);
    }
  };
  ws.onclose = () => {
    connected = false;
    render();
    setTimeout(connect, Math.min(8000, 500 * 2 ** retry++));
  };
}

function send(msg) {
  if (connected && ws.readyState === 1) ws.send(JSON.stringify(msg));
  else queue.push(msg);
}

function render() {
  if (dragging || shuffling) { renderQueued = true; return; }
  renderQueued = false;
  const phase = state?.phase;
  if (!state) renderStart();
  else if (phase === 'lobby') renderLobby();
  else if (phase === 'swiping') renderSwipe();
  else if (phase === 'result') renderResult();
  else if (phase === 'empty') renderEmpty();
  if (!connected && state) app.insertAdjacentHTML('afterbegin', '<p class="conn">Verbinding herstellen…</p>');
  if (state) {
    app.insertAdjacentHTML('beforeend', '<button class="leave" id="leave" type="button">Opnieuw beginnen</button>');
    app.querySelector('#leave').onclick = () => {
      if (!confirm('Dit etentje verlaten en een nieuw starten?')) return;
      saved.clear();
      state = null;
      history.replaceState(null, '', location.pathname);
      render();
    };
  }
}

/* ---------- start ---------- */
function renderStart() {
  const urlCode = new URLSearchParams(location.search).get('code') || '';
  app.innerHTML = `
    <div class="hero">${TABLE}</div>
    <h1 class="brand">Waar eten we?<small>Allebei swipen, de app kiest. Klaar in een paar minuten.</small></h1>
    <div>
      <label for="name">Je naam</label>
      <input id="name" type="text" autocomplete="given-name" maxlength="30" value="${esc(saved.name)}" placeholder="Bijvoorbeeld Sanne">
    </div>
    ${urlCode ? `
      <p>Je bent uitgenodigd voor etentje <strong>${esc(urlCode.toUpperCase())}</strong>.</p>
      <button class="btn" id="join">Meedoen</button>
      <button class="btn secondary" id="new">Zelf een nieuw etentje starten</button>
      ${locError ? '<p class="muted">Je locatie is nodig om restaurants in de buurt te zoeken. Sta locatie toe in je browser en probeer het opnieuw.</p>' : ''}
    ` : `
      <button class="btn" id="new">Nieuw etentje starten</button>
      ${locError ? '<p class="muted">Je locatie is nodig om restaurants in de buurt te zoeken. Sta locatie toe in je browser en probeer het opnieuw.</p>' : ''}
      <p class="or">of doe mee met een code</p>
      <div class="row">
        <input id="code" class="code" type="text" maxlength="4" autocomplete="off" autocapitalize="characters" placeholder="ABCD" aria-label="Code van het etentje">
      </div>
      <button class="btn secondary" id="join">Meedoen</button>
    `}
  `;
  const nameEl = app.querySelector('#name');
  const name = () => { const n = nameEl.value.trim(); if (!n) { toast('Vul eerst je naam in.'); nameEl.focus(); } else saved.name = n; return n; };
  app.querySelector('#new').onclick = () => {
    if (!name() || busy) return;
    if (!navigator.geolocation) return toast('Deze browser kan je locatie niet bepalen.');
    busy = true;
    toast('Locatie bepalen…', true);
    navigator.geolocation.getCurrentPosition(
      (pos) => { locError = false; send({ type: 'create', name: saved.name, lat: pos.coords.latitude, lng: pos.coords.longitude }); },
      () => { busy = false; locError = true; toastEl.hidden = true; renderStart(); toast('Locatie niet beschikbaar. Sta locatie toe en probeer opnieuw.'); },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 },
    );
  };
  app.querySelector('#join').onclick = () => {
    if (!name()) return;
    const code = (urlCode || app.querySelector('#code').value).trim().toUpperCase();
    if (code.length !== 4) return toast('Een code heeft 4 letters.');
    // Same code as before: keep our participant id so we rejoin instead of taking a new seat.
    const pid = saved.code === code ? saved.pid : undefined;
    if (!pid) saved.clear();
    send({ type: 'join', code, name: saved.name, pid });
  };
}

/* ---------- lobby ---------- */
function renderLobby() {
  const s = state;
  const link = `${location.origin}/?code=${s.code}`;
  const others = s.participants.length;
  const f = s.filters;
  const seg = (attr, list, cur) => `<div class="seg">${list.map(([v, l]) => `<button data-${attr}="${v}" aria-pressed="${cur === v}">${l}</button>`).join('')}</div>`;
  app.innerHTML = `
    <header class="lobby-head">
      <div><p class="muted">Code van jullie etentje</p><div class="big">${s.code}</div></div>
      <button class="share" id="share">Uitnodigen</button>
    </header>
    <section class="who" aria-label="Wie doet er mee">
      ${s.participants.map((p, i) => `<span class="who-p"><span class="avatar" style="background:${AV[i % AV.length]}">${esc(p.name.trim()[0]?.toUpperCase() || '?')}</span>${esc(p.name)}${p.id === s.you ? ' <span class="muted">(jij)</span>' : ''}</span>`).join('')}
      ${others < 2 ? '<span class="who-p waiting"><span class="avatar">?</span>wacht op de ander…</span>' : ''}
    </section>
    ${s.isHost ? `
      <section class="panel">
        <p class="panel-title">Jouw voorkeur <span class="muted">· de ander ziet dit niet</span></p>
        <div class="setting"><span>Afstand</span>${seg('radius', RADII, f.radius)}</div>
        <div class="setting"><span>Budget</span>${seg('price', [1, 2, 3, 4].map((v) => [v, '€'.repeat(v)]), f.maxPrice)}</div>
        <div class="setting toggle"><span>Alleen nu open <small class="muted">(samen)</small></span><button id="open" aria-pressed="${f.openNow}" aria-label="Alleen nu open"></button></div>
      </section>
    ` : `
      <p class="panel readonly">Binnen ${RADII.find(([v]) => v === f.radius)?.[1]}, tot ${'€'.repeat(f.maxPrice)}${f.openNow ? ', alleen nu open' : ''}.<br><span class="muted">${esc(s.participants[0]?.name)} stelt dit in.</span></p>
    `}
    <fieldset><legend>Waar heb jij geen zin in?</legend>
      <div class="chips">${CUISINES.map(([k, l]) => { const a = artKey([k]); return `<button class="chip" data-cuisine="${k}" aria-pressed="${s.myExclude.includes(k)}"><span class="mini" style="background:${BG[a]}">${ART[a]}</span>${l}</button>`; }).join('')}</div>
    </fieldset>
    <div class="grow"></div>
    <div class="dock">
    ${(() => {
      const me = s.participants.find((p) => p.id === s.you);
      const other = s.participants.find((p) => p.id !== s.you);
      if (others < 2) return '<button class="btn" disabled>Wacht tot de ander meedoet</button>';
      if (me?.ready && other?.ready) return '<button class="btn" disabled>Restaurants zoeken…</button>';
      if (me?.ready) return `<p class="note">Jij bent klaar. Wachten op ${esc(other.name)}…</p><button class="btn secondary" id="unready">Toch nog iets aanpassen</button>`;
      return `${other?.ready ? `<p class="note">${esc(other.name)} is klaar en wacht op jou.</p>` : ''}<button class="btn" id="start" ${busy ? 'disabled' : ''}>Ik ben klaar</button>`;
    })()}
    </div>
  `;
  app.querySelector('#share').onclick = async () => {
    const text = `Doe mee met ons etentje in Restaurant-kiezer, code ${s.code}`;
    if (navigator.share) { try { await navigator.share({ title: 'Restaurant-kiezer', text, url: link }); } catch { /* cancelled */ } }
    else { await navigator.clipboard?.writeText(link); toast('Link gekopieerd.', true); }
  };
  app.querySelectorAll('[data-radius]').forEach((b) => { b.onclick = () => send({ type: 'filters', filters: { radius: +b.dataset.radius } }); });
  app.querySelectorAll('[data-price]').forEach((b) => { b.onclick = () => send({ type: 'filters', filters: { maxPrice: +b.dataset.price } }); });
  const open = app.querySelector('#open');
  if (open) open.onclick = () => send({ type: 'filters', filters: { openNow: !f.openNow } });
  app.querySelectorAll('[data-cuisine]').forEach((b) => {
    b.onclick = () => {
      const k = b.dataset.cuisine;
      const list = s.myExclude.includes(k) ? s.myExclude.filter((x) => x !== k) : [...s.myExclude, k];
      send({ type: 'exclude', list });
    };
  });
  const start = app.querySelector('#start');
  if (start) start.onclick = () => { busy = true; send({ type: 'start' }); renderLobby(); };
  const unready = app.querySelector('#unready');
  if (unready) unready.onclick = () => send({ type: 'unready' });
}

/* ---------- swipe ---------- */
function renderSwipe() {
  const s = state;
  const todo = s.restaurants.filter((r) => typeof s.myVotes[r.id] !== 'boolean');
  const done = s.restaurants.length - todo.length;
  if (!todo.length) return renderWaiting();
  const r = todo[0];
  app.innerHTML = `
    <div class="top">
      <h2>${s.roundType === 'retry' ? 'Tweede ronde' : 'Zin in?'}</h2>
      <span class="muted">${done + 1} van ${s.restaurants.length}</span>
    </div>
    <div class="progress"><i style="width:${(done / s.restaurants.length) * 100}%"></i></div>
    ${s.roundType === 'retry' ? '<p class="muted">Geen match. Dit zijn de restaurants waar één van jullie ja op zei.</p>' : ''}
    <div class="stack">
      ${todo[1] ? `<div class="card behind" aria-hidden="true">${media(todo[1])}<div class="body"><h2>${esc(todo[1].name)}</h2></div></div>` : ''}
      <article class="card" id="card" aria-label="${esc(r.name)}">
        ${media(r, '<span class="stamp yes">JA</span><span class="stamp no">NEE</span>')}
        <div class="body">
          <h2>${esc(r.name)}</h2>
          <p class="cuisine">${esc(r.cuisine)}${r.distanceM != null ? `, ${dist(r.distanceM)}` : ''}</p>
          ${r.summary ? `<p class="summary">${esc(r.summary)}</p>` : r.quote ? `<p class="summary quote">“${esc(r.quote)}”</p>` : ''}
          ${facts(r)}
          <button class="reviews-btn" id="rev">Menu, info${r.reviews?.length ? ' en reviews' : ''}</button>
        </div>
        ${showReviews ? `<div class="reviews">${infoPanel(r)}<button class="btn" id="revclose">Terug naar de kaart</button></div>` : ''}
      </article>
    </div>
    <div class="vote">
      <button class="no" id="no" aria-label="Nee, geen zin">✕</button>
      <button class="yes" id="yes" aria-label="Ja, lijkt me lekker">♥</button>
    </div>
  `;
  const vote = (yes) => {
    showReviews = false;
    state.myVotes = { ...state.myVotes, [r.id]: yes };
    send({ type: 'vote', rid: r.id, yes });
    render();
  };
  app.querySelector('#yes').onclick = () => vote(true);
  app.querySelector('#no').onclick = () => vote(false);
  const rev = app.querySelector('#rev');
  if (rev) rev.onclick = () => { showReviews = true; renderSwipe(); };
  const close = app.querySelector('#revclose');
  if (close) close.onclick = () => { showReviews = false; renderSwipe(); };
  if (!showReviews) enableDrag(app.querySelector('#card'), vote);
}

function links(r) {
  return `<div class="links">
    ${r.website ? `<a class="btn" href="${esc(r.website)}" target="_blank" rel="noopener">Menukaart en website</a>` : ''}
    ${r.mapsUrl ? `<a class="btn secondary" href="${esc(r.mapsUrl)}" target="_blank" rel="noopener">Foto's en menu op Google Maps</a>` : ''}
  </div>`;
}

function infoPanel(r) {
  return `
    <h2>${esc(r.name)}</h2>
    ${r.summary ? `<p>${esc(r.summary)}</p>` : ''}
    ${facts(r)}
    ${r.features?.length ? `<p class="features">${r.features.map((f) => `<span>${esc(f)}</span>`).join('')}</p>` : ''}
    ${links(r)}
    ${r.reviews?.length ? `<h3>Reviews</h3>${r.reviews.map((v) => `<blockquote>${esc(v.text)}<cite>${esc(v.author)}${v.rating ? `, ${v.rating}★` : ''}</cite></blockquote>`).join('')}` : ''}`;
}

function enableDrag(card, vote) {
  const yes = card.querySelector('.stamp.yes');
  const no = card.querySelector('.stamp.no');
  let x0 = null, dx = 0;
  card.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button')) return;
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

function renderWaiting() {
  const s = state;
  const others = s.participants.filter((p) => p.id !== s.you);
  const total = s.restaurants.length;
  app.innerHTML = `
    <div class="center">
      <div class="pulse" aria-hidden="true"></div>
      <h2>Klaar met swipen</h2>
      ${others.map((p) => `<p class="muted">${esc(p.name)}: ${Math.min(p.votedCount, total)} van ${total}</p>`).join('')}
      <p>Zodra iedereen klaar is, kiest de app.</p>
    </div>
  `;
}

/* ---------- result ---------- */
function renderResult() {
  const s = state;
  const w = s.winner;
  if (!w) return renderEmpty();
  if (s.chosenBy) revealed = w.id; // zelf gekozen: geen trommelroffel
  if (revealed !== w.id && !calm) return shuffleTo(w);
  const fresh = app.dataset.shown !== w.id;
  app.dataset.shown = w.id;
  app.innerHTML = `
    <p class="reveal-label">${s.chosenBy ? `${esc(s.chosenBy)} koos:` : s.matchCount > 1 ? `${s.matchCount} matches. De app koos:` : 'Jullie match:'}</p>
    <article class="winner ${fresh ? 'flip' : ''}">
      ${media(w)}
      <div class="body">
        <h1>${esc(w.name)}</h1>
        <p class="cuisine">${esc(w.cuisine)}</p>
        ${w.summary ? `<p class="summary">${esc(w.summary)}</p>` : w.quote ? `<p class="summary quote">“${esc(w.quote)}”</p>` : ''}
        ${facts(w, false)}
        <p class="address">${esc(w.address)}</p>
      </div>
    </article>
    <a class="btn" id="route" href="${esc(w.mapsUrl || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(w.name + ' ' + w.address)}`)}" target="_blank" rel="noopener">Route openen</a>
    <button class="btn secondary" id="info">Menu, info${w.reviews?.length ? ' en reviews' : ''}</button>
    <div class="row">
      ${s.vetoUsed
        ? '<p class="note">Je hebt je veto gebruikt.</p>'
        : `<button class="btn secondary" id="veto">${s.matchCount > 1 ? 'Veto: andere match' : 'Veto: andere restaurants'}</button>`}
      <button class="btn secondary" id="again">Nieuwe ronde</button>
    </div>
    ${s.matches.length > 1 ? `
      <section class="matches" aria-label="Al jullie matches">
        <h2>Al jullie matches (${s.matches.length})</h2>
        <p class="muted">Overleg en tik er een aan om die te kiezen.</p>
        ${s.matches.map((r) => `
          <button class="match ${r.id === w.id ? 'on' : ''}" data-choose="${esc(r.id)}" aria-pressed="${r.id === w.id}">
            ${media(r)}
            <span class="m-text"><strong>${esc(r.name)}</strong><small>${esc(r.cuisine)}${priceText(r) ? ` · ${esc(priceText(r))}` : ''}${r.distanceM != null ? ` · ${walk(r.distanceM)}` : ''}${r.rating != null ? ` · ★ ${String(r.rating).replace('.', ',')}` : ''}</small></span>
            ${r.id === w.id ? '<span class="m-tag">gekozen</span>' : ''}
          </button>`).join('')}
      </section>` : ''}
  `;
  app.querySelectorAll('[data-choose]').forEach((b) => {
    b.onclick = () => { if (b.dataset.choose !== w.id) { send({ type: 'choose', rid: b.dataset.choose }); window.scrollTo({ top: 0, behavior: 'smooth' }); } };
  });
  if (fresh) showWinnerInfo = false;
  if (showWinnerInfo) {
    app.insertAdjacentHTML('beforeend', `<div class="sheet" role="dialog" aria-label="${esc(w.name)}"><div class="reviews">${infoPanel(w)}<button class="btn" id="infoclose">Terug naar de uitslag</button></div></div>`);
    app.querySelector('#infoclose').onclick = () => { showWinnerInfo = false; renderResult(); };
    app.querySelector('#infoclose').focus();
  }
  app.querySelector('#info').onclick = () => { showWinnerInfo = true; renderResult(); };
  if (fresh && !calm && !s.chosenBy) confetti();
  const veto = app.querySelector('#veto');
  if (veto) veto.onclick = () => {
    if (s.matchCount > 1) send({ type: 'veto' });
    else send({ type: 'again' });
  };
  app.querySelector('#again').onclick = () => send({ type: 'again' });
}

// Drum roll: flick through the restaurants you liked, slowing down, then land on the winner.
function shuffleTo(w) {
  shuffling = true;
  const liked = state.restaurants.filter((r) => state.myVotes[r.id] === true && r.id !== w.id);
  const names = (liked.length ? liked : state.restaurants.filter((r) => r.id !== w.id)).map((r) => r.name);
  app.innerHTML = `
    <div class="center shuffle">
      <p class="reveal-label">De app kiest…</p>
      <div class="slot" id="slot"></div>
      <div class="dots" aria-hidden="true"><i></i><i></i><i></i></div>
    </div>`;
  const slot = app.querySelector('#slot');
  const steps = 14;
  let n = 0;
  const tick = () => {
    if (n < steps && names.length) {
      slot.textContent = names[n % names.length];
      slot.classList.remove('pop'); void slot.offsetWidth; slot.classList.add('pop');
      n++;
      setTimeout(tick, 60 + n * n * 1.6);
    } else {
      shuffling = false;
      revealed = state.winner?.id ?? w.id;
      render();
    }
  };
  tick();
}

function confetti() {
  const box = document.createElement('div');
  box.className = 'confetti';
  box.setAttribute('aria-hidden', 'true');
  const colors = ['#F6C453', '#E8553D', '#6E9A5B', '#FBF5EC', '#D98A94', '#3E7C8C'];
  box.innerHTML = Array.from({ length: 70 }, (_, i) => {
    const x = Math.random() * 100;
    const d = (Math.random() * 0.6).toFixed(2);
    const t = (1.8 + Math.random() * 1.4).toFixed(2);
    const drift = Math.round((Math.random() - 0.5) * 160);
    return `<i style="left:${x}%;background:${colors[i % colors.length]};animation-delay:${d}s;animation-duration:${t}s;--drift:${drift}px;${i % 3 ? '' : 'border-radius:50%;'}"></i>`;
  }).join('');
  document.body.appendChild(box);
  setTimeout(() => box.remove(), 3800);
}

function renderEmpty() {
  const s = state;
  app.innerHTML = `
    <div class="center">
      ${s.failReason === 'limit' ? `
        <h2>Even pauze</h2>
        <p class="muted">Het maximum aantal zoekopdrachten is bereikt (vangnet tegen kosten). Probeer het morgen opnieuw of start een nieuw etentje.</p>
      ` : s.failed ? `
        <h2>Restaurants ophalen lukte niet</h2>
        <p class="muted">Controleer je internetverbinding en probeer het opnieuw.</p>
        <button class="btn" id="retry">Opnieuw proberen</button>
      ` : `
        <h2>Geen restaurants gevonden</h2>
        <p class="muted">Niets in de buurt dat bij jullie filters past, of jullie hebben alles al gezien.</p>
      `}
      ${s.isHost
        ? `<button class="btn ${s.failed ? 'secondary' : ''}" id="lobby">Filters aanpassen</button>`
        : `<p>${esc(s.participants[0]?.name)} kan de filters ruimer zetten.</p>`}
    </div>
  `;
  const b = app.querySelector('#lobby');
  if (b) b.onclick = () => send({ type: 'lobby' });
  const r = app.querySelector('#retry');
  if (r) r.onclick = () => send({ type: 'again' });
}

render();
connect();
