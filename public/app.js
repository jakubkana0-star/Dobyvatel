// ===== Dobyvatel – klient =====
const LS = { get: (k, d) => { try { const v = localStorage.getItem('dob_' + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
             set: (k, v) => { try { v === null ? localStorage.removeItem('dob_' + k) : localStorage.setItem('dob_' + k, JSON.stringify(v)); } catch {} } };
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => { if (n === null || n === undefined) return '—'; const r = Math.round(n * 100) / 100; return r.toLocaleString('cs-CZ'); };
const cssColor = (c) => (/^#[0-9a-f]{6}$/i.test(c || '') ? c : '#888');
const FRAMES = ['none', 'silver', 'gold', 'fire', 'ice', 'neon', 'rainbow', 'bronze', 'pink', 'purple', 'toxic', 'ocean', 'pulse', 'galaxy', 'diamond', 'legend'];
// profilovka s rámečkem
const avHtml = (avatar, frame) => `<span class="av fr-${FRAMES.includes(frame) ? frame : 'none'}">${esc(avatar)}</span>`;
const titleHtml = (t) => (t ? `<span class="ptitle">${esc(t)}</span>` : '');
const NAMECOLORS = ['none', 'gold', 'red', 'blue', 'green', 'sunset', 'rainbow'];
const ncClass = (nc) => 'nc-' + (NAMECOLORS.includes(nc) ? nc : 'none');

const socket = io();
let MAP = null, CATALOG = null;
let S = null;              // poslední stav hry ze serveru
let myId = null;
let account = null;        // přihlášený účet
let guest = LS.get('guest', null);
let view = 'loading';
let endAt = 0, totalMs = 1;
let estInput = '';
let lastQid = null, myChoice = null;
let endDismissed = false;
let authMode = 'login';
let shopMode = 'shop', shopSlot = 'avatar';
let pendingRoom = new URLSearchParams(location.search).get('room');

function show(id) {
  view = id;
  ['loading', 'auth', 'menu', 'shop', 'rules', 'lobby', 'game', 'rgame'].forEach((s) => $('#' + s).classList.toggle('hidden', s !== id));
  if (id !== 'game' && id !== 'rgame') $('#endOverlay').classList.add('hidden');
  $('#emoteBtn').classList.toggle('hidden', !['lobby', 'game', 'rgame'].includes(id));
  $('#emotePicker').classList.add('hidden');
  window.scrollTo(0, 0);
}
function toast(m, info) { const t = $('#toast'); t.textContent = m; t.className = 'toast' + (info ? ' info' : ''); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.add('hidden'), 3000); }
const P = (id) => S.players.find((p) => p.id === id) || { name: '?', avatar: '❔', color: '#888' };
const isHost = () => S && S.hostId === myId;
const item = (id) => CATALOG && CATALOG.items.find((i) => i.id === id);
function myLook() {
  if (account) { const e = account.equipped; const v = (s) => (item(e[s]) || {}).value; return { name: account.name, avatar: v('avatar'), frame: v('frame') || 'none', castle: v('castle') || '🏰', color: v('color'), title: v('title') || '', nameColor: v('namecolor') || 'none' }; }
  if (guest) return { name: guest.name, avatar: guest.avatar, frame: 'none', castle: '🏰', color: null, title: 'host' };
  return null;
}
function inGame() { return S && (view === 'lobby' || view === 'game' || view === 'rgame'); }

// ---------- start ----------
fetch('/catalog.json').then((r) => r.json()).then((c) => { CATALOG = c; renderGuestAvatars(); if (view === 'menu') renderMenu(); if (view === 'shop') renderShop(); });

socket.on('connect', () => {
  const token = LS.get('token', null);
  if (token) socket.emit('auth', token);
  else afterIdentity();
  const sess = LS.get('session', null);
  if (sess) socket.emit('rejoin', sess);
});
socket.on('authOk', ({ token, account: acc }) => {
  LS.set('token', token); account = acc; guest = null; LS.set('guest', null);
  afterIdentity();
});
socket.on('authFailed', () => { LS.set('token', null); account = null; afterIdentity(); });
socket.on('loggedOut', () => { account = null; LS.set('token', null); show('auth'); });
socket.on('account', (acc) => {
  const before = account && account.coins; account = acc;
  if (view === 'menu') renderMenu();
  if (view === 'shop') renderShop();
  if (view === 'game' && S && S.phase === 'end') renderEnd();
  if (before !== undefined && acc.coins > before && S && S.phase === 'end') toast(`+${acc.coins - before} 🪙 připsáno na účet`, true);
});

// po přihlášení (nebo zjištění, že nejsme přihlášení) – kam dál
function afterIdentity() {
  if (inGame()) return;
  if (!account && !guest) {
    show('auth');
    if (pendingRoom && !$('#inviteNote')) $('#authTabs').insertAdjacentHTML('beforebegin', `<div class="invite" id="inviteNote">Kamarád tě zve do hry <b>${esc(pendingRoom.toUpperCase())}</b>. Přihlas se nebo hraj jako host a hned se připojíš.</div>`);
    return;
  }
  if (pendingRoom) { const code = pendingRoom; pendingRoom = null; socket.emit('join', { code, guest }); }
  show('menu'); renderMenu();
}

// ---------- přihlášení ----------
$('#authTabs').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  authMode = b.dataset.mode;
  $('#authTabs').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
  $('#authBtn').textContent = authMode === 'login' ? 'Přihlásit se' : 'Vytvořit účet';
  $('#authHint').textContent = authMode === 'login' ? 'Účet si pamatuje tvoje mince a koupené věci na všech zařízeních.' : 'Vymysli si jméno a PIN. PIN si dobře zapamatuj – bez něj se k účtu nedostaneš. Na začátek dostaneš 100 🪙.';
  $('#authPin').setAttribute('autocomplete', authMode === 'login' ? 'current-password' : 'new-password');
});
$('#authBtn').onclick = () => {
  const name = $('#authName').value.trim(), pin = $('#authPin').value.trim();
  if (name.length < 2) return toast('Napiš jméno (aspoň 2 znaky)');
  if (!/^\d{4,6}$/.test(pin)) return toast('PIN musí mít 4 až 6 číslic');
  socket.emit(authMode === 'login' ? 'login' : 'register', { name, pin });
};
$('#authPin').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#authBtn').click(); });
$('#guestOpen').onclick = () => { $('#guestBox').classList.toggle('hidden'); renderGuestAvatars(); };
let guestAvatar = null;
function renderGuestAvatars() {
  if (!CATALOG) return;
  const free = CATALOG.items.filter((i) => i.slot === 'avatar' && i.price === 0).map((i) => i.value);
  if (!guestAvatar) guestAvatar = free[Math.floor(Math.random() * free.length)];
  const g = $('#guestAvatars'); g.innerHTML = '';
  free.forEach((a) => { const b = document.createElement('button'); b.textContent = a; if (a === guestAvatar) b.className = 'sel'; b.onclick = () => { guestAvatar = a; renderGuestAvatars(); }; g.appendChild(b); });
}
$('#guestBtn').onclick = () => {
  const name = $('#guestName').value.trim(); if (!name) return toast('Napiš jméno');
  guest = { name, avatar: guestAvatar }; LS.set('guest', guest); afterIdentity();
};

// ---------- menu ----------
function renderMenu() {
  const l = myLook(); if (!l) return;
  const st = account ? account.stats : null;
  $('#profileCard').innerHTML = `${avHtml(l.avatar, l.frame)}<div class="pinfo"><div class="pname ${ncClass(l.nameColor)}">${esc(l.name)}</div>${titleHtml(account ? l.title : 'Host – mince se nesbírají')}` +
    (st ? `<div class="pstats">Odehráno ${st.games} · Výhry ${st.wins}</div>` : '') + '</div>' +
    (account ? `<div class="coins-pill big">🪙 ${account.coins}</div>` : `<button class="btn small" id="toRegister">Vytvořit účet</button>`);
  const tr = $('#toRegister'); if (tr) tr.onclick = () => { guest = null; LS.set('guest', null); show('auth'); $('#authTabs [data-mode="register"]').click(); };
  $('#logoutBtn').textContent = account ? 'Odhlásit se' : 'Změnit jméno / přihlásit se';
}
document.querySelectorAll('.gamebtn').forEach((b) => b.onclick = () => socket.emit('create', { guest, type: b.dataset.type }));
$('#joinBtn').onclick = () => {
  const code = $('#codeInput').value.trim().toUpperCase();
  if (code.length !== 4) return toast('Kód má 4 písmena');
  socket.emit('join', { code, guest });
};
$('#codeInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#joinBtn').click(); });
document.querySelectorAll('.tile').forEach((t) => t.onclick = () => {
  const go = t.dataset.go;
  if (go === 'rules') return show('rules');
  if (!account) return toast('Obchod a šatna jsou jen pro hráče s účtem');
  shopMode = go === 'wardrobe' ? 'wardrobe' : 'shop'; show('shop'); renderShop();
});
document.querySelectorAll('.back').forEach((b) => b.onclick = () => { show('menu'); renderMenu(); });
$('#logoutBtn').onclick = () => { if (account) socket.emit('logout'); else { guest = null; LS.set('guest', null); show('auth'); } };

