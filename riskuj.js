// Herní logika Riskuj! – tabulka 6×5, hlášení, psaná odpověď, Riskuj políčka, 2 kola a finále.
const DB = require('./riskuj.json');
const recent = require('./recent');

const SCALE = Number(process.env.TIME_SCALE || 1);
const T = Object.fromEntries(Object.entries({
  pick: 15000, answer: 20000, steal: 15000, reveal: 5500, bet: 15000, riskujAnswer: 20000,
  finalBet: 20000, finalAnswer: 30000, finalReveal: 9000, intro: 2500, msg: 2200,
}).map(([k, v]) => [k, v * SCALE]));
const COLORS = ['#e63946', '#1d7fd6', '#2a9d4b', '#f4a41c'];
const MAX_PLAYERS = 4;
const BOT_NAMES = ['Robo Rudolf', 'Bot Božena', 'Kyber Karel', 'Android Anča'];
const BOT_AVATARS = ['🤖', '👾', '🦾', '🛸'];
const ROUND_VALUES = [[1000, 2000, 3000, 4000, 5000], [2000, 4000, 6000, 8000, 10000]];
const RISKUJ_TILES = [1, 2];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rnd = (a) => a[Math.floor(Math.random() * a.length)];
function shuffle(a) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

// ---------- porovnání psané odpovědi ----------
const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-z0-9]+/g, ' ').trim();
// Damerau-Levenshtein (přehozená písmena počítá jako jednu chybu)
function lev(a, b) {
  const m = a.length, n = b.length; if (!m) return n; if (!n) return m;
  const d = Array.from({ length: m + 1 }, (_, i) => [i].concat(Array(n).fill(0)));
  for (let j = 0; j <= n; j++) d[0][j] = j;
  for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) {
    const c = a[i - 1] === b[j - 1] ? 0 : 1;
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + c);
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
  }
  return d[m][n];
}
// čísla a římské číslice (Karel IV, 1918) musí sedět přesně
const ROMAN = /^m{0,3}(cm|cd|d?c{0,3})(xc|xl|l?x{0,3})(ix|iv|v?i{0,3})$/;
function romanToInt(s) { const v = { i: 1, v: 5, x: 10, l: 50, c: 100, d: 500, m: 1000 }; let t = 0; for (let i = 0; i < s.length; i++) { const a = v[s[i]], b = v[s[i + 1]] || 0; t += a < b ? -a : a; } return t; }
const isNumTok = (t) => /^\d+$/.test(t) || (t && ROMAN.test(t));
const canon = (s) => s.split(' ').map((t) => (isNumTok(t) ? (/^\d+$/.test(t) ? String(+t) : String(romanToInt(t))) : t)).join(' ');
const numTokens = (s) => s.split(' ').filter((t) => /^\d+$/.test(t) || (t && ROMAN.test(t))).map((t) => (/^\d+$/.test(t) ? String(+t) : String(romanToInt(t))));
function isCorrect(given, answer) {
  const gIn = norm(given); if (!gIn) return false;
  const gNum = gIn.replace(/ /g, '');
  for (const alt of String(answer).split('|')) {
    let a = norm(alt); if (!a) continue;
    const g = gIn;
    if (/^\d+$/.test(a.replace(/ /g, ''))) { if (gNum === a.replace(/ /g, '')) return true; continue; }
    let an = numTokens(a);
    if (an.length && numTokens(g).join(',') !== an.join(',')) continue;
    const gc = an.length ? canon(g) : g; if (an.length) a = canon(a);
    if (gc === a || gc.replace(/ /g, '') === a.replace(/ /g, '')) return true;
    const tol = a.length <= 3 ? 0 : a.length <= 6 ? 1 : a.length <= 12 ? 2 : 3;
    if (lev(gc, a) <= tol) return true;
    // odpověď obsažená ve větě („je to Praha“)
    if (a.length >= 4 && (' ' + gc + ' ').includes(' ' + a + ' ')) return true;
  }
  return false;
}
const display = (answer) => String(answer).split('|')[0];

