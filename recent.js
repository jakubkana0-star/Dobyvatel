// Paměť otázek, které už padly – sdílená všemi místnostmi a uložená v databázi,
// aby se otázky neopakovaly ani v nové místnosti, ani po restartu serveru.
const store = require('./store');
const KEYS = ['dob', 'rkSets', 'rkFinals'];
const recent = Object.fromEntries(KEYS.map((k) => [k, new Set()]));
let timer = null;

recent.load = async () => {
  for (const k of KEYS) {
    try { const v = await store.getMeta('recent_' + k); if (Array.isArray(v)) v.forEach((x) => recent[k].add(x)); }
    catch (e) { console.error('Načtení použitých otázek selhalo', e.message); }
  }
};
// uložení s malým zpožděním, ať se do databáze nezapisuje po každé otázce
recent.touch = () => {
  clearTimeout(timer);
  timer = setTimeout(async () => {
    for (const k of KEYS) { try { await store.setMeta('recent_' + k, [...recent[k]]); } catch (e) { console.error('Uložení použitých otázek selhalo', e.message); } }
  }, 3000);
};
module.exports = recent;