// ---------- obchod a šatna ----------
$('#shopTabs').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { shopMode = b.dataset.mode; renderShop(); } });
function itemPreview(it, look) {
  switch (it.slot) {
    case 'avatar': return `<div class="prev">${avHtml(it.value, look.frame)}</div>`;
    case 'frame':  return `<div class="prev">${avHtml(look.avatar, it.value)}</div>`;
    case 'castle': return `<div class="prev castle-prev" style="background:${cssColor(look.color || '#e63946')}">${esc(it.value)}</div>`;
    case 'color':  return `<div class="prev swatch" style="background:${it.value ? cssColor(it.value) : 'conic-gradient(#e63946 0 25%,#1d7fd6 0 50%,#2a9d4b 0 75%,#f4a41c 0)'}"></div>`;
    case 'title':  return `<div class="prev">${it.value ? `<span class="ptitle">${esc(it.value)}</span>` : '<span class="muted">—</span>'}</div>`;
    case 'namecolor': return `<div class="prev"><span class="pname ${ncClass(it.value)}">${esc(look.name)}</span></div>`;
    case 'emote': return `<div class="prev">${it.id.startsWith('tx_') ? `<span class="emote-txt">${esc(it.value)}</span>` : `<span class="emote-big">${esc(it.value)}</span>`}</div>`;
  }
}
function renderShop() {
  if (!account || !CATALOG) return;
  $('#shopTabs').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x.dataset.mode === shopMode));
  $('#shopCoins').textContent = account.coins;
  const look = myLook();
  $('#shopPreview').innerHTML = `${avHtml(look.avatar, look.frame)}<div><div class="pname ${ncClass(look.nameColor)}">${esc(look.name)}</div>${titleHtml(look.title)}</div>` +
    `<div class="castle-prev" style="background:${cssColor(look.color || '#e63946')}">${esc(look.castle)}</div>`;
  const sc = $('#slotChips'); sc.innerHTML = '';
  CATALOG.slots.forEach((s) => { const b = document.createElement('button'); b.className = 'chip' + (s.id === shopSlot ? ' on' : ''); b.textContent = s.name; b.onclick = () => { shopSlot = s.id; renderShop(); }; sc.appendChild(b); });
  const owned = new Set(account.owned);
  let list = CATALOG.items.filter((i) => i.slot === shopSlot);
  list = shopMode === 'shop' ? list.filter((i) => i.price > 0) : list.filter((i) => i.price === 0 || owned.has(i.id));
  const grid = $('#itemsGrid'); grid.innerHTML = '';
  if (!list.length) grid.innerHTML = '<div class="muted empty">Tady zatím nic není.</div>';
  if (shopSlot === 'emote') grid.insertAdjacentHTML('afterbegin', '<div class="muted empty">Emoty posíláš ostatním během hry tlačítkem 😊 vpravo dole. Koupené emoty máš všechny najednou.</div>');
  list.forEach((it) => {
    const isEmote = it.slot === 'emote';
    const has = it.price === 0 || owned.has(it.id), on = !isEmote && account.equipped[it.slot] === it.id;
    const d = document.createElement('button');
    d.className = 'item' + (on ? ' on' : '') + (!has && account.coins < it.price ? ' poor' : '');
    d.innerHTML = itemPreview(it, look) + `<div class="iname">${esc(it.name)}</div>` +
      `<div class="iprice">${on ? '✓ Nasazeno' : has ? (shopMode === 'shop' || isEmote ? 'Vlastníš' : 'Nasadit') : '🪙 ' + it.price}</div>`;
    d.onclick = () => {
      if (on) return;
      if (has && isEmote) return toast('Emoty posíláš během hry tlačítkem 😊 vpravo dole', true);
      if (has) return socket.emit('equip', it.id);
      if (account.coins < it.price) return toast(`Chybí ti ${it.price - account.coins} 🪙. Zahraj si a vydělej je!`);
      confirmBuy(it, look);
    };
    grid.appendChild(d);
  });
}
function confirmModal(html, okText, onOk) {
  $('#modalBody').innerHTML = html; $('#modalOk').textContent = okText;
  $('#modal').classList.remove('hidden');
  $('#modalOk').onclick = () => { $('#modal').classList.add('hidden'); onOk(); };
}
function confirmBuy(it, look) {
  confirmModal(`<h2>Koupit?</h2>${itemPreview(it, look)}<p><b>${esc(it.name)}</b> za <b>🪙 ${it.price}</b></p><p class="muted">Po koupi zbude ${account.coins - it.price} 🪙 a věc se hned nasadí.</p>`,
    'Koupit', () => { socket.emit('buy', it.id); toast('Koupeno! 🎉', true); });
}
document.querySelectorAll('.quit').forEach((b) => b.onclick = () => {
  const running = S && S.phase !== 'end';
  confirmModal(`<h2>Opustit hru?</h2><p>${running ? 'Za tebe dohraje bot a mince za tuhle hru nedostaneš.' : 'Vrátíš se do hlavního menu.'}</p>`, 'Odejít', leaveRoom);
});
$('#modalCancel').onclick = () => $('#modal').classList.add('hidden');

