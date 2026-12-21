// ===== Riskuj! – klient (používá společné funkce z app.js) =====
const nf = (n) => Number(n || 0).toLocaleString('cs-CZ');
let rkStageKey = null;     // kvůli automatickému zaostření políčka pro odpověď
let rkDraft = '';          // rozepsaná odpověď (aby se nesmazala při překreslení)
let rkBetDraft = null;

function rkPhaseName() {
  if (S.phase === 'round1') return '💰 Riskuj! – 1. kolo';
  if (S.phase === 'round2') return '💰 Riskuj! – 2. kolo';
  if (S.phase === 'final') return '🏁 Finále';
  if (S.phase === 'end') return '🏆 Konec hry';
  return '💰 Riskuj!';
}

function renderRiskuj() {
  $('#rPhase').textContent = rkPhaseName();
  // na mobilu během otázky schovat tabulku, ať je tlačítko a odpověď hned vidět
  const t = S.action && S.action.type;
  $('#rgame').classList.toggle('rk-focus', !!t && t !== 'pick' && !(t === 'message' && S.board));
  const bar = $('#rPlayers'); bar.innerHTML = '';
  S.players.forEach((p) => {
    const d = document.createElement('div');
    const turn = S.pickerId === p.id && S.action && S.action.type === 'pick';
    d.className = 'pchip' + (p.connected || p.isBot ? '' : ' off') + (p.id === myId ? ' me' : '') + (turn ? ' turn' : '');
    d.style.borderColor = cssColor(p.color); d.title = p.name; d.dataset.pid = p.id;
    d.innerHTML = `${avHtml(p.avatar, p.frame)}<span class="pn ${ncClass(p.nameColor)}">${esc(p.name)}</span><span class="sc${p.score < 0 ? ' neg' : ''}">${nf(p.score)}</span>`;
    bar.appendChild(d);
  });
  renderRkBoard();
  // zachovat rozepsaný text a kurzor
  const act = document.activeElement, keep = act && (act.id === 'rkAnswer' || act.id === 'rkBet') ? { id: act.id, pos: act.selectionStart } : null;
  renderRkPanel();
  if (keep) { const el = document.getElementById(keep.id); if (el) { el.focus(); try { el.setSelectionRange(keep.pos, keep.pos); } catch {} } }
}

function renderRkBoard() {
  const el = $('#rBoard');
  if (!S.board) { el.innerHTML = S.phase === 'final' || S.phase === 'end' ? '<div class="rk-final-logo">🏁 FINÁLE</div>' : ''; return; }
  const a = S.action || {};
  const myPick = a.type === 'pick' && a.playerId === myId;
  let h = '';
  S.board.cats.forEach((c) => { h += `<div class="rcat">${esc(c)}</div>`; });
  for (let r = 0; r < 5; r++) S.board.cats.forEach((c, col) => {
    const used = S.board.used[col][r];
    h += used ? '<div class="rtile used"></div>' : `<button class="rtile${myPick ? ' can' : ''}" data-c="${col}" data-r="${r}" ${myPick ? '' : 'tabindex="-1"'}>${nf(S.board.values[r])}</button>`;
  });
  el.innerHTML = h;
  if (myPick) el.querySelectorAll('.rtile.can').forEach((b) => b.onclick = () => socket.emit('rk:pick', { col: +b.dataset.c, row: +b.dataset.r }));
}

function rkAttempts(list, reveal, stakeSign = true) {
  if (!list || !list.length) return '';
  return `<ul class="rk-attempts">${list.map((at, i) => {
    const p = P(at.pid);
    const txt = at.pass ? '<i>pustil(a) dál</i>' : at.text === null ? '<i>nestihl(a) odpovědět</i>' : `„${esc(at.text)}“`;
    const mark = at.pass ? '⏭️' : at.ok ? '✅' : '❌';
    const stake = at.pass ? '' : stakeSign && reveal ? `<span class="${at.ok ? 'plus' : 'minus'}">${at.ok ? '+' : '−'}${nf(at.stake)}</span>` : '';
    const over = reveal && isHost() && !at.ok && at.text !== null && S.action.deadline ? `<button class="btn small over" data-i="${i}">👑 Uznat</button>` : '';
    return `<li style="border-color:${cssColor(p.color)}">${avHtml(p.avatar, p.frame)}<span class="n">${esc(p.name)}</span><span class="t">${txt}${at.overturned ? ' <small>(uznáno)</small>' : ''}</span>${reveal || at.pass ? mark : '❌'} ${stake}${over}</li>`;
  }).join('')}</ul>`;
}

