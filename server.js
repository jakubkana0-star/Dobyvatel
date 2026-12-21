const path = require('path');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');
const { Game, MAP } = require('./game');
const { RiskujGame } = require('./riskuj');
const store = require('./store');
const shop = require('./shop');
const recent = require('./recent');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });
const PORT = process.env.PORT || 3000;

app.use(express.static(path.join(__dirname, 'public')));
app.get('/map.json', (req, res) => res.json(MAP));
app.get('/catalog.json', (req, res) => res.json({ items: shop.ITEMS, slots: shop.SLOTS }));
app.get('/health', (req, res) => res.send('ok'));

const rooms = new Map();          // kód místnosti -> Game
const emptyTimers = new Map();

function makeCode() {
  const A = 'ABCDEFGHJKLMNPRSTUVXYZ';
  let c; do { c = Array.from({ length: 4 }, () => A[Math.floor(Math.random() * A.length)]).join(''); } while (rooms.has(c));
  return c;
}
const newId = () => 'p-' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

function createRoom(type) {
  const code = makeCode();
  const Cls = type === 'riskuj' ? RiskujGame : Game;
  const game = new Cls(code, {
    onChange: (g) => io.to(g.code).emit('state', g.publicState()),
    onEmpty: (g) => scheduleDelete(g.code),
    onFinish: (g, ranking) => awardCoins(g, ranking),
  });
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

// mince se připisují jen na serveru – z prohlížeče se podvádět nedá
async function awardCoins(game, ranking) {
  for (const r of ranking) {
    const p = game.player(r.id);
    if (!p || !p.accountId) continue;
    try {
      const acc = await store.award(p.accountId, r.coins, r.place === 1);
      io.to('acc:' + p.accountId).emit('account', acc);
    } catch (e) { console.error('Připsání mincí selhalo', e.message); }
  }
}

function profileFor(account) {
  return { accountId: account.id, name: account.name, ...shop.look(account.equipped) };
}
function guestProfile(g = {}) {
  const name = String(g.name || '').trim().slice(0, 16) || 'Host';
  const avatar = shop.FREE_AVATARS.includes(g.avatar) ? g.avatar : shop.FREE_AVATARS[0];
  return { name: name + ' (host)', avatar };
}

io.on('connection', (socket) => {
  let game = null, me = null, account = null, token = null;
  const fail = (e) => socket.emit('errorMsg', e.message || String(e));
  const attach = (g, pid) => {
    game = g; me = pid; socket.join(g.code);
    socket.emit('joined', { code: g.code, playerId: pid });
    socket.emit('state', g.publicState());
  };
  const signedIn = (res) => {
    token = res.token; account = res.account;
    socket.join('acc:' + account.id);
    socket.emit('authOk', res);
  };
  // po změně vybavení se nový vzhled hned ukáže i v lobby
  const refreshLook = () => { if (game && me && account) game.updateLook(me, shop.look(account.equipped)); };

  // ----- účty -----
  socket.on('register', async ({ name, pin } = {}) => { try { signedIn(await store.register(name, pin)); } catch (e) { fail(e); } });
  socket.on('login', async ({ name, pin } = {}) => { try { signedIn(await store.login(name, pin)); } catch (e) { fail(e); } });
  socket.on('auth', async (t) => {
    try {
      const acc = await store.auth(t);
      if (!acc) return socket.emit('authFailed');
      signedIn({ token: t, account: acc });
    } catch (e) { fail(e); }
  });
  socket.on('logout', async () => {
    try { await store.logout(token); } catch {}
    if (account) socket.leave('acc:' + account.id);
    account = null; token = null; socket.emit('loggedOut');
  });
  socket.on('buy', async (itemId) => {
    if (!account) return fail(new Error('Nejdřív se přihlas.'));
    try { account = await store.buy(account.id, itemId); io.to('acc:' + account.id).emit('account', account); refreshLook(); } catch (e) { fail(e); }
  });
  socket.on('equip', async (itemId) => {
    if (!account) return fail(new Error('Nejdřív se přihlas.'));
    try { account = await store.equip(account.id, itemId); io.to('acc:' + account.id).emit('account', account); refreshLook(); } catch (e) { fail(e); }
  });

  // ----- místnosti -----
  const joinGame = (g, guest) => {
    if (account) {
      const existing = g.playerByAccount(account.id);
      if (existing) { g.setConnected(existing.id, true); return attach(g, existing.id); }
      const pid = newId(); g.addPlayer({ id: pid, ...profileFor(account) }); return attach(g, pid);
    }
    const pid = newId(); g.addPlayer({ id: pid, ...guestProfile(guest) }); attach(g, pid);
  };
  socket.on('create', ({ guest, type } = {}) => {
    try { const g = createRoom(type); joinGame(g, guest); } catch (e) { fail(e); }
  });
  socket.on('join', ({ code, guest } = {}) => {
    try {
      const g = rooms.get(String(code || '').toUpperCase().trim());
      if (!g) throw new Error('Místnost s tímto kódem neexistuje.');
      joinGame(g, guest);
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
  socket.on('leave', () => { if (game && me) { game.removePlayer(me, true); socket.leave(game.code); game = null; me = null; } });

  // emoty: zdarma pro všechny, placené jen pro majitele; max jeden za 1,2 s
  let lastEmote = 0;
  socket.on('emote', (itemId) => {
    if (!game || !me) return;
    const it = shop.find(itemId); if (!it || it.slot !== 'emote') return;
    if (it.price > 0 && !(account && account.owned.includes(it.id))) return fail(new Error('Tenhle emote ještě nemáš – kup si ho v obchodě.'));
    const now = Date.now(); if (now - lastEmote < 1200) return; lastEmote = now;
    io.to(game.code).emit('emote', { pid: me, value: it.value, text: it.id.startsWith('tx_') });
  });

  socket.on('addBot', () => { try { if (game && me === game.hostId) game.addBot(); } catch (e) { fail(e); } });
  socket.on('kick', (pid) => { if (game && me === game.hostId && game.phase === 'lobby' && pid !== me) game.removePlayer(pid); });
  socket.on('settings', (s) => game && game.updateSettings(me, s || {}));
  socket.on('start', () => { try { game && game.start(me); } catch (e) { fail(e); } });
  socket.on('lobby', () => game && game.backToLobby(me));
  socket.on('answer', ({ qid, value } = {}) => game && !game.type && game.answer(me, qid, value));
  socket.on('pick', (territory) => game && !game.type && game.pick(me, territory));
  // Riskuj!
  const rk = () => (game && game.type === 'riskuj' ? game : null);
  socket.on('rk:pick', ({ col, row } = {}) => rk() && rk().pickTile(me, col, row));
  socket.on('rk:buzz', () => rk() && rk().buzz(me));
  socket.on('rk:pass', () => rk() && rk().pass(me));
  socket.on('rk:answer', (text) => rk() && rk().answer(me, text));
  socket.on('rk:bet', (amount) => rk() && rk().bet(me, amount));
  socket.on('rk:override', (i) => rk() && rk().override(me, i));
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

store.init().then(() => recent.load()).then(() => {
  server.listen(PORT, () => console.log(`Dobyvatel běží na http://localhost:${PORT}`));
}).catch((e) => { console.error('Nepodařilo se připojit k databázi:', e.message); process.exit(1); });
