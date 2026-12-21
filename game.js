// Herní logika Dobyvatele – server je jediný, kdo zná správné odpovědi a hlídá čas.
const MAP = require('./map.json');
const QDB = require('./questions.json');

const COLORS = ['#e63946', '#1d7fd6', '#2a9d4b', '#f4a41c'];
const SCALE = Number(process.env.TIME_SCALE || 1); // pro testy lze hru zrychlit
const TIMES = Object.fromEntries(Object.entries({ pick: 15000, base: 20000, choice: 15000, estimate: 20000, reveal: 4500, short: 2200 }).map(([k, v]) => [k, v * SCALE]));
const VALUES = { free: 200, base: 1000, conquerBonus: 200, defendBonus: 100 };
const BASE_LIVES = 3;
const MAX_PLAYERS = 4;
const BOT_NAMES = ['Robo Rudolf', 'Bot Božena', 'Kyber Karel', 'Android Anča'];
const BOT_AVATARS = ['🤖', '👾', '🦾', '🛸'];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rnd = (arr) => arr[Math.floor(Math.random() * arr.length)];
function shuffle(a) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
function gauss() { let u = 0, v = 0; while (!u) u = Math.random(); while (!v) v = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }

class QuestionDeck {
  constructor(categories) {
    const ok = (q) => !categories.length || categories.includes(q.c);
    this.choice = shuffle(QDB.choice.filter(ok));
    this.estimate = shuffle(QDB.estimate.filter(ok));
    if (!this.choice.length) this.choice = shuffle(QDB.choice);
    if (!this.estimate.length) this.estimate = shuffle(QDB.estimate);
    this.ci = 0; this.ei = 0;
  }
  nextChoice() { if (this.ci >= this.choice.length) { this.choice = shuffle(this.choice); this.ci = 0; } return this.choice[this.ci++]; }
  nextEstimate() { if (this.ei >= this.estimate.length) { this.estimate = shuffle(this.estimate); this.ei = 0; } return this.estimate[this.ei++]; }
}

class Game {
  constructor(code, onChange, onEmpty) {
    this.code = code;
    this.onChange = onChange;   // (game) => vysílání stavu
    this.onEmpty = onEmpty;
    this.players = [];
    this.hostId = null;
    this.phase = 'lobby';
    this.settings = { categories: QDB.categories.map((c) => c.id), battleRounds: 3 };
    this.resetBoard();
    this.log = [];
    this.waiter = null;  // aktuální čekání na odpovědi / výběr
    this.runId = 0;
  }

  resetBoard() {
    this.territories = {};
    for (const id of Object.keys(MAP.regions)) this.territories[id] = { owner: null, value: 0, base: false, lives: 0 };
    this.action = null;
    this.round = 0;
    this.final = null;
  }

  // ---------- hráči ----------
  addPlayer({ id, name, avatar, isBot = false }) {
    if (this.players.length >= MAX_PLAYERS) throw new Error('Místnost je plná (max ' + MAX_PLAYERS + ' hráči).');
    if (this.phase !== 'lobby') throw new Error('Hra už běží.');
    const used = new Set(this.players.map((p) => p.color));
    const color = COLORS.find((c) => !used.has(c));
    const p = { id, name: String(name || 'Hráč').slice(0, 16), avatar: String(avatar || '🙂').slice(0, 4), color, isBot, connected: true, alive: true, score: 0, coins: 0 };
    this.players.push(p);
    if (!this.hostId && !isBot) this.hostId = id;
    this.addLog(`${p.name} se připojil(a).`);
    this.changed();
    return p;
  }
  addBot() {
    const n = this.players.filter((p) => p.isBot).length;
    const id = 'bot-' + Math.random().toString(36).slice(2, 8);
    return this.addPlayer({ id, name: BOT_NAMES[n % BOT_NAMES.length], avatar: BOT_AVATARS[n % BOT_AVATARS.length], isBot: true });
  }
  removePlayer(id) {
    const p = this.player(id); if (!p) return;
    if (this.phase === 'lobby') {
      this.players = this.players.filter((x) => x.id !== id);
      // přebarvit, ať zůstanou pěkně po sobě
      this.players.forEach((x, i) => (x.color = COLORS[i]));
    } else {
      p.connected = false;
    }
    if (this.hostId === id) { const h = this.players.find((x) => !x.isBot && x.connected); this.hostId = h ? h.id : null; }
    this.addLog(`${p.name} odešel/odešla.`);
    if (!this.players.some((x) => !x.isBot && x.connected)) this.onEmpty(this);
    this.changed();
  }
  player(id) { return this.players.find((p) => p.id === id); }
  alivePlayers() { return this.players.filter((p) => p.alive); }
  setConnected(id, val) { const p = this.player(id); if (p) { p.connected = val; this.changed(); } }