// ---------- spojení se hrou ----------
socket.on('rejoinFailed', () => { LS.set('session', null); });
socket.on('joined', ({ code, playerId }) => {
  myId = playerId; LS.set('session', { code, playerId });
  history.replaceState(null, '', '?room=' + code);
});
socket.on('errorMsg', (m) => toast(m));
socket.on('state', (st) => {
  const prevPhase = S && S.phase;
  S = st;
  if (st.action && st.action.remaining !== undefined) { endAt = performance.now() + st.action.remaining; totalMs = st.action.total || st.action.remaining || 1; }
  else endAt = 0;
  if (st.phase === 'lobby') { endDismissed = false; show('lobby'); renderLobby(); return; }
  if (prevPhase !== 'end' && st.phase === 'end') endDismissed = false;
  if (st.game === 'riskuj') { if (view !== 'rgame') show('rgame'); renderRiskuj(); renderEnd(); return; }
  if (view !== 'game') show('game');
  renderGame();
});
function leaveRoom() {
  socket.emit('leave'); LS.set('session', null); S = null; myId = null;
  history.replaceState(null, '', location.pathname); show('menu'); renderMenu();
}

// ---------- lobby ----------
function renderLobby() {
  $('#roomCode').textContent = S.code;
  const rk = S.game === 'riskuj';
  $('#lobbyTitle').textContent = rk ? '💰 Riskuj!' : '🏰 Dobyvatel';
  document.querySelectorAll('.dob-only').forEach((e) => e.classList.toggle('hidden', rk));
  $('#playerCount').textContent = `(${S.players.length}/4)`;
  const ul = $('#lobbyPlayers'); ul.innerHTML = '';
  S.players.forEach((p) => {
    const li = document.createElement('li'); li.style.borderColor = cssColor(p.color); li.dataset.pid = p.id;
    li.innerHTML = avHtml(p.avatar, p.frame) + `<span class="nm"><span class="${ncClass(p.nameColor)}">${esc(p.name)}</span>${titleHtml(p.title)}</span>` +
      (p.id === S.hostId ? '<span class="tag">👑</span>' : '') + (p.isBot ? '<span class="tag">bot</span>' : '') +
      (p.id === myId ? '<span class="tag">ty</span>' : '') + (!p.connected && !p.isBot ? '<span class="tag">odpojen</span>' : '');
    if (isHost() && p.id !== myId) { const k = document.createElement('button'); k.className = 'kick'; k.textContent = '✕'; k.title = 'Odebrat'; k.onclick = () => socket.emit('kick', p.id); li.appendChild(k); }
    ul.appendChild(li);
  });
  $('#hostControls').classList.toggle('hidden', !isHost());
  $('#guestWait').classList.toggle('hidden', isHost());
  $('#addBotBtn').disabled = S.players.length >= 4;
  if (rk) { $('#startBtn').disabled = S.players.length < 2; $('#startBtn').textContent = S.players.length < 2 ? 'Čekám na další hráče… (nebo přidej bota)' : '💰 Spustit Riskuj!'; return; }
  const cc = $('#catChips'); cc.innerHTML = '';
  S.categories.forEach((c) => {
    const on = S.settings.categories.includes(c.id);
    const b = document.createElement('button'); b.className = 'chip' + (on ? ' on' : ''); b.textContent = `${c.icon} ${c.name}`;
    b.onclick = () => { const set = new Set(S.settings.categories); on ? set.delete(c.id) : set.add(c.id); if (!set.size) return toast('Nech aspoň jeden okruh'); socket.emit('settings', { categories: [...set] }); };
    cc.appendChild(b);
  });
  const rc = $('#roundChips'); rc.innerHTML = '';
  [[0, '🏰 Do posledního hradu (max 10 kol)'], [3, '3 kola boje'], [5, '5 kol boje']].forEach(([n, label]) => { const b = document.createElement('button'); b.className = 'chip' + (S.settings.battleRounds === n ? ' on' : ''); b.textContent = label; b.onclick = () => socket.emit('settings', { battleRounds: n }); rc.appendChild(b); });
  $('#startBtn').disabled = S.players.length < 2;
  $('#startBtn').textContent = S.players.length < 2 ? 'Čekám na další hráče… (nebo přidej bota)' : '⚔️ Spustit hru';
}
$('#addBotBtn').onclick = () => socket.emit('addBot');
$('#startBtn').onclick = () => socket.emit('start');
$('#leaveBtn').onclick = leaveRoom;
$('#shareBtn').onclick = async () => {
  const url = location.origin + location.pathname + '?room=' + S.code;
  if (navigator.share) { try { await navigator.share({ title: 'Dobyvatel', text: 'Pojď si zahrát Dobyvatele! Kód: ' + S.code, url }); return; } catch {} }
  try { await navigator.clipboard.writeText(url); toast('Odkaz zkopírován', true); } catch { toast(url, true); }
};

