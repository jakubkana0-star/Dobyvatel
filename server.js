const path = require('path');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');
const { Game, MAP } = require('./game');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });
const PORT = process.env.PORT || 3000;

app.use(express.static(path.join(__dirname, 'public')));
app.get('/map.json', (req, res) => res.json(MAP));
app.get('/health', (req, res) => res.send('ok'));

const rooms = new Map();          // kód místnosti -> Game
const emptyTimers = new Map();

function makeCode() {
  const A = 'ABCDEFGHJKLMNPRSTUVXYZ';
  let c; do { c = Array.from({ length: 4 }, () => A[Math.floor(Math.random() * A.length)]).join(''); } while (rooms.has(c));
  return c;
}
const newId = () => 'p-' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

function createRoom() {
  const code = makeCode();
  const game = new Game(code,
    (g) => io.to(g.code).emit('state', g.publicState()),
    (g) => scheduleDelete(g.code));
  rooms.set(code, game);
  return game;
}
function scheduleDelete(code) {
  clearTimeout(emptyTimers.get(code));
  emptyTimers.set(code, setTimeout(() => {
    const g = rooms.get(code);
    if (g && !g.players.some((p) => !p.isBot && p.connected)) { g.abort(); rooms.delete(code); console.log('Místnost smazána', code); }
  }, 10 * 60 * 1000));
}

io.on('connection', (socket) => {
  let game = null, me = null;
  const fail = (e) => socket.emit('errorMsg', e.message || String(e));
  const attach = (g, pid) => {
    game = g; me = pid; socket.join(g.code);
    socket.emit('joined', { code: g.code, playerId: pid });
    socket.emit('state', g.publicState());
  };

  socket.on('create', ({ name, avatar } = {}) => {
    try { const g = createRoom(); const pid = newId(); g.addPlayer({ id: pid, name, avatar }); attach(g, pid); } catch (e) { fail(e); }
  });
  socket.on('join', ({ code, name, avatar } = {}) => {
    try {
      const g = rooms.get(String(code || '').toUpperCase().trim());
      if (!g) throw new Error('Místnost s tímto kódem neexistuje.');
      const pid = newId(); g.addPlayer({ id: pid, name, avatar }); attach(g, pid);
    } catch (e) { fail(e); }
  });
  socket.on('rejoin', ({ code, playerId } = {}) => {
    const g = rooms.get(String(code || '').toUpperCase());
    const p = g && g.player(playerId);
    if (!p || p.isBot) return socket.emit('rejoinFailed');
    g.setConnected(playerId, true);
    if (!g.hostId) g.hostId = playerId;
    attach(g, playerId);
  });
  socket.on('leave', () => { if (game && me) { game.removePlayer(me); socket.leave(game.code); game = null; me = null; } });

  socket.on('addBot', () => { try { if (game && me === game.hostId) game.addBot(); } catch (e) { fail(e); } });
  socket.on('kick', (pid) => { if (game && me === game.hostId && game.phase === 'lobby' && pid !== me) game.removePlayer(pid); });
  socket.on('settings', (s) => game && game.updateSettings(me, s || {}));
  socket.on('start', () => { try { game && game.start(me); } catch (e) { fail(e); } });
  socket.on('lobby', () => game && game.backToLobby(me));
  socket.on('answer', ({ qid, value } = {}) => game && game.answer(me, qid, value));
  socket.on('pick', (territory) => game && game.pick(me, territory));
  socket.on('sync', () => game && socket.emit('state', game.publicState()));

  socket.on('disconnect', () => {
    if (!game || !me) return;
    if (game.phase === 'lobby') {
      // v lobby dáme hráči chvilku na návrat (obnovení stránky), pak ho odebereme
      const g = game, pid = me;
      g.setConnected(pid, false);
      setTimeout(() => { const p = g.player(pid); if (p && !p.connected && g.phase === 'lobby') g.removePlayer(pid); }, 15000);
    } else {
      game.setConnected(me, false);
      if (!game.players.some((p) => !p.isBot && p.connected)) scheduleDelete(game.code);
    }
  });
});

server.listen(PORT, () => console.log(`Dobyvatel běží na http://localhost:${PORT}`));