class RiskujGame {
  constructor(code, { onChange, onEmpty, onFinish }) {
    this.type = 'riskuj';
    this.code = code; this.onChange = onChange; this.onEmpty = onEmpty; this.onFinish = onFinish;
    this.players = []; this.hostId = null; this.phase = 'lobby'; this.settings = {};
    this.log = []; this.runId = 0; this.usedSets = recent.rkSets; this.usedFinals = recent.rkFinals;
    this.reset();
  }
  reset() { this.board = null; this.action = null; this.round = 0; this.final = null; this.pickerId = null; this.waiter = null; this.reveal = null; this.players.forEach((p) => { p.score = 0; }); }

  // ---------- hráči (stejné chování jako v Dobyvateli) ----------
  addPlayer({ id, name, avatar, isBot = false, accountId = null, frame = 'none', title = '', castle = '🏰', prefColor = null, nameColor = 'none' }) {
    if (this.players.length >= MAX_PLAYERS) throw new Error('Místnost je plná (max ' + MAX_PLAYERS + ' hráči).');
    if (this.phase !== 'lobby') throw new Error('Hra už běží.');
    const p = { id, accountId, name: String(name || 'Hráč').slice(0, 16), avatar: String(avatar || '🙂').slice(0, 8), frame, title, castle, prefColor, nameColor,
      color: null, isBot, connected: true, alive: true, score: 0, coins: 0 };
    this.players.push(p); this.assignColors();
    if (!this.hostId && !isBot) this.hostId = id;
    this.addLog(`${p.name} se připojil(a).`); this.changed();
    return p;
  }
  addBot() { const n = this.players.filter((p) => p.isBot).length; return this.addPlayer({ id: 'bot-' + Math.random().toString(36).slice(2, 8), name: BOT_NAMES[n % 4], avatar: BOT_AVATARS[n % 4], isBot: true }); }
  removePlayer(id, leaving = false) {
    const p = this.player(id); if (!p) return;
    if (this.phase === 'lobby') { this.players = this.players.filter((x) => x.id !== id); this.assignColors(); }
    else if (leaving) { p.isBot = true; p.accountId = null; p.name = p.name.replace(/ \(odešel\)$/, '') + ' (odešel)'; if (this.waiter) this.bots(this.waiter, this.runId); }
    else p.connected = false;
    if (this.hostId === id) { const h = this.players.find((x) => !x.isBot && x.connected); this.hostId = h ? h.id : null; }
    this.addLog(`${p.name} odešel/odešla.`);
    if (!this.players.some((x) => !x.isBot && x.connected)) this.onEmpty(this);
    this.changed();
  }
  player(id) { return this.players.find((p) => p.id === id); }
  playerByAccount(a) { return a ? this.players.find((p) => p.accountId === a) : null; }
  assignColors() {
    const used = new Set();
    for (const p of this.players) { p.color = p.prefColor && !used.has(p.prefColor) ? p.prefColor : null; if (p.color) used.add(p.color); }
    for (const p of this.players) if (!p.color) { p.color = COLORS.find((c) => !used.has(c)); used.add(p.color); }
  }
  updateLook(id, look) { const p = this.player(id); if (!p || this.phase !== 'lobby') return; Object.assign(p, look); this.assignColors(); this.changed(); }
  setConnected(id, v) { const p = this.player(id); if (p) { p.connected = v; this.changed(); } }
  updateSettings() {}
  addLog(t) { this.log.push(t); if (this.log.length > 30) this.log.shift(); }
  changed() { this.onChange(this); }