  addLog(t) { this.log.push(t); if (this.log.length > 30) this.log.shift(); }
  changed() { this.onChange(this); }

  // ---------- veřejný stav (bez tajných odpovědí) ----------
  publicState() {
    const scores = this.scores();
    return {
      code: this.code, hostId: this.hostId, phase: this.phase, round: this.round,
      settings: this.settings, categories: QDB.categories,
      players: this.players.map((p) => ({ ...p, score: scores[p.id] || 0, territories: this.countOwned(p.id) })),
      territories: this.territories,
      action: this.action ? { ...(this.currentAttack && !this.action.attack ? { attack: this.currentAttack } : {}), ...this.action, remaining: this.action.deadline ? Math.max(0, this.action.deadline - Date.now()) : undefined, _secret: undefined } : null,
      log: this.log.slice(-6),
      final: this.final,
    };
  }
  scores() { const s = {}; for (const t of Object.values(this.territories)) if (t.owner) s[t.owner] = (s[t.owner] || 0) + t.value; return s; }
  countOwned(pid) { return Object.values(this.territories).filter((t) => t.owner === pid).length; }

  // ---------- vstupy od hráčů ----------
  start(byId) {
    if (byId !== this.hostId) throw new Error('Hru spouští zakladatel místnosti.');
    if (this.phase !== 'lobby' && this.phase !== 'end') throw new Error('Hra už běží.');
    if (this.players.length < 2) throw new Error('Potřebuješ aspoň 2 hráče (můžeš přidat bota).');
    this.run();
  }
  updateSettings(byId, s) {
    if (byId !== this.hostId || this.phase !== 'lobby') return;
    if (Array.isArray(s.categories)) {
      const valid = s.categories.filter((c) => QDB.categories.some((x) => x.id === c));
      if (valid.length) this.settings.categories = valid;
    }
    if (s.battleRounds) this.settings.battleRounds = Math.max(1, Math.min(6, s.battleRounds | 0));
    this.changed();
  }
  backToLobby(byId) {
    if (byId !== this.hostId || this.phase !== 'end') return;
    this.phase = 'lobby'; this.resetBoard();
    this.players = this.players.filter((p) => p.isBot || p.connected);
    this.players.forEach((p, i) => { p.alive = true; p.color = COLORS[i]; });
    this.changed();
  }

  answer(pid, qid, value) {
    const w = this.waiter;
    if (!w || w.kind !== 'answer' || w.qid !== qid) return;
    if (!w.participants.includes(pid) || w.answers[pid]) return;
    if (w.type === 'choice') { value = value | 0; if (value < 0 || value > 3) return; }
    else { value = Number(String(value).replace(',', '.')); if (!Number.isFinite(value)) return; }
    w.answers[pid] = { value, time: Date.now() - w.start };
    this.action.answered = Object.keys(w.answers);
    if (w.participants.every((id) => w.answers[id])) w.resolve();
    this.changed();
  }

  pick(pid, territory) {
    const w = this.waiter;
    if (!w || w.kind !== 'pick' || w.playerId !== pid) return;
    if (!w.allowed.includes(territory)) return;
    w.choice = territory; w.resolve();
  }

  // ---------- čekání s časovým limitem ----------
  waitFor(waiter, ms, runId) {
    return new Promise((resolve) => {
      let done = false;
      const finish = () => { if (done) return; done = true; clearTimeout(timer); this.waiter = null; resolve(waiter); };
      waiter.resolve = finish;
      const timer = setTimeout(finish, ms);
      this.waiter = waiter;
      this.scheduleBots(waiter, runId);
    });
  }

  scheduleBots(w, runId) {
    if (w.kind === 'pick') {
      const p = this.player(w.playerId);
      if (p && (p.isBot || !p.connected)) setTimeout(() => { if (this.runId === runId && this.waiter === w) this.pick(p.id, this.smartPick(p.id, w.allowed)); }, (p.isBot ? 900 + Math.random() * 900 : 2500) * SCALE);
      return;
    }
    for (const pid of w.participants) {
      const p = this.player(pid);
      if (!p || !p.isBot) continue;
      const delay = (2500 + Math.random() * (w.type === 'estimate' ? 9000 : 7000)) * SCALE;
      setTimeout(() => {
        if (this.runId !== runId || this.waiter !== w) return;
        let v;
        if (w.type === 'choice') v = Math.random() < 0.6 ? w.correct : rnd([0, 1, 2, 3].filter((i) => i !== w.correct));
        else { const n = w.correct; const spread = Math.abs(n) < 100 ? 0.35 : (n > 1000 && n < 2100 ? 0.04 : 0.3); v = n + n * spread * gauss(); v = Number.isInteger(n) ? Math.round(v) : Math.round(v * 100) / 100; }
        this.answer(pid, w.qid, v);
      }, delay);
    }
  }

