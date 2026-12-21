// Simulace celé hry: 2 lidští klienti + 1 bot, zrychlený čas. Spuštění: npm test
const { spawn } = require('child_process');
const path = require('path');
const { io } = require('socket.io-client');
const PORT = 3999;
const srv = spawn('node', [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, PORT, TIME_SCALE: '0.05' }, stdio: ['ignore', 'pipe', 'inherit'] });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let errors = 0;
function client(name) {
  const s = io('http://localhost:' + PORT, { transports: ['websocket'] });
  const c = { s, name, id: null, state: null, stats: { answers: 0, picks: 0 } };
  s.on('joined', (j) => (c.id = j.playerId));
  s.on('errorMsg', (m) => { console.log(name, 'ERROR', m); errors++; });
  s.on('state', (st) => {
    c.state = st; const a = st.action; if (!a || !c.id) return;
    if (a.type === 'pick' && a.playerId === c.id && c.lastPick !== a.deadline) { c.lastPick = a.deadline; c.stats.picks++; setTimeout(() => s.emit('pick', a.allowed[Math.floor(Math.random() * a.allowed.length)]), 20); }
    if (a.type === 'question' && a.participants.includes(c.id) && !a.answered.includes(c.id) && c.lastQ !== a.qid) {
      c.lastQ = a.qid; c.stats.answers++;
      setTimeout(() => s.emit('answer', { qid: a.qid, value: a.kind === 'choice' ? Math.floor(Math.random() * 4) : Math.round(Math.random() * 2000) }), 30 + Math.random() * 100);
    }
  });
  return c;
}
(async () => {
  await sleep(800);
  const A = client('Alice'); A.s.emit('create', { name: 'Alice', avatar: '🦊' });
  await sleep(300);
  const B = client('Bob'); B.s.emit('join', { name: 'Bob', avatar: '🐻', code: A.state.code });
  await sleep(200);
  A.s.emit('addBot'); await sleep(200);
  A.s.emit('settings', { battleRounds: 3 }); await sleep(100);
  console.log('Hráči:', A.state.players.map((p) => p.name).join(', '));
  A.s.emit('start');
  const t0 = Date.now(); const phases = new Set();
  while (Date.now() - t0 < 60000) { await sleep(100); phases.add(A.state.phase); if (A.state.phase === 'end') break; }
  const st = A.state;
  console.log('Fáze:', [...phases].join(' → '));
  console.log('Obsazená území:', Object.values(st.territories).filter((t) => t.owner).length, '/ 14');
  console.log('Výsledek:', st.final && st.final.ranking.map((r) => `${st.players.find((p) => p.id === r.id).name}=${r.score} (+${r.coins} mincí)`).join(', '));
  console.log('Log:', st.log.slice(-4).join(' | '));
  console.log('Alice:', A.stats, 'Bob:', B.stats);
  const okRun = st.phase === 'end' && st.final && errors === 0;
  // návrat do lobby
  A.s.emit('lobby'); await sleep(200);
  console.log('Po návratu fáze:', A.state.phase);
  console.log(okRun && A.state.phase === 'lobby' ? 'TEST OK' : 'TEST SELHAL');
  srv.kill(); process.exit(okRun ? 0 : 1);
})();