  publicState() {
    const a = this.action ? { ...this.action, remaining: this.action.deadline ? Math.max(0, this.action.deadline - Date.now()) : undefined } : null;
    return {
      game: 'riskuj', code: this.code, hostId: this.hostId, phase: this.phase, round: this.round, settings: this.settings, categories: [],
      players: this.players, pickerId: this.pickerId,
      board: this.board && { cats: this.board.cats, values: this.board.values, used: this.board.used },
      action: a, log: this.log.slice(-6), final: this.final,
    };
  }

  // ---------- vstupy ----------
  start(byId) {
    if (byId !== this.hostId) throw new Error('Hru spouští zakladatel místnosti.');
    if (this.phase !== 'lobby' && this.phase !== 'end') throw new Error('Hra už běží.');
    if (this.players.length < 2) throw new Error('Potřebuješ aspoň 2 hráče (můžeš přidat bota).');
    this.run();
  }
  backToLobby(byId) {
    if (byId !== this.hostId || this.phase !== 'end') return;
    this.phase = 'lobby'; this.reset();
    this.players = this.players.filter((p) => p.isBot || p.connected);
    this.players.forEach((p) => { p.alive = true; }); this.assignColors(); this.changed();
  }
  abort() { this.runId++; this.waiter = null; }

  pickTile(pid, col, row) {
    const w = this.waiter; if (!w || w.kind !== 'pick' || w.pid !== pid) return;
    col |= 0; row |= 0; if (!this.board || !this.board.used[col] || this.board.used[col][row] !== false) return;
    w.result = [col, row]; w.done();
  }
  buzz(pid) {
    const w = this.waiter; if (!w || w.kind !== 'buzz') return;
    if (!w.allowed.includes(pid) || w.result) return;
    w.result = pid; w.done();
  }
  // „Nevím – pustit dál“ při přebírání otázky
  pass(pid) {
    const w = this.waiter; if (!w || w.kind !== 'answer' || w.pid !== pid || !w.canPass) return;
    w.passed = true; w.done();
  }
  answer(pid, text) {
    const w = this.waiter; if (!w) return;
    text = String(text ?? '').slice(0, 80);
    if (w.kind === 'answer' && w.pid === pid) { w.result = text; w.done(); }
    if (w.kind === 'final' && w.allowed.includes(pid) && !(pid in w.results)) {
      w.results[pid] = text; this.action.answered = Object.keys(w.results); this.changed();
      if (w.allowed.every((id) => id in w.results)) w.done();
    }
  }
  bet(pid, amount) {
    const w = this.waiter; if (!w) return;
    amount = Math.floor(Number(amount)); if (!Number.isFinite(amount)) return;
    if (w.kind === 'bet' && w.pid === pid) { w.result = Math.max(w.min, Math.min(w.max, amount)); w.done(); }
    if (w.kind === 'finalBet' && w.allowed.includes(pid) && !(pid in w.results)) {
      const p = this.player(pid); w.results[pid] = Math.max(0, Math.min(p.score, amount));
      this.action.betDone = Object.keys(w.results); this.changed();
      if (w.allowed.every((id) => id in w.results)) w.done();
    }
  }
  // zakladatel může uznat odpověď, kterou hra neuznala (překlep apod.)
  override(byId, index) {
    const r = this.reveal; if (byId !== this.hostId || !r) return;
    const at = r.attempts[index | 0]; if (!at || at.ok || at.text === null) return;
    const p = this.player(at.pid); if (!p) return;
    at.ok = true; at.overturned = true; p.score += at.stake + (at.gain ?? at.stake);
    if (r.kind === 'tile') this.pickerId = p.id;
    this.addLog(`👑 Zakladatel uznal odpověď hráče ${p.name}.`);
    this.action.attempts = r.attempts; this.changed();
  }

  // ---------- čekání ----------
  wait(w, ms, runId) {
    return new Promise((resolve) => {
      let fin = false;
      w.done = () => { if (fin) return; fin = true; clearTimeout(t); if (this.waiter === w) this.waiter = null; resolve(w); };
      const t = setTimeout(w.done, ms);
      this.waiter = w; this.bots(w, runId);
    }).then((w) => { if (this.runId !== runId) throw new Error('ABORT'); return w; });
  }
  async pause(ms, runId) { await sleep(ms); if (this.runId !== runId) throw new Error('ABORT'); }

