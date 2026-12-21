# 🏰 Dobyvatel + 💰 Riskuj! – online vědomostní hry

Klasický Dobyvatel pro 2–4 hráče: dobývejte kraje Česka znalostmi. Hraje se v prohlížeči na PC i na mobilu, kamarády pozveš kódem místnosti nebo odkazem. Když vás je málo, můžeš přidat bota.

## Jak se hraje

1. **Stavba hradů** – každý si vybere kraj pro svůj hrad (1000 bodů, 3 věže).
2. **Rozšiřování** – všichni tipují číslo (tipovačka). Nejpřesnější si bere 2 kraje, druhý 1 kraj. Při stejné odchylce vyhrává ten, kdo odpověděl rychleji. Pokračuje se, dokud nejsou obsazené všechny kraje (každý kraj má 200 bodů).
3. **Boj** – hráči se střídají v útocích na sousední kraje soupeřů. Útočník i obránce dostanou otázku se 4 možnostmi:
   - útočník odpoví správně a obránce špatně → kraj získá útočník (hodnota kraje +200),
   - útočník se splete → obránce kraj udrží (při správné odpovědi obránce má kraj +100),
   - oba odpoví správně → rozhodne tipovačka (přesnější, při shodě rychlejší).
   Útok na hrad mu ubere jednu věž. Kdo zboří všechny 3 věže, získá celé území poraženého.
4. **Konec** – po zvoleném počtu kol vyhrává hráč s nejvíce body. Body se přepočítají na mince 🪙, které se připíšou na účet.

Ovládání na PC: u otázek klávesy A–D nebo 1–4, u tipovačky čísla, čárka, Backspace a Enter.

## Riskuj!

Druhá hra na stejné adrese se společným účtem a mincemi. Tabulka má 6 okruhů po 5 otázkách a hrají se 2 kola (1000–5000, pak dvojnásobné částky) a finále se sázkou. Kdo se první přihlásí tlačítkem **Hlásím se!** (na PC mezerník), napíše odpověď. Hra toleruje překlepy a diakritiku a zakladatel může neuznanou odpověď uznat. Pod některými políčky je **Riskuj!**: kdo ho vybere, vsadí si a odpovídá sám.

Otázky jsou v `riskuj.json` (okruhy po 5 otázkách od nejlehčí, finálové otázky zvlášť). Alternativní odpovědi se oddělují svislítkem: `"Paříž|Paris"`.

## Spuštění u sebe

Potřebuješ Node.js 18 nebo novější.

```bash
npm install
npm start
```

Pak otevři http://localhost:3000. Kamarádi ve stejné Wi-Fi se připojí přes IP adresu tvého počítače, například http://192.168.1.20:3000.

## Zveřejnění na internetu (zdarma, Render.com)

1. Nahraj složku do repozitáře na GitHubu.
2. Na https://render.com vytvoř **New → Blueprint** (použije přiložený `render.yaml`), nebo **New → Web Service** s Build Command `npm install` a Start Command `npm start`.
3. Po nasazení dostaneš adresu typu `https://dobyvatel.onrender.com` a tu pošleš kamarádům.

Bezplatná služba na Renderu po 15 minutách nečinnosti usne a první načtení pak trvá asi minutu. Hru to jinak neovlivní. Stejně dobře poslouží i Railway, Fly.io nebo vlastní VPS (je potřeba podpora WebSocketů).

## Účty, mince a obchod

Hráči se přihlašují jménem a PINem a mince i koupené věci se ukládají na server, takže z prohlížeče se podvádět nedá. Kdo nechce účet, může hrát jako host, jen bez mincí.

- **Na internetu** se data ukládají do Postgresu. Stačí nastavit proměnnou prostředí `DATABASE_URL` (třeba bezplatná databáze z https://neon.tech). Tabulky se vytvoří samy.
- **U tebe na počítači** bez `DATABASE_URL` se účty ukládají do souboru `data/local-db.json`.
- Nabídku a ceny obchodu upravíš v `shop.js`. Nový hráč dostane 100 mincí (`START_COINS` v `store.js`).

## Úprava otázek

Všechny otázky jsou v `questions.json` (přehledně vypsané v `OTAZKY.md`):

- **výběrová otázka:** `{ "c": "sport", "q": "Text otázky?", "a": ["SPRÁVNĚ", "špatně", "špatně", "špatně"] }` – správná odpověď je vždy první a hra možnosti zamíchá,
- **tipovačka:** `{ "c": "cesko", "q": "Jak vysoká je Sněžka?", "n": 1603, "u": "m n. m." }`.

Nový okruh přidáš do pole `categories`.

## Struktura projektu

| Soubor | Co dělá |
|---|---|
| `server.js` | Webový server a Socket.io (místnosti, připojení, obnovení po výpadku) |
| `game.js` | Pravidla hry, časomíra, bodování, boti |
| `store.js` | Účty hráčů (Postgres nebo soubor), PIN, mince, nákupy |
| `shop.js` | Katalog obchodu: profilovky, rámečky, hrady, barvy, titulky |
| `questions.json` | Okruhy a otázky Dobyvatele |
| `riskuj.js` | Pravidla Riskuj!, kontrola psaných odpovědí, boti |
| `riskuj.json` | Okruhy a otázky pro Riskuj! |
| `map.json` | Mapa 14 krajů (SVG) a jejich sousedství |
| `public/` | Klient – HTML, CSS, JS |
| `tools/simulate.js`, `tools/simulate-riskuj.js` | Testy: odehrají zrychleně obě hry (`npm test`) |
| `tools/build-map.js` | Převod GeoJSON krajů na `map.json` |

## Nápady na další krok

- žebříček a statistiky (úspěšnost podle okruhů),
- další mapy (okresy, Evropa) a vlastní sady otázek.
