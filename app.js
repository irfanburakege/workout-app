/* Workout app: plan from the Google Sheet, sets and rest timer, sessions saved to Session Log. */
(function () {
  'use strict';
  const $ = (s, el = document) => el.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const VIBE = [500, 250, 500, 250, 700];

  // ---------- storage ----------
  const store = {
    get(k, d) { try { const v = localStorage.getItem('wk_' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { localStorage.setItem('wk_' + k, JSON.stringify(v)); },
  };
  let settings = store.get('settings', { url: '', token: '', week: null, keepAwake: false });
  let history = store.get('history', []);
  let current = store.get('current', null);
  let swaps = store.get('swaps', {});
  let raw = store.get('planRaw', null) || window.PLAN_FALLBACK;
  let remoteLog = store.get('remoteLog', []);
  let fromSheet = !!store.get('planRaw', null);
  let view = current ? 'session' : 'home';
  let openHist = null;
  const save = () => { store.set('settings', settings); store.set('history', history); store.set('current', current); store.set('swaps', swaps); };

  // ---------- parsing the sheet ----------
  function parseSR(s) {
    s = String(s || '');
    const side = /\/\s*side/i.test(s);
    let m = s.match(/^(\d+)\s*x\s*(\d+)\s*s\b/i);
    if (m) return { sets: +m[1], secs: +m[2], side, timed: true };
    m = s.match(/^(\d+)\s*x\s*(\d+)(?:\s*-\s*(\d+))?/i);
    if (m) return { sets: +m[1], min: +m[2], max: +(m[3] || m[2]), side, each: /each/i.test(s) };
    return { sets: 0, text: s };
  }
  function parseRest(s) {
    s = String(s || '');
    const m = s.match(/(\d+(?:\.\d+)?)(?:\s*-\s*(\d+(?:\.\d+)?))?\s*(min|s)/i);
    if (!m) return 90;
    const v = m[2] ? (+m[1] + +m[2]) / 2 : +m[1];
    return Math.round((/min/i.test(m[3]) ? v * 60 : v) / 15) * 15;
  }
  function item(r) {
    return { slot: r[0] || '', name: r[1] || '', sr: r[2] || '', rest: r[3] || '', effort: r[4] || '', up: r[5] || '', cue: r[6] || '', last: r[7] || '' };
  }
  function parsePlan(R) {
    const out = { title: '', week: 1, weekNote: '', days: {}, order: [], mobility: [], mobilityTitle: '', options: {}, block: [], rules: [] };
    let cur = null, mode = null;
    (R.plan || []).forEach((r, i) => {
      if (!r || !r.length || !r.some(c => String(c).trim())) return;
      if (i === 0) { out.title = r[0]; return; }
      if (/^current week/i.test(r[0])) { out.week = parseInt(r[1], 10) || 1; out.weekNote = r[2] || ''; return; }
      const d = String(r[0]).match(/^Day\s+([A-Z])\s*:\s*(.*)$/i);
      if (d && r.filter(c => String(c).trim()).length === 1) { cur = { key: d[1].toUpperCase(), title: d[2], warmups: [], items: [] }; out.days[cur.key] = cur; out.order.push(cur.key); mode = 'day'; return; }
      if (/^mobility/i.test(r[0]) && r.filter(c => String(c).trim()).length === 1) { out.mobilityTitle = r[0]; mode = 'mob'; return; }
      if (r[0] === 'Slot' || r[0] === 'Goal') return;
      const it = item(r);
      if (mode === 'mob') out.mobility.push(it);
      else if (cur) (/^warm/i.test(it.slot) ? cur.warmups : cur.items).push(it);
    });
    (R.options || []).slice(1).forEach(r => {
      if (!r || !r[1]) return;
      (out.options[r[1]] = out.options[r[1]] || []).push({ slot: r[1], name: r[2], sr: r[3], rest: r[4], effort: r[5], up: r[6], cue: r[7], last: '' });
    });
    let inRules = false;
    (R.rules || []).forEach(r => {
      if (!r || !r[0]) return;
      if (/^rules$/i.test(r[0])) { inRules = true; return; }
      if (!inRules && /^\d+$/.test(r[0])) out.block.push({ week: +r[0], phase: r[1], what: r[2] });
      if (inRules) out.rules.push({ key: r[0], text: r[2] || r[1] || '' });
    });
    return out;
  }
  let plan = parsePlan(raw);
  const week = () => settings.week || plan.week || 1;

  // ---------- history and progression ----------
  // Dates from the sheet may come as 17.12.2026, 12/17/2026 or 2026-12-17. Turn them all into 2026-12-17.
  function normDate(v) {
    v = String(v || '').trim();
    let m = v.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (m) return m[1] + '-' + m[2].padStart(2, '0') + '-' + m[3].padStart(2, '0');
    m = v.match(/^(\d{1,2})[./](\d{1,2})[./](\d{4})$/);
    if (m) { const dot = v.includes('.'); const d = dot ? m[1] : m[2], mo = dot ? m[2] : m[1]; return m[3] + '-' + mo.padStart(2, '0') + '-' + d.padStart(2, '0'); }
    return v;
  }
  const isBW = name => /pull-up|chin-up|\bdip|push-up/i.test(name || '');
  const today = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  function entriesFor(name) {
    const map = {};
    remoteLog.slice(1).forEach(r => {
      if (!r || r[3] !== name) return;
      const date = normDate(r[0]);
      const reps = r.slice(5, 9).join(',').split(/[,\s]+/).map(Number).filter(n => n > 0);
      if (!reps.length) return;
      map[date + '|' + name] = { date, load: r[4], reps };
    });
    history.forEach(s => (s.items || []).forEach(it => {
      if (it.name !== name || it.skipped || it.type !== 'lift') return;
      const done = it.sets.filter(x => x.done && +x.reps > 0);
      if (!done.length) return;
      map[s.date + '|' + name] = { date: s.date, load: loadText(done, name), reps: done.map(x => +x.reps) };
    }));
    return Object.values(map).sort((a, b) => (a.date < b.date ? 1 : -1));
  }
  function verdict(it) {
    const t = parseSR(it.sr), e = entriesFor(it.name);
    if (!t.max || e.length < 2) return null;
    const two = e.slice(0, 2);
    if (two.every(x => x.reps.length >= t.sets && x.reps.slice(0, t.sets).every(r => r >= t.max))) return { cls: 'up', text: 'Add load: top of the range 2 sessions running' };
    if (two.every(x => x.reps.some(r => r < t.min))) return { cls: 'down', text: 'Below the range 2 sessions: go 5-10% lighter this week' };
    return null;
  }
  function loadText(sets, name) {
    const bw = isBW(name);
    const ls = sets.map(s => { const k = String(s.kg || '').trim(); return !k ? 'BW' : (bw && /^\d/.test(k) ? 'BW+' + k : k); });
    return ls.every(l => l === ls[0]) ? ls[0] : ls.join('/');
  }
  function nextDay() {
    const last = history[history.length - 1];
    const o = plan.order;
    if (!last || !o.length) return o[0];
    const i = o.indexOf(last.day);
    return o[(i + 1) % o.length];
  }

  // ---------- session ----------
  function effective(it) {
    const pick = swaps[it.slot];
    if (pick && plan.options[it.slot]) { const o = plan.options[it.slot].find(x => x.name === pick); if (o) return Object.assign({}, o, { last: o.name === it.name ? it.last : '' }); }
    return it;
  }
  function makeLift(it) {
    const t = parseSR(it.sr), e = entriesFor(it.name)[0];
    const kg = e ? String(e.load).split('/').pop().replace(/^BW\+?/i, '') : '';
    return { type: 'lift', slot: it.slot, name: it.name, sr: it.sr, rest: it.rest, effort: it.effort, up: it.up, cue: it.cue, planLast: it.last,
      sets: Array.from({ length: t.sets || 3 }, () => ({ kg, reps: '', done: false })), rir: '', notes: '', skipped: false };
  }
  function startSession(key) {
    const d = plan.days[key];
    current = {
      id: key + '-' + Date.now().toString(36), date: today(), week: week(), day: key, title: d.title, started: Date.now(), notes: '',
      warm: d.warmups.map(w => ({ name: w.name, sr: w.sr, cue: w.cue, done: false })),
      items: d.items.map(i => makeLift(effective(i))),
      mob: plan.mobility.map(m => ({ name: m.name, sr: m.sr, cue: m.cue, done: false })),
    };
    save(); view = 'session'; askNotify(); applyWake(); render(); window.scrollTo(0, 0);
  }
  function finishSession() {
    current.ended = Date.now(); current.synced = false;
    history.push(current); current = null; stopRest(); stopKeepAlive(); save(); releaseWake();
    view = 'home'; render(); window.scrollTo(0, 0); syncNow();
  }

  // ---------- rows for Session Log ----------
  // Columns: Date, Week, Day, Exercise / stage, Load, Set 1, Set 2, Set 3, Set 4, Final RIR, Symptoms / notes
  function rowsFor(s) {
    const rows = [];
    const base = [s.date, s.week, s.day];
    const wd = (s.warm || []).filter(w => w.done).length;
    if ((s.warm || []).length) rows.push(base.concat(['Warm-up', '', '', '', '', '', '', `Done ${wd} of ${s.warm.length}`]));
    s.items.forEach(it => {
      if (it.skipped) { rows.push(base.concat([it.name, '', '', '', '', '', '', 'Skipped' + (it.notes ? '. ' + it.notes : '')])); return; }
      const done = it.sets.filter(x => x.done);
      if (!done.length) return;
      const reps = done.map(x => String(x.reps || ''));
      const cells = [reps[0] || '', reps[1] || '', reps[2] || '', reps.slice(3).join(', ')];
      rows.push(base.concat([it.name, loadText(done, it.name)], cells, [it.rir, it.notes || '']));
    });
    const md = (s.mob || []).filter(m => m.done).length;
    if ((s.mob || []).length) rows.push(base.concat(['Mobility', '', '', '', '', '', '', `Done ${md} of ${s.mob.length}`]));
    if (s.notes) rows.push(base.concat(['Session', '', '', '', '', '', '', s.notes]));
    return rows.map(r => r.map(v => (typeof v === 'string' && /^\d+(\.\d+)?$/.test(v) ? Number(v) : v)));
  }

  // ---------- sync with the sheet ----------
  let syncMsg = '';
  async function api(method, body) {
    if (!settings.url) throw new Error('Not connected');
    if (method === 'GET') {
      const r = await fetch(settings.url + (settings.url.includes('?') ? '&' : '?') + 'token=' + encodeURIComponent(settings.token));
      return r.json();
    }
    const r = await fetch(settings.url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(Object.assign({ token: settings.token }, body)) });
    return r.json();
  }
  async function loadSheet(show) {
    if (!settings.url) return;
    try {
      const d = await api('GET');
      if (!d.ok) throw new Error(d.error || 'Sheet said no');
      raw = { plan: d.plan, options: d.options, rules: d.rules };
      plan = parsePlan(raw); store.set('planRaw', raw); fromSheet = true;
      remoteLog = d.log || []; store.set('remoteLog', remoteLog);
      if (show) toast('Plan and log loaded from your sheet');
    } catch (e) { if (show) toast('Could not reach the sheet: ' + e.message); }
    if (view !== 'session') render();
  }
  let syncing = false;
  async function syncNow(show) {
    if (syncing) return;
    const todo = history.filter(s => !s.synced);
    if (!todo.length) { if (show) toast('Everything is saved to the sheet'); return; }
    if (!settings.url) { syncMsg = 'Connect your sheet in Settings to save sessions there.'; if (view === 'home') render(); return; }
    if (!navigator.onLine) { syncMsg = 'Offline. Sessions will be sent when you are back online.'; if (view === 'home') render(); return; }
    syncing = true;
    let sent = 0;
    for (const s of todo) {
      try {
        const d = await api('POST', { id: s.id, rows: rowsFor(s) });
        if (!d.ok) throw new Error(d.error || 'Sheet said no');
        s.synced = true; sent++; save();
      } catch (e) { syncMsg = 'Saving to the sheet failed: ' + e.message + '. It will try again.'; break; }
    }
    syncing = false;
    if (sent) { syncMsg = ''; toast(sent === 1 ? 'Session saved to your sheet' : sent + ' sessions saved to your sheet'); loadSheet(false); }
    if (view !== 'session') render();
  }
  window.addEventListener('online', () => syncNow());

  // ---------- rest timer, vibration, staying alive with the screen off ----------
  let rest = null; // {endAt, label, total}
  let tick = null, mobTickId = null, audio = null, wake = null;
  function silentWav() {
    const sr = 8000, n = sr * 2, buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
    const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 2, true);
    return URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
  }
  function keepAlive() {
    // Silent audio keeps Android from pausing the page while the screen is off. It plays no sound.
    try {
      if (!audio) { audio = new Audio(silentWav()); audio.loop = true; }
      audio.play().catch(() => {});
      if ('mediaSession' in navigator) navigator.mediaSession.metadata = new MediaMetadata({ title: 'Rest timer running', artist: 'Workout' });
    } catch (e) {}
  }
  function stopKeepAlive() { if (audio) audio.pause(); }
  function startRest(secs, label) {
    rest = { endAt: Date.now() + secs * 1000, total: secs, label };
    store.set('rest', rest);
    keepAlive();
    clearInterval(tick); tick = setInterval(onTick, 250);
    drawRest();
  }
  function stopRest() { rest = null; store.set('rest', null); clearInterval(tick); drawRest(); }
  function onTick() {
    if (!rest) return;
    if (Date.now() >= rest.endAt) {
      const label = rest.label; rest = null; store.set('rest', null); clearInterval(tick);
      alertBuzz('Rest is over', label);
      drawRest(true);
      setTimeout(() => { if (!rest && !mobRun) stopKeepAlive(); }, 3000);
    } else drawRest();
  }
  async function alertBuzz(title, body) {
    try { navigator.vibrate && navigator.vibrate(VIBE); } catch (e) {}
    if (document.hidden && 'Notification' in window && Notification.permission === 'granted') {
      try {
        const reg = await navigator.serviceWorker.ready;
        reg.showNotification(title, { body, tag: 'rest', renotify: true, vibrate: VIBE, icon: new URL('icons/icon-192.png', location.href).href });
      } catch (e) {}
    }
  }
  function askNotify() { if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission(); }
  async function applyWake() {
    if (!settings.keepAwake || !('wakeLock' in navigator)) return;
    try { wake = await navigator.wakeLock.request('screen'); } catch (e) {}
  }
  function releaseWake() { if (wake) { wake.release(); wake = null; } }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { if (current) applyWake(); onTick(); } });
  const mmss = s => Math.floor(s / 60) + ':' + String(Math.max(0, s % 60)).padStart(2, '0');
  function drawRest(over) {
    const bar = $('#restbar');
    if (!bar) return;
    if (!rest && !over) { bar.hidden = true; return; }
    bar.hidden = false;
    if (over) { bar.className = 'restbar over'; bar.innerHTML = `<div class="rt-l">Go</div><div class="rt-n">${esc(lastRestLabel)}</div><button data-act="restClose" class="btn">OK</button>`; return; }
    lastRestLabel = rest.label;
    const left = Math.ceil((rest.endAt - Date.now()) / 1000), pct = 100 * (1 - left / rest.total);
    bar.className = 'restbar';
    bar.innerHTML = `<div class="rt-prog" style="width:${pct}%"></div><div class="rt-l">Rest</div><div class="rt-t">${mmss(left)}</div>
      <button data-act="restAdj" data-v="-15" class="btn sm">−15</button><button data-act="restAdj" data-v="15" class="btn sm">+15</button><button data-act="restSkip" class="btn sm">Skip</button>`;
  }
  let lastRestLabel = '';

  // Mobility hold timer: runs through each hold (and each side), buzzes at the end of every hold.
  let mobRun = null;
  function startMob(i) {
    const m = current.mob[i], t = parseSR(m.sr);
    const holds = [];
    for (let s = 1; s <= t.sets; s++) (t.side ? ['left', 'right'] : ['']).forEach(side => holds.push(`Set ${s}${side ? ', ' + side : ''}`));
    mobRun = { i, holds, k: 0, secs: t.secs, endAt: Date.now() + t.secs * 1000 };
    keepAlive(); clearInterval(mobTickId); mobTickId = setInterval(mobTick, 250); render();
  }
  function mobTick() {
    if (!mobRun) return;
    const el = $('#mobt');
    const left = Math.ceil((mobRun.endAt - Date.now()) / 1000);
    if (left <= 0) {
      mobRun.k++;
      if (mobRun.k >= mobRun.holds.length) {
        current.mob[mobRun.i].done = true; save();
        alertBuzz('Stretch done', current.mob[mobRun.i].name);
        mobRun = null; clearInterval(mobTickId); render(); setTimeout(() => { if (!rest && !mobRun) stopKeepAlive(); }, 3000); return;
      }
      try { navigator.vibrate && navigator.vibrate([300, 150, 300]); } catch (e) {}
      if (document.hidden) alertBuzz('Switch', mobRun.holds[mobRun.k]);
      mobRun.endAt = Date.now() + mobRun.secs * 1000 + 3000; // 3 s to switch
      render(); return;
    }
    if (el) el.textContent = `${mobRun.holds[mobRun.k]} · ${mmss(Math.min(left, mobRun.secs))}`;
  }

  // ---------- rendering ----------
  let toastT = null;
  function toast(msg) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 3500); }
  const fig = name => window.Figures.svgFor(name);
  function safetyHTML() {
    // Show every rule except the training-method ones, so personal notes from the sheet appear here.
    const skip = ['Effort', 'Progression', 'Stall', 'Schedule', 'Warm-up', 'Mobility test'];
    const rs = plan.rules.filter(r => !skip.includes(r.key));
    if (!rs.length) return '';
    return `<div class="card safety"><h3>Before you start</h3>${rs.map(r => `<p><b>${esc(r.key)}:</b> ${esc(r.text)}</p>`).join('')}</div>`;
  }
  function homeHTML() {
    const w = week(), ph = plan.block.find(b => b.week === w);
    const nd = nextDay(), pending = history.filter(s => !s.synced).length;
    let h = `<header class="top"><h1>Workout</h1><div class="sub">${esc(plan.title)}</div></header>`;
    if (current) h += `<button class="btn big primary" data-act="resume">Resume Day ${esc(current.day)}</button>`;
    h += `<div class="card"><div class="row between"><button class="btn sm" data-act="week" data-v="-1">−</button>
      <div class="center"><div class="wk">Week ${w}</div><div class="muted">${ph ? esc(ph.phase + ': ' + ph.what) : ''}</div></div>
      <button class="btn sm" data-act="week" data-v="1">+</button></div></div>`;
    plan.order.forEach(k => {
      const d = plan.days[k];
      h += `<button class="btn big day ${k === nd ? 'primary' : ''}" data-act="start" data-day="${k}"><span class="dk">Day ${k}</span><span class="dt">${esc(d.title)}</span>${k === nd ? '<span class="tag">Next up</span>' : ''}</button>`;
    });
    if (pending || syncMsg) h += `<div class="card warn"><p>${pending ? `${pending} session${pending > 1 ? 's' : ''} not saved to the sheet yet.` : ''} ${esc(syncMsg)}</p>${settings.url ? '<button class="btn" data-act="sync">Save to sheet now</button>' : '<button class="btn" data-act="go" data-v="settings">Connect sheet</button>'}</div>`;
    if (!fromSheet) h += `<div class="card muted"><p>Using the built-in copy of your plan. Connect your sheet in Settings to load the latest plan, your past results and your health notes.</p></div>`;
    h += safetyHTML();
    return h;
  }
  function liftHTML(it, i) {
    const t = parseSR(it.sr), e = entriesFor(it.name)[0], v = verdict(it);
    const opts = plan.options[it.slot] || [];
    const last = e ? `${esc(e.load)} kg × ${e.reps.join(', ')} <span class="muted">(${esc(e.date)})</span>` : (it.planLast ? esc(it.planLast) : '<span class="muted">No result yet</span>');
    const unit = t.side ? 'reps/side' : 'reps';
    let h = `<section class="card ex ${it.skipped ? 'skipped' : ''}" id="ex${i}">
      <div class="exhead"><div class="figbox">${fig(it.name)}</div><div class="exinfo"><div class="slot">${esc(it.slot)}</div><h3>${esc(it.name)}</h3>
      <div class="target">${esc(it.sr)} · rest ${esc(it.rest)} · ${esc(it.effort)}</div></div></div>
      <p class="cue">${esc(it.cue)}</p>
      <div class="last"><b>Last:</b> ${last}</div>
      ${v ? `<div class="flag ${v.cls}">${esc(v.text)}</div>` : ''}
      <div class="muted small">Move up when: ${esc(it.up)}</div>`;
    if (!it.skipped) {
      h += `<div class="sets"><div class="sethead"><span>Set</span><span>${isBW(it.name) ? '+kg' : 'kg'}</span><span>${unit}</span><span></span></div>`;
      it.sets.forEach((s, k) => {
        const ph = e && e.reps[k] ? e.reps[k] : (t.max ? t.min + '-' + t.max : '');
        h += `<div class="set ${s.done ? 'done' : ''}"><span class="sn">${k + 1}</span>
          <input inputmode="decimal" placeholder="${isBW(it.name) ? 'BW' : 'kg'}" value="${esc(s.kg)}" data-in="kg" data-i="${i}" data-k="${k}">
          <input inputmode="numeric" placeholder="${esc(ph)}" value="${esc(s.reps)}" data-in="reps" data-i="${i}" data-k="${k}">
          <button class="btn chk ${s.done ? 'on' : ''}" data-act="setDone" data-i="${i}" data-k="${k}" aria-label="Set done">✓</button></div>`;
      });
      h += `</div><div class="row gap"><button class="btn" data-act="addSet" data-i="${i}">+ Set</button><button class="btn" data-act="delSet" data-i="${i}">− Set</button>
        <button class="btn" data-act="skip" data-i="${i}">Skip</button>${opts.length > 1 ? `<button class="btn" data-act="swap" data-i="${i}">Swap</button>` : ''}</div>
        <div class="rir"><span>Final RIR</span>${[0, 1, 2, 3, 4].map(n => `<button class="chip ${String(it.rir) === String(n) ? 'on' : ''}" data-act="rir" data-i="${i}" data-v="${n}">${n}</button>`).join('')}</div>
        <input class="note" placeholder="Notes for this exercise" value="${esc(it.notes)}" data-in="notes" data-i="${i}">`;
    } else h += `<div class="row gap"><button class="btn" data-act="skip" data-i="${i}">Undo skip</button></div>`;
    if (swapOpen === i) {
      h += `<div class="swaps">${opts.map(o => `<button class="btn ${o.name === it.name ? 'primary' : ''}" data-act="pick" data-i="${i}" data-v="${esc(o.name)}">${esc(o.name)} <span class="muted">${esc(o.sr)}</span></button>`).join('')}</div>`;
    }
    return h + '</section>';
  }
  let swapOpen = null;
  function sessionHTML() {
    const s = current;
    let h = `<header class="top"><button class="btn sm" data-act="go" data-v="home">‹</button><div><h1>Day ${esc(s.day)}</h1><div class="sub">${esc(s.title)} · Week ${s.week}</div></div></header>`;
    h += `<h2>Warm-up</h2>`;
    s.warm.forEach((w, i) => {
      h += `<button class="card wu ${w.done ? 'done' : ''}" data-act="warm" data-i="${i}"><div class="figbox sm">${fig(w.name)}</div><div class="exinfo"><h3>${esc(w.name)}</h3><div class="target">${esc(w.sr)}</div><div class="muted small">${esc(w.cue)}</div></div><span class="tick">${w.done ? '✓' : ''}</span></button>`;
    });
    h += `<h2>Workout</h2>` + s.items.map(liftHTML).join('');
    h += `<h2>${esc(plan.mobilityTitle || 'Mobility')}</h2>`;
    s.mob.forEach((m, i) => {
      const t = parseSR(m.sr), running = mobRun && mobRun.i === i;
      h += `<section class="card mob ${m.done ? 'done' : ''}"><div class="exhead"><div class="figbox sm">${fig(m.name)}</div><div class="exinfo"><h3>${esc(m.name)}</h3><div class="target">${esc(m.sr)}</div><div class="muted small">${esc(m.cue)}</div></div></div>
        ${running ? `<div class="mobt" id="mobt">${esc(mobRun.holds[mobRun.k])}</div><button class="btn" data-act="mobStop">Stop</button>`
          : `<div class="row gap">${t.timed ? `<button class="btn primary" data-act="mobStart" data-i="${i}">Start ${t.secs} s timer</button>` : ''}<button class="btn" data-act="mobDone" data-i="${i}">${m.done ? 'Done ✓' : 'Mark done'}</button></div>`}</section>`;
    });
    h += `<h2>Finish</h2><div class="card"><textarea placeholder="How did it feel? Any symptoms?" data-in="snotes">${esc(s.notes)}</textarea>
      <button class="btn big primary" data-act="finish">Finish and save</button><button class="btn danger" data-act="discard">Discard session</button></div>`;
    h += safetyHTML();
    return h;
  }
  function historyHTML() {
    let h = `<header class="top"><h1>History</h1></header>`;
    if (!history.length) return h + '<div class="card muted"><p>No sessions yet.</p></div>';
    history.slice().reverse().forEach(s => {
      const open = openHist === s.id;
      h += `<div class="card"><button class="rowbtn" data-act="hist" data-v="${esc(s.id)}"><b>${esc(s.date)} · Day ${esc(s.day)}</b> <span class="tag ${s.synced ? 'ok' : ''}">${s.synced ? 'In sheet' : 'Not saved yet'}</span></button>`;
      if (open) {
        h += '<ul class="sum">' + s.items.map(it => {
          if (it.skipped) return `<li>${esc(it.name)}: skipped</li>`;
          const d = it.sets.filter(x => x.done);
          return d.length ? `<li>${esc(it.name)}: ${esc(loadText(d, it.name))} kg × ${d.map(x => esc(x.reps)).join(', ')}${it.rir !== '' ? ' · RIR ' + esc(it.rir) : ''}</li>` : '';
        }).join('') + '</ul>';
        if (s.notes) h += `<p class="muted">${esc(s.notes)}</p>`;
        if (!s.synced) h += `<button class="btn danger sm" data-act="delHist" data-v="${esc(s.id)}">Delete</button>`;
      }
      h += '</div>';
    });
    return h;
  }
  function settingsHTML() {
    const perm = 'Notification' in window ? Notification.permission : 'unsupported';
    return `<header class="top"><h1>Settings</h1></header>
      <div class="card"><h3>Google Sheet</h3>
        <label>Web app URL<input data-set="url" value="${esc(settings.url)}" placeholder="https://script.google.com/macros/s/.../exec"></label>
        <label>Token<input data-set="token" value="${esc(settings.token)}" placeholder="The TOKEN you set in Apps Script"></label>
        <div class="row gap"><button class="btn primary" data-act="test">Connect and load</button><button class="btn" data-act="sync">Save sessions now</button></div>
        <p class="muted small">${fromSheet ? 'Plan loaded from your sheet.' : 'Not connected yet. Using the built-in copy of your plan.'} The URL and token stay on this phone only.</p></div>
      <div class="card"><h3>Week</h3><p class="muted small">Leave on "From sheet" to use the Current week cell in your Plan tab.</p>
        <div class="row gap"><button class="btn ${settings.week ? '' : 'primary'}" data-act="weekAuto">From sheet (${plan.week})</button></div></div>
      <div class="card"><h3>Rest alerts</h3>
        <p class="muted small">Alerts vibrate only. With the screen off, the app shows a notification that vibrates. Notifications: <b>${esc(perm)}</b>.</p>
        <div class="row gap"><button class="btn" data-act="perm">Allow notifications</button><button class="btn" data-act="testBuzz">Test in 10 s</button></div>
        <label class="toggle"><input type="checkbox" data-set="keepAwake" ${settings.keepAwake ? 'checked' : ''}> Keep the screen on during a workout</label></div>
      <div class="card"><h3>Backup</h3><button class="btn" data-act="export">Download my sessions (JSON)</button></div>`;
  }
  function render() {
    const main = $('#main');
    main.innerHTML = view === 'session' && current ? sessionHTML() : view === 'history' ? historyHTML() : view === 'settings' ? settingsHTML() : homeHTML();
    document.querySelectorAll('nav [data-v]').forEach(b => b.classList.toggle('on', b.dataset.v === view || (view === 'session' && b.dataset.v === 'home')));
    drawRest();
  }

  // ---------- events ----------
  document.addEventListener('input', e => {
    const t = e.target;
    if (t.dataset.in && current) {
      const it = current.items[+t.dataset.i];
      if (t.dataset.in === 'kg' || t.dataset.in === 'reps') it.sets[+t.dataset.k][t.dataset.in] = t.value.trim().replace(',', '.');
      if (t.dataset.in === 'notes') it.notes = t.value;
      if (t.dataset.in === 'snotes') current.notes = t.value;
      save();
    }
    if (t.dataset.set) {
      settings[t.dataset.set] = t.type === 'checkbox' ? t.checked : t.value.trim();
      save();
    }
  });
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const a = b.dataset.act, i = +b.dataset.i, v = b.dataset.v;
    const it = current && !isNaN(i) ? current.items[i] : null;
    switch (a) {
      case 'go': view = v; render(); window.scrollTo(0, 0); break;
      case 'resume': view = 'session'; render(); break;
      case 'start':
        if (current && !confirm('A session is already open. Start a new one and drop it?')) return;
        startSession(b.dataset.day); break;
      case 'week': settings.week = Math.max(1, Math.min(8, week() + +v)); save(); render(); break;
      case 'weekAuto': settings.week = null; save(); render(); break;
      case 'warm': current.warm[i].done = !current.warm[i].done; save(); render(); break;
      case 'setDone': {
        const s = it.sets[+b.dataset.k];
        if (!s.done && !(+s.reps > 0)) {
          const f = $(`[data-in=reps][data-i="${i}"][data-k="${b.dataset.k}"]`);
          toast('Type your reps first'); if (f) { f.classList.add('need'); f.focus(); }
          return;
        }
        s.done = !s.done;
        // Carry this weight forward to later sets that are still empty.
        if (s.done && s.kg) it.sets.slice(+b.dataset.k + 1).forEach(x => { if (!x.done && !x.kg) x.kg = s.kg; });
        save();
        if (s.done) {
          const nextIdx = it.sets.findIndex(x => !x.done);
          let label;
          if (nextIdx >= 0) label = `${it.name}: set ${nextIdx + 1}`;
          else { const nx = current.items.slice(i + 1).find(x => !x.skipped); label = nx ? `Next: ${nx.name}` : 'Next: mobility'; }
          startRest(parseRest(it.rest), label);
        }
        render(); break;
      }
      case 'addSet': { const l = it.sets[it.sets.length - 1] || { kg: '' }; it.sets.push({ kg: l.kg, reps: '', done: false }); save(); render(); break; }
      case 'delSet': if (it.sets.length > 1) { it.sets.pop(); save(); render(); } break;
      case 'skip': it.skipped = !it.skipped; save(); render(); break;
      case 'swap': swapOpen = swapOpen === i ? null : i; render(); break;
      case 'pick': {
        const o = plan.options[it.slot].find(x => x.name === v);
        swaps[it.slot] = v; current.items[i] = makeLift(o); swapOpen = null; save(); render(); break;
      }
      case 'rir': it.rir = String(it.rir) === v ? '' : v; save(); render(); break;
      case 'restAdj': if (rest) { rest.endAt += +v * 1000; rest.total = Math.max(rest.total, Math.ceil((rest.endAt - Date.now()) / 1000)); drawRest(); } break;
      case 'restSkip': stopRest(); stopKeepAlive(); break;
      case 'restClose': $('#restbar').hidden = true; break;
      case 'mobStart': if (mobRun) return; startMob(i); break;
      case 'mobStop': mobRun = null; clearInterval(mobTickId); if (!rest) stopKeepAlive(); render(); break;
      case 'mobDone': current.mob[i].done = !current.mob[i].done; save(); render(); break;
      case 'finish': finishSession(); break;
      case 'discard': if (confirm('Discard this session? Nothing will be saved.')) { current = null; stopRest(); stopKeepAlive(); releaseWake(); save(); view = 'home'; render(); } break;
      case 'sync': syncNow(true); break;
      case 'test': loadSheet(true); break;
      case 'perm': if ('Notification' in window) Notification.requestPermission().then(() => render()); break;
      case 'testBuzz': keepAlive(); startRest(10, 'Test alert'); toast('Turn the screen off now. It should vibrate in 10 seconds.'); break;
      case 'hist': openHist = openHist === v ? null : v; render(); break;
      case 'delHist': if (confirm('Delete this session from the phone?')) { history = history.filter(s => s.id !== v); save(); render(); } break;
      case 'export': {
        const url = URL.createObjectURL(new Blob([JSON.stringify(history, null, 1)], { type: 'application/json' }));
        const l = document.createElement('a'); l.href = url; l.download = 'workout-sessions.json'; l.click(); break;
      }
    }
  });

  // ---------- start ----------
  // Android back button: go back to the start screen instead of closing the app.
  window.history.replaceState({ v: 'root' }, '');
  window.history.pushState({ v: 'app' }, '');
  window.addEventListener('popstate', () => {
    if (view !== 'home') { view = 'home'; render(); window.scrollTo(0, 0); }
    window.history.pushState({ v: 'app' }, '');
  });
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
  render();
  const savedRest = store.get('rest', null);
  if (savedRest && current) {
    if (savedRest.endAt > Date.now()) { rest = savedRest; tick = setInterval(onTick, 250); drawRest(); }
    else store.set('rest', null);
  }
  loadSheet(false).then(() => syncNow());
})();