  bots(w, runId) {
    const later = (ms, fn) => setTimeout(() => { if (this.runId === runId && this.waiter === w) fn(); }, ms * SCALE);
    const auto = (pid) => { const p = this.player(pid); return p && (p.isBot || !p.connected); };
    if (w.kind === 'pick' && auto(w.pid)) later(this.player(w.pid).isBot ? 1200 : 2500, () => {
      const free = []; this.board.used.forEach((c, ci) => c.forEach((u, ri) => { if (!u) free.push([ci, ri]); }));
      const [c, r] = rnd(free); this.pickTile(w.pid, c, r);
    });
    if (w.kind === 'answer' && this.player(w.pid).isBot) later(2000 + Math.random() * 3000, () => {
      const r = Math.random();
      if (!w.canPass) this.answer(w.pid, r < 0.6 ? display(w.correct) : rnd(['nevím', 'Praha', 'Karel', '42']));
      else if (r < 0.4) this.answer(w.pid, display(w.correct));
      else if (r < 0.6) this.answer(w.pid, rnd(['Praha', 'Karel', '42']));
      else this.pass(w.pid);
    });
    if (w.kind === 'bet' && auto(w.pid)) later(1500, () => this.bet(w.pid, Math.max(w.min, Math.round(w.max * (0.3 + Math.random() * 0.4) / 100) * 100)));
    if (w.kind === 'finalBet') for (const pid of w.allowed) if (this.player(pid).isBot) later(1500 + Math.random() * 3000, () => this.bet(pid, Math.round(this.player(pid).score * Math.random() * 0.7 / 100) * 100));
    if (w.kind === 'final') for (const pid of w.allowed) if (this.player(pid).isBot) later(3000 + Math.random() * 6000, () => this.answer(pid, Math.random() < 0.5 ? display(w.correct) : 'nevím'));
  }

  // ---------- průběh ----------
  async run() {
    const runId = ++this.runId;
    this.reset(); this.log = [];
    try {
      for (let r = 0; r < 2; r++) await this.playRound(r, runId);
      await this.playFinal(runId);
      this.finish();
    } catch (e) { if (e.message !== 'ABORT') { console.error(e); this.addLog('Chyba hry: ' + e.message); this.finish(); } }
  }

  pickSets(n) {
    let fresh = DB.sets.filter((s) => !this.usedSets.has(s.name));
    if (fresh.length < n) { this.usedSets.clear(); fresh = DB.sets.slice(); }
    const chosen = shuffle(fresh).slice(0, n); chosen.forEach((s) => this.usedSets.add(s.name)); recent.touch();
    return chosen;
  }

  async playRound(r, runId) {
    this.round = r + 1; this.phase = 'round' + (r + 1);
    const sets = this.pickSets(6), values = ROUND_VALUES[r];
    const riskuj = new Set();
    while (riskuj.size < RISKUJ_TILES[r]) riskuj.add(Math.floor(Math.random() * 6) + ',' + (1 + Math.floor(Math.random() * 4)));
    this.board = { cats: sets.map((s) => s.name), values, used: sets.map(() => values.map(() => false)), sets, riskuj };
    if (r === 0) this.pickerId = rnd(this.players).id;
    else this.pickerId = this.players.slice().sort((a, b) => a.score - b.score)[0].id;
    this.action = { type: 'message', text: r === 0 ? '💰 1. kolo' : '💰💰 2. kolo – dvojnásobné částky!', sub: `Začíná vybírat ${this.player(this.pickerId).name}`, deadline: Date.now() + T.msg, total: T.msg };
    this.changed(); await this.pause(T.msg, runId);

    while (this.board.used.some((c) => c.includes(false))) {
      const pid = this.pickerId;
      this.action = { type: 'pick', playerId: pid, deadline: Date.now() + T.pick, total: T.pick };
      this.changed();
      const w = await this.wait({ kind: 'pick', pid }, T.pick, runId);
      let [col, row] = w.result || [];
      if (w.result === undefined || w.result === null) {
        const free = []; this.board.used.forEach((c, ci) => c.forEach((u, ri) => { if (!u) free.push([ci, ri]); }));
        [col, row] = rnd(free);
      }
      this.board.used[col][row] = true;
      const [text, answer] = this.board.sets[col].q[row];
      const tile = { category: this.board.cats[col], value: values[row], text, answer, col, row };
      if (this.board.riskuj.has(col + ',' + row)) await this.riskujTile(tile, runId);
      else await this.normalTile(tile, runId);
    }
  }