// ---------- mapa ----------
async function loadMap() {
  MAP = await (await fetch('/map.json')).json();
  const svg = $('#map'); svg.setAttribute('viewBox', `0 0 ${MAP.width} ${MAP.height}`);
  const ids = Object.keys(MAP.regions).filter((i) => i !== 'PHA').concat('PHA'); // Praha navrch
  svg.innerHTML = ids.map((id) => `<g class="reg free" data-id="${id}"><path d="${MAP.regions[id].d}"/></g>`).join('') + '<g id="labels"></g>';
  // klepnutí kraj jen označí, potvrzuje se tlačítkem (spolehlivé i na mobilu)
  svg.addEventListener('click', (e) => {
    const g = e.target.closest && e.target.closest('.reg'); if (!g) return;
    const a = S && S.action;
    if (a && a.type === 'pick' && a.playerId === myId && a.allowed.includes(g.dataset.id)) selectRegion(g.dataset.id);
  });
}
let selectedRegion = null, pickKey = null;
function selectRegion(id) { selectedRegion = id; renderMap(); renderPanel(true); }
const LABEL_FIX = { OLK: [-8, 30], PHA: [0, 4], STC: [0, 30] };
function shade(hex, f) { const n = parseInt(cssColor(hex).slice(1), 16); let r = n >> 16, g = (n >> 8) & 255, b = n & 255; r = Math.round(r + (f > 0 ? (255 - r) * f : r * f)); g = Math.round(g + (f > 0 ? (255 - g) * f : g * f)); b = Math.round(b + (f > 0 ? (255 - b) * f : b * f)); return `rgb(${r},${g},${b})`; }
function renderMap() {
  if (!MAP) return;
  const a = S.action || {};
  const myPick = a.type === 'pick' && a.playerId === myId;
  const target = a.attack && a.attack.target;
  let labels = '';
  for (const id of Object.keys(MAP.regions)) {
    const t = S.territories[id], r = MAP.regions[id];
    const g = $(`#map .reg[data-id="${id}"]`), path = g.firstChild;
    const owner = t.owner && P(t.owner);
    g.classList.toggle('free', !owner);
    path.style.fill = owner ? (t.base ? shade(owner.color, -0.15) : shade(owner.color, 0.12)) : '';
    g.classList.toggle('allowed', myPick && a.allowed.includes(id));
    g.classList.toggle('dim', myPick && !a.allowed.includes(id));
    g.classList.toggle('target', id === target);
    g.classList.toggle('selected', myPick && id === selectedRegion);
    g.classList.toggle('flash', id === a.conquered);
    const [dx, dy] = LABEL_FIX[id] || [0, 0];
    const x = r.cx + dx, y = r.cy + dy, small = id === 'PHA';
    if (t.base) {
      labels += `<text class="castle" x="${x}" y="${y + 4}">${esc(owner.castle || '🏰')}</text><text class="lives" x="${x}" y="${y + 22}">${'♜'.repeat(t.lives)}</text>`;
      if (!small) labels += `<text class="val" x="${x}" y="${y - 26}">${t.value}</text>`;
    } else {
      if (!small) labels += `<text class="nm" x="${x}" y="${y - 8}">${esc(r.label)}</text>`;
      if (owner) labels += `<text class="val" x="${x}" y="${y + (small ? 5 : 12)}">${t.value}</text>`;
    }
  }
  $('#labels').innerHTML = labels;
}