function rkAnswerBox(placeholder) {
  return `<form class="rk-answer" id="rkForm" autocomplete="off"><input id="rkAnswer" maxlength="80" placeholder="${placeholder}" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" value="${esc(rkDraft)}"><button class="btn primary">Odeslat</button></form>`;
}
function bindAnswer(evt) {
  const f = $('#rkForm'); if (!f) return;
  const inp = $('#rkAnswer');
  inp.oninput = () => (rkDraft = inp.value);
  f.onsubmit = (e) => { e.preventDefault(); const v = inp.value.trim(); if (!v) return toast('Napiš odpověď'); socket.emit(evt, v); rkDraft = ''; inp.blur(); };
}
function rkBetBox(min, max) {
  const v = rkBetDraft ?? Math.min(max, Math.max(min, Math.round(max / 2 / 100) * 100));
  return `<div class="rk-bet"><div class="rk-bet-val"><input id="rkBet" type="number" inputmode="numeric" min="${min}" max="${max}" step="100" value="${v}"></div>
    <input id="rkBetRange" type="range" min="${min}" max="${max}" step="100" value="${v}">
    <div class="chips"><button class="chip" data-v="${min}">Minimum</button><button class="chip" data-v="${Math.round(max / 2 / 100) * 100}">Polovina</button><button class="chip" data-v="${max}">Vše (${nf(max)})</button></div>
    <button id="rkBetOk" class="btn primary big">Vsadit</button></div>`;
}
function bindBet(min, max) {
  const n = $('#rkBet'), r = $('#rkBetRange'); if (!n) return;
  const set = (v) => { v = Math.max(min, Math.min(max, Math.round(+v || 0))); n.value = v; r.value = v; rkBetDraft = v; };
  n.oninput = () => { rkBetDraft = +n.value; r.value = n.value; };
  r.oninput = () => set(r.value);
  document.querySelectorAll('.rk-bet .chip').forEach((c) => c.onclick = () => set(c.dataset.v));
  $('#rkBetOk').onclick = () => { set(n.value); socket.emit('rk:bet', +n.value); rkBetDraft = null; };
}