  smartPick(pid, allowed) {
    // bot raději bere/útočí na území s nejvyšší hodnotou, kterou nemá
    const scored = allowed.map((id) => ({ id, v: (this.territories[id].value || 0) + Math.random() * 150 - (this.territories[id].base ? 400 : 0) }));
    scored.sort((a, b) => b.v - a.v);
    return scored[0].id;
  }

  // ---------- otázky ----------
  async askChoice(participants, runId, label) {
    const q = this.deck.nextChoice();
    const order = shuffle([0, 1, 2, 3]);
    const options = order.map((i) => q.a[i]);
    const correct = order.indexOf(0);
    const qid = Math.random().toString(36).slice(2);
    const cat = QDB.categories.find((c) => c.id === q.c);
    const w = { kind: 'answer', type: 'choice', qid, participants, answers: {}, start: Date.now(), correct };
    this.action = { type: 'question', kind: 'choice', qid, label, category: cat, text: q.q, options, participants, answered: [], deadline: Date.now() + TIMES.choice, total: TIMES.choice };
    this.changed();
    await this.waitFor(w, TIMES.choice, runId);
    const results = {};
    for (const pid of participants) { const a = w.answers[pid]; results[pid] = { value: a ? a.value : null, time: a ? a.time : null, ok: !!a && a.value === correct }; }
    return { q, options, correct, results, category: cat, qid };
  }

  async askEstimate(participants, runId, label) {
    const q = this.deck.nextEstimate();
    const qid = Math.random().toString(36).slice(2);
    const cat = QDB.categories.find((c) => c.id === q.c);
    const w = { kind: 'answer', type: 'estimate', qid, participants, answers: {}, start: Date.now(), correct: q.n };
    this.action = { type: 'question', kind: 'estimate', qid, label, category: cat, text: q.q, unit: q.u, participants, answered: [], deadline: Date.now() + TIMES.estimate, total: TIMES.estimate };
    this.changed();
    await this.waitFor(w, TIMES.estimate, runId);
    const rows = participants.map((pid) => { const a = w.answers[pid]; return { pid, value: a ? a.value : null, time: a ? a.time : null, diff: a ? Math.abs(a.value - q.n) : Infinity }; });
    rows.sort((a, b) => a.diff - b.diff || (a.time ?? 1e9) - (b.time ?? 1e9));
    return { q, ranking: rows, category: cat, qid };
  }

  async revealEstimate(res, label, message, runId) {
    this.action = { type: 'reveal', kind: 'estimate', label, category: res.category, text: res.q.q, unit: res.q.u, correct: res.q.n,
      ranking: res.ranking.map((r) => ({ ...r, diff: Number.isFinite(r.diff) ? r.diff : null })), message, deadline: Date.now() + TIMES.reveal, total: TIMES.reveal };
    this.changed();
    await sleep(TIMES.reveal); this.checkRun(runId);
  }

  async askPick(playerId, allowed, reason, runId, extra = {}) {
    if (!allowed.length) return null;
    const ms = reason === 'base' ? TIMES.base : TIMES.pick;
    const w = { kind: 'pick', playerId, allowed, choice: null };
    this.action = { type: 'pick', playerId, allowed, reason, deadline: Date.now() + ms, total: ms, ...extra };
    this.changed();
    await this.waitFor(w, ms, runId);
    this.checkRun(runId);
    return w.choice || this.smartPick(playerId, allowed);
  }

  checkRun(runId) { if (this.runId !== runId) throw new Error('ABORT'); }

  // ---------- průběh hry ----------
  async run() {
    const runId = ++this.runId;
    this.resetBoard();
    this.players.forEach((p) => { p.alive = true; });
    this.deck = new QuestionDeck(this.settings.categories);
    this.log = [];
    try {
      await this.phaseBase(runId);
      await this.phaseExpand(runId);
      await this.phaseBattle(runId);
      this.finish();
    } catch (e) {
      if (e.message !== 'ABORT') { console.error(e); this.addLog('Chyba hry: ' + e.message); this.finish(); }
    }
  }

