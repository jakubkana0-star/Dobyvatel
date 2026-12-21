// Simulace celé hry s účty: hráč s účtem + host + bot, zrychlený čas. Spuštění: npm test
// Bez DATABASE_URL se použije dočasný soubor, s ní skutečná databáze.
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { io } = require('socket.io-client');
const PORT = 3999;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dob-'));
// kopie projektu kvůli oddělenému data/ souboru
const srv = spawn('node', [path.join(__dirname, '..', 'server.js')], { cwd: tmp, env: { ...process.env, PORT, TIME_SCALE: '0.05', DATA_FILE: path.join(tmp, 'db.json') }, stdio: ['ignore', 'inherit', 'inherit'] });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 5000) => { const t = Date.now(); while (!fn()) { if (Date.now() - t > ms) throw new Error('timeout'); await sleep(30); } };
let errors = [];
const checks = [];
const check = (name, ok) => { checks.push([name, !!ok]); console.log((ok ? '✔' : '✘') + ' ' + name); };

function client(name) {
  const s = io('http://localhost:' + PORT, { transports: ['websocket'] });
  const c = { s, name, id: null, state: null, account: null, token: null, err: null };
  s.on('joined', (j) => (c.id = j.playerId));
  s.on('authOk', (r) => { c.account = r.account; c.token = r.token; });
  s.on('account', (a) => (c.account = a));
  s.on('errorMsg', (m) => { c.err = m; });
  s.on('state', (st) => {
    c.state = st; const a = st.action; if (!a || !c.id) return;
    if (a.type === 'pick' && a.playerId === c.id && c.lastPick !== a.deadline) { c.lastPick = a.deadline; setTimeout(() => s.emit('pick', a.allowed[Math.floor(Math.random() * a.allowed.length)]), 20); }
    if (a.type === 'question' && a.participants.includes(c.id) && !a.answered.includes(c.id) && c.lastQ !== a.qid) {
      c.lastQ = a.qid;
      setTimeout(() => s.emit('answer', { qid: a.qid, value: a.kind === 'choice' ? Math.floor(Math.random() * 4) : Math.round(Math.random() * 2000) }), 30 + Math.random() * 100);
    }
  });
  return c;
}