// ---------- hra ----------
function phaseName() {
  if (S.phase === 'base') return '🏰 Stavba hradů';
  if (S.phase === 'expand') return `🗺️ Rozšiřování – kolo ${S.round}`;
  if (S.phase === 'battle') { const max = S.settings.battleRounds || 10; return S.round >= max ? '🔥 Boj – poslední kolo' : `⚔️ Boj – kolo ${S.round}/${max}`; }
  if (S.phase === 'end') return '🏆 Konec hry';
  return '';
}
function renderGame() {
  $('#phaseLabel').textContent = phaseName();
  const bar = $('#playersBar'); bar.innerHTML = '';
  S.players.forEach((p) => {
    const d = document.createElement('div');
    d.className = 'pchip' + (p.alive ? '' : ' dead') + (p.connected || p.isBot ? '' : ' off') + (p.id === myId ? ' me' : '');
    d.style.borderColor = cssColor(p.color); d.title = p.name; d.dataset.pid = p.id;
    d.innerHTML = `${avHtml(p.avatar, p.frame)}<span class="pn ${ncClass(p.nameColor)}">${esc(p.name)}</span><span class="sc">${p.score}</span>`;
    bar.appendChild(d);
  });
  const at = S.action && S.action.type;
  $('#game').classList.toggle('focus', at === 'question' || at === 'reveal'); // na mobilu při otázce schovat mapu
  const pk = at === 'pick' ? S.action.playerId + ':' + S.action.deadline : null;
  if (pk !== pickKey) { pickKey = pk; selectedRegion = null; }
  renderMap();
  renderPanel();
  renderTurns();
  $('#log').innerHTML = S.log.slice().reverse().map((l) => `<li>${esc(l)}</li>`).join('');
  renderEnd();
}

// dolní lišta: kdo je na tahu a kdo přijde po něm
function renderTurns() {
  const bar = $('#turnsBar');
  if (!S.turnNow || S.phase === 'end') { bar.classList.add('hidden'); return; }
  bar.classList.remove('hidden');
  const dot = (id, now) => { const p = P(id); return `<span class="tdot${now ? ' now' : ''}${id === myId ? ' mine' : ''}" style="background:${cssColor(p.color)}" title="${esc(p.name)}">${esc(p.avatar)}</span>`; };
  bar.innerHTML = `<span class="tlabel">Na tahu</span>${dot(S.turnNow, true)}<span class="tname">${esc(P(S.turnNow).name)}${S.turnNow === myId ? ' (ty)' : ''}</span>` +
    (S.queue.length ? `<span class="tlabel next">Pak</span><span class="tqueue">${S.queue.map((id) => dot(id)).join('<span class="tarrow">›</span>')}</span>` : '');
}