  // pořadí od hráče, který otázku vybral (odpojení se přeskakují)
  seatOrderFrom(pid) {
    const ps = this.players.filter((p) => p.connected || p.isBot);
    const i = Math.max(0, ps.findIndex((p) => p.id === pid));
    return ps.slice(i).concat(ps.slice(0, i)).map((p) => p.id);
  }

  async normalTile(tile, runId) {
    const attempts = [];
    const order = this.seatOrderFrom(this.pickerId);
    const base = { type: 'question', category: tile.category, value: tile.value, text: tile.text, attempts, order };
    let winner = null;
    for (const [k, pid] of order.entries()) {
      const first = k === 0, ms = first ? T.answer : T.steal;
      this.action = { ...base, stage: 'answering', steal: !first, answeringId: pid, deadline: Date.now() + ms, total: ms };
      this.changed();
      const aw = await this.wait({ kind: 'answer', pid, correct: tile.answer, canPass: !first }, ms, runId);
      const p = this.player(pid);
      if (aw.passed) { attempts.push({ pid, text: null, pass: true, ok: false, stake: 0, gain: tile.value }); continue; }
      const text = aw.result ?? null, ok = text !== null && isCorrect(text, tile.answer);
      // vybírající platí plnou částku, přebírající jen polovinu
      const stake = ok ? tile.value : first ? tile.value : Math.round(tile.value / 2);
      attempts.push({ pid, text, ok, stake, gain: tile.value });
      if (ok) { p.score += tile.value; winner = pid; break; }
      p.score -= stake;
    }
    // když nikdo neodpověděl správně, vybírá další hráč v pořadí
    this.pickerId = winner || order[1] || order[0];
    await this.showReveal(tile, attempts, 'tile', runId);
  }

  async riskujTile(tile, runId) {
    const pid = this.pickerId, p = this.player(pid);
    this.action = { type: 'message', text: '💰 RISKUJ!', sub: `${p.name} vsází – ${tile.category}`, riskuj: true, deadline: Date.now() + T.intro, total: T.intro };
    this.changed(); await this.pause(T.intro, runId);
    const max = Math.max(p.score, Math.max(...this.board.values)), min = 500;
    this.action = { type: 'bet', playerId: pid, category: tile.category, min, max, deadline: Date.now() + T.bet, total: T.bet };
    this.changed();
    const bw = await this.wait({ kind: 'bet', pid, min, max }, T.bet, runId);
    const stake = bw.result ?? min;
    this.addLog(`${p.name} riskuje ${stake.toLocaleString('cs-CZ')}.`);
    const attempts = [];
    this.action = { type: 'question', riskuj: true, category: tile.category, value: stake, text: tile.text, attempts, stage: 'answering', answeringId: pid, deadline: Date.now() + T.riskujAnswer, total: T.riskujAnswer };
    this.changed();
    const aw = await this.wait({ kind: 'answer', pid, correct: tile.answer }, T.riskujAnswer, runId);
    const text = aw.result ?? null, ok = text !== null && isCorrect(text, tile.answer);
    p.score += ok ? stake : -stake;
    attempts.push({ pid, text, ok, stake, gain: stake });
    if (!ok) this.pickerId = this.seatOrderFrom(pid)[1] || pid;
    await this.showReveal({ ...tile, value: stake, riskuj: true }, attempts, 'tile', runId);
  }

