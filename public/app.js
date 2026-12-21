// ===== Dobyvatel – klient =====
const AVATARS = ['🦁','🐯','🦊','🐺','🐻','🐼','🐸','🐵','🦉','🦄','🐲','🐙','🤠','🧙','🥷','👑'];
const LS = { get: (k, d) => { try { const v = localStorage.getItem('dob_' + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
             set: (k, v) => { try { localStorage.setItem('dob_' + k, JSON.stringify(v)); } catch {} } };
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => { if (n === null || n === undefined) return '—'; const r = Math.round(n * 100) / 100; return r.toLocaleString('cs-CZ'); };

const socket = io();
let MAP = null;
let S = null;              // poslední stav ze serveru
let myId = null;
let endAt = 0, totalMs = 1;
let estInput = '';
let lastQid = null, myChoice = null;
let endDismissed = false;
let profile = { name: LS.get('name', ''), avatar: LS.get('avatar', AVATARS[Math.floor(Math.random() * AVATARS.length)]) };

// ---------- úvod ----------
function renderHome() {
  $('#nameInput').value = profile.name;
  const g = $('#avatarGrid'); g.innerHTML = '';
  AVATARS.forEach((a) => {
    const b = document.createElement('button'); b.textContent = a; if (a === profile.avatar) b.className = 'sel';
    b.onclick = () => { profile.avatar = a; LS.set('avatar', a); renderHome(); };
    g.appendChild(b);
  });
  $('#coinsHome').textContent = LS.get('coins', 0);
  const urlRoom = new URLSearchParams(location.search).get('room');
  if (urlRoom && !$('#codeInput').value) $('#codeInput').value = urlRoom.toUpperCase();
}
function readName() {
  const n = $('#nameInput').value.trim();
  if (!n) { toast('Napiš své jméno'); $('#nameInput').focus(); return null; }
  profile.name = n; LS.set('name', n); return n;
}
$('#createBtn').onclick = () => { if (readName()) socket.emit('create', profile); };
$('#joinBtn').onclick = () => {
  if (!readName()) return;
  const code = $('#codeInput').value.trim().toUpperCase();
  if (code.length !== 4) return toast('Kód má 4 písmena');
  socket.emit('join', { ...profile, code });
};
$('#codeInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#joinBtn').click(); });

// ---------- spojení ----------
socket.on('connect', () => {
  const sess = LS.get('session', null);
  if (sess) socket.emit('rejoin', sess);
});
socket.on('rejoinFailed', () => { LS.set('session', null); show('home'); });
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
  if (prevPhase !== 'end' && st.phase === 'end') { endDismissed = false; awardCoins(); }
  show('game'); renderGame();
});

function show(id) { ['home', 'lobby', 'game'].forEach((s) => $('#' + s).classList.toggle('hidden', s !== id)); }
function toast(m, info) { const t = $('#toast'); t.textContent = m; t.className = 'toast' + (info ? ' info' : ''); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.add('hidden'), 2600); }
const P = (id) => S.players.find((p) => p.id === id) || { name: '?', avatar: '❔', color: '#888' };
const isHost = () => S && S.hostId === myId;