  freeIds() { return Object.keys(this.territories).filter((id) => !this.territories[id].owner); }
  ownedIds(pid) { return Object.keys(this.territories).filter((id) => this.territories[id].owner === pid); }
  neighborsOf(ids) { const s = new Set(); ids.forEach((id) => MAP.adjacency[id].forEach((n) => s.add(n))); return s; }

  async phaseBase(runId) {
    this.phase = 'base';
    this.addLog('Každý si vybere kraj pro svůj hrad.');
    for (const p of shuffle(this.players)) {
      // hrad nesmí sousedit s jiným hradem, pokud to jde
      const taken = Object.keys(this.territories).filter((id) => this.territories[id].owner);
      const near = this.neighborsOf(taken);
      let allowed = this.freeIds().filter((id) => !near.has(id));
      if (!allowed.length) allowed = this.freeIds();
      const id = await this.askPick(p.id, allowed, 'base', runId);
      Object.assign(this.territories[id], { owner: p.id, value: VALUES.base, base: true, lives: BASE_LIVES });
      this.addLog(`${p.name} postavil(a) hrad – ${MAP.regions[id].label}.`);
      this.changed();
      await sleep(600 * SCALE); this.checkRun(runId);
    }
  }

  async phaseExpand(runId) {
    this.phase = 'expand';
    let round = 0;
    while (this.freeIds().length) {
      round++; this.round = round;
      const parts = this.players.map((p) => p.id);
      const res = await this.askEstimate(parts, runId, `Rozšiřování – kolo ${round}`);
      this.checkRun(runId);
      const quotas = parts.length >= 3 ? [2, 1] : [2, 1];
      const r1 = this.player(res.ranking[0].pid), r2 = res.ranking[1] && this.player(res.ranking[1].pid);
      const msg = `${r1.name} byl(a) nejpřesnější a bere ${quotas[0]} kraje` + (r2 ? `, ${r2.name} bere 1.` : '.');
      await this.revealEstimate(res, `Rozšiřování – kolo ${round}`, msg, runId);
      for (let i = 0; i < quotas.length && i < res.ranking.length; i++) {
        const p = this.player(res.ranking[i].pid);
        for (let k = 0; k < quotas[i]; k++) {
          const free = this.freeIds(); if (!free.length) break;
          const near = this.neighborsOf(this.ownedIds(p.id));
          let allowed = free.filter((id) => near.has(id));
          if (!allowed.length) allowed = free;
          const id = await this.askPick(p.id, allowed, 'expand', runId, { picksLeft: quotas[i] - k });
          Object.assign(this.territories[id], { owner: p.id, value: VALUES.free });
          this.addLog(`${p.name} obsadil(a) ${MAP.regions[id].label}.`);
          this.changed();
        }
      }
    }
  }

  async phaseBattle(runId) {
    this.phase = 'battle';
    const rounds = this.settings.battleRounds;
    for (let r = 1; r <= rounds; r++) {
      this.round = r;
      const order = this.alivePlayers().map((p) => p.id);
      // každé kolo začíná někdo jiný
      for (let i = 0; i < r - 1; i++) order.push(order.shift());
      for (const attackerId of order) {
        if (this.alivePlayers().length < 2) return;
        const att = this.player(attackerId); if (!att.alive) continue;
        const mine = this.ownedIds(att.id);
        const near = this.neighborsOf(mine);
        let targets = Object.keys(this.territories).filter((id) => this.territories[id].owner && this.territories[id].owner !== att.id && near.has(id));
        if (!targets.length) targets = Object.keys(this.territories).filter((id) => this.territories[id].owner && this.territories[id].owner !== att.id);
        if (!targets.length) continue;
        const label = `Boj – kolo ${r}/${rounds}`;
        const target = await this.askPick(att.id, targets, 'attack', runId, { label });
        await this.duel(att, target, runId, label);
      }
    }
  }

