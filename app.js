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
  let custom = store.get('custom', {});   // your own exercise list per day, if you edited it
  let body = store.get('body', []);       // body weight log [{id, date, kg, synced}]
  let view = current ? 'session' : 'home';
  let openHist = null;
  const save = () => { store.set('settings', settings); store.set('history', history); store.set('current', current); store.set('swaps', swaps); store.set('custom', custom); store.set('body', body); };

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
  const phaseOf = w => plan.block.find(b => b.week === w) || null;
  const isDeload = w => /deload/i.test((phaseOf(w) || {}).phase || '');
  // Mobility test weeks, from the block ("Mobility test" in a week's note) or the Mobility test rule ("Weeks 1, 4, 8").
  function testWeeks() {
    const ws = plan.block.filter(b => /mobility test/i.test(b.what)).map(b => b.week);
    const r = plan.rules.find(x => /mobility test/i.test(x.key));
    const m = r && r.text.match(/weeks?\s+([\d,\s&and]+)/i);
    if (m) (m[1].match(/\d+/g) || []).forEach(n => ws.push(+n));
    return [...new Set(ws)];
  }
  const dayItems = key => (custom[key] && custom[key].length ? custom[key] : plan.days[key].items);
  // Every exercise the plan knows, for adding one to a day.
  function catalog() {
    const seen = {}, out = [];
    const add = it => { if (it && it.name && !seen[it.name]) { seen[it.name] = 1; out.push(it); } };
    plan.order.forEach(k => plan.days[k].items.forEach(add));
    Object.values(plan.options).forEach(list => list.forEach(add));
    return out;
  }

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
      const kg = numKg(r[4]);
      map[date + '|' + name] = { date, load: r[4], reps, kg, vol: kg * reps.reduce((a, b) => a + b, 0), e1: e1rm(kg, Math.max(...reps)), sheet: true };
    });
    history.forEach(s => (s.items || []).forEach(it => {
      if (it.name !== name || it.skipped || it.type !== 'lift') return;
      const done = it.sets.filter(x => x.done && +x.reps > 0);
      if (!done.length) return;
      const kgs = done.map(x => numKg(x.kg));
      map[s.date + '|' + name] = { date: s.date, load: loadText(done, name), reps: done.map(x => +x.reps), kg: Math.max(...kgs),
        vol: done.reduce((a, x, k) => a + kgs[k] * +x.reps, 0), e1: Math.max(...done.map((x, k) => e1rm(kgs[k], +x.reps))), sid: s.id };
    }));
    return Object.values(map).sort((a, b) => (a.date < b.date ? 1 : -1));
  }
  // "BW+20" -> 20, "40/42.5" -> 42.5, "BW" -> 0
  function numKg(v) { const n = String(v || '').replace(/,/g, '.').match(/\d+(\.\d+)?/g); return n ? Math.max(...n.map(Number)) : 0; }
  // Estimated one-rep max (Epley). Only for sets of 12 reps or fewer, where it is a fair guess.
  const e1rm = (kg, reps) => (kg > 0 && reps > 0 && reps <= 12 ? Math.round(kg * (1 + reps / 30) * 10) / 10 : 0);
  const SPECIAL = /^(warm-up|mobility|mobility test|session|body weight)$/i;
  function exerciseNames() {
    const set = new Set();
    remoteLog.slice(1).forEach(r => { if (r && r[3] && !SPECIAL.test(r[3]) && r.slice(5, 9).join('').trim()) set.add(r[3]); });
    history.forEach(s => (s.items || []).forEach(it => { if (!it.skipped && it.sets && it.sets.some(x => x.done)) set.add(it.name); }));
    return [...set].sort();
  }
  function bests(name, exceptSid) {
    const e = entriesFor(name).filter(x => !exceptSid || x.sid !== exceptSid);
    const b = { kg: 0, kgReps: 0, e1: 0, vol: 0, reps: 0 };
    e.forEach(x => {
      if (x.kg > b.kg || (x.kg === b.kg && Math.max(...x.reps) > b.kgReps)) { b.kg = x.kg; b.kgReps = Math.max(...x.reps); }
      b.e1 = Math.max(b.e1, x.e1); b.vol = Math.max(b.vol, x.vol); b.reps = Math.max(b.reps, ...x.reps);
    });
    b.n = e.length;
    return b;
  }
  function sessionPRs(s) {
    const out = [];
    s.items.forEach(it => {
      if (it.skipped || it.type !== 'lift') return;
      const done = it.sets.filter(x => x.done && +x.reps > 0);
      if (!done.length) return;
      const before = bests(it.name, s.id);
      if (!before.n) return; // first time: nothing to beat yet
      const kgs = done.map(x => numKg(x.kg)), top = Math.max(...kgs);
      const e1 = Math.max(...done.map((x, k) => e1rm(kgs[k], +x.reps)));
      const vol = done.reduce((a, x, k) => a + kgs[k] * +x.reps, 0);
      if (top > before.kg) out.push(`${it.name}: heaviest ever, ${top} kg`);
      else if (e1 > before.e1 && e1 > 0) out.push(`${it.name}: best estimated max, ${e1} kg`);
      else if (vol > before.vol && vol > 0) out.push(`${it.name}: most volume, ${Math.round(vol)} kg`);
      else if (!top && Math.max(...done.map(x => +x.reps)) > before.reps) out.push(`${it.name}: most reps, ${Math.max(...done.map(x => +x.reps))}`);
    });
    return out;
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
  function makeLift(it, deload) {
    const t = parseSR(it.sr), e = entriesFor(it.name)[0];
    let kg = e ? String(e.load).split('/').pop().replace(/^BW\+?/i, '') : '';
    let n = t.sets || 3;
    if (deload) {
      // Deload week: half the sets, 10% lighter (rounded to 0.5 kg).
      n = Math.max(1, Math.ceil(n / 2));
      if (+kg > 0) kg = String(Math.round(+kg * 0.9 * 2) / 2);
    }
    return { type: 'lift', slot: it.slot, name: it.name, sr: it.sr, rest: it.rest, effort: it.effort, up: it.up, cue: it.cue, planLast: it.last,
      sets: Array.from({ length: n }, () => ({ kg, reps: '', done: false })), rir: '', notes: '', skipped: false };
  }
  function startSession(key) {
    const d = plan.days[key];
    current = {
      id: key + '-' + Date.now().toString(36), date: today(), week: week(), day: key, title: d.title, started: Date.now(), notes: '',
      warm: d.warmups.map(w => ({ name: w.name, sr: w.sr, cue: w.cue, done: false })),
      items: dayItems(key).map(i => makeLift(effective(i), isDeload(week()))),
      deload: isDeload(week()), mtest: testWeeks().includes(week()) ? { toe: '', left: '', right: '' } : null,
      mob: plan.mobility.map(m => ({ name: m.name, sr: m.sr, cue: m.cue, done: false })),
    };
    save(); view = 'session'; askNotify(); applyWake(); render(); window.scrollTo(0, 0);
  }
  function finishSession() {
    current.ended = Date.now(); current.synced = false;
    current.prs = sessionPRs(current);
    summaryId = current.id;
    history.push(current); current = null; stopRest(); stopKeepAlive(); save(); releaseWake();
    view = 'summary'; render(); window.scrollTo(0, 0); syncNow();
  }
  let summaryId = null;
  function stats(s) {
    let sets = 0, vol = 0, ex = 0;
    s.items.forEach(it => {
      if (it.skipped) return;
      const d = it.sets.filter(x => x.done);
      if (d.length) ex++;
      sets += d.length; d.forEach(x => { vol += numKg(x.kg) * (+x.reps || 0); });
    });
    const mins = s.ended && s.started ? Math.round((s.ended - s.started) / 60000) : 0;
    return { sets, vol: Math.round(vol), ex, mins };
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
    const mt = s.mtest;
    if (mt && (mt.toe !== '' || mt.left !== '' || mt.right !== '')) {
      const parts = [];
      if (mt.toe !== '') parts.push(`Toe touch ${mt.toe} cm`);
      if (mt.left !== '' || mt.right !== '') parts.push(`back reach left ${mt.left || '-'} cm, right ${mt.right || '-'} cm`);
      rows.push(base.concat(['Mobility test', '', '', '', '', '', '', parts.join('; ')]));
    }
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
    if (!todo.length && !body.some(x => !x.synced)) { if (show) toast('Everything is saved to the sheet'); return; }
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
    for (const bw of body.filter(x => !x.synced)) {
      if (!settings.url || !navigator.onLine) break;
      try {
        const d = await api('POST', { id: bw.id, rows: [[bw.date, week(), '', 'Body weight', bw.kg, '', '', '', '', '', '']] });
        if (!d.ok) throw new Error(d.error || 'Sheet said no');
        bw.synced = true; save();
      } catch (e) { break; }
    }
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
  // The service worker keeps its own timer, so the alert still comes when Android pauses the page with the screen off.
  let swAlarms = false;
  function swPost(msg) {
    try {
      const c = navigator.serviceWorker && navigator.serviceWorker.controller;
      if (!c) return false;
      c.postMessage(msg); swAlarms = true; return true;
    } catch (e) { return false; }
  }
  const setAlarms = (key, list) => swPost({ type: 'alarms', key, list, icon: new URL('icons/icon-192.png', location.href).href, vibrate: VIBE });
  function restAlarm() { setAlarms('rest', rest ? [{ at: rest.endAt, title: 'Rest is over', body: rest.label }] : []); }
  function startRest(secs, label) {
    rest = { endAt: Date.now() + secs * 1000, total: secs, label };
    store.set('rest', rest); restAlarm();
    keepAlive();
    clearInterval(tick); tick = setInterval(onTick, 250);
    drawRest();
  }
  function stopRest() { rest = null; store.set('rest', null); clearInterval(tick); restAlarm(); drawRest(); }
  function onTick() {
    if (!rest) return;
    if (Date.now() >= rest.endAt) {
      const label = rest.label; rest = null; store.set('rest', null); clearInterval(tick);
      alertBuzz('Rest is over', label, true);
      drawRest(true);
      setTimeout(() => { if (!rest && !mobRun) stopKeepAlive(); }, 3000);
    } else drawRest();
  }
  async function alertBuzz(title, body, swHandles) {
    try { navigator.vibrate && navigator.vibrate(VIBE); } catch (e) {}
    // When the service worker has the alarm, it shows the notification itself.
    if (swHandles && swAlarms) return;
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
    const t0 = Date.now(), ends = holds.map((_, k) => t0 + (k + 1) * t.secs * 1000 + k * 3000); // 3 s to switch
    mobRun = { i, holds, k: 0, secs: t.secs, ends, endAt: ends[0] };
    setAlarms('mob', ends.map((at, k) => k < ends.length - 1 ? { at, title: 'Switch', body: holds[k + 1] } : { at, title: 'Stretch done', body: m.name }));
    keepAlive(); clearInterval(mobTickId); mobTickId = setInterval(mobTick, 250); render();
  }
  function mobTick() {
    if (!mobRun) return;
    const el = $('#mobt');
    const left = Math.ceil((mobRun.endAt - Date.now()) / 1000);
    if (left <= 0) {
      // Catch up if the page was paused through more than one hold.
      while (mobRun.k < mobRun.ends.length && Date.now() >= mobRun.ends[mobRun.k]) mobRun.k++;
      if (mobRun.k >= mobRun.holds.length) {
        current.mob[mobRun.i].done = true; save();
        alertBuzz('Stretch done', current.mob[mobRun.i].name, true);
        mobRun = null; clearInterval(mobTickId); render(); setTimeout(() => { if (!rest && !mobRun) stopKeepAlive(); }, 3000); return;
      }
      try { navigator.vibrate && navigator.vibrate([300, 150, 300]); } catch (e) {}
      if (document.hidden && !swAlarms) alertBuzz('Switch', mobRun.holds[mobRun.k]);
      mobRun.endAt = mobRun.ends[mobRun.k];
      render(); return;
    }
    if (el) el.textContent = `${mobRun.holds[mobRun.k]} · ${mmss(Math.min(left, mobRun.secs))}`;
  }

  // ---------- rendering ----------
  let toastT = null;
  function toast(msg) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 3500); }
  const fig = name => window.Figures.svgFor(name);
  const fmt = n => (Math.round(n * 10) / 10).toLocaleString('en-US');
  const shortDate = d => { const p = String(d).split('-'); return p.length === 3 ? `${+p[2]} ${MONTHS[+p[1] - 1]}` : d; };
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  // Small line chart. pts: [{x: label, y: number}] oldest first.
  function lineChart(pts, unit, cls) {
    if (pts.length < 2) return `<p class="muted small">${pts.length ? 'One result so far. The chart starts after the second.' : 'No results yet.'}</p>`;
    const W = 320, H = 130, L = 34, R = 8, T = 10, B = 22;
    const ys = pts.map(p => p.y), lo = Math.min(...ys), hi = Math.max(...ys), pad = (hi - lo) * 0.15 || 1;
    const y0 = lo - pad, y1 = hi + pad;
    const X = i => L + (i * (W - L - R)) / (pts.length - 1), Y = v => T + (1 - (v - y0) / (y1 - y0)) * (H - T - B);
    const path = pts.map((p, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)},${Y(p.y).toFixed(1)}`).join('');
    const area = path + `L${X(pts.length - 1).toFixed(1)},${H - B}L${L},${H - B}Z`;
    const ticks = [lo, hi].map(v => `<text x="${L - 4}" y="${Y(v) + 4}" text-anchor="end">${fmt(v)}</text><line class="grid" x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}"/>`).join('');
    const xl = [0, pts.length - 1].map(i => `<text x="${X(i)}" y="${H - 6}" text-anchor="${i ? 'end' : 'start'}">${esc(shortDate(pts[i].x))}</text>`).join('');
    const dots = pts.map((p, i) => `<circle cx="${X(i).toFixed(1)}" cy="${Y(p.y).toFixed(1)}" r="3"/>`).join('');
    return `<svg class="chart ${cls || ''}" viewBox="0 0 ${W} ${H}" role="img" aria-label="chart in ${esc(unit)}">${ticks}<path class="area" d="${area}"/><path class="ln" d="${path}"/>${dots}${xl}</svg>`;
  }
  function barChart(pts) {
    const W = 320, H = 110, L = 8, R = 8, T = 14, B = 20, n = pts.length, max = Math.max(1, ...pts.map(p => p.y));
    const bw = (W - L - R) / n;
    return `<svg class="chart bars" viewBox="0 0 ${W} ${H}" role="img" aria-label="bar chart">${pts.map((p, i) => {
      const h = (p.y / max) * (H - T - B), x = L + i * bw;
      return `<rect x="${(x + 3).toFixed(1)}" y="${(H - B - h).toFixed(1)}" width="${(bw - 6).toFixed(1)}" height="${h.toFixed(1)}" rx="3" class="${p.on ? 'on' : ''}"/>` +
        (p.y ? `<text x="${(x + bw / 2).toFixed(1)}" y="${(H - B - h - 3).toFixed(1)}" text-anchor="middle">${fmt(p.y)}</text>` : '') +
        `<text x="${(x + bw / 2).toFixed(1)}" y="${H - 6}" text-anchor="middle">${esc(p.x)}</text>`;
    }).join('')}</svg>`;
  }
  // All training days, from this phone and from the sheet: {date: [{day, sid}]}
  function trainingDays() {
    const out = {};
    remoteLog.slice(1).forEach(r => {
      if (!r || !r[0] || !r[3] || /^body weight$/i.test(r[3])) return;
      const d = normDate(r[0]);
      out[d] = out[d] || [];
      if (!out[d].some(x => x.day === r[2])) out[d].push({ day: r[2] || '', sheet: true });
    });
    history.forEach(s => {
      out[s.date] = (out[s.date] || []).filter(x => !(x.sheet && x.day === s.day));
      out[s.date].push({ day: s.day, sid: s.id });
    });
    return out;
  }
  const mondayOf = d => { const x = new Date(d + 'T12:00:00'); const k = (x.getDay() + 6) % 7; x.setDate(x.getDate() - k); return x; };
  const iso = x => x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0');
  function bodyLog() {
    const map = {};
    remoteLog.slice(1).forEach(r => { if (r && /^body weight$/i.test(r[3] || '') && numKg(r[4])) map[normDate(r[0])] = numKg(r[4]); });
    body.forEach(b => { map[b.date] = +b.kg; });
    return Object.keys(map).sort().map(d => ({ x: d, y: map[d] }));
  }
  function safetyHTML() {
    // Show every rule except the training-method ones, so personal notes from the sheet appear here.
    const skip = ['Effort', 'Progression', 'Stall', 'Schedule', 'Warm-up', 'Mobility test'];
    const rs = plan.rules.filter(r => !skip.includes(r.key));
    if (!rs.length) return '';
    return `<div class="card safety"><h3>Before you start</h3>${rs.map(r => `<p><b>${esc(r.key)}:</b> ${esc(r.text)}</p>`).join('')}</div>`;
  }
  function blockHTML(w) {
    if (!plan.block.length) return '';
    const tw = testWeeks();
    return `<div class="block">${plan.block.map(b => `<button class="wkchip ph-${esc(String(b.phase).toLowerCase())} ${b.week === w ? 'on' : ''}" data-act="setWeek" data-v="${b.week}" aria-label="Week ${b.week}, ${esc(b.phase)}"><b>${b.week}</b><span>${esc(String(b.phase).length > 6 ? String(b.phase).slice(0, 4) : b.phase)}</span>${tw.includes(b.week) ? '<i>test</i>' : ''}</button>`).join('')}</div>`;
  }
  function homeHTML() {
    const w = week(), ph = phaseOf(w);
    const nd = nextDay(), pending = history.filter(s => !s.synced).length;
    const days = trainingDays(), mon = iso(mondayOf(today()));
    const thisWeek = Object.keys(days).filter(d => d >= mon).reduce((a, d) => a + days[d].length, 0);
    let h = `<header class="top"><h1>Workout</h1><div class="sub">${esc(plan.title)}</div></header>`;
    if (current) h += `<button class="btn big primary" data-act="resume">Resume Day ${esc(current.day)}</button>`;
    h += `<div class="card"><div class="row between"><button class="btn sm" data-act="week" data-v="-1" aria-label="Previous week">−</button>
      <div class="center"><div class="wk">Week ${w} of ${plan.block.length || 8}</div><div class="muted">${ph ? esc(ph.phase + ': ' + ph.what) : ''}</div></div>
      <button class="btn sm" data-act="week" data-v="1" aria-label="Next week">+</button></div>${blockHTML(w)}
      <div class="muted small wkcount">${thisWeek} of ${plan.order.length} sessions done this week</div></div>`;
    if (isDeload(w)) h += `<div class="card warn"><p><b>Deload week.</b> Sessions start with half the sets and about 10% less weight.</p></div>`;
    plan.order.forEach(k => {
      const d = plan.days[k];
      h += `<button class="btn big day ${k === nd ? 'primary' : ''}" data-act="start" data-day="${k}"><span class="dk">Day ${k}</span><span class="dt">${esc(d.title)} · ${dayItems(k).length} exercises</span>${k === nd ? '<span class="tag">Next up</span>' : ''}</button>`;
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
      <div class="last"><b>Last:</b> ${last}</div>${bestLine(it.name)}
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
        <button class="btn" data-act="skip" data-i="${i}">Skip</button>${opts.length > 1 ? `<button class="btn" data-act="swap" data-i="${i}">Swap</button>` : ''}<button class="btn" data-act="rmEx" data-i="${i}" aria-label="Remove from today">✕</button></div>
        <div class="rir"><span>Final RIR</span>${[0, 1, 2, 3, 4].map(n => `<button class="chip ${String(it.rir) === String(n) ? 'on' : ''}" data-act="rir" data-i="${i}" data-v="${n}">${n}</button>`).join('')}</div>
        <input class="note" placeholder="Notes for this exercise" value="${esc(it.notes)}" data-in="notes" data-i="${i}">`;
    } else h += `<div class="row gap"><button class="btn" data-act="skip" data-i="${i}">Undo skip</button></div>`;
    if (swapOpen === i) {
      h += `<div class="swaps">${opts.map(o => `<button class="btn ${o.name === it.name ? 'primary' : ''}" data-act="pick" data-i="${i}" data-v="${esc(o.name)}">${esc(o.name)} <span class="muted">${esc(o.sr)}</span></button>`).join('')}</div>`;
    }
    return h + '</section>';
  }
  let swapOpen = null;
  function bestLine(name) {
    const b = bests(name);
    if (!b.n || !b.kg) return '';
    return `<div class="muted small">Best: ${fmt(b.kg)} kg × ${b.kgReps}${b.e1 ? ` · est. max ${fmt(b.e1)} kg` : ''}</div>`;
  }
  let addOpen = false, addQ = '';
  function addPickerHTML(act) {
    const q = addQ.toLowerCase();
    const list = catalog().filter(c => !q || c.name.toLowerCase().includes(q)).slice(0, 25);
    return `<div class="card picker"><h3>Add an exercise</h3>
      <input data-in="addQ" placeholder="Search, or type a new name" value="${esc(addQ)}">
      <div class="swaps">${list.map(c => `<button class="btn" data-act="${act}" data-v="${esc(c.name)}">${esc(c.name)} <span class="muted">${esc(c.sr)}</span></button>`).join('')}
      ${addQ && !list.some(c => c.name.toLowerCase() === q) ? `<button class="btn primary" data-act="${act}" data-v="" data-new="1">Add "${esc(addQ)}" (3 x 8-12)</button>` : ''}</div>
      <button class="btn" data-act="addClose">Close</button></div>`;
  }
  function newItem(name) {
    const c = catalog().find(x => x.name === name);
    return c ? Object.assign({}, c) : { slot: 'Extra', name: addQ.trim(), sr: '3 x 8-12', rest: '90 s', effort: 'RIR 1-2', up: 'Top of the range, then add load', cue: '', last: '' };
  }
  function mtestHTML() {
    const m = current.mtest;
    if (!m) return '';
    const r = plan.rules.find(x => /mobility test/i.test(x.key));
    return `<h2>Mobility test</h2><div class="card"><p class="muted small">${esc(r ? r.text : 'Measure and write the gaps in cm.')}</p>
      <label>Toe touch gap (cm, negative = past the floor)<input inputmode="decimal" data-in="mt" data-k="toe" value="${esc(m.toe)}"></label>
      <div class="row gap"><label>Back reach left (cm)<input inputmode="decimal" data-in="mt" data-k="left" value="${esc(m.left)}"></label>
      <label>Back reach right (cm)<input inputmode="decimal" data-in="mt" data-k="right" value="${esc(m.right)}"></label></div></div>`;
  }
  function sessionHTML() {
    const s = current;
    const started = new Date(s.started), hm = String(started.getHours()).padStart(2, '0') + ':' + String(started.getMinutes()).padStart(2, '0');
    const doneSets = s.items.reduce((a, it) => a + (it.skipped ? 0 : it.sets.filter(x => x.done).length), 0);
    const allSets = s.items.reduce((a, it) => a + (it.skipped ? 0 : it.sets.length), 0);
    let h = `<header class="top"><button class="btn sm" data-act="go" data-v="home" aria-label="Back">‹</button><div><h1>Day ${esc(s.day)}</h1><div class="sub">${esc(s.title)} · Week ${s.week} · started ${hm}</div></div></header>
      <div class="prog"><div style="width:${allSets ? (100 * doneSets) / allSets : 0}%"></div></div><div class="muted small">${doneSets} of ${allSets} sets done</div>`;
    if (s.deload) h += `<div class="card warn"><p><b>Deload week:</b> half the sets and about 10% less weight are already filled in.</p></div>`;
    h += `<h2>Warm-up</h2>`;
    s.warm.forEach((w, i) => {
      h += `<button class="card wu ${w.done ? 'done' : ''}" data-act="warm" data-i="${i}"><div class="figbox sm">${fig(w.name)}</div><div class="exinfo"><h3>${esc(w.name)}</h3><div class="target">${esc(w.sr)}</div><div class="muted small">${esc(w.cue)}</div></div><span class="tick">${w.done ? '✓' : ''}</span></button>`;
    });
    h += `<h2>Workout</h2>` + s.items.map(liftHTML).join('');
    h += addOpen ? addPickerHTML('addEx') : `<button class="btn wide" data-act="addOpen">+ Add exercise</button>`;
    h += `<h2>${esc(plan.mobilityTitle || 'Mobility')}</h2>`;
    s.mob.forEach((m, i) => {
      const t = parseSR(m.sr), running = mobRun && mobRun.i === i;
      h += `<section class="card mob ${m.done ? 'done' : ''}"><div class="exhead"><div class="figbox sm">${fig(m.name)}</div><div class="exinfo"><h3>${esc(m.name)}</h3><div class="target">${esc(m.sr)}</div><div class="muted small">${esc(m.cue)}</div></div></div>
        ${running ? `<div class="mobt" id="mobt">${esc(mobRun.holds[mobRun.k])}</div><button class="btn" data-act="mobStop">Stop</button>`
          : `<div class="row gap">${t.timed ? `<button class="btn primary" data-act="mobStart" data-i="${i}">Start ${t.secs} s timer</button>` : ''}<button class="btn" data-act="mobDone" data-i="${i}">${m.done ? 'Done ✓' : 'Mark done'}</button></div>`}</section>`;
    });
    h += mtestHTML();
    h += `<h2>Finish</h2><div class="card"><textarea placeholder="How did it feel? Any symptoms?" data-in="snotes">${esc(s.notes)}</textarea>
      <button class="btn big primary" data-act="finish">Finish and save</button><button class="btn danger" data-act="discard">Discard session</button></div>`;
    h += safetyHTML();
    return h;
  }
  function summaryHTML() {
    const s = history.find(x => x.id === summaryId);
    if (!s) { view = 'home'; return homeHTML(); }
    const st = stats(s);
    let h = `<header class="top"><h1>Well done</h1><div class="sub">Day ${esc(s.day)} · ${esc(s.title)} · ${esc(shortDate(s.date))}</div></header>
      <div class="tiles"><div class="tile"><b>${st.mins}</b><span>min</span></div><div class="tile"><b>${st.sets}</b><span>${st.sets === 1 ? 'set' : 'sets'}</span></div>
      <div class="tile"><b>${fmt(st.vol)}</b><span>kg lifted</span></div><div class="tile"><b>${st.ex}</b><span>${st.ex === 1 ? 'exercise' : 'exercises'}</span></div></div>`;
    if ((s.prs || []).length) h += `<div class="card pr"><h3>New personal records</h3><ul class="sum">${s.prs.map(p => `<li>${esc(p)}</li>`).join('')}</ul></div>`;
    h += `<div class="card">${histDetail(s)}</div>`;
    h += `<div class="card ${s.synced ? '' : 'warn'}"><p>${s.synced ? 'Saved to your sheet.' : !settings.url ? 'Saved on this phone. Connect your sheet in Settings to save it there too.' : !navigator.onLine ? 'Saved on this phone. You are offline, so it goes to your sheet when you are back online.' : 'Saving to your sheet…'}</p></div>`;
    return h + `<button class="btn big primary done" data-act="go" data-v="home">Done</button>`;
  }
  function histDetail(s) {
    let h = '<ul class="sum">' + s.items.map(it => {
      if (it.skipped) return `<li>${esc(it.name)}: skipped</li>`;
      const d = it.sets.filter(x => x.done);
      return d.length ? `<li>${esc(it.name)}: ${esc(loadText(d, it.name))} kg × ${d.map(x => esc(x.reps)).join(', ')}${it.rir !== '' ? ' · RIR ' + esc(it.rir) : ''}</li>` : '';
    }).join('') + '</ul>';
    if (s.notes) h += `<p class="muted">${esc(s.notes)}</p>`;
    return h;
  }
  let calMonth = null;
  function calendarHTML(days) {
    const t = today();
    calMonth = calMonth || t.slice(0, 7);
    const [y, m] = calMonth.split('-').map(Number);
    const first = new Date(y, m - 1, 1), n = new Date(y, m, 0).getDate(), lead = (first.getDay() + 6) % 7;
    let cells = '';
    for (let i = 0; i < lead; i++) cells += '<span></span>';
    for (let d = 1; d <= n; d++) {
      const key = `${calMonth}-${String(d).padStart(2, '0')}`, ds = days[key] || [];
      cells += `<button class="cday ${ds.length ? 'has' : ''} ${key === t ? 'today' : ''} ${openDay === key ? 'sel' : ''}" data-act="calDay" data-v="${key}" ${ds.length ? '' : 'tabindex="-1"'}><b>${d}</b>${ds.length ? `<i>${esc(ds.map(x => x.day).join(''))}</i>` : ''}</button>`;
    }
    const count = Object.keys(days).filter(k => k.startsWith(calMonth)).reduce((a, k) => a + days[k].length, 0);
    return `<div class="card"><div class="row between"><button class="btn sm" data-act="cal" data-v="-1" aria-label="Previous month">‹</button>
      <div class="center"><b>${MONTHS[m - 1]} ${y}</b><div class="muted small">${count} session${count === 1 ? '' : 's'}</div></div>
      <button class="btn sm" data-act="cal" data-v="1" aria-label="Next month">›</button></div>
      <div class="cal"><span>M</span><span>T</span><span>W</span><span>T</span><span>F</span><span>S</span><span>S</span>${cells}</div></div>`;
  }
  let openDay = null;
  function sheetDayHTML(date) {
    const rows = remoteLog.slice(1).filter(r => r && normDate(r[0]) === date && r[3] && !/^body weight$/i.test(r[3]));
    if (!rows.length) return '';
    return `<div class="card"><b>${esc(shortDate(date))} · from your sheet</b><ul class="sum">${rows.map(r => {
      const reps = r.slice(5, 9).filter(x => String(x).trim()).join(', ');
      return `<li>${esc(r[3])}${r[4] ? ': ' + esc(r[4]) + (reps ? ' × ' + esc(reps) : '') : reps ? ': ' + esc(reps) : r[10] ? ': ' + esc(r[10]) : ''}</li>`;
    }).join('')}</ul></div>`;
  }
  function historyHTML() {
    let h = `<header class="top"><h1>History</h1></header>`;
    const days = trainingDays();
    h += calendarHTML(days);
    if (openDay) {
      const local = history.filter(s => s.date === openDay);
      if (!local.length) h += sheetDayHTML(openDay);
    }
    if (!history.length) return h + '<div class="card muted"><p>No sessions on this phone yet. Sessions from your sheet show as days in the calendar.</p></div>';
    history.slice().reverse().filter(s => !openDay || s.date === openDay).forEach(s => {
      const open = openHist === s.id;
      h += `<div class="card"><button class="rowbtn" data-act="hist" data-v="${esc(s.id)}"><b>${esc(shortDate(s.date))} · Day ${esc(s.day)}${(s.prs || []).length ? ' 🏆' : ''}</b> <span class="tag ${s.synced ? 'ok' : ''}">${s.synced ? 'In sheet' : 'Not saved yet'}</span></button>`;
      if (open) {
        const st = stats(s);
        h += `<p class="muted small">${st.mins ? st.mins + ' min · ' : ''}${st.sets} sets · ${fmt(st.vol)} kg lifted</p>` + histDetail(s);
        if ((s.prs || []).length) h += `<p class="small">Records: ${s.prs.map(esc).join('; ')}</p>`;
        if (!s.synced) h += `<button class="btn danger sm" data-act="delHist" data-v="${esc(s.id)}">Delete</button>`;
      }
      h += '</div>';
    });
    return h;
  }
  let progEx = null;
  function progressHTML() {
    let h = `<header class="top"><h1>Progress</h1></header>`;
    const days = trainingDays(), keys = Object.keys(days);
    const total = keys.reduce((a, k) => a + days[k].length, 0);
    // sessions per week, last 8 weeks
    const mon = mondayOf(today()), weeks = [];
    for (let i = 7; i >= 0; i--) { const a = new Date(mon); a.setDate(a.getDate() - 7 * i); const b = new Date(a); b.setDate(b.getDate() + 7); weeks.push([iso(a), iso(b)]); }
    const per = weeks.map(([a, b], i) => ({ x: i === 7 ? 'now' : shortDate(a).split(' ')[0], y: keys.filter(k => k >= a && k < b).reduce((s2, k) => s2 + days[k].length, 0), on: i === 7 }));
    let vol4 = 0; const cut = iso(new Date(Date.now() - 28 * 864e5));
    history.filter(x => x.date >= cut).forEach(x => { vol4 += stats(x).vol; });
    h += `<div class="tiles"><div class="tile"><b>${total}</b><span>sessions</span></div><div class="tile"><b>${per[7].y}</b><span>this week</span></div><div class="tile"><b>${fmt(Math.round(vol4))}</b><span>kg, 4 weeks</span></div></div>`;
    h += `<div class="card"><h3>Sessions per week</h3>${barChart(per)}<p class="muted small">Your plan has ${plan.order.length} sessions a week.</p></div>`;
    // exercise progress
    const names = exerciseNames();
    h += `<h2>Exercises</h2>`;
    if (!names.length) h += `<div class="card muted"><p>Finish a session, or connect your sheet, to see charts and records for each exercise.</p></div>`;
    else {
      if (!progEx || !names.includes(progEx)) progEx = names[0];
      h += `<div class="card"><select data-in="progEx" aria-label="Exercise">${names.map(n => `<option ${n === progEx ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>`;
      const e = entriesFor(progEx).slice().reverse(), b = bests(progEx);
      h += `<div class="tiles in"><div class="tile"><b>${b.kg ? fmt(b.kg) : '-'}</b><span>best kg${b.kg ? ' × ' + b.kgReps : ''}</span></div><div class="tile"><b>${b.e1 ? fmt(b.e1) : '-'}</b><span>est. max kg</span></div><div class="tile"><b>${b.vol ? fmt(Math.round(b.vol)) : '-'}</b><span>best volume</span></div></div>`;
      const hasKg = e.some(x => x.kg > 0);
      if (hasKg) {
        h += `<h3 class="ch">Top weight (kg)</h3>${lineChart(e.filter(x => x.kg > 0).map(x => ({ x: x.date, y: x.kg })), 'kg')}`;
        h += `<h3 class="ch">Volume per session (kg × reps)</h3>${lineChart(e.filter(x => x.vol > 0).map(x => ({ x: x.date, y: Math.round(x.vol) })), 'kg', 'alt')}`;
      } else h += `<h3 class="ch">Reps per session</h3>${lineChart(e.map(x => ({ x: x.date, y: x.reps.reduce((a, c) => a + c, 0) })), 'reps')}`;
      h += `<ul class="sum">${e.slice(-6).reverse().map(x => `<li>${esc(shortDate(x.date))}: ${esc(x.load || 'BW')} kg × ${x.reps.join(', ')}</li>`).join('')}</ul></div>`;
    }
    // body weight
    const bl = bodyLog(), lastBw = bl[bl.length - 1];
    h += `<h2>Body weight</h2><div class="card"><div class="row gap"><input inputmode="decimal" data-in="bw" placeholder="${lastBw ? fmt(lastBw.y) : 'kg'}" aria-label="Body weight in kg"><button class="btn primary" data-act="logBw">Log today</button></div>
      ${lineChart(bl.slice(-30), 'kg', 'alt')}${lastBw ? `<p class="muted small">Last: ${fmt(lastBw.y)} kg on ${esc(shortDate(lastBw.x))}${bl.length > 1 ? `, ${bl[bl.length - 1].y - bl[0].y >= 0 ? '+' : ''}${fmt(bl[bl.length - 1].y - bl[0].y)} kg since ${esc(shortDate(bl[0].x))}` : ''}.</p>` : ''}</div>`;
    // mobility tests
    const mt = remoteLog.slice(1).filter(r => r && /^mobility test$/i.test(r[3] || '')).map(r => ({ d: normDate(r[0]), t: r[10] }));
    history.forEach(x => { const r = rowsFor(x).find(r2 => r2[3] === 'Mobility test'); if (r && !mt.some(m => m.d === x.date)) mt.push({ d: x.date, t: r[10] }); });
    if (mt.length) h += `<h2>Mobility tests</h2><div class="card"><ul class="sum">${mt.sort((a, c) => (a.d < c.d ? 1 : -1)).map(m => `<li>${esc(shortDate(m.d))}: ${esc(m.t)}</li>`).join('')}</ul></div>`;
    return h;
  }
  let editDay = null;
  function editHTML() {
    editDay = editDay && plan.days[editDay] ? editDay : plan.order[0];
    const items = dayItems(editDay);
    let h = `<header class="top"><button class="btn sm" data-act="go" data-v="settings" aria-label="Back">‹</button><div><h1>Edit days</h1><div class="sub">Changes stay on this phone. Your sheet is not changed.</div></div></header>
      <div class="row gap tabs">${plan.order.map(k => `<button class="btn ${k === editDay ? 'primary' : ''}" data-act="editDay" data-v="${k}">Day ${k}</button>`).join('')}</div>
      <p class="muted">${esc(plan.days[editDay].title)}</p>`;
    items.forEach((it, i) => {
      h += `<div class="card erow"><div class="figbox sm">${fig(it.name)}</div><div class="exinfo"><b>${esc(it.name)}</b><div class="muted small">${esc(it.sr)} · rest ${esc(it.rest)}</div></div>
        <div class="ebtns"><button class="btn sm" data-act="eUp" data-i="${i}" aria-label="Move up" ${i ? '' : 'disabled'}>↑</button><button class="btn sm" data-act="eDown" data-i="${i}" aria-label="Move down" ${i < items.length - 1 ? '' : 'disabled'}>↓</button><button class="btn sm" data-act="eDel" data-i="${i}" aria-label="Remove">✕</button></div></div>`;
    });
    h += addOpen ? addPickerHTML('eAdd') : `<button class="btn wide" data-act="addOpen">+ Add exercise</button>`;
    if (custom[editDay]) h += `<button class="btn danger" data-act="eReset">Reset Day ${editDay} to your sheet</button>`;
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
        <p class="muted small">Alerts vibrate only. With the screen off, the app shows a notification, and Android decides whether that notification vibrates. Notifications: <b>${esc(perm)}</b>.</p>
        ${perm !== 'granted' ? '<p class="small warnt">Notifications are not allowed yet, so the screen-off alert cannot come. Tap Allow notifications.</p>' : ''}
        <p class="muted small">If the test does not vibrate with the screen off: long-press the Workout app icon, tap App info, then Notifications, turn notifications on, open the alert category and turn on Vibration. If you use it in Chrome without installing, do the same under Chrome, Notifications, Sites. Battery saver can also stop it.</p>
        <div class="row gap"><button class="btn" data-act="perm">Allow notifications</button><button class="btn" data-act="testBuzz">Test in 10 s</button></div>
        <label class="toggle"><input type="checkbox" data-set="keepAwake" ${settings.keepAwake ? 'checked' : ''}> Keep the screen on during a workout</label></div>
      <div class="card"><h3>Your days</h3><p class="muted small">Add, remove or reorder exercises for Day ${plan.order.join(', ')}.${Object.keys(custom).length ? ' You have changes.' : ''}</p><button class="btn" data-act="go" data-v="edit">Edit days</button></div>
      <div class="card"><h3>Backup</h3><button class="btn" data-act="export">Download my sessions (JSON)</button></div>`;
  }
  function render() {
    const main = $('#main');
    const V = { history: historyHTML, settings: settingsHTML, progress: progressHTML, summary: summaryHTML, edit: editHTML };
    main.innerHTML = view === 'session' && current ? sessionHTML() : V[view] ? V[view]() : homeHTML();
    const tab = { session: 'home', summary: 'home', edit: 'settings' }[view] || view;
    document.querySelectorAll('nav [data-v]').forEach(b => b.classList.toggle('on', b.dataset.v === tab));
    drawRest();
  }

  // ---------- events ----------
  document.addEventListener('input', e => {
    const t = e.target;
    if (t.dataset.in === 'addQ') {
      addQ = t.value; const pos = t.selectionStart; render();
      const n = $('[data-in=addQ]'); if (n) { n.focus(); n.setSelectionRange(pos, pos); }
      return;
    }
    if (t.dataset.in === 'progEx') { progEx = t.value; render(); return; }
    if (t.dataset.in === 'bw') return;
    if (t.dataset.in === 'mt' && current) { current.mtest[t.dataset.k] = t.value.trim().replace(',', '.'); save(); return; }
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
      case 'go': view = v; addOpen = false; addQ = ''; swapOpen = null; render(); window.scrollTo(0, 0); break;
      case 'setWeek': settings.week = +v; save(); render(); break;
      case 'cal': { const [y, m] = calMonth.split('-').map(Number); const d = new Date(y, m - 1 + +v, 1); calMonth = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); openDay = null; render(); break; }
      case 'calDay': openDay = openDay === v ? null : v; render(); break;
      case 'addOpen': addOpen = true; addQ = ''; render(); { const n = $('[data-in=addQ]'); if (n) n.scrollIntoView({ block: 'center' }); } break;
      case 'addClose': addOpen = false; addQ = ''; render(); break;
      case 'addEx': {
        if (b.dataset.new && !addQ.trim()) return;
        const ni = newItem(b.dataset.new ? '' : v);
        current.items.push(makeLift(ni, current.deload)); addOpen = false; addQ = ''; save(); render();
        const el = $('#ex' + (current.items.length - 1)); if (el) el.scrollIntoView({ block: 'start' });
        break;
      }
      case 'rmEx': {
        if (it.sets.some(x => x.done) && !confirm(`Remove ${it.name} from today? Its done sets will not be saved.`)) return;
        current.items.splice(i, 1); swapOpen = null; save(); render(); break;
      }
      case 'editDay': editDay = v; addOpen = false; render(); break;
      case 'eUp': case 'eDown': case 'eDel': case 'eAdd': case 'eReset': {
        if (a === 'eReset') { if (!confirm(`Go back to the sheet's exercises for Day ${editDay}?`)) return; delete custom[editDay]; save(); render(); break; }
        const list = dayItems(editDay).map(x => Object.assign({}, x));
        if (a === 'eUp' && i > 0) [list[i - 1], list[i]] = [list[i], list[i - 1]];
        if (a === 'eDown' && i < list.length - 1) [list[i + 1], list[i]] = [list[i], list[i + 1]];
        if (a === 'eDel') { if (list.length <= 1) { toast('A day needs at least one exercise'); return; } list.splice(i, 1); }
        if (a === 'eAdd') { if (b.dataset.new && !addQ.trim()) return; list.push(newItem(b.dataset.new ? '' : v)); addOpen = false; addQ = ''; }
        custom[editDay] = list; save(); render(); break;
      }
      case 'logBw': {
        const f = $('[data-in=bw]'), kg = parseFloat(String(f && f.value || '').replace(',', '.'));
        if (!(kg > 20 && kg < 300)) { toast('Type your weight in kg'); if (f) f.focus(); return; }
        const d = today();
        body = body.filter(x => x.date !== d || x.synced);
        body.push({ id: 'bw-' + d + '-' + Date.now().toString(36), date: d, kg, synced: false });
        save(); toast(`Logged ${fmt(kg)} kg`); render(); syncNow(); break;
      }
      case 'resume': view = 'session'; render(); break;
      case 'start':
        if (current && !confirm('A session is already open. Start a new one and drop it?')) return;
        startSession(b.dataset.day); break;
      case 'week': settings.week = Math.max(1, Math.min(plan.block.length || 8, week() + +v)); save(); render(); break;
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
      case 'restAdj': if (rest) { rest.endAt += +v * 1000; rest.total = Math.max(rest.total, Math.ceil((rest.endAt - Date.now()) / 1000)); store.set('rest', rest); restAlarm(); drawRest(); } break;
      case 'restSkip': stopRest(); stopKeepAlive(); break;
      case 'restClose': $('#restbar').hidden = true; break;
      case 'mobStart': if (mobRun) return; startMob(i); break;
      case 'mobStop': mobRun = null; clearInterval(mobTickId); setAlarms('mob', []); if (!rest) stopKeepAlive(); render(); break;
      case 'mobDone': current.mob[i].done = !current.mob[i].done; save(); render(); break;
      case 'finish': finishSession(); break;
      case 'discard': if (confirm('Discard this session? Nothing will be saved.')) { current = null; stopRest(); stopKeepAlive(); releaseWake(); save(); view = 'home'; render(); } break;
      case 'sync': syncNow(true); break;
      case 'test': loadSheet(true); break;
      case 'perm': if ('Notification' in window) Notification.requestPermission().then(() => render()); break;
      case 'testBuzz': {
        const go = () => { keepAlive(); startRest(10, 'Test alert'); toast('Turn the screen off now. It should vibrate in 10 seconds.'); };
        if ('Notification' in window && Notification.permission === 'default') { Notification.requestPermission().then(() => { render(); go(); }); break; }
        if ('Notification' in window && Notification.permission === 'denied') toast('Notifications are blocked, so it can only vibrate while the screen is on. See the steps under Rest alerts.');
        go(); break;
      }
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
    if (savedRest.endAt > Date.now()) { rest = savedRest; tick = setInterval(onTick, 250); drawRest(); navigator.serviceWorker && navigator.serviceWorker.ready.then(() => setTimeout(restAlarm, 300)); }
    else store.set('rest', null);
  }
  loadSheet(false).then(() => syncNow());
})();
