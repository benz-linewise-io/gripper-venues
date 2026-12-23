/* Vision Lab Field App (repo gripper-venues) — LIFF + desktop client. Vanilla JS, no build step. */
(function () {
  'use strict';
  const CFG = window.GV_CONFIG, I18N = window.GV_I18N;
  const qs = new URLSearchParams(location.search);
  const MOCK = qs.get('mock') === '1';
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ls = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { } },
    del(k) { try { localStorage.removeItem(k); } catch (e) { } }
  };
  const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = crypto.getRandomValues(new Uint8Array(1))[0] & 15; return (c === 'x' ? r : (r & 3 | 8)).toString(16); }));
  const sleep = ms => new Promise(r => setTimeout(r, ms));

  const S = {
    lang: ls.get('gv_lang', 'th'), project: projectParam(), me: null, config: null, sub: '',
    venues: [], tasks: [], catalog: [], sync: {}, pos: null, offline: false,
    view: 'map', filters: { q: '', region: '', status: '', type: '', noGps: false }, selected: null,
    edit: null, review: null, users: null, map: null, layer: null, mini: null
  };
  function t(k, ...a) { const v = (I18N[S.lang] || I18N.th)[k]; return typeof v === 'function' ? v(...a) : (v == null ? k : v); }

  /** ?p= survives the LINE login round trip: read it from the URL, from liff.state, or from this tab's session. */
  function projectParam() {
    let p = (qs.get('p') || '').toLowerCase();
    if (!p && qs.get('liff.state')) { const m = decodeURIComponent(qs.get('liff.state')).match(/[?&]p=(\w+)/); if (m) p = m[1].toLowerCase(); }
    if (!p) { try { p = sessionStorage.getItem('gv_p') || ''; } catch (e) { } }
    if (!p) p = ls.get('gv_p_last', 'all');
    if (!/^[a-z]{2,20}$/.test(p)) p = 'all';   // checked against the user's projects after login
    try { sessionStorage.setItem('gv_p', p); } catch (e) { }
    ls.set('gv_p_last', p);
    return p;
  }

  // ---------------- auth + api ----------------
  const LF = () => (MOCK ? window.GV_MOCK.liff : window.liff);
  function tokenExpMs(tk) {
    try { return JSON.parse(decodeURIComponent(escape(atob(tk.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))))).exp * 1000; } catch (e) { return 0; }
  }
  function tokenSub(tk) { try { return JSON.parse(atob(tk.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).sub || ''; } catch (e) { return ''; } }
  // LINE sign-in (ID token) lasts about 1 hour. Renew it quietly and come back to the same screen with the typed data.
  function reauth() {
    if (S.reauthing) return; S.reauthing = true;
    if (S.edit && S.edit.phase !== 'done') saveDraftNow();
    const tries = +(sessionStorage.getItem('gv_reauth') || 0);
    try {
      sessionStorage.setItem('gv_reauth', tries + 1);
      sessionStorage.setItem('gv_resume', JSON.stringify({ view: S.view, edit: S.view === 'add' ? (S.editTarget || '') : null, selected: S.selected || null, at: Date.now() }));
    } catch (e) { }
    banner(t('renewing'));
    if (tries >= 2) { S.reauthing = false; banner(t('renewFail')); return; }   // never loop
    try { LF().logout(); } catch (e) { }   // drop the expired cached token
    if (LF().isInClient()) location.reload();
    else LF().login({ redirectUri: location.href });
  }
  function idToken() {
    const tk = LF().getIDToken();
    if (!tk || tokenExpMs(tk) < Date.now() + 60000) { reauth(); throw new Error('reauth'); }
    return tk;
  }
  async function api(action, body) {
    let tk;
    try { tk = idToken(); } catch (e) { return { ok: false, code: 'reauth' }; }
    const payload = Object.assign({}, body || {}, { action, idToken: tk });
    if (TM.length && action !== 'uploadPhoto') payload._t = TM.splice(0);   // speed log rides along with the next call
    const t0 = performance.now();
    if (MOCK) { const j = await window.GV_MOCK.api(payload); tm(action, performance.now() - t0, j.ok !== false || j.code); return j; }
    const ctrl = new AbortController(), to = setTimeout(() => ctrl.abort(), CFG.REQUEST_TIMEOUT_MS || 30000);
    try {
      const r = await fetch(CFG.API_URL, { method: 'POST', body: JSON.stringify(payload), signal: ctrl.signal, redirect: 'follow', credentials: 'omit' });
      const j = await r.json();
      tm(action, performance.now() - t0, j.ok !== false || j.code);
      if (j.code === 'auth') { reauth(); return { ok: false, code: 'reauth' }; }
      return j;
    } catch (e) { tm(action, performance.now() - t0, 'network'); if (payload._t) TM.unshift(...payload._t); return { ok: false, code: 'network' }; } finally { clearTimeout(to); }
  }
  // ---------------- speed log (0.3): how long each step takes on real phones; no personal data ----------------
  const TM = [];
  function tm(a, ms, ok) { if (a === 'timing') return; TM.push({ a, ms: Math.round(ms), ok: ok === true ? true : String(ok || 'fail'), v: CFG.CLIENT_VERSION || '' }); if (TM.length > 30) TM.shift(); }
  const mark = (a, since) => tm(a, performance.now() - (since || 0), true);
  document.addEventListener('visibilitychange', () => {   // leaving the app: send what is left
    if (!document.hidden || !TM.length || MOCK || !S.me) return;
    try { const tk = LF().getIDToken(); if (tk && tokenExpMs(tk) > Date.now()) navigator.sendBeacon(CFG.API_URL, JSON.stringify({ action: 'timing', idToken: tk, _t: TM.splice(0) })); } catch (e) { }
  });
  function errText(r) {
    return ({ network: t('errNet'), busy: t('errBusy'), forbidden: t('errForbidden'), reauth: t('loading') })[r.code] || (r.message && r.code !== 'server' ? r.message : t('errServer'));
  }

  // ---------------- shell ----------------
  function banner(msg, kind) {
    const b = $('banner');
    if (!msg) { b.classList.add('hide'); return; }
    b.className = 'banner' + (kind ? ' ' + kind : ''); b.textContent = msg;
  }
  function setLang(l) {
    S.lang = l; ls.set('gv_lang', l); renderShell();
    if (S.me && S.me.status === 'active') render(); else if (S.me) bootScreens();
    if ($('tour')) drawTour();
  }
  /** Top bar: project picker · search (map) or page title · TH|EN · help/sign-out. */
  function renderShell() {
    document.documentElement.lang = S.lang;
    const active = S.me && S.me.status === 'active' && S.config;
    const projOpts = active ? ['all'].concat(S.me.projects) : [];
    $('projSel').innerHTML = projOpts.map(p => `<option value="${p}" ${S.project === p ? 'selected' : ''}>${esc(p === 'all' ? t('allProjects') : projLabel(p))}</option>`).join('');
    $('projSel').classList.toggle('hide', !active || projOpts.length < 2 || S.view !== 'map');
    $('projSel').onchange = e => { S.project = e.target.value; try { sessionStorage.setItem('gv_p', S.project); } catch (x) { } if (S.view === 'map') drawList(true); };
    const mid = $('barMid');
    if (active && S.view === 'map') {
      if (!$('q')) mid.innerHTML = `<div class="sbox"><input id="q" class="search" type="search" enterkeyhint="search" autocomplete="off"><button id="clr" class="clr hide" type="button" aria-label="clear">✕</button></div>`;
      $('q').placeholder = t('search'); $('q').value = S.filters.q;
      $('q').oninput = e => { S.filters.q = e.target.value; $('clr').classList.toggle('hide', !S.filters.q); S.selected = null; drawList(true); };
      $('clr').onclick = () => { S.filters.q = ''; $('q').value = ''; $('clr').classList.add('hide'); drawList(true); };
      $('clr').classList.toggle('hide', !S.filters.q);
    } else {
      mid.innerHTML = `<div class="ttl">${esc(S.view === 'add' ? (S.editTarget ? t('editVenue') : t('newVenue')) : S.view === 'review' ? t('tabReview') : S.view === 'mine' ? t('mineTitle') : S.view === 'work' && window.GV_ATTEND ? window.GV_ATTEND.title() : t('appName'))}</div>`;
    }
    document.querySelectorAll('#lang button').forEach(b => { b.classList.toggle('on', b.dataset.l === S.lang); b.onclick = () => setLang(b.dataset.l); });
    $('helpBtn').classList.toggle('hide', !active); $('helpBtn').onclick = () => openTour(0);
    $('outBtn').textContent = '⎋'; $('outBtn').title = t('signOut');
    let showOut = false; try { showOut = !!(S.liffReady && LF().isLoggedIn() && !LF().isInClient()); } catch (e) { }
    $('outBtn').classList.toggle('hide', !showOut);
    renderTabs();
  }
  function renderTabs() {
    const tabs = [['map', '🗺️', t('tabMap')], ['add', '📍', t('tabAdd')]];
    if (attTab()) tabs.unshift(['work', '🕘', window.GV_ATTEND.tabLabel() + (window.GV_ATTEND.pending() ? `<span class="dot">${window.GV_ATTEND.pending()}</span>` : '')]);
    if (feat('mine')) tabs.push(['mine', '🗂️', t('tabMine') + (S.mineCount ? `<span class="dot">${S.mineCount}</span>` : '')]);
    const pend = (S.reviewCount || 0);
    if (S.me && S.me.status === 'active' && (isRole('venue_approver') || isRole('user_approver'))) tabs.push(['review', '📋', t('tabReview') + (pend ? `<span class="dot">${pend}</span>` : '')]);
    const html = S.me && S.me.status === 'active' ? tabs.map(([k, i, l]) => `<a href="#" data-v="${k}" class="${S.view === k ? 'on' : ''}"><b>${i}</b>${l}</a>`).join('') : '';
    $('tabsMob').innerHTML = html;
    requestAnimationFrame(setNavH);
    $('navbar').classList.toggle('hide', !html);
    document.querySelectorAll('#tabsMob a').forEach(a => a.onclick = e => { e.preventDefault(); go(a.dataset.v); });
  }
  const feat = k => !!(S.config && (S.config.features || []).includes(k));
  /** Grape attendance tab: linked Grape DCs and Grape leads. The Grape link opens on it. */
  const GRAPE_LINK = S.project === 'grape';   // opened from the Grape link: everyone gets the check-in tab (unlinked people see "ask your lead to link you")
  const attTab = () => !!(window.GV_ATTEND && feat('attend') && S.me && S.me.status === 'active' && (GRAPE_LINK || S.me.grape_dc || isRole('grape_lead') || window.GV_ATTEND.hasCache()));
  const todayIso = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);   // Bangkok date
  const addDays = (iso, n) => new Date(Date.parse(iso + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
  const fmtDate = iso => iso ? new Date(iso + 'T00:00:00Z').toLocaleDateString(S.lang === 'th' ? 'th-TH' : 'en-GB', { day: 'numeric', month: 'short', year: '2-digit', timeZone: 'UTC' }) : '';
  const whyText = w => w === 'name' ? t('whyName') : w === 'link' ? t('whyLink') : w === 'phone' ? t('whyPhone') : /^near/.test(w) ? t('whyNear') + ' ' + w.replace(/\D+/g, '') + ' ' + t('m') : w;
  function lineUrl(id) { id = String(id || '').trim(); return id ? 'https://line.me/R/ti/p/' + (id.startsWith('@') ? encodeURIComponent(id) : '~' + encodeURIComponent(id)) : ''; }
  function contactBtns(c) {
    const o = splitContact(c), tel = o.phone.replace(/[\s-]/g, '');
    if (!tel && !o.line) return '';
    return `<div class="acts">${tel ? `<a class="btn" href="tel:${esc(tel)}">📞 ${esc(t('call'))} ${esc(o.name || '')}</a>` : ''}${o.line ? `<a class="btn" href="${esc(lineUrl(o.line))}" target="_blank" rel="noopener">💬 LINE ${esc(o.line)}</a>` : ''}</div>`;
  }
  async function showPhoto(uuid, box) {
    S.photos = S.photos || {};
    if (!S.photos[uuid]) { box.innerHTML = `<div class="small muted">${esc(t('loading'))}</div>`; const r = await api('getPhoto', { venueUuid: uuid }); if (!r.ok) { box.innerHTML = `<div class="small badbox">${esc(errText(r))}</div>`; return; } S.photos[uuid] = 'data:image/jpeg;base64,' + r.data; }
    box.innerHTML = `<img class="vphoto" alt="" src="${S.photos[uuid]}">`;
  }
  function isRole(r) { return !!S.me && S.me.status === 'active' && (S.me.roles.includes(r) || S.me.roles.includes('admin')); }
  function fmtTime(iso) { if (!iso) return '—'; const d = new Date(iso); return d.toLocaleString(S.lang === 'th' ? 'th-TH' : 'en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Bangkok' }); }
  function syncText() {
    if (!S.sync || !S.me || S.me.status !== 'active') return { txt: '', stale: false };
    const last = S.sync.lastOk, staleMin = (S.config && S.config.staleAfterMin) || 45;
    const stale = !last || (Date.now() - new Date(last).getTime()) > staleMin * 60000;
    return { txt: S.offline ? t('offline') : (stale ? '⚠️ ' + t('stale') : t('dataAsOf', fmtTime(last))), stale: stale || S.offline };
  }
  function renderSync() { const n = $('syncNote'); if (!n) return; const s = syncText(); n.textContent = s.txt; n.className = 'sync' + (s.stale ? ' stale' : ''); }
  function go(view) {
    if (view === 'add' && feat('ping') && Date.now() - (S.lastPing || 0) > 4 * 60000) { S.lastPing = Date.now(); api('ping'); }   // warm the server before saving
    S.userNav = true;   // boot / refresh must not move the user off the tab they picked
    S.view = view; if (view !== 'map') S.selected = null; else S.editTarget = null;
    if (view === 'add' && !S.editTarget) S.edit = S.edit && !S.edit.venueUuid ? S.edit : null;
    renderShell(); render(); $('main').scrollTop = 0;
  }
  function render() {
    banner('');
    $('main').classList.toggle('mapmode', S.view === 'map');
    if (S.view !== 'map' && S.map) { try { S.map.stop(); S.map.off(); S.map.remove(); } catch (e) { } S.map = null; S.layer = null; }   // stop pan/zoom animations first (leaving mid-animation threw _leaflet_pos)
    if (S.view !== 'work' && window.GV_ATTEND) window.GV_ATTEND.leave();
    if (S.view === 'work') { if (attTab() || !S.me) { window.GV_ATTEND && S.me ? window.GV_ATTEND.render() : null; return; } S.view = 'map'; }
    if (S.view === 'map') renderMap(); else if (S.view === 'add') renderForm(); else if (S.view === 'review') renderReview(); else if (S.view === 'mine') renderMine();
  }

  // ---------------- first-time walkthrough ----------------
  const TOUR = {
    th: [
      ['🗺️ ค้นหาสถานที่บนแผนที่', 'ดูสถานที่บนแผนที่หรือจากรายการด้านล่าง แตะสถานที่เพื่อดูรายละเอียดหรือกดนำทาง สถานที่ที่ยังไม่มีพิกัดจะอยู่ในรายการเท่านั้น', 'map'],
      ['🔎 เลือกโปรเจกต์และจังหวัด', 'ใช้ตัวกรองด้านบนเพื่อเลือกโปรเจกต์ จังหวัด สถานะ หรือประเภทงานที่ต้องการ แผนที่จะแสดงสถานที่ตามที่เลือก', 'filter'],
      ['📍 บันทึกพิกัดเมื่อถึงสถานที่จริง', 'ไปที่แท็บ "เพิ่มสถานที่" กรอกชื่อสถานที่ แล้วกด "ใช้ตำแหน่งปัจจุบัน" เมื่อคุณอยู่ที่สถานที่นั้น', 'gps'],
      ['✋ ระบุงานที่สามารถถ่ายได้', 'กด "เพิ่มงาน" เลือกประเภทงาน ระบุชื่องาน แล้วเลือกว่าทำงานในท่ายืนหรือนั่ง และอยู่กับที่หรือเดินเคลื่อนที่', 'task'],
      ['✅ บันทึกข้อมูลและแจ้งทีม', 'เมื่อบันทึกสำเร็จ ระบบจะส่งข้อมูลเข้ากลุ่ม LINE หากส่งอัตโนมัติไม่ได้ ให้กด "คัดลอกข้อความ" แล้วนำไปส่งในกลุ่ม', 'line'],
      ['🛡️ ผู้ได้รับมอบหมายเป็นผู้ตรวจสอบ', 'ข้อมูลที่ส่งจะได้รับการตรวจสอบและยืนยันความถูกต้องโดยผู้ที่ได้รับมอบหมายเท่านั้น คุณไม่ต้องตรวจสอบเอง เพียงกรอกข้อมูลให้ครบและถูกต้องที่สุด ดูสถานะได้ที่แท็บ "ของฉัน" หากมีการขอข้อมูลเพิ่ม จะแสดงที่นั่น', 'check'],
      ['🌐 เปลี่ยนภาษาได้ตลอดเวลา', 'กดปุ่ม TH / EN ที่มุมขวาบนเพื่อเปลี่ยนภาษา หรือกดปุ่ม ? เพื่อดูวิธีใช้งานอีกครั้ง', 'lang']
    ],
    en: [
      ['🗺️ Venues on the map', 'Every venue is on the map and in the list below. The map stays put while the list scrolls. Tap a venue for details and directions.', 'map'],
      ['🔎 Pick a project and province', 'Use the pills at the top to filter by project, province, status or task type. The map zooms to those venues.', 'filter'],
      ['📍 At the venue, save its location', 'Open "Add venue", type the name, then tap "Use my current location" while standing at the venue.', 'gps'],
      ['✋ Say what can be filmed', 'Add a task: pick the type, then standing/sitting and stationary/moving around.', 'task'],
      ['✅ Save — we post it to the group', 'After saving, a summary goes to the LINE group. If it cannot post automatically, tap Copy message and paste it in the group.', 'line'],
      ['🛡️ Authorized staff review it', 'Everything you send is reviewed and validated by authorized personnel only. You do not need to check it yourself — just fill it in as completely and accurately as you can. Track it in the "Mine" tab; if more info is needed, it shows there.', 'check'],
      ['🌐 Switch language any time', 'Use TH | EN at the top right. Tap ? to see this guide again.', 'lang']
    ]
  };
  function scene(k) {
    const phone = inner => `<div class="phone"><div class="gbar"></div>${inner}</div>`;
    return ({
      map: `<div class="sc">${phone(`<div class="mapbox"><i class="pinA" style="left:20px;top:14px"></i><i class="pinA" style="left:60px;top:24px;animation-delay:.3s"></i><i class="pinA" style="left:88px;top:10px;animation-delay:.6s"></i></div><div class="card1"></div><div class="card2"></div><div class="card3"></div>`)}<span class="finger" style="left:58%;top:105px">👆</span></div>`,
      filter: `<div class="sc"><div class="seg2" style="top:40px"><span class="pickA">Grape</span><span>Bangkok</span><span>TBC</span></div><div class="seg2" style="top:90px"><span>Guava</span><span class="pickB">Ubon</span><span>Active</span></div><span class="finger fmove">👆</span></div>`,
      check: `<div class="sc"><div class="bubble" style="opacity:.55">📍 NEW VENUE · Grape<br>Demo Box Shop</div><span class="big" style="top:74%;font-size:38px">🛡️</span></div>`,
      gps: `<div class="sc">${phone(`<div class="mapbox"></div>`)}<i class="gpsring"></i><i class="gpsring" style="animation-delay:.7s"></i><span class="big" style="font-size:34px;top:58%">📍</span></div>`,
      task: `<div class="sc"><div class="seg2" style="top:40px"><span class="blink">${S.lang === 'th' ? 'ยืน' : 'Standing'}</span><span>${S.lang === 'th' ? 'นั่ง' : 'Sitting'}</span></div><div class="seg2" style="top:92px"><span>${S.lang === 'th' ? 'อยู่กับที่' : 'Stationary'}</span><span class="blink" style="animation-delay:1s">${S.lang === 'th' ? 'เดินไปมา' : 'Moving'}</span></div></div>`,
      line: `<div class="sc"><div class="bubble">📍 NEW VENUE · Grape<br>Demo Box Shop<br>Tasks: Folding boxes (standing)<br>GPS ✅ ±8 m</div><span class="big" style="top:78%;font-size:30px">✅</span></div>`,
      lang: `<div class="sc"><span class="big">🌐</span><div class="seg2" style="top:118px;width:120px;margin-left:-60px"><span class="blink">TH</span><span class="blink" style="animation-delay:1s">EN</span></div></div>`
    })[k];
  }
  let tourStep = 0;
  function openTour(i) {
    tourStep = i || 0;
    if (!$('tour')) { const d = document.createElement('div'); d.id = 'tour'; d.className = 'tour'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-modal', 'true'); document.body.appendChild(d); }
    drawTour();
  }
  function closeTour() { const d = $('tour'); if (d) d.remove(); ls.set('gv_tour_v1:' + S.sub, 1); }
  function drawTour() {
    const steps = TOUR[S.lang] || TOUR.th;
    const list = steps;
    const s = list[Math.min(tourStep, list.length - 1)], last = tourStep >= list.length - 1;
    $('tour').innerHTML = `<div class="sheet"><div class="langrow"><div class="lang">${['th', 'en'].map(l => `<button type="button" data-tl="${l}" class="${S.lang === l ? 'on' : ''}">${l.toUpperCase()}</button>`).join('')}</div></div>
      <div class="stage">${scene(s[2])}</div><h3>${esc(s[0])}</h3><p>${esc(s[1])}</p>
      <div class="dots">${list.map((x, i) => `<i class="${i === tourStep ? 'on' : ''}"></i>`).join('')}</div>
      <div class="nav"><button type="button" class="skip" id="tSkip">${esc(S.lang === 'th' ? 'ข้าม' : 'Skip')}</button>
      ${tourStep ? `<button type="button" class="btn" id="tBack">←</button>` : ''}<button type="button" class="btn green" id="tNext">${esc(last ? (S.lang === 'th' ? 'เริ่มใช้งาน' : 'Start') : (S.lang === 'th' ? 'ถัดไป' : 'Next'))}</button></div></div>`;
    $('tour').querySelectorAll('[data-tl]').forEach(b => b.onclick = () => setLang(b.dataset.tl));
    $('tSkip').onclick = closeTour;
    if ($('tBack')) $('tBack').onclick = () => { tourStep--; drawTour(); };
    $('tNext').onclick = () => { if (last) closeTour(); else { tourStep++; drawTour(); } };
  }

  // ---------------- boot ----------------
  async function boot() {
    renderShell();
    $('outBtn').onclick = () => { Object.keys(localStorage).filter(k => k.startsWith('gv_data')).forEach(k => ls.del(k)); LF().logout(); location.reload(); };
    if (!MOCK && (!CFG.LIFF_ID || /REPLACE/.test(CFG.LIFF_ID))) { $('main').innerHTML = '<div class="card">config.js: set LIFF_ID and API_URL</div>'; return; }
    try { await LF().init({ liffId: CFG.LIFF_ID }); S.liffReady = true; } catch (e) { $('main').innerHTML = `<div class="card">LINE: ${esc(e.message)}</div>`; return; }
    if (!LF().isLoggedIn()) {
      if (LF().isInClient()) { LF().login({ redirectUri: location.href }); return; }
      $('main').innerHTML = `<div class="card login center"><h2>${esc(t('appName'))}</h2><p class="muted">LINE</p><button class="btn primary big" id="loginBtn">${esc(t('desktopLogin'))}</button></div>`;
      $('loginBtn').onclick = () => LF().login({ redirectUri: location.href });
      return;
    }
    const tk = LF().getIDToken(); S.sub = tk ? tokenSub(tk) : '';
    const cacheKey = 'gv_data_v1:' + S.sub, cached = ls.get(cacheKey, null);
    let warm = !!(cached && cached.me && cached.me.status === 'active' && cached.venues && !qs.get('view') && !sessionStorage.getItem('gv_resume'));
    // Ask for sign-in check and venues at the same time; show the last map at once while they load.
    const bootP = api('bootstrap'), listP = warm ? api('listVenues') : null;
    if (warm) {
      Object.assign(S, { me: cached.me, config: cached.config, venues: cached.venues, tasks: cached.tasks, catalog: cached.catalog, sync: cached.sync || {} });
      if (S.project === 'grape' && !attTab()) { warm = false; S.me = null; S.config = null; }   // Grape link: wait for the sign-in check instead of flashing the map
      else { S.view = S.project === 'grape' ? 'work' : 'map'; renderShell(); render(); mark(S.view === 'work' ? 'open_work_cached' : 'open_map_cached'); }
    }
    const b = await bootP;
    if (!b.ok) {
      if (b.code === 'reauth') return;
      if (cached && cached.me && cached.me.status === 'active') {   // offline: show last good data
        Object.assign(S, { me: cached.me, config: cached.config, venues: cached.venues, tasks: cached.tasks, catalog: cached.catalog, sync: cached.sync, offline: true });
        if (!warm) { renderShell(); render(); } banner(errText(b)); return;
      }
      $('main').innerHTML = `<div class="card">${esc(errText(b))}<div class="actions"><button class="btn" onclick="location.reload()">${esc(t('retry'))}</button></div></div>`;
      return;
    }
    const sameAsCache = warm && JSON.stringify(b.me) === JSON.stringify(cached.me) && JSON.stringify(b.config) === JSON.stringify(cached.config);
    S.me = b.me; S.config = b.config; S.sync = b.sync || {};
    if (S.me.status === 'active' && cached && cached.venues) ls.set(cacheKey, Object.assign({}, cached, { me: S.me, config: S.config }));
    if (S.me.status === 'active' && S.project !== 'all' && !S.me.projects.includes(S.project)) S.project = 'all';
    if (!sameAsCache) renderShell();
    if (S.me.status !== 'active') { bootScreens(); return; }
    if (cached && cached.venues) Object.assign(S, { venues: cached.venues, tasks: cached.tasks, catalog: cached.catalog });
    if (!S.userNav || (S.view === 'work' && !attTab())) S.view = qs.get('view') === 'review' && (isRole('venue_approver') || isRole('user_approver')) ? 'review' : qs.get('view') === 'mine' ? 'mine' : (S.project === 'grape' && attTab()) || qs.get('view') === 'work' ? 'work' : 'map';
    let resume = null; try { resume = JSON.parse(sessionStorage.getItem('gv_resume') || 'null'); sessionStorage.removeItem('gv_resume'); if (tokenExpMs(LF().getIDToken()) > Date.now() + 10 * 60000) sessionStorage.removeItem('gv_reauth'); } catch (e) { }
    if (resume && Date.now() - resume.at < 10 * 60000) {   // back from a sign-in renewal: same screen, typed data restored from the draft
      if (resume.view === 'add') { S.view = 'add'; S.editTarget = resume.edit || null; }
      else if (resume.view === 'review' && (isRole('venue_approver') || isRole('user_approver'))) S.view = 'review';
      else if (resume.view === 'mine') S.view = 'mine';
      else if (resume.view === 'work' && attTab()) S.view = 'work';
      else S.selected = resume.selected || null;
    }
    if (!sameAsCache || (S.view !== 'map' && !(warm && S.view === 'work'))) { renderShell(); render(); }   // the cached screen is already right: no redraw
    if (!ls.get('gv_tour_v1:' + S.sub, 0) && qs.get('tour') !== '0') openTour(0);
    await refreshData(listP);
    mark(warm ? 'open_fresh_warm' : 'open_fresh_cold');
    flushOutbox();
    if (window.GV_ATTEND && feat('attend')) { window.GV_ATTEND.flush(); if (S.view === 'work') window.GV_ATTEND.load(true).then(() => { if (S.view === 'work' && !document.getElementById('attSheet') && !document.getElementById('attCam')) window.GV_ATTEND.render(); }); }
    if (isRole('venue_approver') || isRole('user_approver')) countReview();
    countMine();
    window.addEventListener('online', () => { if (S.offline) refreshData(); flushOutbox(); });
    startKeepFresh();
  }
  // ---------------- long-open app: keep sign-in and data fresh ----------------
  const busyNow = () => !!($('busy') || $('confirmSheet') || $('tour'));
  /** Refresh button: ask the server to re-read the Leads master (new rows, new map links), then reload. */
  async function refreshNow() {
    const b = $('refreshBtn'); if (!b || b.disabled) return;
    b.disabled = true; b.textContent = '⏳ ' + t('refreshing');
    if (feat('sync_now')) await api('syncNow');
    await refreshData();
    if ($('refreshBtn')) { $('refreshBtn').disabled = false; $('refreshBtn').textContent = '🔄 ' + t('refresh'); }
    banner('✅ ' + t('refreshed'), 'ok');
    setTimeout(() => banner(''), 3000);
  }
  function startKeepFresh() {
    const REFRESH_MS = (CFG.REFRESH_MIN || 5) * 60000;
    const tick = () => {
      if (document.hidden || busyNow()) return;
      if (outbox().length) flushOutbox();
      if (window.GV_ATTEND && feat('attend') && window.GV_ATTEND.pending()) window.GV_ATTEND.flush();
      let tk = ''; try { tk = LF().getIDToken(); } catch (e) { }
      const exp = tk ? tokenExpMs(tk) : 0;
      const typing = S.view === 'add' && Date.now() - (S.lastInput || 0) < 60000;
      if (exp < Date.now() + 5 * 60000 && (!typing || exp < Date.now() + 90000)) { reauth(); return; }   // renew before it runs out, not mid-typing
      if (Date.now() - (S.lastRefresh || 0) >= REFRESH_MS && S.view !== 'add') { refreshData(); countMine(); if (isRole('venue_approver') || isRole('user_approver')) countReview(); }
    };
    document.addEventListener('input', () => { S.lastInput = Date.now(); }, true);
    setInterval(tick, 60000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
    window.addEventListener('pageshow', e => { if (e.persisted) tick(); });
  }
  async function refreshData(pending) {
    const r = await (pending || api('listVenues'));
    if (!r.ok) { if (r.code === 'network') { S.offline = true; renderSync(); } return false; }
    S.offline = false; S.lastRefresh = Date.now(); S.venues = r.venues; S.tasks = r.tasks; S.catalog = r.catalog; S.sync = r.sync || S.sync;
    ls.set('gv_data_v1:' + S.sub, { me: S.me, config: S.config, venues: S.venues, tasks: S.tasks, catalog: S.catalog, sync: S.sync, at: Date.now() });
    renderSync();
    if (S.view === 'map') { if (S.map && $('map')) drawList(!S.userMoved && !S.selected); else renderMap(); }
    showOutboxBanner();
    return true;
  }
  async function countReview() {
    let n = 0;
    if (isRole('venue_approver')) { const r = await api('listReview'); if (r.ok) { n += r.items.filter(i => ['pending', 'failed', 'approving'].includes(i.status)).length; S.review = r; } }
    if (isRole('user_approver')) { const u = await api('listUsers'); if (u.ok) { n += u.users.filter(x => x.status === 'requested').length; S.users = u.users; } }
    S.reviewCount = n; renderTabs();
  }

  function bootScreens() {
    const st = S.me.status, m = $('main');
    if (st === 'disabled') { m.innerHTML = `<div class="card center">${esc(t('disabled'))}</div>`; return; }
    if (st === 'requested') {
      m.innerHTML = `<div class="card login center"><h2>${esc(t('waitTitle'))}</h2><p>${esc(t('waitBody'))}</p><button class="btn primary big" id="again">${esc(t('checkAgain'))}</button></div>`;
      $('again').onclick = () => location.reload(); return;
    }
    m.innerHTML = `<div class="card login"><h2>${esc(t('welcome'))} ${esc(S.me.display_name || '')}</h2>
      <label class="f" for="nick">${esc(t('askNick'))}</label><input class="in" id="nick" maxlength="30" placeholder="${esc(t('nickPh'))}" autocomplete="nickname">
      <div id="nickErr" class="errtxt hide">${esc(t('req'))}</div>

      <div class="actions"><button class="btn primary big" id="reqBtn">${esc(t('requestBtn'))}</button></div><div id="reqMsg" class="errtxt"></div></div>`;
    $('reqBtn').onclick = async () => {
      const nick = $('nick').value.trim();
      $('nick').classList.toggle('err', !nick); $('nickErr').classList.toggle('hide', !!nick);
      if (!nick) return;
      $('reqBtn').disabled = true; $('reqBtn').textContent = t('saving');
      const r = await api('requestAccess', { nickname: nick });
      if (r.ok) { S.me.status = r.status; bootScreens(); } else { $('reqMsg').textContent = errText(r); $('reqBtn').disabled = false; $('reqBtn').textContent = t('requestBtn'); }
    };
  }

  // ---------------- helpers on venues ----------------
  const projLabel = k => ((S.config.projects || []).find(p => p.key === k) || { label: k }).label;
  const vName = v => S.lang === 'en' && v.name_en ? (v.name_en + (v.name_th && v.name_th !== v.name_en ? ' · ' + v.name_th : '')) : (v.name_th || v.name_en) + (v.name_en && v.name_en !== v.name_th ? ' · ' + v.name_en : '');
  const hasGps = v => v.lat != null && v.lng != null && v.lat !== '' && !isNaN(v.lat);
  function distM(a, b) { const R = 6371000, r = Math.PI / 180, dLa = (b.lat - a.lat) * r, dLo = (b.lng - a.lng) * r; const x = Math.sin(dLa / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLo / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(x)); }
  const fmtDist = m => m < 1000 ? `${Math.round(m / 10) * 10} ${t('m')}` : `${(m / 1000).toFixed(m < 10000 ? 1 : 0)} ${t('km')}`;
  function statusTags(v) {
    const out = [];
    if (v.approval_status === 'pending_new') out.push(`<span class="tag pending">⏳ ${esc(t('pending'))}</span>`);
    else if (v.approval_status === 'rejected') out.push(`<span class="tag bad">✕ ${esc(t('rejected'))}</span>`);
    else if (v.pending) out.push(`<span class="tag pending">✎ ${esc(t('pendingEdit'))}</span>`);
    if (v.op_status) out.push(`<span class="tag ${v.op_status === 'Dropped' ? 'bad' : (['Active', 'OK to go in', 'Filmed'].includes(v.op_status) ? 'ok' : '')}">${esc(v.op_status)}</span>`);
    if (!v.in_master && v.master_id) out.push(`<span class="tag bad">⚠ ${esc(t('notInMaster'))}</span>`);
    if (!hasGps(v)) out.push(`<span class="tag">⌀ ${esc(t('noGps'))}</span>`);
    return out.join('');
  }
  const projTags = v => (v.projects || []).map(p => `<span class="tag ${p}">${esc(projLabel(p))}</span>`).join('');
  function filtered() {
    const f = S.filters, q = f.q.trim().toLowerCase();
    const proj = S.project === 'all' ? null : S.project;
    const typesByVenue = {};
    S.tasks.forEach(tk => { (typesByVenue[tk.venue_uuid] = typesByVenue[tk.venue_uuid] || new Set()).add(tk.task_type); });
    let list = S.venues.filter(v => {
      if (v.approval_status === 'rejected') return false;
      if (!f.status && v.op_status === 'Dropped') return false;
      if (f.status && v.op_status !== f.status) return false;
      if (f.region && v.region !== f.region) return false;
      if (f.noGps && hasGps(v)) return false;
      if (f.cap) { const c = capObj(v.capacity), n = proj && c[proj] != null ? c[proj] : c.max; if (!(n >= +f.cap)) return false; }
      if (f.follow && !(v.follow_up_at && v.follow_up_at <= addDays(todayIso(), 7))) return false;
      if (f.type && !(typesByVenue[v.uuid] && typesByVenue[v.uuid].has(f.type)) && !String(v.task_types || '').includes(f.type)) return false;
      if (q && ![v.name_th, v.name_en, v.master_id, v.address].some(x => String(x || '').toLowerCase().includes(q))) return false;
      if (proj) { const tagged = (v.projects || []).includes(proj); const unassigned = !(v.projects || []).length; const pr = (S.config.projects.find(p => p.key === proj) || {}).regions || []; if (!tagged && !(unassigned && pr.includes(v.region))) return false; }
      return true;
    });
    list.forEach(v => { v._d = S.pos && hasGps(v) ? distM(S.pos, v) : null; v._mine = proj ? (v.projects || []).includes(proj) : true; });
    if (f.follow) return list.sort((a, b) => a.follow_up_at.localeCompare(b.follow_up_at));
    list.sort((a, b) => (b._mine - a._mine) || (a._d == null) - (b._d == null) || (a._d || 0) - (b._d || 0) || String(a.master_id || 'zz').localeCompare(String(b.master_id || 'zz')) || vName(a).localeCompare(vName(b)));
    return list;
  }

  // ---------------- map view (Orange layout: thin filter row, fixed map, only the list scrolls) ----------------
  const REGION_CENTER = { 'Bangkok': [13.7563, 100.5018, 11], 'Samut Sakhon': [13.5475, 100.2744, 11], 'Ubon Ratchathani': [15.2287, 104.8564, 11],
    'Sakon Nakhon': [17.1546, 104.1348, 11], 'Nonthaburi': [13.8621, 100.5144, 12], 'Pathum Thani': [14.0208, 100.525, 11], 'Samut Prakan': [13.5991, 100.5998, 12], 'Nakhon Pathom': [13.8199, 100.0622, 11] };
  const STATUS_COL = s => ['Active', 'Filmed', 'OK to go in'].includes(s) ? '#06c755' : ['Scheduled', 'Contract pending'].includes(s) ? '#f2a33a' : s === 'Dropped' ? '#e5484d' : '#9aa1ad';
  function renderMap(keep) {
    const m = $('main');
    if (!keep || !$('map') || !S.map) {
      const regions = [...new Set(S.venues.map(v => v.region).filter(Boolean))].sort();
      const sel = (id, label, opts, cur) => `<select class="pill ${cur ? 'on' : ''}" id="${id}" aria-label="${esc(label)}"><option value="">${esc(label)}</option>${opts.map(o => `<option value="${esc(o)}" ${cur === o ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
      m.innerHTML = `<div class="sub">
          <button type="button" class="pill me" id="locBtn">📍 ${esc(S.pos ? t('nearMe') : t('useMyLocation'))}</button>
          <button type="button" class="pill" id="refreshBtn" title="${esc(t('refresh'))}">🔄 ${esc(t('refresh'))}</button>
          ${sel('fRegion', t('anyRegion'), regions, S.filters.region)}
          ${sel('fStatus', t('anyStatus'), S.config.statuses || [], S.filters.status)}
          ${sel('fType', t('anyTask'), S.config.taskTypes || [], S.filters.type)}
          ${feat('capacity') ? `<select class="pill ${S.filters.cap ? 'on' : ''}" id="fCap" aria-label="${esc(t('capAny'))}"><option value="">👥 ${esc(t('capAny'))}</option>${[2, 3, 5, 10].map(n => `<option value="${n}" ${String(S.filters.cap) === String(n) ? 'selected' : ''}>👥 ${esc(t('capMin', n))}</option>`).join('')}</select>` : ''}
          <button type="button" class="pill ${S.filters.noGps ? 'on' : ''}" id="fNoGps">⌀ ${esc(t('noGps'))}</button>
          ${feat('follow_up') ? `<button type="button" class="pill ${S.filters.follow ? 'on' : ''}" id="fFollow">📅 ${esc(t('followDue'))}</button>` : ''}
          <span class="sync" id="syncNote"></span></div>
        <div id="map"></div>
        <div class="scroll" id="scroll"><div id="hereBox"></div><div id="list"></div><div class="count" id="cnt"></div><div class="count">${esc(t('distNote'))}</div></div>`;
      const onF = (id, k) => $(id).onchange = e => { S.filters[k] = e.target.value; e.target.classList.toggle('on', !!e.target.value); S.selected = null; drawList(true); };
      onF('fRegion', 'region'); onF('fStatus', 'status'); onF('fType', 'type'); if ($('fCap')) onF('fCap', 'cap');
      $('fNoGps').onclick = () => { S.filters.noGps = !S.filters.noGps; $('fNoGps').classList.toggle('on', S.filters.noGps); S.selected = null; drawList(true); };
      if ($('fFollow')) $('fFollow').onclick = () => { S.filters.follow = !S.filters.follow; $('fFollow').classList.toggle('on', S.filters.follow); S.selected = null; drawList(true); };
      $('locBtn').onclick = locate;
      $('refreshBtn').onclick = refreshNow;
      if (S.map) { S.map.remove(); S.map = null; }
      S.map = L.map('map', { zoomControl: true }).setView([13.7563, 100.5018], 10);
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(S.map);
      S.layer = L.layerGroup().addTo(S.map);
      S.userMoved = false; S.map.on('dragstart', () => { S.userMoved = true; });
      const Fit = L.Control.extend({ options: { position: 'topright' }, onAdd: () => { const b = L.DomUtil.create('button', 'fitb'); b.type = 'button'; b.textContent = t('showAll'); L.DomEvent.on(b, 'click', ev => { L.DomEvent.stop(ev); drawList(true); }); return b; } });
      S.map.addControl(new Fit());
      if (!S.pos && navigator.permissions && navigator.permissions.query) navigator.permissions.query({ name: 'geolocation' }).then(p => { if (p.state === 'granted') locate(); }).catch(() => { });
      drawList(true);
    } else drawList(false);
    renderSync();
  }
  function locate() {
    if (!navigator.geolocation) { banner(t('gpsDenied')); return; }
    if ($('locBtn')) $('locBtn').textContent = '📍 ' + t('locating');
    navigator.geolocation.getCurrentPosition(p => {
      S.pos = { lat: p.coords.latitude, lng: p.coords.longitude, acc: Math.round(p.coords.accuracy || 0) };
      if ($('locBtn')) $('locBtn').textContent = '📍 ' + t('nearMe');
      drawList(true);
    }, () => { if ($('locBtn')) $('locBtn').textContent = '📍 ' + t('useMyLocation'); banner(t('gpsDenied')); }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 });
  }
  function pinIcon(n, v, selected) {
    const guess = !v.gps_verified, pend = v.approval_status === 'pending_new';
    return L.divIcon({ className: '', iconSize: [26, 26], iconAnchor: [13, 13],
      html: `<div class="vpin ${guess ? 'guess' : ''} ${selected ? 'sel' : ''}" style="background:${pend ? '#f2a33a' : STATUS_COL(v.op_status)}">${n}</div>` });
  }
  /** fit: move the map to the filtered venues (region/project/search changes). */
  function syncRegionOptions() {
    const sel = $('fRegion'); if (!sel) return;
    const regions = [...new Set(S.venues.map(v => v.region).filter(Boolean))].sort();
    const key = regions.join('|');
    if (sel.dataset.k === key) return;
    sel.dataset.k = key;
    sel.innerHTML = `<option value="">${esc(t('anyRegion'))}</option>` + regions.map(o => `<option value="${esc(o)}" ${S.filters.region === o ? 'selected' : ''}>${esc(o)}</option>`).join('');
  }
  function drawList(fit) {
    syncRegionOptions();
    const list = filtered();
    const box = $('list'); if (!box) return;
    $('cnt').textContent = t('count', list.length);
    const sy = box.scrollTop;   // background refresh every 5 min: keep the list where the user left it
    box.innerHTML = list.length ? list.slice(0, 300).map((v, i) => vcard(v, i + 1)).join('') : `<div class="card center muted">${esc(t('noResults'))}</div>`;
    if (!fit && sy) box.scrollTop = sy;
    box.querySelectorAll('.vrow').forEach(b => b.onclick = () => openDetail(b.dataset.u === S.selected ? null : b.dataset.u, true));
    bindOpenCard();
    const hereR = (S.config && S.config.hereRadiusM) || 200;
    const near = S.pos ? list.filter(v => v._d != null && v._d <= hereR)[0] : null;
    $('hereBox').innerHTML = near && S.selected !== near.uuid ? `<div class="here"><span>${esc(t('youAreHere', vName(near)))}</span><button class="chip" id="hereOpen">${esc(t('open'))}</button></div>` : '';
    if ($('hereOpen')) $('hereOpen').onclick = () => openDetail(near.uuid, true);
    if (!S.layer) return;
    S.layer.clearLayers(); S.markers = {};
    const pts = [];
    list.forEach((v, i) => {
      if (!hasGps(v)) return;
      const mk = L.marker([v.lat, v.lng], { icon: pinIcon(i + 1, v, v.uuid === S.selected), zIndexOffset: v.uuid === S.selected ? 1000 : 0 })
        .bindTooltip((v.master_id ? v.master_id + ' ' : '') + vName(v));
      mk.on('click', () => openDetail(v.uuid, false));
      mk.addTo(S.layer); S.markers[v.uuid] = mk; pts.push([v.lat, v.lng]);
    });
    if (S.pos) L.marker([S.pos.lat, S.pos.lng], { icon: L.divIcon({ className: '', iconSize: [18, 18], iconAnchor: [9, 9], html: '<div class="vpin me" style="width:18px;height:18px;border-width:3px"></div>' }), zIndexOffset: 2000 }).addTo(S.layer);
    if (fit) {
      try {
        if (pts.length > 1) S.map.fitBounds(pts, { padding: [24, 24], maxZoom: 15, animate: false });
        else if (pts.length === 1) S.map.setView(pts[0], 15, { animate: false });
        else if (S.filters.region && REGION_CENTER[S.filters.region]) { const c = REGION_CENTER[S.filters.region]; S.map.setView([c[0], c[1]], c[2], { animate: false }); }
        else if (S.pos) S.map.setView([S.pos.lat, S.pos.lng], 13, { animate: false });
      } catch (e) { }
    }
    setTimeout(() => S.map && S.map.invalidateSize(), 60);
  }
  function vcard(v, n) {
    const open = v.uuid === S.selected;
    const projs = (v.projects || []).map(projLabel).join(' · ');
    const flags = [v.approval_status === 'pending_new' ? '⏳ ' + t('pending') : '', v.pending && v.approval_status !== 'pending_new' ? '✎ ' + t('pendingEdit') : '', !hasGps(v) ? '⌀ ' + t('noGps') : '', v.follow_up_at ? (v.follow_up_at < todayIso() ? '⚠️' : '📅') + ' ' + fmtDate(v.follow_up_at) : ''].filter(Boolean).join(' · ');
    return `<div class="vcard ${open ? 'open' : ''}" id="c-${esc(v.uuid)}"><button type="button" class="vrow" data-u="${esc(v.uuid)}">
      <span class="num" style="background:${v.approval_status === 'pending_new' ? '#f2a33a' : STATUS_COL(v.op_status)}">${n}</span>
      <span class="mid"><b>${esc(vName(v))}</b><span class="meta">${esc([v.master_id, v.op_status, projs, flags].filter(Boolean).join(' · '))}</span></span>
      ${v._d != null ? `<span class="km">${esc(fmtDist(v._d))}<small>${esc(t('straightShort'))}</small></span>` : ''}<span class="chev">▾</span></button>
      ${open ? detailBody(v) : ''}</div>`;
  }
  function detailBody(v) {
    const tasks = venueTasks(v), byP = {};
    tasks.forEach(tk => (byP[tk.project] = byP[tk.project] || []).push(tk));
    const dirUrl = hasGps(v) ? `https://www.google.com/maps/dir/?api=1&destination=${v.lat},${v.lng}` : (v.maps_url || '');
    const gpsTxt = !hasGps(v) ? t('noGps') : (v.gps_verified ? '✅ ' + t('verified') + (v.gps_accuracy_m ? ' ±' + v.gps_accuracy_m + ' ' + t('m') : '') : '⚠ ' + t('unverified'));
    const contactRow = c => { if (!c) return ''; const o = splitContact(c); const tel = o.phone.replace(/[\s-]/g, '');
      return `<div><span class="k">${esc(t('contact'))}:</span> ${esc(o.name)}${o.phone ? ` · 📞 <a href="tel:${esc(tel)}">${esc(o.phone)}</a>` : ''}${o.line ? ` · 💬 <a href="${esc(lineUrl(o.line))}" target="_blank" rel="noopener">LINE ${esc(o.line)}</a>` : ''}</div>`; };
    const row = (k, val) => val ? `<div><span class="k">${esc(k)}:</span> ${esc(val)}</div>` : '';
    return `<div class="vbody">
      <div>${projTags(v)} ${statusTags(v)}</div>
      ${row(t('region'), v.region)}${row(t('industry'), v.industry)}${contactRow(v.contact)}${row('🕘 ' + t('hoursLbl'), hoursText(v.hours))}${row('👥 ' + t('capLbl'), capText(v.capacity))}${row(t('address'), v.address)}
      <div><span class="k">GPS:</span> ${esc(gpsTxt)}</div>
      ${v.has_photo && feat('photo') ? `<div><button type="button" class="linkbtn" id="photoBtn">📷 ${esc(t('viewPhoto'))}</button><div id="photoBox"></div></div>` : ''}
      ${feat('follow_up') ? `<div id="fuBox"><span class="k">📅 ${esc(t('followUp'))}:</span> ${v.follow_up_at ? `<b class="${v.follow_up_at < todayIso() ? 'late' : ''}">${esc(fmtDate(v.follow_up_at))}</b>${v.follow_up_note ? ' · ' + esc(v.follow_up_note) : ''}` : `<span class="muted">${esc(t('followNone'))}</span>`} <button type="button" class="linkbtn" id="fuEdit">${esc(v.follow_up_at ? t('change') : t('followSet'))}</button></div>` : ''}
      ${v.notes ? `<div style="white-space:pre-wrap"><span class="k">${esc(t('notes'))}:</span> ${esc(v.notes)}</div>` : ''}
      <div><span class="k">${esc(t('tasks'))}:</span> ${Object.keys(byP).length ? Object.keys(byP).map(p => `<div><span class="tag ${p}">${esc(projLabel(p))}</span><ul class="tasklist">${byP[p].map(tk => `<li>${esc(tk.task_type)}: ${esc(tk.name)} <span class="muted">(${esc(t(tk.posture))}, ${esc(t(tk.movement))}${tk.spot ? ', ' + esc(tk.spot) : ''})</span></li>`).join('')}</ul></div>`).join('') : `<span class="muted">${esc(t('noTasks'))}${v.task_types ? ' · ' + esc(v.task_types) : ''}</span>`}</div>
      <div class="acts">${dirUrl ? `<a class="btn green" href="${esc(dirUrl)}" target="_blank" rel="noopener">🧭 ${esc(t('directions'))}</a>` : ''}
        <button type="button" class="btn" id="edit">✏️ ${esc(t('update'))}</button></div>
      ${!v.gps_verified ? `<button type="button" class="btn" id="saveHere" style="margin-top:6px">${esc(t('saveHere'))}</button>` : ''}
      <div id="hereMsg" class="gpsnote"></div></div>`;
  }
  function bindOpenCard() {
    const v = S.selected && S.venues.find(x => x.uuid === S.selected);
    if (!v || !$('edit')) return;
    $('edit').onclick = () => { S.edit = null; S.editTarget = v.uuid; go('add'); };
    if ($('saveHere')) $('saveHere').onclick = () => saveHere(v);
    if ($('photoBtn')) $('photoBtn').onclick = () => { $('photoBtn').remove(); showPhoto(v.uuid, $('photoBox')); };
    if ($('fuEdit')) $('fuEdit').onclick = () => {
      $('fuBox').innerHTML = `<span class="k">📅 ${esc(t('followUp'))}</span><div class="row" style="margin-top:4px"><input class="in" type="date" id="fuDate" min="${todayIso()}" value="${esc(v.follow_up_at || addDays(todayIso(), 3))}" style="flex:1"></div>
        <input class="in" id="fuNote" maxlength="200" placeholder="${esc(t('followNotePh'))}" value="${esc(v.follow_up_note || '')}" style="margin-top:6px">
        <div class="acts"><button type="button" class="btn primary" id="fuSave">${esc(t('save'))}</button>${v.follow_up_at ? `<button type="button" class="btn" id="fuClear">${esc(t('followClear'))}</button>` : ''}<button type="button" class="btn" id="fuCancel">${esc(t('cancel'))}</button></div><div id="fuMsg" class="small"></div>`;
      const send = async date => {
        $('fuMsg').textContent = t('saving');
        const r = await api('setFollowUp', { venueUuid: v.uuid, date, note: date ? $('fuNote').value.trim() : '' });
        if (!r.ok) { $('fuMsg').textContent = errText(r); return; }
        Object.assign(v, { follow_up_at: r.venue.follow_up_at, follow_up_note: r.venue.follow_up_note }); drawList(false);
      };
      $('fuSave').onclick = () => send($('fuDate').value);
      if ($('fuClear')) $('fuClear').onclick = () => send('');
      $('fuCancel').onclick = () => drawList(false);
    };
  }
  function openDetail(u, fromList) {
    S.selected = u;
    drawList(false);
    if (!u) return;
    const v = S.venues.find(x => x.uuid === u);
    if (S.map && v && hasGps(v)) S.map.setView([v.lat, v.lng], Math.max(S.map.getZoom(), 15));
    const card = $('c-' + u); if (card) card.scrollIntoView({ behavior: fromList ? 'smooth' : 'auto', block: 'start' });
  }
  function venueTasks(v) { return S.tasks.filter(tk => tk.venue_uuid === v.uuid); }
  /** One tap on site: capture phone GPS and save it to the venue (no other change). */
  function saveHere(v) {
    const msg = $('hereMsg'); msg.textContent = t('locating');
    navigator.geolocation.getCurrentPosition(async p => {
      const gps = { lat: +p.coords.latitude.toFixed(6), lng: +p.coords.longitude.toFixed(6), source: 'gps', accuracy: Math.round(p.coords.accuracy || 0) };
      const body = { submissionId: uuid(), venueUuid: v.uuid, baseVersion: v.version, venue: venuePayload(v), tasks: [], gps };
      msg.textContent = t('saving');
      const r = await submitWithConfirm(body);
      if (r.ok) { msg.textContent = t('gpsSaved', gps.accuracy); await refreshData(); }
      else msg.textContent = errText(r);
    }, () => { msg.textContent = t('gpsDenied'); }, { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
  }
  function venuePayload(v) {
    return { name_th: v.name_th, name_en: v.name_en, region: v.region, projects: (v.projects || []).filter(p => S.me.projects.includes(p)).length ? (v.projects || []).filter(p => S.me.projects.includes(p)) : [S.me.projects[0]],
      industry: v.industry, environment_type: v.environment_type, op_status: v.op_status, contact: v.contact, address: v.address, maps_url: v.maps_url, notes: v.notes, hours: v.hours || '', capacity: v.capacity || '' };
  }

  // ---------------- submit with backend confirmation ----------------
  /** Sends once; on a network error, asks the backend whether that submissionId was saved before saying anything. */
  async function submitWithConfirm(body, onState) {
    onState && onState('saving');
    let r = await api('submitVenue', body);
    if (r.code === 'network') {
      onState && onState('checking');
      for (let i = 0; i < 3; i++) {
        await sleep(2000 * (i + 1));
        const s = await api('submissionStatus', { submissionId: body.submissionId });
        if (s.ok && s.found) { r = s.result; break; }
        if (s.ok && !s.found) { r = { ok: false, code: 'network' }; break; }
        if (s.code === 'network' && (i >= 1 || !navigator.onLine)) break;   // still no signal: keep it on the phone (same id, so a later resend can't duplicate)
      }
    }
    return r;
  }

  // ---------------- add / update form ----------------
  const draftKey = u => 'gv_draft_v1:' + S.sub + ':' + (u || 'new');
  function saveDraftNow() {
    if (!S.edit) return;
    const d = Object.assign({}, S.edit, { phase: undefined, result: undefined, photoUp: undefined, autoGps: undefined }), k = draftKey(S.edit.venueUuid);
    try { localStorage.setItem(k, JSON.stringify(d)); }
    catch (e) { ls.set(k, Object.assign(d, { photo: '' })); }   // storage full: keep the typed data, drop the photo
  }
  let draftTimer = null;
  const saveDraftSoon = () => { clearTimeout(draftTimer); draftTimer = setTimeout(saveDraftNow, 400); };
  function newEdit(v) {
    const myP = S.me.projects;
    const defP = S.project !== 'all' && myP.includes(S.project) ? [S.project] : (myP.length === 1 ? myP.slice() : []);
    const lastRegion = ls.get('gv_region', '');
    const projDefRegion = ((S.config.projects.find(p => p.key === defP[0]) || {}).regions || [])[0] || 'Bangkok';
    if (!v) return { venueUuid: '', baseVersion: 0, f: { name_th: '', name_en: '', region: lastRegion || projDefRegion, projects: defP, industry: '', environment_type: '', op_status: S.config.defaultStatus || 'TBC', contact: '', address: '', maps_url: '', notes: '', hours: '', capacity: '' }, tasks: [], gps: null, submissionId: '', errors: {}, locMode: ls.get('gv_locmode', 'here') };
    return { venueUuid: v.uuid, baseVersion: v.version, base: venuePayload(v), f: Object.assign(venuePayload(v), { notes: '' }), origNotes: v.notes, tasks: venueTasks(v).map(tk => Object.assign({}, tk)), gps: null, submissionId: '', errors: {}, masterId: v.master_id, pendingNew: v.approval_status === 'pending_new' };
  }
  function renderForm() {
    if (S.edit && S.edit.phase === 'queued') S.edit = null;   // that one is waiting in the outbox; start fresh
    const target = S.editTarget ? S.venues.find(v => v.uuid === S.editTarget) : null;
    if (!S.edit || (S.edit.venueUuid || '') !== (target ? target.uuid : '')) {
      const d = ls.get(draftKey(target && target.uuid), null);
      S.edit = d && d.f ? Object.assign(newEdit(target), d, { errors: {} }) : newEdit(target);
      if (d && d.f) S.draftNote = true;
    }
    const E = S.edit, f = E.f, m = $('main');
    if (E.phase === 'done') return renderDone();
    const regs = S.config.regionMap || [];
    const regOpt = r => `<option value="${esc(r.en)}" ${f.region === r.en ? 'selected' : ''}>${esc(S.lang === 'th' ? r.th + ' · ' + r.en : r.en)}</option>`;
    const myP = S.me.projects;
    const allOn = myP.length > 1 && myP.every(p => f.projects.includes(p));
    const err = k => E.errors[k] ? ' err' : '';
    const industries = [...new Set(S.venues.map(v => v.industry).filter(Boolean))].sort();
    const ct = splitContact(f.contact);
    const sec = (n, txt) => `<div class="small" style="font-weight:800;color:var(--g-dk);margin:2px 0 4px">${n} · ${esc(txt)}</div>`;
    m.innerHTML = `<div class="formwrap">
      ${target ? `<div class="card small"><b>${esc(target.master_id || t('pending'))}</b> · ${esc(vName(target))}</div>` : ''}
      ${target && infoFor(target.uuid) ? `<div class="card warnbox" style="margin:8px"><b>📝 ${esc(t('infoAsked'))}</b><br>${esc(infoFor(target.uuid))}</div>` : ''}
      ${S.draftNote ? `<div class="card warnbox" style="margin:8px">${esc(t('draftRestored'))} <button class="chip" id="discard">${esc(t('discardDraft'))}</button></div>` : ''}
      <div class="card">${sec(1, t('secVenue'))}
      <label class="f" for="name_th">${esc(t('nameTh'))} *</label><input class="in${err('name_th')}" id="name_th" maxlength="120" value="${esc(f.name_th)}"><div id="dupLive"></div>
      <label class="f">${esc(t('project'))} *</label><div class="row${err('projects')}" id="pChips">
        ${myP.map(p => `<button type="button" class="chip ${f.projects.includes(p) && !allOn ? 'on' : ''}" data-p="${p}">${esc(projLabel(p))}</button>`).join('')}
        ${myP.length > 1 ? `<button type="button" class="chip ${allOn ? 'on' : ''}" data-p="__all">${esc(t('all'))}</button>` : ''}</div>
      ${E.errors.projects ? `<div class="errtxt">${esc(t('req'))}</div>` : ''}
      <label class="f" for="region">${esc(t('region'))} *</label><select class="in${err('region')}" id="region">${regs.slice(0, 4).map(regOpt).join('')}<option disabled>──────</option>${regs.slice(4).sort((a, b) => a.en.localeCompare(b.en)).map(regOpt).join('')}</select>
      </div>
      <div class="card">${sec(2, t('location'))}
      <div class="seg locseg" role="group" aria-label="${esc(t('locPick'))}"><button type="button" id="locHere" class="${E.locMode === 'here' ? 'on' : ''}">${esc(t('locHere'))}</button><button type="button" id="locRemote" class="${E.locMode === 'remote' ? 'on' : ''}">${esc(t('locRemote'))}</button></div>
      ${E.locMode === 'here' ? `<div class="locrow"><div class="gpsnote" id="gpsNote">${esc(gpsNoteText())}</div><button type="button" class="linkbtn" id="gpsBtn">${esc(t('locAgain'))}</button></div>`
        : E.locMode === 'remote' ? `<div class="small muted" style="margin-top:8px">${esc(t('locRemoteHint'))}</div><div class="gpsnote" id="gpsNote">${esc(gpsNoteText())}</div>`
        : `<div class="gpsnote" id="gpsNote">${esc(gpsNoteText())}</div>`}
      ${feat('photo') ? `<div class="photorow"><label class="btn" for="photoIn">📷 ${esc(E.photo || (target && target.has_photo) ? t('photoChange') : t('photoAdd'))}</label><input type="file" id="photoIn" accept="image/*" capture="environment" class="hide">
        ${E.photo ? `<img class="thumb" alt="" src="${E.photo}"><button type="button" class="linkbtn" id="photoDel">${esc(t('remove'))}</button>` : `<span class="small muted">${esc(target && target.has_photo ? t('photoHave') : t('photoHint'))}</span>`}</div>` : ''}
      <div id="locMore" class="${E.locMode === 'remote' || E.errors.maps_url ? '' : 'hide'}" style="margin-top:8px">
        <label class="f small" for="maps_url">${esc(t('orPaste'))}</label><input class="in${err('maps_url')}" id="maps_url" inputmode="url" placeholder="${esc(t('pasteHint'))}" value="${esc(f.maps_url)}">
        <div class="small muted" style="margin-top:8px">${esc(t('orPick'))}</div><div id="mini" class="mini"></div></div>
      </div>
      <div class="card" style="padding-bottom:4px">${sec(3, t('tasks'))}${!E.venueUuid ? `<button type="button" class="linkbtn" id="copyFrom" style="margin:0 0 8px">${esc(t('copyFrom'))}</button><div id="copyNote"></div>` : ''}<div id="taskSecs"></div></div>
      ${feat('capacity') ? `<div class="card">${sec(4, t('secCap'))}<div class="small muted" style="margin:-4px 0 8px">${esc(t('capHint'))}</div><div id="capBox"></div></div>` : ''}
      <div class="card">${sec(feat('capacity') ? 5 : 4, t('secContact'))}
      <label class="f" for="c_name">${esc(t('cName'))} *</label><input class="in${err('c_name')}" id="c_name" maxlength="60" autocomplete="off" placeholder="${esc(t('cNamePh'))}" value="${esc(ct.name)}">
      ${E.errors.c_name ? `<div class="errtxt">${esc(t('req'))}</div>` : ''}
      <label class="f" for="c_phone">${esc(t('cPhone'))} *</label><input class="in${err('c_phone')}" id="c_phone" maxlength="20" type="tel" inputmode="tel" autocomplete="off" placeholder="${esc(t('cPhonePh'))}" value="${esc(ct.phone)}">
      ${E.errors.c_phone ? `<div class="errtxt">${esc(E.errors.c_phoneBad ? t('cPhoneBad') : t('req'))}</div>` : ''}
      <label class="f" for="c_line">${esc(t('cLine'))}</label><input class="in" id="c_line" maxlength="40" autocapitalize="off" autocomplete="off" placeholder="${esc(t('cLinePh'))}" value="${esc(ct.line)}">
      </div>
      ${feat('hours') ? `<div class="card">${sec(feat('capacity') ? 6 : 5, t('secHours'))}<div id="hoursBox"></div></div>` : ''}
      <div class="card">${sec(4 + (feat('capacity') ? 1 : 0) + 1 + (feat('hours') ? 1 : 0), t('secMore'))}
      <details id="detMore" ${E.showMore || target ? 'open' : ''}><summary class="small" style="font-weight:700;cursor:pointer">${esc(t('showMore'))}</summary>
      <label class="f" for="name_en">${esc(t('nameEn'))}</label><input class="in" id="name_en" maxlength="120" value="${esc(f.name_en)}">
      <label class="f" for="op_status">${esc(t('statusLbl'))}</label><select class="in" id="op_status">${(S.config.statuses || []).map(x => `<option ${f.op_status === x ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>
      <label class="f" for="industry">${esc(t('industry'))}</label><input class="in" id="industry" list="dlInd" maxlength="80" value="${esc(f.industry)}"><datalist id="dlInd">${industries.map(x => `<option value="${esc(x)}">`).join('')}</datalist>
      <label class="f" for="environment_type">${esc(t('envType'))}</label><select class="in" id="environment_type"><option value="">${esc(t('envNone'))}</option>${(S.config.environmentTypes || []).map(x => `<option ${f.environment_type === x ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>
      <label class="f" for="address">${esc(t('address'))}</label><input class="in" id="address" maxlength="300" placeholder="${esc(t('addressPh'))}" value="${esc(f.address)}">
      <label class="f" for="notes">${esc(t('notes'))}</label>${E.origNotes ? `<div class="small muted" style="white-space:pre-wrap">${esc(E.origNotes)}</div>` : ''}<textarea class="in" id="notes" maxlength="1000" placeholder="${esc(t('notesPh'))}">${esc(f.notes)}</textarea>
      </details></div>
    <div class="sticky"><div id="formMsg"></div><div id="progress" class="progress small"></div><button class="btn primary big" id="saveBtn">${esc(t('save'))}</button></div></div>`;
    if ($('photoIn')) $('photoIn').onchange = async e => { const fl = e.target.files && e.target.files[0]; if (!fl) return; try { E.photo = await shrinkPhoto(fl); E.photoId = ''; startPhotoUpload(E); saveDraftSoon(); renderForm(); } catch (x) { formState('', `<div class="badbox">${esc(t('photoBad'))}</div>`); } };
    if ($('photoDel')) $('photoDel').onclick = () => { E.photo = ''; E.photoId = ''; E.photoUp = null; saveDraftSoon(); renderForm(); };
    const setMode = md => { if (E.locMode === md) return; E.locMode = md; if (!E.venueUuid) ls.set('gv_locmode', md);
      if (md === 'remote' && E.gps && E.gps.source === 'gps') E.gps = null;   // a fix taken away from the venue (e.g. at the office) is not the venue
      saveDraftSoon(); renderForm(); if (md === 'here') captureGps(); };
    $('locHere').onclick = () => setMode('here'); $('locRemote').onclick = () => setMode('remote');
    if ($('copyFrom')) $('copyFrom').onclick = openCopyFrom;
    $('main').oninput = $('main').onclick = () => setTimeout(updateProgress, 0);
    $('name_th').addEventListener('input', () => { clearTimeout(S.dupT); S.dupT = setTimeout(liveDup, 350); });
    $('c_phone').addEventListener('blur', () => { const x = fmtPhone($('c_phone').value); if (x !== $('c_phone').value) { $('c_phone').value = x; $('c_phone').dispatchEvent(new Event('input')); } liveDup(); });
    $('detMore').ontoggle = () => { E.showMore = $('detMore').open; };
    if ($('discard')) $('discard').onclick = () => { ls.del(draftKey(E.venueUuid)); S.draftNote = false; S.edit = null; renderForm(); };
    ['c_name', 'c_phone', 'c_line'].forEach(id => $(id).oninput = $(id).onchange = () => { f.contact = joinContact({ name: $('c_name').value, phone: $('c_phone').value, line: $('c_line').value }); saveDraftSoon(); });
    ['name_th', 'name_en', 'industry', 'address', 'notes', 'region', 'environment_type', 'op_status'].forEach(id => $(id).oninput = $(id).onchange = e => { f[id] = e.target.value; if (id === 'region') ls.set('gv_region', f.region); saveDraftSoon(); });
    $('maps_url').onchange = onMapsUrl;
    document.querySelectorAll('#pChips .chip').forEach(c => c.onclick = () => {
      if (c.dataset.p === '__all') f.projects = allOn ? [] : myP.slice();
      else { f.projects = f.projects.includes(c.dataset.p) ? f.projects.filter(x => x !== c.dataset.p) : f.projects.concat(c.dataset.p); }
      if (f.capacity) { const o = capObj(f.capacity); Object.keys(o).forEach(k => { if (k !== 'max' && !f.projects.includes(k)) delete o[k]; }); f.capacity = capStr(o); }
      saveDraftSoon(); renderForm();
    });
    if ($('gpsBtn')) $('gpsBtn').onclick = captureGps;
    $('saveBtn').onclick = () => confirmSubmit();
    drawTasks(); drawHours(); drawCap(); if (E.locMode === 'remote' || E.errors.maps_url) drawMini();
    liveDup(); updateProgress();
    if (E.locMode === 'here' && !E.gps && !E.autoGps && !E.venueUuid) { E.autoGps = true; captureGps(); }   // new venue: locate right away
    if (!E.f.projects.length) $('taskSecs').innerHTML = `<div class="small muted" style="padding-bottom:8px">${esc(t('pickProjectFirst'))}</div>`;
  }
  function gpsNoteText() {
    const E = S.edit, g = E.gps;
    if (!g) { const v = E.venueUuid && S.venues.find(x => x.uuid === E.venueUuid); return v && hasGps(v) ? (v.gps_verified ? '✅ ' + t('verified') : '⚠ ' + t('unverified')) : t('gpsNone'); }
    if (g.source === 'gps') return t('gpsOk', g.accuracy, g.accuracy <= 100);
    if (g.source === 'link') return t('gpsFromLink');
    return t('gpsPicked');
  }
  function setGps(g) { S.edit.gps = g; if ($('gpsNote')) $('gpsNote').textContent = gpsNoteText(); drawMini(); saveDraftSoon(); liveDup(); updateProgress(); }
  function captureGps() {
    const note = x => { if ($('gpsNote')) $('gpsNote').textContent = x; };
    if (!navigator.geolocation) { note(t('gpsDenied')); return; }
    note(t('locating'));
    const E0 = S.edit;
    navigator.geolocation.getCurrentPosition(p => { if (S.edit === E0 && E0.locMode !== 'remote') setGps({ lat: +p.coords.latitude.toFixed(6), lng: +p.coords.longitude.toFixed(6), source: 'gps', accuracy: Math.round(p.coords.accuracy || 0) }); },
      () => note(t('gpsDenied')), { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
  }
  function coordsFromText(u) {
    try { u = decodeURIComponent(u); } catch (e) { }
    const pats = [/!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/, /[?&](?:q|query|ll|destination|center)=(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/, /@(-?\d{1,2}\.\d+),(-?\d{1,3}\.\d+)/, /^\s*(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)\s*$/];
    for (const p of pats) { const m = u.match(p); if (m) { const lat = +m[1], lng = +m[2]; if (lat >= 5 && lat <= 21 && lng >= 97 && lng <= 106.5) return { lat: +lat.toFixed(6), lng: +lng.toFixed(6) }; } }
    return null;
  }
  async function onMapsUrl(e) {
    const E = S.edit, raw = e.target.value.trim();
    const c = coordsFromText(raw);
    if (c) { if (!/^https:\/\//i.test(raw)) { E.f.maps_url = ''; e.target.value = ''; } else E.f.maps_url = raw; setGps({ lat: c.lat, lng: c.lng, source: 'link', accuracy: '' }); return; }
    E.f.maps_url = raw; saveDraftSoon();
    if (!/^https:\/\//i.test(raw)) { E.errors.maps_url = raw ? 1 : 0; e.target.classList.toggle('err', !!raw); return; }
    e.target.classList.remove('err'); delete E.errors.maps_url;
    $('gpsNote').textContent = t('linkChecking');
    const r = await api('resolveLink', { url: raw });
    if (r.ok && r.coords) setGps({ lat: r.coords.lat, lng: r.coords.lng, source: 'link', accuracy: '' });
    else $('gpsNote').textContent = t('linkFail');
  }
  function drawMini() {
    const E = S.edit, el = $('mini'); if (!el || !el.offsetParent) return;
    if (S.mini) { S.mini.remove(); S.mini = null; }
    const v = E.venueUuid && S.venues.find(x => x.uuid === E.venueUuid);
    const cur = E.gps || (v && hasGps(v) ? { lat: v.lat, lng: v.lng } : null);
    S.mini = L.map(el).setView(cur ? [cur.lat, cur.lng] : (S.pos ? [S.pos.lat, S.pos.lng] : [13.7563, 100.5018]), cur ? 16 : 11);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap' }).addTo(S.mini);
    if (cur) L.marker([cur.lat, cur.lng]).addTo(S.mini);
    S.mini.on('click', ev => setGps({ lat: +ev.latlng.lat.toFixed(6), lng: +ev.latlng.lng.toFixed(6), source: 'map', accuracy: '' }));
  }
  function drawTasks() {
    const E = S.edit, box = $('taskSecs'); if (!box) return;
    const spots = [...new Set(E.tasks.map(x => x.spot).filter(Boolean))];
    box.innerHTML = E.f.projects.map(p => {
      const rows = E.tasks.map((tk, i) => [tk, i]).filter(([tk]) => tk.project === p && !tk.remove);
      const qk = quickTasks(p);
      return `<div style="margin-bottom:8px"><b class="small"><span class="tag ${p}">${esc(projLabel(p))}</span> ${esc(t('tasksFor', projLabel(p)))}</b>
        ${qk.length ? `<div class="small muted" style="margin:6px 0 4px">${esc(t('quickTasks'))}</div><div class="quick">${qk.map((q, k) => `<button type="button" class="qchip" data-qp="${p}" data-qk="${k}"><b>+ ${esc(q.name)}</b><span>${esc(q.task_type)}${q.posture ? ' · ' + esc(t(q.posture)) + ' · ' + esc(t(q.movement)) : ''}</span></button>`).join('')}</div>` : ''}
        ${rows.map(([tk, i]) => taskCard(tk, i, spots)).join('')}
        <button type="button" class="btn" data-add="${p}">${esc(t('addTask'))}</button></div>`;
    }).join('');
    box.querySelectorAll('[data-qk]').forEach(b => b.onclick = () => { const q = quickTasks(b.dataset.qp)[+b.dataset.qk]; E.tasks.push({ project: b.dataset.qp, task_type: q.task_type, name: q.name, posture: q.posture, movement: q.movement, spot: '' }); saveDraftSoon(); drawTasks(); updateProgress(); });
    box.querySelectorAll('[data-add]').forEach(b => b.onclick = () => { E.tasks.push({ project: b.dataset.add, task_type: '', name: '', posture: '', movement: '', spot: '' }); saveDraftSoon(); drawTasks(); });
    box.querySelectorAll('[data-i]').forEach(el => {
      const i = +el.dataset.i, k = el.dataset.k, tk = E.tasks[i];
      if (el.tagName === 'BUTTON') el.onclick = () => {
        if (k === 'remove') { if (tk.uuid) tk.remove = true; else E.tasks.splice(i, 1); }
        else tk[k] = el.dataset.val;
        saveDraftSoon(); drawTasks();
      };
      else el.oninput = el.onchange = () => { tk[k] = el.value; if (k === 'task_type') { tk.name = tk.name || ''; drawTasks(); } saveDraftSoon(); };
    });
  }
  /** One-tap tasks: what the team already filmed for this project, most used first, with its usual posture/movement. */
  function quickTasks(p) {
    const have = new Set(S.edit.tasks.filter(tk => tk.project === p && !tk.remove).map(tk => tk.name.trim().toLowerCase()));
    const by = {};
    S.tasks.filter(tk => tk.project === p && tk.name).forEach(tk => {
      const k = tk.name.trim().toLowerCase(); if (have.has(k)) return;
      const o = by[k] = by[k] || { name: tk.name.trim(), task_type: tk.task_type, n: 0, pm: {} };
      o.n++; const pm = (tk.posture || '') + '|' + (tk.movement || ''); o.pm[pm] = (o.pm[pm] || 0) + 1;
    });
    S.catalog.filter(c => (!c.projects || !c.projects.length || c.projects.includes(p)) && !have.has(c.name.trim().toLowerCase()) && !by[c.name.trim().toLowerCase()])
      .forEach(c => { by[c.name.trim().toLowerCase()] = { name: c.name.trim(), task_type: c.task_type, n: 0, pm: {} }; });
    return Object.values(by).filter(o => (S.config.taskTypes || []).includes(o.task_type)).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name)).slice(0, 8)
      .map(o => { const top = Object.keys(o.pm).sort((a, b) => o.pm[b] - o.pm[a])[0] || '|'; const [posture, movement] = top.split('|'); return { name: o.name, task_type: o.task_type, posture, movement }; });
  }
  function taskCard(tk, i, spots) {
    const E = S.edit, e = k => E.errors['t' + i + k] ? ' err' : '';
    const names = S.catalog.filter(c => !tk.task_type || c.task_type === tk.task_type).map(c => c.name);
    const seg = (k, opts) => `<div class="seg${e(k)}">${opts.map(o => `<button type="button" class="${tk[k] === o ? 'on' : ''}" data-i="${i}" data-k="${k}" data-val="${o}">${esc(t(o))}</button>`).join('')}</div>`;
    return `<div class="taskcard"><div class="row" style="justify-content:space-between"><b class="small">#${i + 1}</b><button type="button" class="chip" data-i="${i}" data-k="remove">✕ ${esc(t('remove'))}</button></div>
      <label class="f small">${esc(t('taskType'))} *</label><select class="in${e('task_type')}" data-i="${i}" data-k="task_type"><option value="">—</option>${(S.config.taskTypes || []).map(x => `<option ${tk.task_type === x ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>
      <label class="f small">${esc(t('taskName'))} *</label><input class="in${e('name')}" list="dl${i}" maxlength="120" placeholder="${esc(t('taskNamePh'))}" data-i="${i}" data-k="name" value="${esc(tk.name)}"><datalist id="dl${i}">${[...new Set(names)].map(n => `<option value="${esc(n)}">`).join('')}</datalist>
      ${E.errors['t' + i + 'dup'] ? `<div class="errtxt">${esc(t('dupTask'))}</div>` : ''}
      <div class="grid2"><div><label class="f small">${esc(t('posture'))} *</label>${seg('posture', ['standing', 'sitting'])}</div><div><label class="f small">${esc(t('movement'))} *</label>${seg('movement', ['stationary', 'ambulatory'])}</div></div>
      <label class="f small">${esc(t('spot'))}</label><input class="in" list="dlSpot${i}" maxlength="80" placeholder="${esc(t('spotPh'))}" data-i="${i}" data-k="spot" value="${esc(tk.spot)}"><datalist id="dlSpot${i}">${spots.map(n => `<option value="${esc(n)}">`).join('')}</datalist></div>`;
  }
  // ---------------- opening days + hours ----------------
  // Stored in the master's "Opening hours" column in one plain format: "Mon–Fri 08:00–17:00", "Daily 24 hrs", "Mon, Wed, Sat 09:00–18:00".
  const DAY_EN = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const TIMES = Array.from({ length: 49 }, (_, i) => String(Math.floor(i / 2)).padStart(2, '0') + ':' + (i % 2 ? '30' : '00'));
  function parseHours(str) {
    const m = String(str || '').trim().match(/^(.+?)\s+(24 hrs|(\d{2}:\d{2})–(\d{2}:\d{2}))$/);
    if (!m) return null;
    const days = Array(7).fill(false);
    if (m[1] === 'Daily') days.fill(true);
    else for (const part of m[1].split(/,\s*/)) {
      const r = part.split('–'), a = DAY_EN.indexOf(r[0]), b = DAY_EN.indexOf(r[1] || r[0]);
      if (a < 0 || b < 0 || b < a) return null;
      for (let i = a; i <= b; i++) days[i] = true;
    }
    return { days, allDay: m[2] === '24 hrs', open: m[3] || '08:00', close: m[4] || '17:00' };
  }
  function fmtHours(h, names) {
    names = names || DAY_EN;
    if (!h || !h.days.some(Boolean)) return '';
    let d;
    if (h.days.every(Boolean)) d = names === DAY_EN ? 'Daily' : t('hDaily');
    else {
      const runs = []; let i = 0;
      while (i < 7) { if (!h.days[i]) { i++; continue; } let j = i; while (j + 1 < 7 && h.days[j + 1]) j++; runs.push(j - i >= 2 ? names[i] + '–' + names[j] : j > i ? names[i] + ', ' + names[j] : names[i]); i = j + 1; }
      d = runs.join(', ');
    }
    return d + ' ' + (h.allDay ? (names === DAY_EN ? '24 hrs' : t('h24')) : h.open + '–' + h.close);
  }
  const hoursValid = str => { const h = parseHours(str); return !!h && h.days.some(Boolean) && (h.allDay || h.open !== h.close); };
  /** In the app's language; text typed straight into the sheet is shown as it is. */
  const hoursText = str => { const h = parseHours(str); return h ? fmtHours(h, t('hDays')) : String(str || ''); };
  function drawHours() {
    const box = $('hoursBox'); if (!box) return;
    const E = S.edit, f = E.f;
    if (!E.hrs) E.hrs = parseHours(f.hours) || { days: Array(7).fill(false), allDay: false, open: '08:00', close: '17:00' };
    const h = E.hrs, names = t('hDays');
    const same = arr => h.days.every((x, i) => x === arr[i]);
    const P = { daily: [1, 1, 1, 1, 1, 1, 1], monfri: [1, 1, 1, 1, 1, 0, 0], monsat: [1, 1, 1, 1, 1, 1, 0] };
    const opt = (sel, list) => list.map(x => `<option ${x === sel ? 'selected' : ''}>${x}</option>`).join('');
    const old = f.hours && !parseHours(f.hours) ? f.hours : '';
    box.innerHTML = `${old ? `<div class="small muted" style="margin-bottom:6px">${esc(t('hOld'))}: ${esc(old)}</div>` : ''}
      <div class="row">${Object.keys(P).map(k => `<button type="button" class="chip ${same(P[k].map(Boolean)) ? 'on' : ''}" data-hp="${k}">${esc(t(k === 'daily' ? 'hDaily' : k === 'monfri' ? 'hMonFri' : 'hMonSat'))}</button>`).join('')}
        <button type="button" class="chip ${h.allDay ? 'on' : ''}" data-h24="1">${esc(t('h24'))}</button></div>
      <div class="days${E.errors.hours && !h.days.some(Boolean) ? ' err' : ''}">${names.map((n, i) => `<button type="button" class="${h.days[i] ? 'on' : ''}" data-hd="${i}" aria-pressed="${h.days[i]}">${esc(n)}</button>`).join('')}</div>
      ${h.allDay ? '' : `<div class="hrow"><div><label class="f small" for="hOpen">${esc(t('hOpen'))}</label><select class="in" id="hOpen">${opt(h.open, TIMES.slice(0, 48))}</select></div>
        <div><label class="f small" for="hClose">${esc(t('hClose'))}</label><select class="in${E.errors.hours && h.open === h.close ? ' err' : ''}" id="hClose">${opt(h.close, TIMES.slice(1))}</select></div></div>`}
      <div class="small" style="margin-top:6px;font-weight:700">${h.days.some(Boolean) ? '🕘 ' + esc(fmtHours(h, names)) : `<span class="${E.errors.hours ? 'errtxt' : 'muted'}">${esc(t('hDaysReq'))}</span>`}</div>`;
    const commit = () => { f.hours = fmtHours(h); if (E.errors.hours && hoursValid(f.hours)) delete E.errors.hours; saveDraftSoon(); drawHours(); updateProgress(); };
    box.querySelectorAll('[data-hp]').forEach(b => b.onclick = () => { h.days = P[b.dataset.hp].map(Boolean); commit(); });
    box.querySelectorAll('[data-hd]').forEach(b => b.onclick = () => { h.days[+b.dataset.hd] = !h.days[+b.dataset.hd]; commit(); });
    box.querySelector('[data-h24]').onclick = () => { h.allDay = !h.allDay; commit(); };
    if ($('hOpen')) $('hOpen').onchange = e => { h.open = e.target.value; commit(); };
    if ($('hClose')) $('hClose').onchange = e => { h.close = e.target.value; commit(); };
  }

  // ---------------- max people (0.4): venue total + one number per project, stored as '{"max":3,"grape":2,"guava":1}' ----------------
  const capObj = str => { try { const o = typeof str === 'string' ? (str ? JSON.parse(str) : {}) : (str || {}); return o && typeof o === 'object' ? o : {}; } catch (e) { return {}; } };
  function capStr(o) { const keys = Object.keys(o).filter(k => o[k] !== '' && o[k] != null).sort((a, b) => a === 'max' ? -1 : b === 'max' ? 1 : a < b ? -1 : 1); const out = {}; keys.forEach(k => out[k] = +o[k]); return keys.length ? JSON.stringify(out) : ''; }
  function capText(str, en) {
    const c = capObj(str), parts = [];
    if (c.max != null) parts.push(en ? `max ${c.max}` : t('capMax', c.max));
    Object.keys(c).filter(k => k !== 'max').forEach(k => parts.push(`${projLabel(k)} ${c[k]}`));
    return parts.join(' · ');
  }
  const capValid = (str, projects) => { const c = capObj(str); return c.max >= 1 && (projects || []).every(p => c[p] >= 1); };
  function drawCap() {
    const box = $('capBox'); if (!box) return;
    const E = S.edit, f = E.f, c = capObj(f.capacity), er = !!E.errors.capacity;
    const rowsK = ['max'].concat(f.projects);
    box.innerHTML = rowsK.map(k => {
      const val = c[k] != null ? c[k] : '', bad = er && !(val >= 1);
      return `<div class="caprow${k === 'max' ? ' total' : ''}"><span class="caplbl">${k === 'max' ? esc(t('capVenue')) : `<span class="tag ${k}">${esc(projLabel(k))}</span> ${esc(t('capProj'))}`} *</span>
        <span class="stepper"><button type="button" data-cm="${k}" aria-label="−">−</button><input class="in${bad ? ' err' : ''}" inputmode="numeric" pattern="[0-9]*" maxlength="3" data-ck="${k}" value="${esc(val)}" aria-label="${esc(k === 'max' ? t('capVenue') : projLabel(k))}"><button type="button" data-cp="${k}" aria-label="+">+</button></span></div>`;
    }).join('') + (f.projects.length ? '' : `<div class="small muted">${esc(t('capPickProj'))}</div>`);
    const set = (k, n) => { const o = capObj(f.capacity); if (n === '' || n == null || isNaN(n)) delete o[k]; else o[k] = Math.max(0, Math.min(999, Math.round(n))); Object.keys(o).forEach(x => { if (x !== 'max' && !f.projects.includes(x)) delete o[x]; }); f.capacity = capStr(o); if (E.errors.capacity && capValid(f.capacity, f.projects)) delete E.errors.capacity; saveDraftSoon(); updateProgress(); };
    box.querySelectorAll('[data-ck]').forEach(i => i.oninput = () => { const x = i.value.replace(/\D/g, ''); if (x !== i.value) i.value = x; set(i.dataset.ck, x === '' ? '' : +x); });
    box.querySelectorAll('[data-cm],[data-cp]').forEach(b => b.onclick = () => { const k = b.dataset.cm || b.dataset.cp, cur = capObj(f.capacity)[k] || 0; set(k, b.dataset.cm ? Math.max(0, cur - 1) : cur + 1); drawCap(); });
  }

  // ---------------- form helpers: progress, phone format, live duplicates, copy from a venue ----------------
  function fmtPhone(p) {
    const d = String(p || '').replace(/[\s-]/g, '');
    if (/^0[689]\d{8}$/.test(d)) return d.slice(0, 3) + '-' + d.slice(3, 6) + '-' + d.slice(6);
    if (/^02\d{7}$/.test(d)) return '02-' + d.slice(2, 5) + '-' + d.slice(5);
    if (/^0\d{8}$/.test(d)) return d.slice(0, 3) + '-' + d.slice(3, 5) + '-' + d.slice(5);
    return String(p || '').trim();
  }
  function updateProgress() {
    const el = $('progress'), E = S.edit; if (!el || !E || E.phase === 'done') return;
    const keep = E.errors; validateForm(); const er = E.errors; E.errors = keep;
    const miss = [];
    if (er.name_th) miss.push(t('f_name_th')); if (er.projects) miss.push(t('f_projects')); if (er.region) miss.push(t('f_region'));
    if (Object.keys(er).some(k => /^t\d/.test(k))) miss.push(t('tasks'));
    if (er.capacity) miss.push(t('capLbl')); if (er.c_name) miss.push(t('cName')); if (er.c_phone) miss.push(t('cPhone')); if (er.hours) miss.push(t('f_hours'));
    el.innerHTML = miss.length ? `<span class="muted">${esc(t('missing'))}:</span> ${miss.map(esc).join(' · ')}` : `<span class="ok">${esc(t('ready'))}</span>`;
  }
  const normName = v => String(v || '').toLowerCase().replace(/^(ร้าน|บริษัท|บจก\.?|หจก\.?)\s*/, '').replace(/(จำกัด|co\.?,?\s*ltd\.?|company limited)$/i, '').replace(/[^a-z0-9฀-๿]/g, '');
  const phoneKeys = s => (String(s || '').match(/\+?\d[\d\s-]{7,}\d/g) || []).map(x => { let d = x.replace(/\D/g, ''); if (d.startsWith('66') && d.length >= 11) d = '0' + d.slice(2); return d.slice(-9); }).filter(d => d.length === 9);
  /** Same checks the server runs on save, shown while typing (new venues only). */
  function liveDup() {
    const box = $('dupLive'), E = S.edit; if (!box || !E || E.venueUuid) return;
    const n = normName(E.f.name_th) || normName(E.f.name_en), pk = phoneKeys(E.f.contact), g = E.gps, R = S.config.duplicateRadiusM || 150;
    const hits = [];
    for (const v of S.venues) {
      const why = [], a = normName(v.name_th), b = normName(v.name_en);
      if (n.length >= 3 && [a, b].some(x => x && (x === n || (n.length >= 4 && x.length >= 4 && (x.includes(n) || n.includes(x)))))) why.push('name');
      if (pk.length && phoneKeys(v.contact).some(k => pk.includes(k))) why.push('phone');
      const dm = g && hasGps(v) ? distM(g, v) : Infinity; if (dm <= R) why.push('near ' + Math.round(dm));
      if (why.length) hits.push({ v, why });
      if (hits.length >= 3) break;
    }
    box.innerHTML = hits.length ? `<div class="warnbox small" style="margin-top:6px"><b>⚠ ${esc(t('dupLive'))}</b>${hits.map(h => `<div style="margin-top:4px">${esc(h.v.master_id || t('pending'))} · ${esc(vName(h.v))} <span class="muted">(${esc(h.why.map(whyText).join(', '))})</span> <button type="button" class="chip" data-dv="${esc(h.v.uuid)}">${esc(t('dupView'))}</button></div>`).join('')}</div>` : '';
    box.querySelectorAll('[data-dv]').forEach(b => b.onclick = () => { saveDraftNow(); S.selected = b.dataset.dv; go('map'); });   // draft kept: back to "Add" restores it
  }
  function openCopyFrom() {
    const E = S.edit, d = document.createElement('div'); d.className = 'sheetbg'; d.id = 'copySheet';
    d.innerHTML = `<div class="sheet" role="dialog" aria-modal="true"><h3>${esc(t('copyTitle'))}</h3><input class="in" id="cpQ" placeholder="${esc(t('copySearch'))}" autocomplete="off"><div id="cpList" class="cplist"></div><div class="actions"><button class="btn" id="cpClose">${esc(t('close'))}</button></div></div>`;
    document.body.appendChild(d);
    const draw = () => {
      const q = $('cpQ').value.trim().toLowerCase();
      const list = S.venues.filter(v => venueTasks(v).length && (!q || [v.name_th, v.name_en, v.master_id].some(x => String(x || '').toLowerCase().includes(q)))).slice(0, 30);
      $('cpList').innerHTML = list.map(v => `<button type="button" class="cprow" data-cp="${esc(v.uuid)}"><b>${esc(vName(v))}</b> <span class="muted small">${esc(v.master_id || t('pending'))} · ${venueTasks(v).length} ${esc(t('tasks'))}${v.hours ? ' · 🕘' : ''}</span></button>`).join('') || `<div class="small muted">—</div>`;
      $('cpList').querySelectorAll('[data-cp]').forEach(b => b.onclick = () => {
        const v = S.venues.find(x => x.uuid === b.dataset.cp); d.remove();
        const ps = E.f.projects.length ? E.f.projects : (v.projects || []).filter(p => S.me.projects.includes(p));
        if (!E.f.projects.length) E.f.projects = ps.slice();
        const add = venueTasks(v).filter(tk => ps.includes(tk.project)).map(tk => ({ project: tk.project, task_type: tk.task_type, name: tk.name, posture: tk.posture, movement: tk.movement, spot: tk.spot || '' }));
        E.tasks = E.tasks.filter(tk => tk.uuid || tk.name.trim() || tk.task_type).concat(add);
        ['industry', 'environment_type'].forEach(k => { if (!E.f[k] && v[k]) E.f[k] = v[k]; });
        if (!E.f.hours && v.hours) { E.f.hours = v.hours; E.hrs = null; }
        saveDraftSoon(); renderForm();
        if ($('copyNote')) $('copyNote').innerHTML = `<div class="okbox small" style="margin-bottom:8px">✅ ${esc(t('copyDone', add.length, vName(v)))}</div>`;
      });
    };
    $('cpQ').oninput = draw; draw(); $('cpQ').focus();
    $('cpClose').onclick = () => d.remove(); d.onclick = e => { if (e.target === d) d.remove(); };
  }
  function startPhotoUpload(E) {
    const data = E.photo, key = uuid();
    E.photoUp = api('uploadPhoto', { submissionId: key, data }).then(r => { if (r.ok && E.photo === data) { E.photoId = r.photoId; saveDraftSoon(); } return r; });
    return E.photoUp;
  }

  // Venue contact person: stored in the master's single "Venue contact" column as "Name · Tel 08x · LINE id"
  const PHONE_RE = /(\+?\d[\d\s-]{7,}\d)/;
  function splitContact(c) {
    const o = { name: '', phone: '', line: '' }; c = String(c || '').trim(); if (!c) return o;
    const rest = []; let m2;
    c.split(/\s*·\s*/).forEach(p => {
      let m;
      if ((m = p.match(/^(?:tel|โทร)[:.]?\s*(.+)$/i))) o.phone = m[1].trim();
      else if ((m = p.match(/^line(?:\s*id)?[:.]?\s*(.+)$/i))) o.line = m[1].trim();
      else rest.push(p);
    });
    let name = rest.join(' ');
    if (!o.phone && (m2 = name.match(PHONE_RE))) { o.phone = m2[1].trim(); name = name.replace(m2[1], ''); }
    o.name = name.replace(/\s{2,}/g, ' ').replace(/[\s,/|-]+$/, '').trim();
    return o;
  }
  const joinContact = o => [o.name, o.phone && 'Tel ' + o.phone, o.line && 'LINE ' + o.line].map(x => (x || '').trim()).filter(Boolean).join(' · ');
  const phoneOk = p => { const d = String(p || '').replace(/[\s-]/g, ''); return !d || /^0\d{8,9}$/.test(d) || /^\+\d{9,13}$/.test(d); };
  function validateForm() {
    const E = S.edit, f = E.f, er = {};
    if (!f.name_th.trim() && !f.name_en.trim()) er.name_th = 1;
    if (!f.projects.length) er.projects = 1;
    if (!f.region) er.region = 1;
    if (f.maps_url && !/^https:\/\/\S+$/i.test(f.maps_url)) er.maps_url = 1;
    const ct = splitContact(f.contact), touched = f.contact !== (E.base || {}).contact;
    if (!E.venueUuid || touched) {   // required for new venues; for edits only when the contact is changed (old venues may have none yet)
      if (!ct.name) er.c_name = 1;
      if (!ct.phone) er.c_phone = 1;
    }
    if (touched && ct.phone && !phoneOk(ct.phone)) { er.c_phone = 1; er.c_phoneBad = 1; }
    if (feat('hours') && (!E.venueUuid || f.hours !== ((E.base || {}).hours || '')) && !hoursValid(f.hours)) er.hours = 1;
    if (feat('capacity') && (!E.venueUuid || f.capacity !== ((E.base || {}).capacity || '')) && !capValid(f.capacity, f.projects)) er.capacity = 1;
    const seen = {};
    E.tasks.forEach((tk, i) => {
      if (tk.remove || !f.projects.includes(tk.project)) return;
      if (!tk.task_type) er['t' + i + 'task_type'] = 1;
      if (!tk.name.trim()) er['t' + i + 'name'] = 1;
      if (!tk.posture) er['t' + i + 'posture'] = 1;
      if (!tk.movement) er['t' + i + 'movement'] = 1;
      const k = tk.project + '|' + tk.name.trim().toLowerCase() + '|' + (tk.spot || '').trim().toLowerCase();
      if (tk.name.trim() && seen[k]) er['t' + i + 'dup'] = er['t' + i + 'name'] = 1; seen[k] = 1;
    });
    E.errors = er;
    return !Object.keys(er).length;
  }
  function formState(st, extra) {
    const b = $('saveBtn'), m = $('formMsg'); if (!b) return;
    b.disabled = st === 'saving' || st === 'checking';
    b.textContent = st === 'saving' ? t('saving') : st === 'checking' ? t('checking') : st === 'failed' ? t('retry') : t('save');
    m.innerHTML = extra || '';
  }
  function infoFor(uuid) { const it = (S.mine || []).find(x => x.status === 'needs_info' && x.venue && x.venue.uuid === uuid); return it ? it.infoNote : ''; }
  /** Resize on the phone: max 1024 px JPEG, usually 80-200 KB. */
  function shrinkPhoto(file) {
    return new Promise((res, rej) => {
      const url = URL.createObjectURL(file), img = new Image();
      img.onload = () => {
        const k = Math.min(1, 1024 / Math.max(img.width, img.height)), c = document.createElement('canvas');
        c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
        let q = 0.72, d = c.toDataURL('image/jpeg', q);
        while (d.length > 900000 && q > 0.35) { q -= 0.12; d = c.toDataURL('image/jpeg', q); }
        res(d);
      };
      img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('image')); };
      img.src = url;
    });
  }
  function confirmSubmit() {
    const E = S.edit;
    if (!validateForm()) { submitForm(false); return; }   // shows the red fields
    const inLine = canPost();
    const d = document.createElement('div'); d.className = 'sheetbg'; d.id = 'confirmSheet';
    d.innerHTML = `<div class="sheet" role="dialog" aria-modal="true"><h3>${esc(t('confirmTitle'))}</h3>
      <div class="warnbox small">${esc(inLine ? t('confirmAuto') : t('confirmCopy'))}</div>
      <div class="small muted" style="margin:8px 0 4px">${esc(t('confirmPreview'))}</div><pre class="msg">${esc(buildMessage(previewResult()))}</pre>
      <div class="actions"><button class="btn" id="cBack">${esc(t('confirmBack'))}</button><button class="btn primary" id="cGo">${esc(inLine ? t('confirmSend') : t('save'))}</button></div></div>`;
    document.body.appendChild(d);
    $('cBack').onclick = () => d.remove();
    d.onclick = e => { if (e.target === d) d.remove(); };
    $('cGo').onclick = () => { d.remove(); S.saveT0 = performance.now(); submitForm(false); };
  }
  let busyTimer = null;
  function busy(on, step) {
    let o = $('busy');
    if (!on) { clearInterval(busyTimer); busyTimer = null; o && o.remove(); return; }
    if (!o) {
      o = document.createElement('div'); o.id = 'busy'; o.className = 'busybg'; o.setAttribute('role', 'alertdialog'); o.setAttribute('aria-live', 'polite');
      o.innerHTML = `<div class="busybox"><div class="spin"></div><div id="busyStep" class="busystep"></div><div class="small muted"><span id="busySec">0</span> ${esc(t('seconds'))}</div><div id="busyHint" class="small muted">${esc(t('busyHint'))}</div></div>`;
      document.body.appendChild(o);
      const t0 = Date.now();
      busyTimer = setInterval(() => { const sec = Math.round((Date.now() - t0) / 1000); $('busySec').textContent = sec; if (sec >= 15) $('busyHint').textContent = t('busySlow'); }, 1000);
    }
    $('busyStep').textContent = step;
  }
  async function submitForm(confirmDup) {
    const E = S.edit;
    if (!validateForm()) { if (E.errors.maps_url) E.locMode = 'remote'; renderForm(); formState('', `<div class="badbox">${esc(t('errFix'))}</div>`); const first = document.querySelector('.err'); first && first.scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
    E.submissionId = E.submissionId || uuid();   // same id on every retry of this entry -> no duplicates
    saveDraftNow();
    const tasks = E.tasks.filter(tk => E.f.projects.includes(tk.project) || tk.remove).map(tk => ({ uuid: tk.uuid || '', project: tk.project, task_type: tk.task_type, name: tk.name, posture: tk.posture, movement: tk.movement, spot: tk.spot || '', remove: !!tk.remove }));
    const body = { submissionId: E.submissionId, venueUuid: E.venueUuid || undefined, baseVersion: E.baseVersion || undefined, venue: E.f, tasks, gps: E.gps || undefined, confirmNotDuplicate: !!confirmDup };
    if (E.photo && !E.photoId && feat('photo')) {
      busy(true, t('busyPhoto'));
      const up = await (E.photoUp || startPhotoUpload(E));   // usually already finished while the form was being filled in
      if (!up.ok) E.photoUp = null;
      if (!up.ok && up.code === 'network') { busy(false); return queueOffline(E, body); }   // no signal: keep it on the phone, send later
      if (!up.ok) { busy(false); formState('failed', `<div class="badbox">${esc(t('photoFail'))} ${esc(errText(up))}</div>`); return; }
      E.photoId = up.photoId; saveDraftNow();
    }
    if (E.photoId) body.photoId = E.photoId;
    busy(true, t('busySaving'));
    const r = await submitWithConfirm(body, st => { formState(st); if (st === 'checking') busy(true, t('checking')); });
    if (!(r.ok !== false && r.ok) ) busy(false);
    if (r.ok === false && r.code === 'network') return queueOffline(E, body);
    if (r.ok === false && r.code === 'duplicate') {
      E.submissionId = '';   // nothing was saved; a confirmed resend is a new submission
      formState('', `<div class="warnbox"><b>${esc(t('dupTitle'))}</b><ul>${r.candidates.map(c => `<li>${esc(c.master_id)} ${esc(c.name)} <span class="muted">(${esc(c.why.map(whyText).join(', '))})</span> <button class="chip" data-open="${esc(c.uuid)}">${esc(t('dupOpen'))}</button></li>`).join('')}</ul><button class="btn" id="dupNew">${esc(t('dupNew'))}</button></div>`);
      document.querySelectorAll('[data-open]').forEach(b => b.onclick = () => { ls.del(draftKey('')); S.edit = null; S.selected = b.dataset.open; go('map'); });
      $('dupNew').onclick = () => submitForm(true);
      return;
    }
    if (!r.ok) {
      if (r.code === 'conflict') {
        // Keep everything the staff member typed; only show what the other person changed.
        const keepF = Object.assign({}, E.f), keepTasks = E.tasks.map(x => Object.assign({}, x));
        await refreshData(); const v = S.venues.find(x => x.uuid === E.venueUuid);
        const latest = v ? venuePayload(v) : null, base = E.base || {};
        const changed = latest ? Object.keys(latest).filter(k => k !== 'notes' && JSON.stringify(latest[k]) !== JSON.stringify(base[k])) : [];
        if (v) { E.baseVersion = v.version; E.base = latest; E.origNotes = v.notes; }
        E.submissionId = ''; E.f = keepF; E.tasks = keepTasks; saveDraftNow();
        formState('failed', `<div class="warnbox">${esc(t('conflict'))}${changed.length ? '<br>' + changed.map(k => `${esc(t('f_' + k))}: “${esc(fieldVal(k, latest[k]))}”`).join('<br>') : ''}</div>`); return;
      }
      if (r.code === 'invalid' && r.extra && r.extra.errors) {
        E.submissionId = '';
        r.extra.errors.forEach(x => { const m = x.field.match(/^tasks\.(\d+)\.(\w+)$/); E.errors[m ? 't' + m[1] + m[2] : x.field] = 1; });
        renderForm(); formState('', `<div class="badbox">${esc(t('errFix'))}</div>`); return;
      }
      formState('failed', `<div class="badbox">${esc(errText(r))}</div>`); return;
    }
    ls.del(draftKey(E.venueUuid)); S.draftNote = false;
    E.phase = 'done'; E.result = r;
    if (S.saveT0) { mark(E.venueUuid ? 'save_update' : 'save_new', S.saveT0); S.saveT0 = 0; }
    if (canPost()) busy(true, t('busyPosting'));
    renderDone();
    await postToLine();   // post right away; refresh the map afterwards in the background
    busy(false);
    refreshData(); countMine();
  }
  // ---------------- 0.3: weak signal — keep the entry on the phone and send it when the signal is back ----------------
  const obKey = () => 'gv_outbox_v1:' + S.sub;
  const outbox = () => ls.get(obKey(), []) || [];
  function outboxSet(list) { try { localStorage.setItem(obKey(), JSON.stringify(list)); } catch (e) { ls.set(obKey(), list.map(x => Object.assign({}, x, { photo: '' }))); } }
  function queueOffline(E, body) {
    const item = { id: body.submissionId, body: JSON.parse(JSON.stringify(body)), photo: E.photo && !E.photoId ? E.photo : '', photoKey: uuid(),
      msg: buildMessage(previewResult()), name: E.f.name_th || E.f.name_en, venueUuid: E.venueUuid || '', at: Date.now() };
    outboxSet(outbox().filter(x => x.id !== item.id).concat(item));
    ls.del(draftKey(E.venueUuid)); S.draftNote = false; S.saveT0 = 0;
    E.phase = 'queued';
    $('main').innerHTML = `<div class="formwrap"><div class="card"><h2 style="margin-top:0">📦 ${esc(t('obSavedTitle'))}</h2><p class="small">${esc(t('obSavedBody'))}</p><pre class="msg">${esc(item.msg)}</pre>
      <div class="actions"><button class="btn primary" id="another">${esc(t('addAnother'))}</button><button class="btn" id="toMap">${esc(t('backToMap'))}</button></div></div></div>`;
    $('another').onclick = () => { S.edit = null; S.editTarget = null; renderForm(); };
    $('toMap').onclick = () => { S.edit = null; S.editTarget = null; go('map'); };
    showOutboxBanner();
  }
  function showOutboxBanner() {
    const list = outbox(), wait = list.filter(x => !x.err).length, bad = list.filter(x => x.err);
    const b = $('banner'); if (!b) return;
    if (wait) { banner(t('obPending', wait), 'warn'); b.onclick = () => flushOutbox(); S.obBanner = true; }
    else if (bad.length) { banner(t('obAttention', bad[0].name), 'warn'); b.onclick = () => openFailed(bad[0]); S.obBanner = true; }
    else if (S.obBanner) { banner(''); b.onclick = null; S.obBanner = false; }
  }
  function openFailed(it) {   // put it back in the form so nothing typed is lost
    const k = draftKey(it.venueUuid);
    if (!ls.get(k, null)) ls.set(k, { venueUuid: it.venueUuid, f: it.body.venue, gps: it.body.gps || null, photo: it.photo || '', photoId: it.body.photoId || '', submissionId: '',
      tasks: (it.body.tasks || []).filter(x => !x.remove).map(x => ({ uuid: x.uuid || '', project: x.project, task_type: x.task_type, name: x.name, posture: x.posture, movement: x.movement, spot: x.spot || '' })),
      locMode: it.body.gps && it.body.gps.source === 'gps' ? 'here' : 'remote' });
    else return banner(t('obDraftBusy', it.name), 'warn');
    outboxSet(outbox().filter(x => x.id !== it.id));
    S.edit = null; S.editTarget = it.venueUuid || null; go('add'); showOutboxBanner();
  }
  let flushing = false;
  async function flushOutbox() {
    if (flushing || !S.me || S.me.status !== 'active') return;
    const list = outbox().filter(x => !x.err); if (!list.length) return showOutboxBanner();
    flushing = true; const sent = [];
    try {
      for (const it of list) {
        if (it.photo && !it.body.photoId) {
          const up = await api('uploadPhoto', { submissionId: it.photoKey, data: it.photo });
          if (!up.ok && (up.code === 'network' || up.code === 'reauth')) break;
          if (up.ok) it.body.photoId = up.photoId; it.photo = up.ok ? '' : it.photo;
          outboxSet(outbox().map(x => x.id === it.id ? it : x));
        }
        const r = await submitWithConfirm(it.body);
        if (r.code === 'network' || r.code === 'reauth') break;
        if (r.ok) { outboxSet(outbox().filter(x => x.id !== it.id)); sent.push(it); }
        else outboxSet(outbox().map(x => x.id === it.id ? Object.assign(it, { err: r.code === 'duplicate' ? t('whyName') : errText(r) }) : x));
      }
    } finally { flushing = false; }
    showOutboxBanner();
    if (sent.length) {
      refreshData(); countMine();
      const d = document.createElement('div'); d.className = 'sheetbg'; d.id = 'sentSheet';
      d.innerHTML = `<div class="sheet" role="dialog" aria-modal="true"><h3>${esc(t('obSentTitle'))}</h3>${sent.map((it, i) => `<div class="card" style="margin:8px 0"><b>${esc(it.name)}</b><div id="sb${i}"><button type="button" class="btn green" data-sb="${i}">${esc(canPost() ? t('obPost') : t('copy'))}</button></div></div>`).join('')}
        <div class="actions"><button class="btn" id="sbClose">${esc(t('close'))}</button></div></div>`;
      document.body.appendChild(d);
      d.querySelectorAll('[data-sb]').forEach(b => b.onclick = () => sendToChat(sent[+b.dataset.sb].msg, $('sb' + b.dataset.sb)));
      $('sbClose').onclick = () => d.remove();
    }
  }
  function previewResult() {
    const E = S.edit, base = E.base || {};
    const changed = Object.keys(E.f).filter(k => k !== 'notes' && JSON.stringify(E.f[k]) !== JSON.stringify(base[k]));
    if (E.f.notes) changed.push('notes_add');
    if (E.tasks.some(tk => tk.remove || !tk.uuid)) changed.push('tasks');
    if (E.gps) changed.push('gps');
    if (E.photo) changed.push('photo');
    return { isNew: !E.venueUuid, changeId: 'preview', changed, venue: Object.assign({}, E.f, { master_id: E.masterId || '' }) };
  }
  function buildMessage(rr) {
    const E = S.edit, r = rr || E.result, v = r.venue, f = E.f, nick = S.me.nickname || S.me.display_name;
    const head = S.project === 'all' ? (v.projects || []).map(projLabel).join(' + ') : projLabel(S.project);
    const name = v.name_en && v.name_th && v.name_en !== v.name_th ? `${v.name_en} (${v.name_th})` : (v.name_en || v.name_th);
    const tasksBy = {}; E.tasks.filter(tk => !tk.remove && f.projects.includes(tk.project)).forEach(tk => (tasksBy[tk.project] = tasksBy[tk.project] || []).push(tk));
    const taskLines = Object.keys(tasksBy).map(p => `Tasks (${projLabel(p)}):\n` + tasksBy[p].map(tk => `• ${tk.task_type}: ${tk.name} (${tk.posture}, ${tk.movement}${tk.spot ? ', ' + tk.spot : ''})`).join('\n')).join('\n');
    const g = E.gps || (hasGps(v) ? { lat: v.lat, lng: v.lng, source: v.gps_source, accuracy: v.gps_accuracy_m } : null);
    const gpsLine = !g ? 'GPS: not yet' : (g.source === 'gps' ? `GPS ✅ ±${g.accuracy} m` : 'GPS: from link/map (unverified)');
    const mapLine = g ? `🗺️ https://maps.google.com/?q=${g.lat},${g.lng}` : (v.maps_url ? '🗺️ ' + v.maps_url : '');
    const review = r.changeId ? ` · waiting for review ${S.config.reviewerMention || ''}`.trimEnd() : '';
    const photoLine = E.photo || E.photoId ? '📷 Storefront photo: in the app' : '';
    if (r.isNew) return [`📍 NEW VENUE · ${head}`, name, [v.region, v.industry].filter(Boolean).join(' · '), `Projects: ${(v.projects || []).map(projLabel).join(', ')}`, taskLines, v.contact ? `Contact: ${v.contact}` : '', v.hours ? `Hours: ${v.hours}` : '', (v.capacity || f.capacity) ? `People: ${capText(v.capacity || f.capacity, true)}` : '', gpsLine, mapLine, photoLine, `By ${nick}${review}`].filter(Boolean).join('\n');
    const changed = (r.changed || []).map(k => k === 'gps' ? 'GPS' : k === 'tasks' ? 'tasks' : k === 'photo' ? 'photo' : k.replace(/_add$/, '').replace(/_/g, ' ')).join(', ');
    return [`✏️ VENUE UPDATED · ${head}`, `${v.master_id || 'Pending'} ${name}`, `Changed: ${changed || '—'}`, (r.changed || []).includes('capacity') && f.capacity ? `People: ${capText(f.capacity, true)}` : '', taskLines, (r.changed || []).includes('gps') ? gpsLine : '', (r.changed || []).includes('gps') ? mapLine : '', `By ${nick}${review}`].filter(Boolean).join('\n');
  }
  function renderDone() {
    const E = S.edit, r = E.result, msg = buildMessage();
    const can = canPost();
    $('main').innerHTML = `<div class="formwrap"><div class="card"><h2 style="margin-top:0">${esc(r.changeId ? t('savedPending') : t('saved'))}</h2>
      <div id="postNote" class="small muted">${can ? t('saving') : esc(t('notPosted'))}</div><pre class="msg" id="msg">${esc(msg)}</pre>
      <div class="actions"><button class="btn" id="copyBtn">${esc(t('copy'))}</button>${can ? `<button class="btn hide" id="repost">${esc(t('retryPost'))}</button>` : ''}
      <button class="btn primary" id="another">${esc(t('addAnother'))}</button><button class="btn" id="toMap">${esc(t('backToMap'))}</button></div></div></div>`;
    $('copyBtn').onclick = async () => { try { await navigator.clipboard.writeText(msg); } catch (e) { const ta = document.createElement('textarea'); ta.value = msg; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); } $('copyBtn').textContent = t('copied'); };
    if ($('repost')) $('repost').onclick = postToLine;
    $('another').onclick = () => { S.edit = null; S.editTarget = null; renderForm(); };
    $('toMap').onclick = () => { const u = r.venue.uuid; S.edit = null; S.editTarget = null; S.selected = u; go('map'); };
  }
  function canPost() {
    // Note: isApiAvailable() does not know 'sendMessages' (it always returned false, so nothing was ever posted). Chat context + LIFF browser is the rule.
    try { const c = LF().getContext && LF().getContext(); return LF().isInClient() && !!c && ['group', 'room', 'utou'].includes(c.type); } catch (e) { return false; }
  }
  async function postToLine() {
    if (!canPost()) return;
    const note = $('postNote'), msg = buildMessage();
    try { await Promise.race([LF().sendMessages([{ type: 'text', text: msg.slice(0, 4900) }]), sleep(12000).then(() => { throw new Error('timeout'); })]); note.textContent = '✅ ' + t('postedLine'); $('repost') && $('repost').classList.add('hide'); }
    catch (e) { note.textContent = t('notPosted'); $('repost') && $('repost').classList.remove('hide'); }
  }

  /** Post any text to the chat the app was opened from; otherwise (laptop / no chat) offer a copy button. */
  async function sendToChat(text, box) {
    const copyUi = note => {
      box.innerHTML = `<div class="small muted">${esc(note)}</div><pre class="msg">${esc(text)}</pre><button type="button" class="btn" data-copy>📋 ${esc(t('copy'))}</button>`;
      box.querySelector('[data-copy]').onclick = async e => { try { await navigator.clipboard.writeText(text); e.target.textContent = t('copied'); } catch (x) { } };
    };
    if (!canPost()) { copyUi(t('notPosted')); return false; }
    box.innerHTML = `<div class="small muted">${esc(t('busyPosting'))}</div>`;
    try { await Promise.race([LF().sendMessages([{ type: 'text', text: text.slice(0, 4900) }]), sleep(12000).then(() => { throw new Error('timeout'); })]); box.innerHTML = `<div class="small">✅ ${esc(t('postedLine'))}</div>`; return true; }
    catch (e) { copyUi(t('notPosted')); return false; }
  }
  /** Message for the group after a review decision, in the same style as the submission message. */
  function decisionMessage(it, decision, r, more) {
    const v = it.venue || {}, p = it.proposed || {}, name = vName(Object.assign({}, v, p)) || vName(v);
    const projs = (p.projects || v.projects || []).map(projLabel).join(', ');
    const who = (it.contributors || []).filter(Boolean).map(n => '@' + n).join(' ') || (it.by ? '@' + it.by : '');
    const me = (S.me && (S.me.nickname || S.me.display_name)) || '';
    const id = r.masterId || v.master_id || '';
    const kind = it.kind === 'new' ? 'NEW VENUE' : 'UPDATE';
    if (decision === 'approve') return [`✅ APPROVED · ${kind} · ${projs}`, name + (id ? ` (${id})` : ''), more.status ? `Status: ${more.status}` : '', more.followUp ? `Follow-up: ${more.followUp}` : '', `Approved by ${me}`, who].filter(Boolean).join('\n');
    if (decision === 'needs_info') return [`📝 MORE INFO NEEDED · ${kind} · ${projs}`, name + (id ? ` (${id})` : ''), `ขอข้อมูลเพิ่ม: ${more.reason}`, 'สามารถแก้ไขและส่งใหม่ได้ที่ Vision Lab Field App > แท็บ "ของฉัน"', `Requested by ${me}`, who].filter(Boolean).join('\n');
    return [`❌ NOT APPROVED · ${kind} · ${projs}`, name + (id ? ` (${id})` : ''), `เหตุผล: ${more.reason}`, `Reviewed by ${me}`, who].filter(Boolean).join('\n');
  }

  // ---------------- my submissions ----------------
  async function countMine() {
    if (!feat('mine')) return;
    const r = await api('mySubmissions');
    if (r.ok) { S.mine = r.items; S.mineCount = r.needsInfo || 0; renderTabs(); }
    return r;
  }
  const MINE_ST = { pending: ['mPending', 'pend'], approving: ['mPending', 'pend'], failed: ['mPending', 'pend'], needs_info: ['mInfo', 'info'], approved: ['mApproved', 'ok'], rejected: ['mRejected', 'bad'] };
  async function renderMine() {
    const m = $('main');
    m.innerHTML = `<div class="revwrap"><div class="center pad muted">${esc(t('loading'))}</div></div>`;
    const r = await countMine();
    if (S.view !== 'mine') return;
    if (!r || !r.ok) { m.innerHTML = `<div class="revwrap"><div class="card badbox">${esc(errText(r || {}))}</div></div>`; return; }
    const items = S.mine || [];
    m.innerHTML = `<div class="revwrap"><p class="small muted" style="margin:4px 8px">${esc(t('mineIntro'))}</p>${items.length ? items.map(it => {
      const st = MINE_ST[it.status] || ['mPending', 'pend'], v = it.venue || {}, onMap = v.uuid && S.venues.some(x => x.uuid === v.uuid);
      return `<div class="card mcard ${st[1]}"><div class="row"><span class="stchip ${st[1]}">${esc(t(st[0]))}</span><span class="small muted">${esc(it.kind === 'new' ? t('kindNew') : t('kindUpdate'))} · ${esc(fmtTime(it.createdAt))}</span></div>
        <h3 style="margin:6px 0">${esc(v.master_id ? v.master_id + ' ' : '')}${esc(v.name || '—')}</h3>
        ${it.status === 'needs_info' ? `<div class="warnbox"><b>📝 ${esc(t('infoAsked'))}</b><br>${esc(it.infoNote)}</div>` : ''}
        ${it.status === 'rejected' && it.reason ? `<div class="badbox small">${esc(t('mReason'))}: ${esc(it.reason)}</div>` : ''}
        <div class="acts">${it.status === 'needs_info' && v.uuid ? `<button class="btn primary" data-fix="${esc(v.uuid)}">✏️ ${esc(t('fixResend'))}</button>` : ''}${onMap ? `<button class="btn" data-see="${esc(v.uuid)}">🗺️ ${esc(t('seeOnMap'))}</button>` : ''}</div></div>`;
    }).join('') : `<div class="card center muted">${esc(t('mineEmpty'))}</div>`}</div>`;
    m.querySelectorAll('[data-fix]').forEach(b => b.onclick = () => { S.edit = null; S.editTarget = b.dataset.fix; go('add'); });
    m.querySelectorAll('[data-see]').forEach(b => b.onclick = () => { S.selected = b.dataset.see; go('map'); });
  }

  // ---------------- review ----------------
  async function renderReview() {
    const m = $('main');
    m.innerHTML = `<div class="revwrap"><div class="center pad muted">${esc(t('loading'))}</div></div>`;
    await countReview();
    drawReview();
  }
  function drawReview(flash) {
    const m = $('main'), y = window.scrollY;
    const items = (S.review && S.review.items) || [], users = S.users || [];
    let html = '<div class="revwrap">' + (flash ? `<div class="banner ok" style="margin:8px">${esc(flash)}</div>` : '');
    const canV = isRole('venue_approver'), canU = isRole('user_approver');
    const vOpen = items.filter(i => ['pending', 'failed', 'approving'].includes(i.status)).length, uReq = users.filter(u => u.status === 'requested').length;
    if (!S.rtab || (S.rtab === 'v' && !canV) || (S.rtab === 'u' && !canU)) S.rtab = canV && (vOpen || !uReq) ? 'v' : 'u';
    if (canV && canU) html += `<div class="seg rtabs"><button type="button" class="${S.rtab === 'v' ? 'on' : ''}" data-rt="v">📍 ${esc(t('rtVenues'))}${vOpen ? ` <span class="dot">${vOpen}</span>` : ''}</button><button type="button" class="${S.rtab === 'u' ? 'on' : ''}" data-rt="u">👥 ${esc(t('staffTitle'))}${uReq ? ` <span class="dot">${uReq}</span>` : ''}</button></div>`;
    if (canV && S.rtab === 'v') {
      const open = items.filter(i => i.status !== 'needs_info'), waiting = items.filter(i => i.status === 'needs_info');
      const F = S.rf = S.rf || { kind: '', proj: '', q: '' };
      const projs = [...new Set(open.flatMap(i => ((i.proposed || {}).projects || (i.venue || {}).projects || [])))].filter(p => S.me.projects.includes(p));
      const q = F.q.trim().toLowerCase();
      const shown = open.filter(i => (!F.kind || i.kind === F.kind) && (!F.proj || ((i.proposed || {}).projects || (i.venue || {}).projects || []).includes(F.proj))
        && (!q || [vName(i.venue || {}), (i.venue || {}).master_id, (i.contributors || []).join(' '), i.by].some(x => String(x || '').toLowerCase().includes(q))));
      const cnt = k => open.filter(i => i.kind === k).length;
      html += secHead('rv', `${esc(t('revVenues'))} (${shown.length}${shown.length !== open.length ? ' / ' + open.length : ''})`) + `<div class="secbody ${secOpen('rv') ? '' : 'hide'}" data-secb="rv">`;
      S.vsel = S.vsel || new Set(); [...S.vsel].forEach(id => { if (!open.some(i => i.changeId === id)) S.vsel.delete(id); });
      if (open.length > 1) html += `<div class="revfilter"><div class="row">${[['', t('all') + ' ' + open.length], ['new', '🆕 ' + t('kindNew') + ' ' + cnt('new')], ['update', '✏️ ' + t('kindUpdate') + ' ' + cnt('update')]].map(([k, l]) => `<button type="button" class="chip ${F.kind === k ? 'on' : ''}" data-rk="${k}">${esc(l)}</button>`).join('')}
          ${projs.length > 1 ? `<span class="rsep"></span>${['', ...projs].map(p => `<button type="button" class="chip ${F.proj === p ? 'on' : ''}" data-rp="${p}">${esc(p ? projLabel(p) : t('allProjects'))}</button>`).join('')}` : ''}</div>
        <input class="in" id="rq" placeholder="${esc(t('revSearch'))}" value="${esc(F.q)}" autocomplete="off"></div>`;
      if (S.review && S.review.masterError) html += `<div class="card badbox">${esc(t('masterErr'))} ${esc(S.review.masterError)}</div>`;
      const selectable = shown.filter(i => i.status !== 'approving');
      if (selectable.length > 1) html += `<label class="selall card" style="margin:8px"><input type="checkbox" id="vAll" ${selectable.every(i => S.vsel.has(i.changeId)) ? 'checked' : ''}> ${esc(t('vSelAll'))} (${selectable.length})</label>`;
      html += shown.length ? shown.map(revCard).join('') : `<div class="card center muted">${esc(open.length ? t('revNoMatch') : t('revEmpty'))}</div>`;
      html += '<div id="vBar"></div><div id="vPost"></div></div>';
      if (waiting.length) html += `<details class="card"><summary>📝 ${esc(t('revWaiting'))} (${waiting.length})</summary>${waiting.map(it => `<div class="mrow"><b>${esc(vName(it.venue || {}))}</b> <span class="small muted">${esc((it.contributors || []).join(', '))} · ${esc(fmtTime(it.infoAt))}</span><div class="small">${esc(t('infoAskedShort'))}: ${esc(it.infoNote)}</div>${contactBtns((it.proposed || {}).contact || (it.venue || {}).contact)}</div>`).join('')}</details>`;
    }
    const roster = canU && S.rtab === 'u' && window.GV_ATTEND && feat('attend') && isRole('grape_lead');
    if (roster) html += '<div id="grapeRoster"></div>';
    if (canU && S.rtab === 'u') html += staffSection(roster ? users.filter(u => !(u.status === 'requested' && window.GV_ATTEND.rosterCandidates().includes(u.line_user_id))) : users, roster);
    m.innerHTML = html + '</div>';
    if (roster) { window.GV_ROSTER_DONE = () => { countReview().then(() => { const y = window.scrollY; drawReview(); window.scrollTo(0, y); }); }; window.GV_ATTEND.renderRoster($('grapeRoster')).then(() => { if (!S.rosterOnce) { S.rosterOnce = true; drawReview(); } }); }
    document.querySelectorAll('[data-rt]').forEach(b => b.onclick = () => { S.rtab = b.dataset.rt; drawReview(); window.scrollTo(0, 0); });
    document.querySelectorAll('[data-rk]').forEach(b => b.onclick = () => { S.rf.kind = b.dataset.rk; drawReview(); });
    document.querySelectorAll('[data-rp]').forEach(b => b.onclick = () => { S.rf.proj = b.dataset.rp; drawReview(); });
    if ($('rq')) $('rq').oninput = e => { S.rf.q = e.target.value; clearTimeout(S.rqT); S.rqT = setTimeout(() => { drawReview(); const el = $('rq'); if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } }, 300); };
    document.querySelectorAll('[data-tog]').forEach(h => h.onclick = e => {
      if (e.target.closest('a,button:not([data-tog]),input')) return;
      const card = h.closest('[data-card]'), id = card.dataset.card, on = !card.classList.contains('open');
      document.querySelectorAll('[data-card].open').forEach(c => { if (c !== card) c.classList.remove('open'); });
      card.classList.toggle('open', on); S.revOpen = on ? id : '';
      if (on) card.scrollIntoView({ block: 'start', behavior: 'smooth' });
    });
    bindReview();
    if (flash) window.scrollTo(0, y);
  }
  function fieldVal(k, v) { if (k === 'hours') return hoursText(v); if (k === 'capacity') return capText(v); if (Array.isArray(v)) return v.map(x => k === 'projects' ? projLabel(x) : x).join(', '); if (k === 'projects') return String(v || '').split(',').filter(Boolean).map(projLabel).join(', '); return v == null ? '' : String(v); }
  function revCard(it) {
    const v = it.venue || {}, p = it.proposed || {}, cur = it.current || {};
    const keys = Object.keys(p).filter(k => !k.startsWith('_') && (it.kind === 'update' || (p[k] !== '' && p[k] != null && !(Array.isArray(p[k]) && !p[k].length))));
    const rows = keys.map(k => {
      const nv = fieldVal(k, p[k]), ov = it.kind === 'new' ? '' : fieldVal(k, cur[k.replace(/_add$/, '')] != null ? cur[k.replace(/_add$/, '')] : '');
      const cell = x => k === 'maps_url' && /^https:\/\//.test(x) ? `<a href="${esc(x)}" target="_blank" rel="noopener">🗺️ ${esc(t('openMap'))}</a>` : esc(x);
      return `<tr><th>${esc(t('f_' + k))}</th>${it.kind === 'new' ? '' : `<td>${ov ? cell(ov) : '—'}</td>`}<td class="${it.kind === 'update' ? 'chg' : ''}">${k.endsWith('_add') && it.kind === 'update' ? '+ ' : ''}${cell(nv)}</td></tr>`;
    }).join('');
    const statuses = (S.review.statuses || S.config.statuses || []);
    const defStatus = p.op_status || v.op_status || S.config.defaultStatus;
    const ntask = (it.tasks || []).length, warn = (it.conflicts && it.conflicts.length) || (it.duplicates && it.duplicates.length) || it.status === 'failed';
    const changedList = it.kind === 'update' ? keys.map(k => t('f_' + k)).join(', ') : '';
    return `<div class="card revcard ${S.revOpen === it.changeId ? 'open' : ''}" data-card="${esc(it.changeId)}">
      <div class="revhead" data-tog role="button" tabindex="0" aria-expanded="${S.revOpen === it.changeId}">
      <div class="row">${it.status !== 'approving' ? `<input type="checkbox" class="bsel" data-vsel ${S.vsel && S.vsel.has(it.changeId) ? 'checked' : ''} aria-label="select">` : ''}<span class="tag ${it.kind === 'new' ? 'pending' : ''}">${esc(it.kind === 'new' ? t('kindNew') : t('kindUpdate'))}</span>${projTags(v)}<span class="small muted">${esc(t('by'))} ${esc((it.contributors || []).join(', ') || it.by)} · ${esc(fmtTime(it.createdAt))}</span></div>
      <h3 style="margin:6px 0">${esc(v.master_id ? v.master_id + ' ' : '')}${esc(vName(Object.assign({}, v, p.name_th ? { name_th: p.name_th } : {})))}</h3>
      <div class="small muted revsum">${warn ? '⚠ ' : ''}${esc(it.kind === 'update' ? t('changedFields') + ': ' + changedList : [p.region || v.region, ntask ? ntask + ' ' + t('tasks') : '', (p.hours ? '🕘 ' + hoursText(p.hours) : ''), (p.capacity ? '👥 ' + capText(p.capacity) : '')].filter(Boolean).join(' · '))}</div>
      <div class="revmore"><span class="closed">${esc(t('revOpen'))} ▾</span><span class="opened">${esc(t('revClose'))} ▴</span></div></div>
      <div class="revbody">
      ${it.infoNote && it.status !== 'needs_info' ? `<div class="infobox">📝 ${esc(t('infoWasAsked'))}: ${esc(it.infoNote)} → <b>${esc(t('infoResent'))}</b></div>` : ''}
      ${contactBtns(p.contact || v.contact)}
      ${v.has_photo && feat('photo') ? `<div><button type="button" class="linkbtn" data-photo>📷 ${esc(t('viewPhoto'))}</button><div data-photobox></div></div>` : ''}
      ${it.status === 'failed' || it.status === 'approving' ? `<div class="badbox">${esc(t('failedNote'))} ${esc(it.error || it.status)}</div>` : ''}
      ${it.conflicts && it.conflicts.length ? `<div class="warnbox"><b>${esc(t('conflictMaster'))}</b><br>${it.conflicts.map(c => `${esc(t('f_' + c.field))}: “${esc(fieldVal(c.field, c.base))}” → “${esc(fieldVal(c.field, c.current))}”`).join('<br>')}</div>` : ''}
      ${it.duplicates && it.duplicates.length ? `<div class="warnbox"><b>${esc(t('dupTitle'))}</b><br>${it.duplicates.map(d => `${esc(d.master_id)} ${esc(d.name)} (${esc(d.why.map(whyText).join(', '))})`).join('<br>')}</div>` : ''}
      <table class="diff ${it.kind === 'new' ? 'two' : 'three'}"><tr><th>${esc(t('field'))}</th>${it.kind === 'new' ? '' : `<th>${esc(t('current'))}</th>`}<th>${esc(t('proposed'))}</th></tr>${rows}</table>
      ${it.tasks && it.tasks.length ? `<div class="small"><b>${esc(t('tasks'))}</b><ul class="tasklist">${it.tasks.map(tk => `<li><span class="tag ${tk.project}">${esc(projLabel(tk.project))}</span> ${esc(tk.task_type)}: ${esc(tk.name)} (${esc(t(tk.posture))}, ${esc(t(tk.movement))})</li>`).join('')}</ul></div>` : ''}
      ${v.lat != null ? `<div class="small"><a href="https://maps.google.com/?q=${esc(v.lat)},${esc(v.lng)}" target="_blank" rel="noopener">🗺️ GPS ${esc(v.gps_verified ? t('verified') : t('unverified'))}</a></div>` : ''}
      <label class="f small">${esc(t('statusLbl'))}</label><select class="in" data-status>${statuses.map(s => `<option ${s === defStatus ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select>
      ${feat('follow_up') ? `<label class="f small">📅 ${esc(t('followOnApprove'))}</label><input class="in" type="date" data-fu min="${todayIso()}" value="${esc(v.follow_up_at || '')}">` : ''}
      <div class="revbtns"><button class="btn primary" data-act="approve">✓ ${esc(it.status === 'failed' ? t('retryApprove') : t('approve'))}</button>${feat('needs_info') ? `<button class="btn" data-act="info">📝 ${esc(t('askInfo'))}</button>` : ''}<button class="btn danger" data-act="reject">✕ ${esc(t('reject'))}</button></div>
      <div data-extra></div></div></div>`;
  }
  const decideIds = {};
  function bindReview() {
    bindVenueBulk();
    document.querySelectorAll('[data-card]').forEach(card => {
      const id = card.dataset.card, extra = card.querySelector('[data-extra]');
      const it = S.review.items.find(x => x.changeId === id);
      const send = async (decision, more) => {
        const key = id + decision + (more && more.overwrite ? 'o' : '');
        decideIds[key] = decideIds[key] || uuid();
        card.querySelectorAll('button').forEach(b => b.disabled = true);
        extra.innerHTML = `<div class="muted small">${esc(t('saving'))}</div>`;
        const r = await api('decideChange', Object.assign({ submissionId: decideIds[key], changeId: id, decision, opStatus: card.querySelector('[data-status]').value, expectVersion: it.version }, more || {}));
        card.querySelectorAll('button').forEach(b => b.disabled = false);
        if (r.ok) {
          delete decideIds[key];
          extra.innerHTML = `<div class="banner ok">${esc(decision === 'approve' ? t('approved', r.masterId || '') : decision === 'needs_info' ? t('infoSent') : t('rejectedDone'))}</div>`;
          card.querySelector('.revbtns').classList.add('hide');
          const fu = card.querySelector('[data-fu]');
          if (decision === 'approve' && fu && fu.value && it.venue) await api('setFollowUp', { venueUuid: it.venue.uuid, date: fu.value, note: '' });
          const post = document.createElement('div'); post.className = 'postbox'; extra.appendChild(post);
          sendToChat(decisionMessage(it, decision, r, { status: card.querySelector('[data-status]').value, followUp: fu && fu.value ? fmtDate(fu.value) : '', reason: (more && more.reason) || '' }), post);
          refreshData(); countReview(); countMine(); return;
        }
        if (r.code === 'conflict' && r.extra && r.extra.conflicts) {
          delete decideIds[key];
          extra.innerHTML = `<div class="warnbox"><b>${esc(t('conflictMaster'))}</b><br>${r.extra.conflicts.map(c => `${esc(t('f_' + c.field))}: “${esc(fieldVal(c.field, c.base))}” → “${esc(fieldVal(c.field, c.current))}”`).join('<br>')}<div class="actions"><button class="btn" data-ow>${esc(t('overwrite'))}</button></div></div>`;
          extra.querySelector('[data-ow]').onclick = () => { if (confirm(t('overwrite') + '?')) send('approve', { overwrite: true }); };
          return;
        }
        if (r.code === 'duplicate_master') {
          delete decideIds[key];
          extra.innerHTML = `<div class="warnbox">${esc(t('dupMaster'))} ${esc((r.extra && r.extra.ids || []).join(', '))}<div class="actions"><button class="btn" data-ow>${esc(t('approveAnyway'))}</button></div></div>`;
          extra.querySelector('[data-ow]').onclick = () => { if (confirm(t('approveAnyway') + '?')) send('approve', { overwrite: true }); };
          return;
        }
        if (r.code !== 'network') delete decideIds[key];
        extra.innerHTML = `<div class="badbox">${esc(errText(r))}</div>`;
      };
      card.querySelector('[data-act="approve"]').onclick = () => send('approve');
      const pb = card.querySelector('[data-photo]');
      if (pb) pb.onclick = () => { pb.remove(); showPhoto(it.venue.uuid, card.querySelector('[data-photobox]')); };
      const ib = card.querySelector('[data-act="info"]');
      if (ib) ib.onclick = () => {
        extra.innerHTML = `<textarea class="in" data-reason maxlength="300" placeholder="${esc(t('askInfoPh'))}"></textarea><div class="revbtns"><button class="btn primary" data-ia>${esc(t('askInfoSend'))}</button><button class="btn" data-cx>${esc(t('cancel'))}</button></div>`;
        extra.querySelector('[data-cx]').onclick = () => { extra.innerHTML = ''; };
        extra.querySelector('[data-ia]').onclick = () => { const rs = extra.querySelector('[data-reason]'); if (!rs.value.trim()) { rs.classList.add('err'); return; } send('needs_info', { reason: rs.value.trim() }); };
      };
      card.querySelector('[data-act="reject"]').onclick = () => {
        extra.innerHTML = `<input class="in" data-reason placeholder="${esc(t('reasonPh'))}" maxlength="300"><div class="revbtns"><button class="btn danger" data-rj>${esc(t('confirmReject'))}</button><button class="btn" data-cx>${esc(t('cancel'))}</button></div>`;
        extra.querySelector('[data-cx]').onclick = () => { extra.innerHTML = ''; };
        extra.querySelector('[data-rj]').onclick = () => { const rs = extra.querySelector('[data-reason]'); if (!rs.value.trim()) { rs.classList.add('err'); return; } send('reject', { reason: rs.value.trim() }); };
      };
    });
    bindStaff();
  }
  // ---------------- venues: select many, approve in one go (each with its default status), one summary post ----------------
  function drawVenueBar() {
    const bar = $('vBar'); if (!bar) return;
    const n = S.vsel ? S.vsel.size : 0;
    bar.innerHTML = n ? `<div class="bulkbar"><div class="bn"><span>${esc(t('vSelN', n))}</span><button type="button" class="linkbtn" id="vClear">${esc(t('vSelClear'))}</button></div><div class="small muted" style="width:100%">${esc(t('vBulkHint'))}</div><button class="btn primary" id="vGo">${esc(t('vApproveSel', n))}</button></div>` : '';
    if (!n) return;
    $('vClear').onclick = () => { S.vsel.clear(); redrawStaff(); };
    $('vGo').onclick = approveSelected;
  }
  function bindVenueBulk() {
    document.querySelectorAll('[data-vsel]').forEach(cb => {
      cb.onclick = e => e.stopPropagation();
      cb.onchange = () => { const id = cb.closest('[data-card]').dataset.card; cb.checked ? S.vsel.add(id) : S.vsel.delete(id); const a = $('vAll'); if (a) a.checked = [...document.querySelectorAll('[data-vsel]')].every(c => c.checked); drawVenueBar(); };
    });
    const all = $('vAll'); if (all) all.onchange = () => { document.querySelectorAll('[data-vsel]').forEach(c => { c.checked = all.checked; const id = c.closest('[data-card]').dataset.card; all.checked ? S.vsel.add(id) : S.vsel.delete(id); }); drawVenueBar(); };
    drawVenueBar();
  }
  async function approveSelected() {
    const ids = [...S.vsel], msgs = [], bad = []; let ok = 0;
    for (let i = 0; i < ids.length; i++) {
      busyUi(t('vApproving', i + 1, ids.length));
      const it = S.review.items.find(x => x.changeId === ids[i]); if (!it) continue;
      const card = document.querySelector(`[data-card="${ids[i]}"]`), st = card ? card.querySelector('[data-status]').value : ((it.proposed || {}).op_status || (it.venue || {}).op_status || S.config.defaultStatus);
      const r = await api('decideChange', { submissionId: uuid(), changeId: it.changeId, decision: 'approve', opStatus: st, expectVersion: it.version });
      if (r.ok) { ok++; S.vsel.delete(it.changeId); msgs.push(decisionMessage(it, 'approve', r, { status: st, followUp: '', reason: '' })); }
      else bad.push(vName(it.venue || {}) + ': ' + (r.code === 'conflict' || r.code === 'duplicate_master' ? t('conflictMaster') : errText(r)));
    }
    busyUi(t('refreshing'));
    await countReview(); refreshData(); countMine();
    busyUi('');
    toast(bad.length ? `${t('savedN', ok)} · ${t('failedN', bad.length)}` : t('savedN', ok), !!bad.length);
    drawReview(bad.length ? bad.join(' · ') : '');
    if (msgs.length) { const box = $('vPost') || $('main'); const p = document.createElement('div'); p.className = 'card postbox'; p.innerHTML = `<b>${esc(t('vBulkPost'))}</b><div></div>`; box.appendChild(p); p.scrollIntoView({ block: 'center' }); sendToChat(msgs.join('\n\n'), p.lastChild); }
  }
  const roleText = roles => String(roles || '').split(',').map(x => x.trim()).filter(Boolean).map(x => t('role_' + x)).join(', ');
  // ---------------- staff list: compact rows, edit many, save once ----------------
  const ROLE_KEYS = ['venue_approver', 'user_approver', 'grape_lead', 'grape_approver', 'admin'];
  const rolesOf = u => String(u.roles || '').split(',').map(x => x.trim()).filter(x => ROLE_KEYS.includes(x));
  function uDraft(u) { return (S.udraft || {})[u.line_user_id]; }
  function uRoles(u) { const d = uDraft(u); return d && d.roles ? d.roles : rolesOf(u); }
  function uChanged(u) { const d = uDraft(u); return !!d && (!!d.action || (d.roles && d.roles.slice().sort().join() !== rolesOf(u).sort().join())); }
  function staffSection(users, roster) {
    S.udraft = S.udraft || {};
    const amAdmin = S.me.roles.includes('admin');
    const n = st => users.filter(u => u.status === st).length;
    if (!S.ufilter) S.ufilter = n('requested') ? 'requested' : 'active';
    const q = (S.uq || '').trim().toLowerCase();
    const list = users.filter(u => (S.ufilter === 'all' || u.status === S.ufilter) && (!q || (u.nickname + ' ' + u.display_name).toLowerCase().includes(q)));
    const chip = (k, label) => `<button type="button" class="pill ${S.ufilter === k ? 'on' : ''}" data-uf="${k}">${esc(label)}</button>`;
    const changed = users.filter(uChanged).length;
    return secHead('rstaff', esc(roster ? (window.GV_ATTEND && S.lang === 'en' ? 'Other staff (not Grape DCs)' : 'พนักงานอื่น (ไม่ใช่ DC Grape)') : t('staffTitle')), n('requested') ? '· ' + esc(t('uPending')) + ' ' + n('requested') : '') + `<div class="secbody ${secOpen('rstaff') ? '' : 'hide'}" data-secb="rstaff"><div class="card ulist">
      <div class="row" style="gap:6px;flex-wrap:wrap">${chip('requested', t('uPending') + ' (' + n('requested') + ')')}${chip('active', t('uActive') + ' (' + n('active') + ')')}${chip('disabled', t('uDisabled') + ' (' + n('disabled') + ')')}${chip('all', t('uAll'))}</div>
      ${users.length > 6 ? `<input class="in" id="uSearch" placeholder="${esc(t('uSearch'))}" value="${esc(S.uq || '')}" style="margin-top:8px">` : ''}
      ${S.ufilter === 'requested' && n('requested') > 1 ? `<button type="button" class="btn" id="uApproveAll" style="margin-top:8px;width:100%">✓ ${esc(t('approveAll', n('requested')))}</button>` : ''}
      <div class="small muted" style="margin:8px 0 2px">${esc(amAdmin ? t('uHintAdmin') : t('uHint'))}</div>
      ${list.length ? list.map(u => urow(u, amAdmin)).join('') : `<div class="center muted pad">${esc(t('revEmpty'))}</div>`}
    </div>
    </div><div class="savebar ${changed ? '' : 'hide'}" id="uSaveBar"><button type="button" class="btn" id="uDiscard">${esc(t('discard'))}</button><button type="button" class="btn primary" id="uSave">${esc(t('saveN', changed))}</button></div>`;
  }
  function urow(u, amAdmin) {
    const d = uDraft(u) || {}, me = u.line_user_id === (S.me && S.me.line_user_id), roles = uRoles(u);
    const st = u.status === 'active' ? ['ok', t('staffActive')] : u.status === 'disabled' ? ['bad', t('staffDisabled')] : ['pend', t('staffReq')];
    const rchip = r => `<button type="button" class="uchip role ${roles.includes(r) ? 'on' : ''}" data-r="${r}" ${!amAdmin || (me && r === 'admin') ? 'disabled' : ''}>${roles.includes(r) ? '✓ ' : ''}${esc(t('role_' + r))}</button>`;
    const achip = (a, label, cls) => `<button type="button" class="uchip act ${cls || ''} ${d.action === a ? 'on' : ''}" data-a="${a}">${esc(label)}</button>`;
    const acts = u.status === 'requested' ? achip('approve', '✓ ' + t('actApprove'), 'go') + achip('disable', '✕ ' + t('actReject'), 'stop')
      : u.status === 'active' ? (me ? '' : achip('disable', t('actDisable'), 'stop')) : achip('reactivate', t('actReactivate'), 'go');
    return `<div class="urow ${uChanged(u) ? 'changed' : ''}" data-u="${esc(u.line_user_id)}">
      <div class="uhead"><b>${esc(u.nickname)}</b>${me ? ` <span class="small muted">(${esc(t('you'))})</span>` : ''} <span class="small muted">LINE: ${esc(u.display_name)}</span><span class="stchip ${st[0]}">${esc(st[1])}</span></div>
      <div class="uchips">${amAdmin ? ROLE_KEYS.map(rchip).join('') : `<span class="small muted">${esc(roleText(u.roles))}</span>`}<span class="usep"></span>${acts}</div></div>`;
  }
  function redrawStaff() { const y = window.scrollY; drawReview(); window.scrollTo(0, y); }
  function bindStaff() {
    document.querySelectorAll('[data-uf]').forEach(b => b.onclick = () => { S.ufilter = b.dataset.uf; redrawStaff(); });
    if ($('uSearch')) $('uSearch').oninput = e => { S.uq = e.target.value; const pos = e.target.selectionStart; redrawStaff(); const i = $('uSearch'); i.focus(); i.setSelectionRange(pos, pos); };
    if ($('uApproveAll')) $('uApproveAll').onclick = () => { S.users.filter(u => u.status === 'requested').forEach(u => { S.udraft[u.line_user_id] = Object.assign({}, S.udraft[u.line_user_id], { action: 'approve' }); }); redrawStaff(); };
    document.querySelectorAll('.urow').forEach(row => {
      const u = S.users.find(x => x.line_user_id === row.dataset.u); if (!u) return;
      row.querySelectorAll('[data-r]').forEach(b => b.onclick = () => {
        const d = S.udraft[u.line_user_id] = Object.assign({}, S.udraft[u.line_user_id]);
        const cur = uRoles(u).slice(), r = b.dataset.r;
        d.roles = cur.includes(r) ? cur.filter(x => x !== r) : cur.concat(r);
        if (u.status === 'requested' && !d.action) d.action = 'approve';   // giving roles to someone waiting = approve them
        redrawStaff();
      });
      row.querySelectorAll('[data-a]').forEach(b => b.onclick = () => {
        const d = S.udraft[u.line_user_id] = Object.assign({}, S.udraft[u.line_user_id]);
        d.action = d.action === b.dataset.a ? '' : b.dataset.a;
        if (!uChanged(u)) delete S.udraft[u.line_user_id];
        redrawStaff();
      });
    });
    if ($('uDiscard')) $('uDiscard').onclick = () => { S.udraft = {}; redrawStaff(); };
    if ($('uSave')) $('uSave').onclick = saveStaff;
  }
  async function saveStaff() {
    const amAdmin = S.me.roles.includes('admin');
    const items = S.users.filter(uChanged).map(u => { const d = uDraft(u); return { lineUserId: u.line_user_id, userAction: d.action || 'update', roles: amAdmin ? uRoles(u) : undefined }; });
    if (!items.length) return;
    const newAdmins = S.users.filter(u => uChanged(u) && uRoles(u).includes('admin') && !rolesOf(u).includes('admin')).map(u => u.nickname);
    if (newAdmins.length && !confirm(t('adminConfirm', newAdmins.join(', ')))) return;
    const btn = $('uSave'); btn.disabled = true; btn.textContent = t('saving'); busyUi(t('saving'));
    let results;
    if (feat('bulk_users')) { const r = await api('decideUsers', { submissionId: uuid(), items }); results = r.ok ? r.results : items.map(it => ({ ok: false, lineUserId: it.lineUserId, message: errText(r) })); }
    else { results = []; for (const it of items) { const r = await api('decideUser', Object.assign({ submissionId: uuid() }, it)); results.push(Object.assign({ lineUserId: it.lineUserId }, r)); } }
    const bad = [];
    results.forEach(r => {
      const u = S.users.find(x => x.line_user_id === r.lineUserId);
      if (r.ok && u) { Object.assign(u, r.user); delete S.udraft[u.line_user_id]; } else bad.push((u ? u.nickname : r.lineUserId) + ': ' + (r.message || errText(r)));
    });
    const ok = results.filter(r => r.ok).length;
    busyUi(''); toast(bad.length ? `${t('savedN', ok)} · ${t('failedN', bad.length)}` : t('savedN', ok), !!bad.length);
    drawReview(t('savedN', ok) + (bad.length ? ' · ' + t('failedN', bad.length) + ' — ' + bad.join(' · ') : ''));
    countReview();
  }

  // ---------------- UI helpers shared by Review + attendance: collapsible sections, busy overlay, toast ----------------
  // Section open/closed state is remembered on this phone. Click handling is delegated (works for re-rendered HTML).
  const SEC_DEF = { lmanual: false };   // sections that start closed
  const secOpen = k => ls.get('gv_sec_' + k, SEC_DEF[k] !== false) !== false;
  function secHead(k, title, extra) {
    const on = secOpen(k);
    return `<h3 class="sec coll ${on ? '' : 'shut'}" data-sec="${esc(k)}" role="button" aria-expanded="${on}"><span class="caret">▾</span>${title}${extra ? ` <span class="small muted">${extra}</span>` : ''}</h3>`;
  }
  const secBody = (k, html) => `<div class="secbody ${secOpen(k) ? '' : 'hide'}" data-secb="${esc(k)}">${html}</div>`;
  document.addEventListener('click', e => {
    const h = e.target.closest('[data-sec]'); if (!h) return;
    const k = h.dataset.sec, on = !secOpen(k); ls.set('gv_sec_' + k, on);
    h.classList.toggle('shut', !on); h.setAttribute('aria-expanded', on);
    document.querySelectorAll(`[data-secb="${k}"]`).forEach(b => b.classList.toggle('hide', !on));
  });
  // Keep --navh = real bottom-bar height (incl. iPhone home-indicator area) so floating bars/toasts sit just above it.
  const setNavH = () => { const n = document.querySelector('.navbar'); document.documentElement.style.setProperty('--navh', ((n && n.getClientRects().length && getComputedStyle(n).display !== 'none' && Math.round(n.getBoundingClientRect().height)) || 0) + 'px'); };
  try { const ro = new ResizeObserver(setNavH); ro.observe(document.body); ro.observe($('navbar')); } catch (e) { addEventListener('resize', setNavH); }
  // Full-screen "working" overlay so the screen never jumps without a sign; busyUi(text) / busyUi('') to hide.
  function busyUi(text) {
    let o = $('gvBusy');
    if (!text) { if (o) o.remove(); return; }
    setNavH();
    if (!o) { o = document.createElement('div'); o.id = 'gvBusy'; o.className = 'gvbusy'; o.innerHTML = '<div class="gvbusy-box"><div class="spin"></div><div class="gvbusy-t"></div></div>'; document.body.appendChild(o); }
    o.querySelector('.gvbusy-t').textContent = text;
  }
  // Short confirmation that floats above the tab bar, then fades.
  function toast(text, bad) {
    setNavH();
    const o = document.createElement('div'); o.className = 'gvtoast' + (bad ? ' bad' : ''); o.textContent = text; document.body.appendChild(o);
    setTimeout(() => o.classList.add('out'), bad ? 3200 : 1800); setTimeout(() => o.remove(), bad ? 3700 : 2300);
  }

  // Small bridge for attend.js (Grape attendance). Read-only access to app state and helpers.
  window.GV_APP = { S, api, t, errText, isRole, distM, ls, uuid, banner, renderTabs, canPost, secHead, secBody, busyUi, toast, liff: LF, version: CFG.CLIENT_VERSION || '' };
  boot();
})();