function renderRkPanel() {
  const a = S.action, body = $('#rPanel');
  if (!a) { body.innerHTML = S.phase === 'end' ? '<div class="big-msg"><div class="t">Hra skončila</div></div>' : ''; return; }
  const head = (extra = '') => `<div class="rk-head"><span class="cat">${esc(a.category || '')}</span><span class="rk-val${a.riskuj ? ' rk' : ''}">${a.riskuj ? '💰 RISKUJ! ' : ''}${a.value ? nf(a.value) : ''}</span></div>${extra}`;
  const stageKey = a.type + ':' + (a.stage || '') + ':' + (a.answeringId || '') + ':' + (a.text || '');
  const newStage = stageKey !== rkStageKey; rkStageKey = stageKey;
  if (newStage && (a.type === 'question' || a.type === 'finalQuestion')) rkDraft = '';
  if (newStage && (a.type === 'bet' || a.type === 'finalBet')) rkBetDraft = null;

  if (a.type === 'message') { body.innerHTML = `<div class="big-msg${a.riskuj ? ' rk-flash' : ''}"><div class="t">${esc(a.text)}</div>${a.sub ? `<div class="s">${esc(a.sub)}</div>` : ''}</div>`; return; }

  if (a.type === 'pick') {
    const p = P(a.playerId), me = a.playerId === myId;
    body.innerHTML = `<div class="pick-box">${avHtml(p.avatar, p.frame)}<div class="t">${me ? 'Vyber otázku v tabulce' : esc(p.name) + ' vybírá otázku…'}</div><div class="s">${me ? 'Klikni na okruh a částku' : 'Připrav se hlásit!'}</div></div>`;
    return;
  }

  if (a.type === 'bet') {
    const p = P(a.playerId), me = a.playerId === myId;
    body.innerHTML = head(`<div class="qtext">💰 RISKUJ!</div>`) + (me
      ? `<p>Kolik vsadíš? Můžeš ${nf(a.min)}–${nf(a.max)}. Odpovídáš sám/sama.</p>` + rkBetBox(a.min, a.max)
      : `<div class="waiting">${esc(p.name)} sází…</div>`);
    if (me) bindBet(a.min, a.max);
    return;
  }

  if (a.type === 'question') {
    const p = P(a.answeringId), mine = a.answeringId === myId;
    let ctl;
    if (a.riskuj) ctl = mine ? `<div class="rk-you">Odpovídáš ty – vsadil(a) jsi ${nf(a.value)}</div>${rkAnswerBox('Napiš odpověď…')}` : `<div class="waiting big">${avHtml(p.avatar, p.frame)} ${esc(p.name)} odpovídá…</div>`;
    else if (!a.steal) ctl = mine ? `<div class="rk-you">Odpovídáš ty – vybral(a) jsi otázku</div><div class="hint center">Správně +${nf(a.value)} · špatně −${nf(a.value)}</div>${rkAnswerBox('Napiš odpověď…')}`
      : `<div class="waiting big">${avHtml(p.avatar, p.frame)} ${esc(p.name)} odpovídá…</div><div class="hint center">Když se splete, můžete otázku přebrat.</div>`;
    else ctl = mine ? `<div class="rk-you steal">Můžeš otázku přebrat!</div><div class="hint center">Správně +${nf(a.value)} · špatně −${nf(Math.round(a.value / 2))} · Nevím = 0</div>${rkAnswerBox('Napiš odpověď…')}<button id="rkPass" class="btn big pass">🤷 Nevím – pustit dál</button>`
      : `<div class="waiting big">${avHtml(p.avatar, p.frame)} ${esc(p.name)} může otázku přebrat…</div>`;
    // pořadí, kdo ještě přijde na řadu
    const queue = (a.order || []).filter((id) => !a.attempts.some((x) => x.pid === id) && id !== a.answeringId);
    const q = !a.riskuj && queue.length ? `<div class="rk-queue">Pak přebírá: ${queue.map((id) => `${avHtml(P(id).avatar, P(id).frame)} ${esc(P(id).name)}`).join(' › ')}</div>` : '';
    body.innerHTML = head() + `<div class="qtext rk-q">${esc(a.text)}</div>` + ctl + rkAttempts(a.attempts, false) + q;
    if (mine) { bindAnswer('rk:answer'); if (newStage) setTimeout(() => $('#rkAnswer') && $('#rkAnswer').focus(), 50); }
    const ps = $('#rkPass'); if (ps) ps.onclick = () => { socket.emit('rk:pass'); ps.disabled = true; };
    return;
  }

  if (a.type === 'finalBet') {
    const can = a.eligible.includes(myId) && !a.betDone.includes(myId);
    const me = S.players.find((p) => p.id === myId);
    body.innerHTML = `<div class="rk-final-cat">🏁 Finále – okruh</div><div class="qtext">${esc(a.category)}</div>` +
      (can ? `<p>Kolik vsadíš? (0–${nf(me.score)})</p>` + rkBetBox(0, me.score)
        : `<div class="waiting">${a.eligible.includes(myId) ? 'Sázka přijata. Čekáme na ostatní…' : 'Finále hrají jen hráči s kladným skóre.'}</div>`) +
      `<div class="answered-row">${a.eligible.map((id) => `<span class="${a.betDone.includes(id) ? 'done' : ''}">${esc(P(id).avatar)}</span>`).join('')}</div>`;
    if (can) bindBet(0, me.score);
    return;
  }

  if (a.type === 'finalQuestion') {
    const can = a.eligible.includes(myId) && !a.answered.includes(myId);
    body.innerHTML = `<div class="rk-final-cat">🏁 Finále – ${esc(a.category)}</div><div class="qtext rk-q">${esc(a.text)}</div>` +
      (can ? rkAnswerBox('Tvoje odpověď…') : `<div class="waiting">${a.eligible.includes(myId) ? 'Odpověď odeslána.' : 'Sleduješ finále.'}</div>`) +
      `<div class="answered-row">${a.eligible.map((id) => `<span class="${a.answered.includes(id) ? 'done' : ''}">${esc(P(id).avatar)}</span>`).join('')}</div>`;
    if (can) { bindAnswer('rk:answer'); if (newStage) setTimeout(() => $('#rkAnswer') && $('#rkAnswer').focus(), 50); }
    return;
  }

  if (a.type === 'reveal') {
    body.innerHTML = (a.final ? `<div class="rk-final-cat">🏁 Finále – ${esc(a.category)}</div>` : head()) +
      `<div class="qtext rk-q small">${esc(a.text)}</div><div class="rk-answer-big">${esc(a.answer)}</div>` +
      rkAttempts(a.attempts, true) + `<div class="msg">${esc(a.message)}</div>` +
      (isHost() && a.attempts.some((x) => !x.ok && x.text !== null) ? '<div class="hint center">👑 Jako zakladatel můžeš uznat odpověď, kterou hra kvůli překlepu neuznala.</div>' : '');
    body.querySelectorAll('.over').forEach((b) => b.onclick = () => socket.emit('rk:override', +b.dataset.i));
  }
}