  async duel(att, target, runId, label) {
    const t = this.territories[target];
    const def = this.player(t.owner);
    const where = MAP.regions[target].label + (t.base ? ' (hrad)' : '');
    this.addLog(`${att.name} útočí na ${def.name} – ${where}!`);
    this.action = { type: 'message', text: `${att.avatar} ${att.name} útočí na ${def.avatar} ${def.name}`, sub: where, attack: { from: att.id, to: def.id, target }, deadline: Date.now() + TIMES.short, total: TIMES.short };
    this.changed(); await sleep(TIMES.short); this.checkRun(runId);

    const extra = { attack: { from: att.id, to: def.id, target } };
    this.currentAttack = extra.attack;
    const res = await this.askChoice([att.id, def.id], runId, label);
    this.checkRun(runId);
    const a = res.results[att.id], d = res.results[def.id];
    let winner, msg, tiebreak = false;
    if (a.ok && !d.ok) { winner = att.id; msg = `${att.name} odpověděl(a) správně a ${def.name} ne.`; }
    else if (!a.ok) { winner = def.id; msg = d.ok ? `${def.name} se ubránil(a) – útočník se spletl.` : `Oba se spletli – ${def.name} si kraj drží.`; }
    else { tiebreak = true; msg = 'Oba správně! Rozhodne tipovačka.'; }

    this.action = { type: 'reveal', kind: 'choice', label, category: res.category, text: res.q.q, options: res.options, correct: res.correct, results: res.results, message: msg, deadline: Date.now() + TIMES.reveal, total: TIMES.reveal, ...extra };
    this.changed(); await sleep(TIMES.reveal); this.checkRun(runId);

    if (tiebreak) {
      const er = await this.askEstimate([att.id, def.id], runId, label + ' – rozstřel');
      this.checkRun(runId);
      winner = er.ranking[0].pid;
      const wn = this.player(winner).name;
      await this.revealEstimate(er, label + ' – rozstřel', `${wn} byl(a) blíž` + (er.ranking[0].diff === er.ranking[1].diff ? ' a rychlejší.' : '.'), runId);
    }

    if (winner === att.id) {
      if (t.base) {
        t.lives -= 1;
        if (t.lives > 0) {
          const zb = t.lives === 1 ? 'Zbývá 1 věž' : `Zbývají ${t.lives} věže`;
          this.addLog(`${att.name} poškodil(a) hrad hráče ${def.name}. ${zb}.`);
          this.action = { type: 'message', text: `💥 Hrad zasažen!`, sub: `${def.name}: ${zb.toLowerCase()}`, deadline: Date.now() + TIMES.short, total: TIMES.short };
        } else {
          // hrad padl – útočník bere celé území poraženého
          for (const id of this.ownedIds(def.id)) this.territories[id].owner = att.id;
          Object.assign(t, { base: false, lives: 0 });
          def.alive = false;
          this.addLog(`🏰 ${att.name} dobyl(a) hrad! ${def.name} vypadává a všechna jeho/její území připadají dobyvateli.`);
          this.action = { type: 'message', text: `🏰 Hrad dobyt!`, sub: `${def.name} vypadává ze hry`, deadline: Date.now() + TIMES.short * 1.5, total: TIMES.short * 1.5 };
        }
      } else {
        t.owner = att.id; t.value += VALUES.conquerBonus;
        this.addLog(`${att.name} dobyl(a) ${MAP.regions[target].label} (+${VALUES.conquerBonus}).`);
        this.action = { type: 'message', text: `⚔️ ${att.name} dobyl(a) ${MAP.regions[target].label}`, deadline: Date.now() + TIMES.short, total: TIMES.short };
      }
    } else {
      t.value += VALUES.defendBonus;
      this.addLog(`${def.name} ubránil(a) ${MAP.regions[target].label} (+${VALUES.defendBonus}).`);
      this.action = { type: 'message', text: `🛡️ ${def.name} ubránil(a) ${MAP.regions[target].label}`, sub: `Hodnota kraje +${VALUES.defendBonus}`, deadline: Date.now() + TIMES.short, total: TIMES.short };
    }
    this.changed(); await sleep(TIMES.short); this.currentAttack = null; this.checkRun(runId);
  }

  finish() {
    this.currentAttack = null;
    this.phase = 'end';
    const s = this.scores();
    const ranking = this.players.map((p) => ({ id: p.id, score: s[p.id] || 0, alive: p.alive })).sort((a, b) => b.score - a.score);
    const placeBonus = [30, 15, 5, 0];
    ranking.forEach((r, i) => { r.place = i + 1; r.coins = Math.round(r.score / 100) + placeBonus[i]; const p = this.player(r.id); if (p) p.coins = r.coins; });
    this.final = { ranking };
    this.action = null;
    this.waiter = null;
    this.addLog(`Konec hry! Vítězem je ${this.player(ranking[0].id).name}.`);
    this.changed();
  }

  abort() { this.runId++; this.waiter = null; }
}

module.exports = { Game, MAP, QDB, TIMES };