function catHtml(a) { return a.category ? `<div class="cat">${esc(a.category.icon)} ${esc(a.category.name)}</div>` : ''; }
let panelKey = null;
function renderPanel(force) {
  const a = S.action, body = $('#panelBody');
  // stejnou akci nepřekreslovat – jinak by se restartovaly animace
  const key = a ? JSON.stringify({ ...a, remaining: 0 }) : 'none:' + S.phase;
  if (!force && key === panelKey) return; panelKey = key;
  if (!a) { body.innerHTML = S.phase === 'end' ? '<div class="big-msg"><div class="t">Hra skončila</div></div>' : ''; return; }

  if (a.type === 'pick') {
    const p = P(a.playerId), me = a.playerId === myId;
    const verb = { base: 'kde postavit hrad', expand: 'který kraj obsadit', attack: 'na který kraj zaútočit' }[a.reason];
    const btn = { base: '🏰 Postavit hrad:', expand: '🚩 Obsadit:', attack: '⚔️ Zaútočit na:' }[a.reason];
    if (!me) { body.innerHTML = `<div class="pick-box">${avHtml(p.avatar, p.frame)}<div class="t">${esc(p.name)} vybírá…</div><div class="s">${esc(verb)}</div></div>`; return; }
    const list = a.allowed.map((id) => ({ id, label: MAP ? MAP.regions[id].label : id })).sort((x, y) => x.label.localeCompare(y.label, 'cs'));
    const sel = selectedRegion && a.allowed.includes(selectedRegion) ? selectedRegion : null;
    body.innerHTML = `<div class="pick-box mine"><div class="t">Vyber, ${verb}</div><div class="s">${a.anywhere ? '🔥 Poslední kolo – můžeš útočit kamkoli!' : a.picksLeft > 1 ? `Bereš ${a.picksLeft} kraje – teď vybíráš první.` : 'Klepni na svítící kraj na mapě nebo ho vyber ze seznamu.'}</div></div>` +
      `<div class="region-list">${list.map((r) => `<button class="rchip${r.id === sel ? ' on' : ''}" data-id="${r.id}">${esc(r.label)}${S.territories[r.id].base ? ' 🏰' : ''}</button>`).join('')}</div>` +
      `<button id="pickOk" class="btn primary big" ${sel ? '' : 'disabled'}>${sel ? `${btn} ${esc(MAP.regions[sel].label)}` : 'Nejdřív vyber kraj'}</button>`;
    body.querySelectorAll('.rchip').forEach((b) => b.onclick = () => selectRegion(b.dataset.id));
    const ok = $('#pickOk'); if (ok) ok.onclick = () => { if (sel) { socket.emit('pick', sel); ok.disabled = true; ok.textContent = 'Odesláno…'; } };
    return;
  }

  if (a.type === 'message') {
    body.innerHTML = `<div class="big-msg${a.intro ? ' intro' : ''}${a.big ? ' boom' : ''}"><div class="t">${esc(a.text)}</div>${a.sub ? `<div class="s">${esc(a.sub)}</div>` : ''}</div>`;
    return;
  }

  if (a.type === 'question') {
    if (a.qid !== lastQid) { lastQid = a.qid; myChoice = null; estInput = ''; }
    const playing = a.participants.includes(myId);
    const answered = a.answered.includes(myId);
    const who = `<div class="answered-row">${a.participants.map((id) => `<span class="${a.answered.includes(id) ? 'done' : ''}" title="${esc(P(id).name)}">${esc(P(id).avatar)}</span>`).join('')}</div>`;
    const head = `<div class="sublabel">${esc(a.label || '')}</div>${catHtml(a)}<div class="qtext">${esc(a.text)}</div>`;
    if (a.kind === 'choice') {
      body.innerHTML = head + `<div class="opts">${a.options.map((o, i) =>
        `<button class="opt${myChoice === i ? ' chosen' : ''}" data-i="${i}" ${!playing || answered ? 'disabled' : ''}><span class="k">${'ABCD'[i]}</span>${esc(o)}</button>`).join('')}</div>` +
        (playing ? (answered ? '<div class="waiting">Odpověď odeslána, čekáme na soupeře…</div>' : '') : `<div class="waiting">Sleduješ souboj ${esc(P(a.participants[0]).name)} vs. ${esc(P(a.participants[1]).name)}</div>`) + who;
      body.querySelectorAll('.opt').forEach((b) => b.onclick = () => { myChoice = +b.dataset.i; socket.emit('answer', { qid: a.qid, value: myChoice }); renderPanel(); });
    } else {
      const canType = playing && !answered;
      body.innerHTML = head + `<div class="est-display"><span id="estVal">${esc(estInput || (canType ? '0' : answered ? '✓' : '…'))}</span><span class="unit">${esc(a.unit || '')}</span></div>` +
        (canType ? `<div class="keypad">${['1','2','3','4','5','6','7','8','9','±','0',',','⌫'].map((k) => `<button data-k="${k}">${k}</button>`).join('')}<button class="ok" data-k="ok">Potvrdit tip</button></div>`
                 : `<div class="waiting">${playing ? 'Tip odeslán – vyhrává přesnější, při shodě rychlejší.' : 'Tipují jen hráči v souboji.'}</div>`) + who;
      body.querySelectorAll('.keypad button').forEach((b) => b.onclick = () => keyEst(b.dataset.k));
    }
    return;
  }

  if (a.type === 'reveal') {
    const head = `<div class="sublabel">${esc(a.label || '')}</div>${catHtml(a)}<div class="qtext">${esc(a.text)}</div>`;
    if (a.kind === 'choice') {
      // jen správná odpověď a kdo měl pravdu – co kdo označil, se neukazuje
      body.innerHTML = head + `<div class="opts">${a.options.map((o, i) =>
        `<button class="opt${i === a.correct ? ' correct reveal-anim' : ' faded'}" disabled><span class="k">${'ABCD'[i]}</span>${esc(o)}</button>`).join('')}</div>` +
        `<div class="who-ok appear" style="animation-delay:1.4s">${Object.entries(a.results).map(([pid, r]) => `<span class="${r.ok ? 'ok' : 'bad'}">${avHtml(P(pid).avatar, P(pid).frame)} ${esc(P(pid).name)} ${r.ok ? '✅' : '❌'}</span>`).join('')}</div>` +
        `<div class="msg appear" style="animation-delay:2s">${esc(a.message)}</div>`;
    } else {
      const n = a.ranking.length, step = 0.9;
      body.innerHTML = head + `<div class="result-big">Správně: ${fmt(a.correct)} <small style="font-size:1rem;color:var(--muted)">${esc(a.unit || '')}</small></div>` +
        targetHtml(a, step) +
        `<ul class="rank">${a.ranking.map((r, i) => { const p = P(r.pid); return `<li class="appear" style="border-color:${cssColor(p.color)};animation-delay:${(n * step + 0.3 + i * 0.25).toFixed(2)}s"><span class="pl">${i + 1}.</span>${avHtml(p.avatar, p.frame)}<span class="n">${esc(p.name)}</span>` +
          `<span class="v">${r.value === null ? 'bez tipu' : fmt(r.value)}<small>${r.value === null ? '' : `vedle o ${fmt(r.diff)} · ${(r.time / 1000).toLocaleString('cs-CZ', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} s`}</small></span></li>`; }).join('')}</ul>` +
        `<div class="msg appear" style="animation-delay:${(n * step + 0.8 + n * 0.25).toFixed(2)}s">${esc(a.message)}</div>`;
    }
  }
}

