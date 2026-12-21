// Simulace celé hry Riskuj!: hráč s účtem + host + bot, zrychlený čas.
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { io } = require('socket.io-client');
const PORT = 3998;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rk-'));
const srv = spawn('node', [path.join(__dirname, '..', 'server.js')], { cwd: tmp, env: { ...process.env, PORT, TIME_SCALE: '0.05', DATA_FILE: path.join(tmp, 'db.json') }, stdio: ['ignore', 'ignore', 'inherit'] });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 5000) => { const t = Date.now(); while (!fn()) { if (Date.now() - t > ms) throw new Error('timeout'); await sleep(20); } };
const checks = []; const check = (n, ok) => { checks.push(!!ok); console.log((ok ? '✔' : '✘') + ' ' + n); };
const seen = new Set();

function client(name) {
  const s = io('http://localhost:' + PORT, { transports: ['websocket'] });
  const c = { s, id: null, state: null, account: null, overrides: 0, scoreBeforeOverride: null };
  s.on('joined', (j) => (c.id = j.playerId));
  s.on('authOk', (r) => (c.account = r.account));
  s.on('account', (a) => (c.account = a));
  s.on('errorMsg', (m) => console.log(name, 'CHYBA', m));
  s.on('state', (st) => {
    c.state = st; const a = st.action; if (!a || !c.id) return;
    seen.add(a.type + (a.stage ? ':' + a.stage : ''));
    const key = a.type + a.stage + a.answeringId + a.text + a.deadline;
    if (c.last === key) return; c.last = key;
    if (a.type === 'pick' && a.playerId === c.id) {
      const free = []; st.board.used.forEach((col, ci) => col.forEach((u, ri) => { if (!u) free.push([ci, ri]); }));
      const [col, row] = free[Math.floor(Math.random() * free.length)];
      setTimeout(() => s.emit('rk:pick', { col, row }), 10);
    }
    if (a.type === 'question' && a.stage === 'open' && a.allowed.includes(c.id) && Math.random() < 0.6) setTimeout(() => s.emit('rk:buzz'), 10 + Math.random() * 60);
    if (a.type === 'question' && a.stage === 'answering' && a.answeringId === c.id) setTimeout(() => s.emit('rk:answer', 'Praha'), 20);
    if (a.type === 'bet' && a.playerId === c.id) setTimeout(() => s.emit('rk:bet', a.max * 10), 20); // přes limit → server ořízne
    if (a.type === 'finalBet' && a.eligible.includes(c.id)) setTimeout(() => s.emit('rk:bet', 1000), 20);
    if (a.type === 'finalQuestion' && a.eligible.includes(c.id)) setTimeout(() => s.emit('rk:answer', 'nevím'), 20);
    // zakladatel jednou uzná odpověď
    if (a.type === 'reveal' && st.hostId === c.id && !c.overrides) {
      const i = a.attempts.findIndex((x) => !x.ok && x.text !== null);
      if (i >= 0) { c.overrides++; const p = st.players.find((x) => x.id === a.attempts[i].pid); c.ov = { pid: p.id, before: p.score, stake: a.attempts[i].stake }; s.emit('rk:override', i); }
    }
  });
  return c;
}

(async () => {
  let ok = false;
  try {
    await sleep(1200);
    const A = client('A'); A.s.emit('register', { name: 'Riskar' + Math.floor(Math.random() * 1e5), pin: '1234' });
    await until(() => A.account);
    A.s.emit('create', { type: 'riskuj' }); await until(() => A.state);
    check('místnost je typu Riskuj', A.state.game === 'riskuj');
    const B = client('B'); B.s.emit('join', { code: A.state.code, guest: { name: 'Bob', avatar: '🐻' } }); await until(() => B.state);
    A.s.emit('addBot'); await sleep(200);
    const coins0 = A.account.coins;
    A.s.emit('start');
    await until(() => A.state.phase === 'round2', 60000); check('1. kolo dohráno', true);
    check('2. kolo má dvojnásobné částky', A.state.board.values[4] === 10000);
    await until(() => A.state.phase === 'end', 90000); check('hra došla do konce', true);
    if (A.ov) { check('uznání odpovědi zakladatelem fungovalo', A.overrides === 1); }
    const me = A.state.final.ranking.find((r) => r.id === A.id);
    await until(() => A.account.coins === coins0 + me.coins, 5000); check(`mince připsány (+${me.coins})`, true);
    check('proběhlo hlášení i odpovídání', seen.has('question:open') && seen.has('question:answering'));
    check('proběhlo Riskuj políčko se sázkou', seen.has('bet'));
    console.log('Fáze, které proběhly:', [...seen].join(', '));
    A.s.emit('lobby'); await until(() => A.state.phase === 'lobby'); check('návrat do lobby', true);
    ok = checks.every(Boolean);
  } catch (e) { console.log('CHYBA', e.message); }
  console.log(ok ? 'TEST RISKUJ OK' : 'TEST RISKUJ SELHAL');
  srv.kill(); fs.rmSync(tmp, { recursive: true, force: true }); process.exit(ok ? 0 : 1);
})();
