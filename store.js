// Účty hráčů: jméno + PIN, mince, vlastněné věci, vybavení, statistiky.
// Když je nastavená proměnná DATABASE_URL, data jdou do Postgresu (např. Neon.tech).
// Jinak (vývoj u sebe) se ukládají do souboru data/local-db.json.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const shop = require('./shop');

const START_COINS = 100;
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const nameKey = (n) => n.trim().toLowerCase().normalize('NFC');

function hashPin(pin) {
  const salt = crypto.randomBytes(16).toString('hex');
  return salt + ':' + crypto.scryptSync(String(pin), salt, 32).toString('hex');
}
function checkPin(pin, stored) {
  const [salt, h] = String(stored).split(':');
  const a = crypto.scryptSync(String(pin), salt, 32), b = Buffer.from(h, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
function newData() {
  const i = Math.floor(Math.random() * shop.FREE_AVATARS.length);
  return { coins: START_COINS, owned: [], equipped: { ...shop.DEFAULT_EQUIPPED, avatar: 'av_free_' + i }, stats: { games: 0, wins: 0 } };
}

// ---------- Postgres ----------
class PgBackend {
  constructor(url) {
    const { Pool } = require('pg');
    const local = /@(localhost|127\.0\.0\.1)[:/]/.test(url);
    this.pool = new Pool({ connectionString: url, ssl: local ? false : { rejectUnauthorized: false }, max: 5 });
    this.kind = 'Postgres';
  }
  async init() {
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS accounts (
        id SERIAL PRIMARY KEY, name TEXT NOT NULL, name_key TEXT UNIQUE NOT NULL,
        pin TEXT NOT NULL, data JSONB NOT NULL, created_at TIMESTAMPTZ DEFAULT now());
      CREATE TABLE IF NOT EXISTS sessions (
        token_hash TEXT PRIMARY KEY, account_id INT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
        created_at TIMESTAMPTZ DEFAULT now());
      CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value JSONB NOT NULL);`);
  }
  row(r) { return r ? { id: r.id, name: r.name, pin: r.pin, data: r.data } : null; }
  async byKey(k) { return this.row((await this.pool.query('SELECT * FROM accounts WHERE name_key=$1', [k])).rows[0]); }
  async byId(id) { return this.row((await this.pool.query('SELECT * FROM accounts WHERE id=$1', [id])).rows[0]); }
  async insert(name, k, pin, data) {
    try { return this.row((await this.pool.query('INSERT INTO accounts(name,name_key,pin,data) VALUES($1,$2,$3,$4) RETURNING *', [name, k, pin, data])).rows[0]); }
    catch (e) { if (e.code === '23505') throw new Error('Tohle jméno už někdo má. Zkus jiné, nebo se přihlas.'); throw e; }
  }
  async save(acc) { await this.pool.query('UPDATE accounts SET data=$1 WHERE id=$2', [acc.data, acc.id]); }
  async addSession(th, id) { await this.pool.query('INSERT INTO sessions(token_hash,account_id) VALUES($1,$2)', [th, id]); }
  async sessionId(th) { const r = (await this.pool.query('SELECT account_id FROM sessions WHERE token_hash=$1', [th])).rows[0]; return r ? r.account_id : null; }
  async delSession(th) { await this.pool.query('DELETE FROM sessions WHERE token_hash=$1', [th]); }
  async getMeta(k) { const r = (await this.pool.query('SELECT value FROM meta WHERE key=$1', [k])).rows[0]; return r ? r.value : null; }
  async setMeta(k, v) { await this.pool.query('INSERT INTO meta(key,value) VALUES($1,$2) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value', [k, JSON.stringify(v)]); }
}

// ---------- soubor (jen pro vývoj) ----------
class FileBackend {
  constructor(file) { this.file = file; this.kind = 'soubor ' + path.relative(process.cwd(), file); }
  async init() {
    try { this.db = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch { this.db = { nextId: 1, accounts: {}, sessions: {} }; }
  }
  flush() { fs.mkdirSync(path.dirname(this.file), { recursive: true }); fs.writeFileSync(this.file, JSON.stringify(this.db)); }
  async byKey(k) { const a = Object.values(this.db.accounts).find((x) => x.name_key === k); return a ? { ...a, data: structuredClone(a.data) } : null; }
  async byId(id) { const a = this.db.accounts[id]; return a ? { ...a, data: structuredClone(a.data) } : null; }
  async insert(name, k, pin, data) {
    if (await this.byKey(k)) throw new Error('Tohle jméno už někdo má. Zkus jiné, nebo se přihlas.');
    const id = this.db.nextId++; this.db.accounts[id] = { id, name, name_key: k, pin, data }; this.flush(); return this.byId(id);
  }
  async save(acc) { this.db.accounts[acc.id].data = acc.data; this.flush(); }
  async addSession(th, id) { this.db.sessions[th] = id; this.flush(); }
  async sessionId(th) { return this.db.sessions[th] ?? null; }
  async delSession(th) { delete this.db.sessions[th]; this.flush(); }
  async getMeta(k) { return (this.db.meta || {})[k] ?? null; }
  async setMeta(k, v) { this.db.meta = this.db.meta || {}; this.db.meta[k] = v; this.flush(); }
}

// ---------- veřejné API ----------
class Store {
  constructor() {
    this.backend = process.env.DATABASE_URL ? new PgBackend(process.env.DATABASE_URL) : new FileBackend(process.env.DATA_FILE || path.join(__dirname, 'data', 'local-db.json'));
    this.locks = new Map();   // id -> promise (změny jednoho účtu jdou postupně za sebou)
    this.fails = new Map();   // ochrana proti hádání PINu
  }
  async init() { await this.backend.init(); console.log('Účty se ukládají do:', this.backend.kind); }

  getMeta(k) { return this.backend.getMeta(k); }
  setMeta(k, v) { return this.backend.setMeta(k, v); }

  pub(acc) { const d = acc.data; return { id: acc.id, name: acc.name, coins: d.coins, owned: d.owned, equipped: d.equipped, stats: d.stats }; }

  async session(acc) { const token = crypto.randomBytes(24).toString('hex'); await this.backend.addSession(sha(token), acc.id); return { token, account: this.pub(acc) }; }

  async register(name, pin) {
    name = String(name || '').trim().replace(/\s+/g, ' ');
    if (name.length < 2 || name.length > 16) throw new Error('Jméno musí mít 2 až 16 znaků.');
    if (!/^\d{4,6}$/.test(String(pin))) throw new Error('PIN musí mít 4 až 6 číslic.');
    const acc = await this.backend.insert(name, nameKey(name), hashPin(pin), newData());
    return this.session(acc);
  }

  async login(name, pin) {
    const k = nameKey(String(name || ''));
    const f = this.fails.get(k);
    if (f && f.until > Date.now()) throw new Error('Moc pokusů. Zkus to znovu za pár minut.');
    const acc = await this.backend.byKey(k);
    if (!acc || !checkPin(pin, acc.pin)) {
      const n = (f && f.until <= Date.now() ? 0 : (f ? f.n : 0)) + 1;
      this.fails.set(k, { n, until: n >= 5 ? Date.now() + 5 * 60 * 1000 : 0 });
      throw new Error(acc ? 'Špatný PIN.' : 'Účet s tímto jménem neexistuje. Chceš ho vytvořit?');
    }
    this.fails.delete(k);
    return this.session(acc);
  }

  async auth(token) {
    if (!token || typeof token !== 'string') return null;
    const id = await this.backend.sessionId(sha(token));
    const acc = id && (await this.backend.byId(id));
    return acc ? this.pub(acc) : null;
  }
  async logout(token) { if (token) await this.backend.delSession(sha(token)); }

  // provede změnu účtu bezpečně (jedna po druhé)
  async modify(id, fn) {
    const prev = this.locks.get(id) || Promise.resolve();
    const run = prev.catch(() => {}).then(async () => {
      const acc = await this.backend.byId(id); if (!acc) throw new Error('Účet nenalezen.');
      fn(acc.data); await this.backend.save(acc); return this.pub(acc);
    });
    this.locks.set(id, run);
    return run;
  }

  buy(id, itemId) {
    return this.modify(id, (d) => {
      const it = shop.find(itemId);
      if (!it || it.price === 0) throw new Error('Tohle se koupit nedá.');
      if (d.owned.includes(itemId)) throw new Error('Tohle už máš.');
      if (d.coins < it.price) throw new Error(`Chybí ti ${it.price - d.coins} mincí.`);
      d.coins -= it.price; d.owned.push(itemId); d.equipped[it.slot] = itemId;
    });
  }
  equip(id, itemId) {
    return this.modify(id, (d) => {
      const it = shop.find(itemId);
      if (!it) throw new Error('Neznámá věc.');
      if (it.price > 0 && !d.owned.includes(itemId)) throw new Error('Tuhle věc ještě nemáš.');
      d.equipped[it.slot] = itemId;
    });
  }
  award(id, coins, won) {
    return this.modify(id, (d) => { d.coins += Math.max(0, coins | 0); d.stats.games++; if (won) d.stats.wins++; });
  }
}

module.exports = new Store();