// terč: čím přesnější tip, tím blíž ke středu; nejpřesnější dopadne poslední
function targetHtml(a, step) {
  const R = 100, rings = [[100, '#c81e2b'], [80, '#f1f1f1'], [60, '#c81e2b'], [40, '#f1f1f1'], [20, '#c81e2b']];
  const base = Math.max(Math.abs(a.correct), 1e-9);
  const shots = a.ranking.map((r, i) => ({ ...r, i })).filter((r) => r.value !== null).reverse();
  let h = `<svg class="target" viewBox="-115 -115 230 230">` + rings.map(([r, c]) => `<circle r="${r}" fill="${c}" stroke="#7a0f17" stroke-width="1.5"/>`).join('') + '<circle r="4" fill="#1b1b1b"/>';
  shots.forEach((s, k) => {
    const rel = s.diff / base, r = s.diff === 0 ? 0 : Math.max(6, 95 * Math.min(1, Math.sqrt(rel * 3)));
    const ang = (s.i * 137.5 + 25) * Math.PI / 180, x = (r * Math.cos(ang)).toFixed(1), y = (r * Math.sin(ang)).toFixed(1);
    const p = P(s.pid);
    h += `<g transform="translate(${x},${y})"><g class="shot" style="animation-delay:${(k * step + 0.4).toFixed(2)}s"><circle r="13" fill="${cssColor(p.color)}" stroke="#fff" stroke-width="3"/><text y="5" text-anchor="middle" font-size="14">${esc(p.avatar)}</text></g></g>`;
  });
  return h + '</svg>';
}

function keyEst(k) {
  const a = S && S.action; if (!a || a.type !== 'question' || a.kind !== 'estimate') return;
  if (!a.participants.includes(myId) || a.answered.includes(myId)) return;
  if (k === 'ok') { if (!estInput || estInput === '-') return toast('Napiš číslo'); socket.emit('answer', { qid: a.qid, value: estInput.replace(',', '.') }); return; }
  if (k === '⌫') estInput = estInput.slice(0, -1);
  else if (k === '±') estInput = estInput.startsWith('-') ? estInput.slice(1) : '-' + estInput;
  else if (k === ',') { if (!estInput.includes(',')) estInput = (estInput || '0') + ','; }
  else if (estInput.replace(/\D/g, '').length < 9) estInput = (estInput === '0' ? '' : estInput === '-0' ? '-' : estInput) + k;
  const el = $('#estVal'); if (el) el.textContent = estInput || '0';
}
document.addEventListener('keydown', (e) => {
  if (view !== 'game' || !S || !S.action || document.activeElement.tagName === 'INPUT') return;
  const a = S.action;
  if (a.type === 'question' && a.kind === 'estimate') {
    if (/^[0-9]$/.test(e.key)) keyEst(e.key);
    else if (e.key === 'Backspace') keyEst('⌫');
    else if (e.key === '-') keyEst('±');
    else if (e.key === ',' || e.key === '.') keyEst(',');
    else if (e.key === 'Enter') keyEst('ok');
  } else if (a.type === 'question' && a.kind === 'choice') {
    const i = 'abcd'.indexOf(e.key.toLowerCase()); const j = i >= 0 ? i : '1234'.indexOf(e.key);
    const btn = j >= 0 && document.querySelector(`.opt[data-i="${j}"]:not(:disabled)`); if (btn) btn.click();
  }
});

