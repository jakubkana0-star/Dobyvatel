// Katalog obchodu. Cena 0 = zdarma pro všechny. Ceny a nabídku můžeš libovolně upravit.
const FREE_AVATARS = ['🦁','🐯','🦊','🐺','🐻','🐼','🐸','🐵','🦉','🦄','🐲','🐙','🤠','🧙','🥷','👑'];

const ITEMS = [
  // ---- profilovky ----
  ...FREE_AVATARS.map((v, i) => ({ id: 'av_free_' + i, slot: 'avatar', name: 'Základní', value: v, price: 0 })),
  { id: 'av_dragon',  slot: 'avatar', name: 'Drak',         value: '🐉', price: 60 },
  { id: 'av_eagle',   slot: 'avatar', name: 'Orel',         value: '🦅', price: 60 },
  { id: 'av_shark',   slot: 'avatar', name: 'Žralok',       value: '🦈', price: 60 },
  { id: 'av_trex',    slot: 'avatar', name: 'T-rex',        value: '🦖', price: 80 },
  { id: 'av_flamingo',slot: 'avatar', name: 'Plameňák',     value: '🦩', price: 80 },
  { id: 'av_penguin', slot: 'avatar', name: 'Tučňák',       value: '🐧', price: 60 },
  { id: 'av_prince',  slot: 'avatar', name: 'Princ',        value: '🤴', price: 100 },
  { id: 'av_princess',slot: 'avatar', name: 'Princezna',    value: '👸', price: 100 },
  { id: 'av_vampire', slot: 'avatar', name: 'Upír',         value: '🧛', price: 120 },
  { id: 'av_mermaid', slot: 'avatar', name: 'Mořská víla',  value: '🧜', price: 120 },
  { id: 'av_elf',     slot: 'avatar', name: 'Elf',          value: '🧝', price: 120 },
  { id: 'av_hero',    slot: 'avatar', name: 'Superhrdina',  value: '🦸', price: 150 },
  { id: 'av_alien',   slot: 'avatar', name: 'Mimozemšťan',  value: '👽', price: 150 },
  { id: 'av_skull',   slot: 'avatar', name: 'Lebka',        value: '💀', price: 150 },
  { id: 'av_pumpkin', slot: 'avatar', name: 'Dýně',         value: '🎃', price: 100 },
  { id: 'av_peacock', slot: 'avatar', name: 'Páv',          value: '🦚', price: 250 },

  // ---- rámečky (vzhled je v CSS třídě fr-<value>) ----
  { id: 'fr_none',    slot: 'frame', name: 'Bez rámečku', value: 'none',    price: 0 },
  { id: 'fr_silver',  slot: 'frame', name: 'Stříbrný',    value: 'silver',  price: 80 },
  { id: 'fr_gold',    slot: 'frame', name: 'Zlatý',       value: 'gold',    price: 150 },
  { id: 'fr_fire',    slot: 'frame', name: 'Ohnivý',      value: 'fire',    price: 200 },
  { id: 'fr_ice',     slot: 'frame', name: 'Ledový',      value: 'ice',     price: 200 },
  { id: 'fr_neon',    slot: 'frame', name: 'Neonový',     value: 'neon',    price: 250 },
  { id: 'fr_rainbow', slot: 'frame', name: 'Duhový',      value: 'rainbow', price: 400 },

  // ---- hrady ----
  { id: 'ca_castle',  slot: 'castle', name: 'Hrad',          value: '🏰', price: 0 },
  { id: 'ca_cottage', slot: 'castle', name: 'Chalupa',       value: '🏠', price: 100 },
  { id: 'ca_japan',   slot: 'castle', name: 'Japonský hrad', value: '🏯', price: 150 },
  { id: 'ca_temple',  slot: 'castle', name: 'Antický chrám', value: '🏛️', price: 150 },
  { id: 'ca_tower',   slot: 'castle', name: 'Věž',           value: '🗼', price: 200 },
  { id: 'ca_circus',  slot: 'castle', name: 'Cirkus',        value: '🎪', price: 200 },
  { id: 'ca_moai',    slot: 'castle', name: 'Socha moai',    value: '🗿', price: 250 },
  { id: 'ca_volcano', slot: 'castle', name: 'Sopka',         value: '🌋', price: 300 },
  { id: 'ca_rocket',  slot: 'castle', name: 'Raketa',        value: '🚀', price: 350 },

  // ---- barvy na mapě (null = přidělí hra) ----
  { id: 'co_auto',   slot: 'color', name: 'Podle hry',  value: null,      price: 0 },
  { id: 'co_purple', slot: 'color', name: 'Fialová',    value: '#8e44ad', price: 120 },
  { id: 'co_pink',   slot: 'color', name: 'Růžová',     value: '#e84393', price: 120 },
  { id: 'co_teal',   slot: 'color', name: 'Tyrkysová',  value: '#00a8a0', price: 120 },
  { id: 'co_orange', slot: 'color', name: 'Oranžová',   value: '#e67e22', price: 120 },
  { id: 'co_gold',   slot: 'color', name: 'Zlatá',      value: '#c9a227', price: 200 },
  { id: 'co_black',  slot: 'color', name: 'Černá',      value: '#2d3436', price: 200 },

  // ---- titulky ----
  { id: 'ti_none',     slot: 'title', name: 'Bez titulu',       value: '',                 price: 0 },
  { id: 'ti_nerd',     slot: 'title', name: 'Šprt',             value: 'Šprt',             price: 50 },
  { id: 'ti_guess',    slot: 'title', name: 'Tipař',            value: 'Tipař',            price: 80 },
  { id: 'ti_lord',     slot: 'title', name: 'Hradní pán',       value: 'Hradní pán',       price: 120 },
  { id: 'ti_lady',     slot: 'title', name: 'Hradní paní',      value: 'Hradní paní',      price: 120 },
  { id: 'ti_allknow',  slot: 'title', name: 'Vševěd',           value: 'Vševěd',           price: 150 },
  { id: 'ti_prof',     slot: 'title', name: 'Profesor',         value: 'Profesor',         price: 200 },
  { id: 'ti_moravia',  slot: 'title', name: 'Dobyvatel Moravy', value: 'Dobyvatel Moravy', price: 250 },
  { id: 'ti_bohemia',  slot: 'title', name: 'Pán Čech',         value: 'Pán Čech',         price: 250 },
  { id: 'ti_terror',   slot: 'title', name: 'Postrach krajů',   value: 'Postrach krajů',   price: 300 },
  { id: 'ti_unbeat',   slot: 'title', name: 'Neporazitelný',    value: 'Neporazitelný',    price: 400 },
  { id: 'ti_legend',   slot: 'title', name: 'Legenda',          value: 'Legenda',          price: 600 },
];

const SLOTS = [
  { id: 'avatar', name: 'Profilovky' },
  { id: 'frame',  name: 'Rámečky' },
  { id: 'castle', name: 'Hrady' },
  { id: 'color',  name: 'Barvy' },
  { id: 'title',  name: 'Titulky' },
];

const byId = new Map(ITEMS.map((i) => [i.id, i]));
const find = (id) => byId.get(id);
const DEFAULT_EQUIPPED = { avatar: 'av_free_0', frame: 'fr_none', castle: 'ca_castle', color: 'co_auto', title: 'ti_none' };

// Převede vybavení účtu na to, co uvidí ostatní ve hře
function look(equipped = {}) {
  const v = (slot) => (find(equipped[slot]) || find(DEFAULT_EQUIPPED[slot])).value;
  return { avatar: v('avatar'), frame: v('frame'), castle: v('castle'), prefColor: v('color'), title: v('title') };
}

module.exports = { ITEMS, SLOTS, FREE_AVATARS, find, look, DEFAULT_EQUIPPED };