(async () => {
  try {
    await sleep(1500);
    const uname = 'Tester' + Math.floor(Math.random() * 1e5);
    // --- registrace a přihlášení ---
    const A = client('A');
    A.s.emit('register', { name: uname, pin: '1234' });
    await until(() => A.account);
    check('registrace dá 100 mincí', A.account.coins === 100);
    A.s.emit('register', { name: uname.toLowerCase(), pin: '9999' }); await until(() => A.err); check('duplicitní jméno odmítnuto', /už někdo má/.test(A.err)); A.err = null;
    const X = client('X'); X.s.emit('login', { name: uname, pin: '0000' }); await until(() => X.err); check('špatný PIN odmítnut', /Špatný PIN/.test(X.err));
    const Y = client('Y'); Y.s.emit('auth', A.token); await until(() => Y.account); check('přihlášení tokenem', Y.account.id === A.account.id);
    X.s.close(); Y.s.close();

    // --- obchod ---
    A.s.emit('buy', 'fr_rainbow'); await until(() => A.err); check('nákup bez peněz odmítnut', /Chybí/.test(A.err)); A.err = null;
    A.s.emit('buy', 'av_dragon'); await until(() => A.account.owned.includes('av_dragon'));
    check('nákup odečte cenu a nasadí věc', A.account.coins === 40 && A.account.equipped.avatar === 'av_dragon');
    A.s.emit('equip', 'av_free_3'); await until(() => A.account.equipped.avatar === 'av_free_3'); check('přepnutí na základní profilovku', true);
    A.s.emit('equip', 'av_dragon'); await until(() => A.account.equipped.avatar === 'av_dragon');
    A.s.emit('equip', 'ca_rocket'); await until(() => A.err); check('nasazení nekoupené věci odmítnuto', /nemáš/.test(A.err)); A.err = null;

    // --- hra ---
    A.s.emit('create', {}); await until(() => A.state);
    const me = () => A.state.players.find((p) => p.id === A.id);
    check('ve hře je vidět drak', me().avatar === '🐉' && me().accountId === A.account.id);
    const B = client('B'); B.s.emit('join', { code: A.state.code, guest: { name: 'Bob', avatar: '🐻' } }); await until(() => B.state);
    check('host má označení', B.state.players.some((p) => p.name === 'Bob (host)'));
    // emoty
    let got = null; A.s.on('emote', (e) => (got = e));
    B.s.emit('emote', 'em_thumb'); await until(() => got);
    check('host poslal emote a ostatní ho vidí', got.value === '👍');
    B.s.emit('emote', 'em_goat'); await sleep(300);
    check('host nemůže poslat placený emote', got.value === '👍');
    A.s.emit('buy', 'em_fire'); await until(() => A.account.owned.includes('em_fire')); await sleep(1300);
    got = null; A.s.emit('emote', 'em_fire'); await until(() => got);
    check('koupený emote jde poslat', got.value === '🔥');
    A.s.emit('addBot'); await sleep(200);
    A.s.emit('settings', { battleRounds: Number(process.env.SIM_ROUNDS ?? 2) }); await sleep(100);
    const coinsBefore = A.account.coins;
    A.s.emit('start');
    await until(() => A.state.phase === 'battle', 60000);
    B.s.emit('leave'); await until(() => A.state.players.some((p) => p.name === 'Bob (host) (odešel)'), 5000);
    check('odchod během hry: za hráče hraje bot', A.state.players.find((p) => p.name.endsWith('(odešel)')).isBot);
    const logs = new Set(); A.s.on('state', (st) => st.log.forEach((l) => logs.add(l)));
    await until(() => A.state.phase === 'end', 600000);
    if (process.env.SIM_ROUNDS === '0') { const cont = [...logs].filter((l) => l.includes('útočí dál')).length; console.log('Pokračujících útoků na hrad:', cont); check('útok na hrad pokračuje po zásahu', cont > 0); }
    if (process.env.SIM_ROUNDS === '0') { const alive = A.state.players.filter((p) => p.alive).length; console.log('Přeživší hráči:', alive, '| kol boje:', A.state.round); check('hra skončila zničením hradů (nebo pojistkou 30 kol)', alive === 1 || A.state.round >= 30); }
    const myRank = A.state.final.ranking.find((r) => r.id === A.id);
    await until(() => A.account.coins === coinsBefore + myRank.coins, 5000);
    check(`mince připsány na účet (+${myRank.coins})`, true);
    check('statistika odehraných her', A.account.stats.games === 1);
    A.s.emit('lobby'); await until(() => A.state.phase === 'lobby'); check('návrat do lobby', true);
    await sleep(3500);
    if (!process.env.DATABASE_URL) {
      const db = JSON.parse(fs.readFileSync(path.join(tmp, 'db.json'), 'utf8'));
      check(`použité otázky se uložily (${(db.meta && db.meta.recent_dob || []).length})`, db.meta && db.meta.recent_dob && db.meta.recent_dob.length > 0);
    } else {
      const { Pool } = require('pg'); const pool = new Pool({ connectionString: process.env.DATABASE_URL });
      const r = await pool.query("SELECT jsonb_array_length(value) AS n FROM meta WHERE key='recent_dob'"); await pool.end();
      check(`použité otázky se uložily do Postgresu (${r.rows[0] && r.rows[0].n})`, r.rows[0] && r.rows[0].n > 0);
    }
  } catch (e) { errors.push(e.message); console.log('CHYBA', e.message); }
  const ok = !errors.length && checks.every((c) => c[1]);
  console.log(ok ? 'TEST OK' : 'TEST SELHAL');
  srv.kill(); fs.rmSync(tmp, { recursive: true, force: true }); process.exit(ok ? 0 : 1);
})();