// ---------- konec ----------
function renderEnd() {
  const ov = $('#endOverlay');
  if (!S || S.phase !== 'end' || !S.final || endDismissed || (view !== 'game' && view !== 'rgame')) { ov.classList.add('hidden'); return; }
  $('#closeEndBtn').textContent = S.game === 'riskuj' ? 'Prohlédnout tabulku' : 'Prohlédnout mapu';
  ov.classList.remove('hidden');
  const medals = ['🥇', '🥈', '🥉', '4.'];
  $('#endList').innerHTML = S.final.ranking.map((r, i) => { const p = P(r.id); return `<li style="border-color:${cssColor(p.color)}"><span class="pl">${medals[i]}</span>${avHtml(p.avatar, p.frame)}<span class="n ${ncClass(p.nameColor)}">${esc(p.name)}${r.id === myId ? ' (ty)' : ''}</span><span class="s">${r.score}</span>${p.accountId ? `<span class="c">+${r.coins}🪙</span>` : ''}</li>`; }).join('');
  const me = S.final.ranking.find((r) => r.id === myId);
  $('#endCoins').textContent = !me ? '' : account ? `Získáváš ${me.coins} 🪙 · na účtu máš ${account.coins} 🪙` : `S účtem bys teď získal(a) ${me.coins} 🪙`;
  $('#toLobbyBtn').classList.toggle('hidden', !isHost());
}
$('#toLobbyBtn').onclick = () => socket.emit('lobby');
$('#closeEndBtn').onclick = () => { endDismissed = true; renderEnd(); };
$('#endMenuBtn').onclick = leaveRoom;

// ---------- časomíra ----------
function tick() {
  const left = endAt ? Math.max(0, endAt - performance.now()) : 0;
  const urgent = left < 4000 && S && S.action && /question|final/i.test(S.action.type);
  document.querySelectorAll('.tfill').forEach((fill) => {
    fill.style.width = endAt ? (100 * left / totalMs) + '%' : '0';
    fill.style.background = urgent ? 'linear-gradient(90deg,#e5484d,#ff7a45)' : '';
  });
  requestAnimationFrame(tick);
}

loadMap().then(() => { if (S && view === 'game') renderGame(); });
requestAnimationFrame(tick);

// ---------- emoty ----------
function myEmotes() {
  if (!CATALOG) return [];
  return CATALOG.items.filter((i) => i.slot === 'emote' && (i.price === 0 || (account && account.owned.includes(i.id))));
}
$('#emoteBtn').onclick = () => {
  const pk = $('#emotePicker');
  if (!pk.classList.contains('hidden')) return pk.classList.add('hidden');
  const list = myEmotes();
  pk.innerHTML = list.map((i) => `<button data-id="${i.id}" class="${i.id.startsWith('tx_') ? 'tx' : ''}">${esc(i.value)}</button>`).join('') +
    `<div class="emote-more">${account ? 'Další emoty koupíš v obchodě 🛒' : 'S účtem si koupíš další emoty'}</div>`;
  pk.querySelectorAll('button').forEach((b) => b.onclick = () => { socket.emit('emote', b.dataset.id); pk.classList.add('hidden'); });
  pk.classList.remove('hidden');
};
socket.on('emote', ({ pid, value, text }) => {
  if (!S) return;
  const p = S.players.find((x) => x.id === pid); if (!p) return;
  const host = [...document.querySelectorAll(`[data-pid="${pid}"]`)].find((el) => el.offsetParent !== null);
  const b = document.createElement('div');
  b.className = 'emote-bubble' + (text ? ' text' : '');
  b.style.borderColor = cssColor(p.color);
  b.innerHTML = `${text ? `<b>${esc(p.name)}:</b> ` : ''}<span>${esc(value)}</span>`;
  document.body.appendChild(b);
  const r = host ? host.getBoundingClientRect() : { left: innerWidth / 2 - 40, bottom: 80, width: 80 };
  const w = b.offsetWidth;
  b.style.left = Math.max(6, Math.min(innerWidth - w - 6, r.left + r.width / 2 - w / 2)) + 'px';
  b.style.top = (r.bottom + 6) + 'px';
  setTimeout(() => b.remove(), 3200);
});