  async showReveal(tile, attempts, kind, runId) {
    this.reveal = { attempts, kind };
    const okAt = attempts.find((a) => a.ok);
    const msg = okAt ? `${this.player(okAt.pid).name} má pravdu! +${tile.value.toLocaleString('cs-CZ')}` : `Nikdo neodpověděl správně. Vybírá ${this.player(this.pickerId).name}.`;
    this.action = { type: 'reveal', category: tile.category, value: tile.value, riskuj: !!tile.riskuj, text: tile.text, answer: display(tile.answer), attempts, message: msg, deadline: Date.now() + T.reveal, total: T.reveal };
    this.changed(); await this.pause(T.reveal, runId);
    this.reveal = null;
  }

  async playFinal(runId) {
    this.phase = 'final'; this.round = 3;
    const eligible = this.players.filter((p) => p.score > 0).map((p) => p.id);
    if (!eligible.length) {
      this.action = { type: 'message', text: 'Finále se nehraje', sub: 'Nikdo nemá kladné skóre.', deadline: Date.now() + T.msg, total: T.msg };
      this.changed(); await this.pause(T.msg, runId); return;
    }
    let pool = DB.final.filter((f) => !this.usedFinals.has(f.q)); if (!pool.length) { this.usedFinals.clear(); pool = DB.final; }
    const fq = rnd(pool); this.usedFinals.add(fq.q); recent.touch();
    this.action = { type: 'finalBet', category: fq.c, eligible, betDone: [], deadline: Date.now() + T.finalBet, total: T.finalBet };
    this.changed();
    const bw = await this.wait({ kind: 'finalBet', allowed: eligible, results: {} }, T.finalBet, runId);
    const bets = bw.results;
    this.action = { type: 'finalQuestion', category: fq.c, text: fq.q, eligible, answered: [], deadline: Date.now() + T.finalAnswer, total: T.finalAnswer };
    this.changed();
    const aw = await this.wait({ kind: 'final', allowed: eligible, results: {}, correct: fq.a }, T.finalAnswer, runId);
    const attempts = eligible.map((pid) => {
      const p = this.player(pid), stake = bets[pid] ?? 0, text = aw.results[pid] ?? null, ok = text !== null && isCorrect(text, fq.a);
      const before = p.score; p.score += ok ? stake : -stake;
      return { pid, text, ok, stake, gain: stake, before };
    }).sort((a, b) => a.before - b.before);
    this.reveal = { attempts, kind: 'final' };
    this.action = { type: 'reveal', final: true, category: fq.c, value: 0, text: fq.q, answer: display(fq.a), attempts, message: 'Finále vyhodnoceno!', deadline: Date.now() + T.finalReveal, total: T.finalReveal };
    this.changed(); await this.pause(T.finalReveal, runId);
    this.reveal = null;
  }

  finish() {
    this.phase = 'end';
    const ranking = this.players.map((p) => ({ id: p.id, score: p.score })).sort((a, b) => b.score - a.score);
    const bonus = [30, 15, 5, 0];
    ranking.forEach((r, i) => { r.place = i + 1; r.coins = Math.max(0, Math.min(80, Math.round(r.score / 400))) + bonus[i]; const p = this.player(r.id); if (p) p.coins = r.coins; });
    this.final = { ranking }; this.action = null; this.waiter = null; this.reveal = null;
    this.addLog(`Konec hry! Vítězem je ${this.player(ranking[0].id).name}.`);
    if (this.onFinish) this.onFinish(this, ranking);
    this.changed();
  }
}

module.exports = { RiskujGame, isCorrect };