// ---------- lobby ----------
function renderLobby() {
  $('#roomCode').textContent = S.code;
  $('#playerCount').textContent = `(${S.players.length}/4)`;
  const ul = $('#lobbyPlayers'); ul.innerHTML = '';
  S.players.forEach((p) => {
    const li = document.createElement('li'); li.style.borderColor = p.color;
    li.innerHTML = `<span class="av">${esc(p.avatar)}</span><span class="nm">${esc(p.name)}</span>` +
      (p.id === S.hostId ? '<span class="tag">👑 zakladatel</span>' : '') + (p.isBot ? '<span class="tag">bot</span>' : '') +
      (p.id === myId ? '<span class="tag">ty</span>' : '') + (!p.connected && !p.isBot ? '<span class="tag">odpojen</span>' : '');
    if (isHost() && p.id !== myId) { const k = document.createElement('button'); k.className = 'kick'; k.textContent = '✕'; k.title = 'Odebrat'; k.onclick = () => socket.emit('kick', p.id); li.appendChild(k); }
    ul.appendChild(li);
  });
  $('#hostControls').classList.toggle('hidden', !isHost());
  $('#guestWait').classList.toggle('hidden', isHost());
  $('#addBotBtn').disabled = S.players.length >= 4;
  const cc = $('#catChips'); cc.innerHTML = '';
  S.categories.forEach((c) => {
    const on = S.settings.categories.includes(c.id);
    const b = document.createElement('button'); b.className = 'chip' + (on ? ' on' : ''); b.textContent = `${c.icon} ${c.name}`;
    b.onclick = () => { const set = new Set(S.settings.categories); on ? set.delete(c.id) : set.add(c.id); if (!set.size) return toast('Nech aspoň jeden okruh'); socket.emit('settings', { categories: [...set] }); };
    cc.appendChild(b);
  });
  const rc = $('#roundChips'); rc.innerHTML = '';
  [2, 3, 4, 5].forEach((n) => { const b = document.createElement('button'); b.className = 'chip' + (S.settings.battleRounds === n ? ' on' : ''); b.textContent = n; b.onclick = () => socket.emit('settings', { battleRounds: n }); rc.appendChild(b); });
  $('#startBtn').disabled = S.players.length < 2;
  $('#startBtn').textContent = S.players.length < 2 ? 'Čekám na další hráče…' : '⚔️ Spustit hru';
}
$('#addBotBtn').onclick = () => socket.emit('addBot');
$('#startBtn').onclick = () => socket.emit('start');
$('#leaveBtn').onclick = () => { socket.emit('leave'); LS.set('session', null); history.replaceState(null, '', location.pathname); show('home'); renderHome(); };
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
  svg.innerHTML = ids.map((id) => {
    const r = MAP.regions[id];
    return `<g class="reg free" data-id="${id}"><path d="${r.d}"/></g>`;
  }).join('') + '<g id="labels"></g>';
  svg.querySelectorAll('.reg').forEach((g) => g.addEventListener('click', () => {
    const a = S && S.action;
    if (a && a.type === 'pick' && a.playerId === myId && a.allowed.includes(g.dataset.id)) { socket.emit('pick', g.dataset.id); }
  }));
}
const LABEL_FIX = { OLK: [-8, 30], PHA: [0, 4], STC: [0, 30] };
function shade(hex, f) { const n = parseInt(hex.slice(1), 16); let r = n >> 16, g = (n >> 8) & 255, b = n & 255; r = Math.round(r + (f > 0 ? (255 - r) * f : r * f)); g = Math.round(g + (f > 0 ? (255 - g) * f : g * f)); b = Math.round(b + (f > 0 ? (255 - b) * f : b * f)); return `rgb(${r},${g},${b})`; }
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
    const [dx, dy] = LABEL_FIX[id] || [0, 0];
    const x = r.cx + dx, y = r.cy + dy, small = id === 'PHA';
    if (t.base) {
      labels += `<text class="castle" x="${x}" y="${y + 4}">🏰</text><text class="lives" x="${x}" y="${y + 22}">${'♜'.repeat(t.lives)}</text>`;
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
  const a = S.action || {};
  if (S.phase === 'base') return '🏰 Stavba hradů';
  if (S.phase === 'expand') return `🗺️ Rozšiřování – kolo ${S.round}`;
  if (S.phase === 'battle') return `⚔️ Boj – kolo ${S.round}/${S.settings.battleRounds}`;
  if (S.phase === 'end') return '🏆 Konec hry';
  return a.label || '';
}
function renderGame() {
  $('#phaseLabel').textContent = phaseName();
  const bar = $('#playersBar'); bar.innerHTML = '';
  S.players.forEach((p) => {
    const d = document.createElement('div');
    d.className = 'pchip' + (p.alive ? '' : ' dead') + (p.connected || p.isBot ? '' : ' off') + (p.id === myId ? ' me' : '');
    d.style.borderColor = p.color;
    d.innerHTML = `<span class="av">${esc(p.avatar)}</span><span class="pn">${esc(p.name)}</span><span class="sc">${p.score}</span>`; d.title = p.name;
    bar.appendChild(d);
  });
  renderMap();
  renderPanel();
  $('#log').innerHTML = S.log.slice().reverse().map((l) => `<li>${esc(l)}</li>`).join('');
  renderEnd();
}

function catHtml(a) { return a.category ? `<div class="cat">${esc(a.category.icon)} ${esc(a.category.name)}</div>` : ''; }
function renderPanel() {
  const a = S.action, body = $('#panelBody');
  if (!a) { body.innerHTML = S.phase === 'end' ? '<div class="big-msg"><div class="t">Hra skončila</div></div>' : ''; return; }

  if (a.type === 'pick') {
    const p = P(a.playerId), me = a.playerId === myId;
    const verb = { base: 'kde postavit hrad', expand: 'který kraj obsadit', attack: 'na který kraj zaútočit' }[a.reason];
    body.innerHTML = `<div class="pick-box"><div class="av">${esc(p.avatar)}</div>` +
      (me ? `<div class="t">Vyber na mapě, ${verb}</div><div class="s">${a.picksLeft > 1 ? `Zbývá vybrat ${a.picksLeft} kraje` : 'Svítící kraje jsou volné'}</div>`
          : `<div class="t">${esc(p.name)} vybírá…</div><div class="s">${esc(verb)}</div>`) + '</div>';
    return;
  }

  if (a.type === 'message') {
    body.innerHTML = `<div class="big-msg"><div class="t">${esc(a.text)}</div>${a.sub ? `<div class="s">${esc(a.sub)}</div>` : ''}</div>`;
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
      body.innerHTML = head + `<div class="opts">${a.options.map((o, i) => {
        const pickers = Object.entries(a.results).filter(([, r]) => r.value === i).map(([pid]) => esc(P(pid).avatar)).join('');
        const cls = i === a.correct ? ' correct' : pickers ? ' wrong' : '';
        return `<button class="opt${cls}" disabled><span class="k">${'ABCD'[i]}</span>${esc(o)}<span class="who">${pickers}</span></button>`; }).join('')}</div>` +
        `<div class="msg">${esc(a.message)}</div>`;
    } else {
      body.innerHTML = head + `<div class="result-big">${fmt(a.correct)} <small style="font-size:1rem;color:var(--muted)">${esc(a.unit || '')}</small></div>` +
        `<ul class="rank">${a.ranking.map((r, i) => { const p = P(r.pid); return `<li style="border-color:${p.color}"><span class="pl">${i + 1}.</span><span class="av">${esc(p.avatar)}</span><span class="n">${esc(p.name)}</span>` +
          `<span class="v">${r.value === null ? 'bez tipu' : fmt(r.value)}<small>${r.value === null ? '' : `odchylka ${fmt(r.diff)} · ${(r.time / 1000).toLocaleString('cs-CZ', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} s`}</small></span></li>`; }).join('')}</ul>` +
        `<div class="msg">${esc(a.message)}</div>`;
    }
  }
}

function keyEst(k) {
  const a = S.action; if (!a || a.type !== 'question' || a.kind !== 'estimate') return;
  if (!a.participants.includes(myId) || a.answered.includes(myId)) return;
  if (k === 'ok') { if (!estInput || estInput === '-') return toast('Napiš číslo'); socket.emit('answer', { qid: a.qid, value: estInput.replace(',', '.') }); return; }
  if (k === '⌫') estInput = estInput.slice(0, -1);
  else if (k === '±') estInput = estInput.startsWith('-') ? estInput.slice(1) : '-' + estInput;
  else if (k === ',' ) { if (!estInput.includes(',')) estInput = (estInput || '0') + ','; }
  else if (estInput.replace(/\D/g, '').length < 9) estInput = (estInput === '0' ? '' : estInput === '-0' ? '-' : estInput) + k;
  const el = $('#estVal'); if (el) el.textContent = estInput || '0';
}
document.addEventListener('keydown', (e) => {
  if (!S || !S.action || document.activeElement.tagName === 'INPUT') return;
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
function awardCoins() {
  const me = S.final && S.final.ranking.find((r) => r.id === myId);
  const key = S.code + ':' + S.final.ranking.map((r) => r.score).join(',');
  if (me && LS.get('lastAward', '') !== key) { LS.set('coins', LS.get('coins', 0) + me.coins); LS.set('lastAward', key); }
}
function renderEnd() {
  const ov = $('#endOverlay');
  if (S.phase !== 'end' || !S.final || endDismissed) { ov.classList.add('hidden'); return; }
  ov.classList.remove('hidden');
  const medals = ['🥇', '🥈', '🥉', '4.'];
  $('#endList').innerHTML = S.final.ranking.map((r, i) => { const p = P(r.id); return `<li style="border-color:${p.color}"><span class="pl">${medals[i]}</span><span class="av">${esc(p.avatar)}</span><span class="n">${esc(p.name)}${r.id === myId ? ' (ty)' : ''}</span><span class="s">${r.score}</span><span class="c">+${r.coins}🪙</span></li>`; }).join('');
  const me = S.final.ranking.find((r) => r.id === myId);
  $('#endCoins').textContent = me ? `Získáváš ${me.coins} mincí · celkem máš ${LS.get('coins', 0)} 🪙` : '';
  $('#toLobbyBtn').classList.toggle('hidden', !isHost());
}
$('#toLobbyBtn').onclick = () => socket.emit('lobby');
$('#closeEndBtn').onclick = () => { endDismissed = true; renderEnd(); };

// ---------- časomíra ----------
function tick() {
  const fill = $('#timerFill');
  if (endAt) { const left = Math.max(0, endAt - performance.now()); fill.style.width = (100 * left / totalMs) + '%'; fill.style.background = left < 4000 && S.action && S.action.type === 'question' ? 'linear-gradient(90deg,#e5484d,#ff7a45)' : ''; }
  else fill.style.width = '0';
  requestAnimationFrame(tick);
}

renderHome();
loadMap().then(() => { if (S && S.phase !== 'lobby') renderGame(); });
requestAnimationFrame(tick);
