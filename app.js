/* Gripper Venues — LIFF + desktop client. Vanilla JS, no build step. */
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
  function reauth() {
    saveDraftNow();
    if (LF().isInClient()) location.reload();
    else { LF().logout(); LF().login({ redirectUri: location.href }); }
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
    if (MOCK) return window.GV_MOCK.api(payload);
    const ctrl = new AbortController(), to = setTimeout(() => ctrl.abort(), CFG.REQUEST_TIMEOUT_MS || 30000);
    try {
      const r = await fetch(CFG.API_URL, { method: 'POST', body: JSON.stringify(payload), signal: ctrl.signal, redirect: 'follow', credentials: 'omit' });
      const j = await r.json();
      if (j.code === 'auth') { reauth(); return { ok: false, code: 'reauth' }; }
      return j;
    } catch (e) { return { ok: false, code: 'network' }; } finally { clearTimeout(to); }
  }
  function errText(r) {
    return ({ network: t('errNet'), busy: t('errBusy'), forbidden: t('errForbidden'), reauth: t('loading') })[r.code] || (r.message && r.code !== 'server' ? r.message : t('errServer'));
  }

  // ---------------- shell ----------------
  function banner(msg, kind) {
    const b = $('banner');
    if (!msg) { b.classList.add('hide'); return; }
    b.className = 'banner' + (kind ? ' ' + kind : ''); b.textContent = msg;
  }
  function renderShell() {
    document.documentElement.lang = S.lang;
    $('title').textContent = t('appName');
    $('langBtn').textContent = S.lang === 'th' ? 'EN' : 'TH';
    const pl = S.project === 'all' ? t('allProjects') : (S.config && S.config.projects ? projLabel(S.project) : S.project);
    $('badge').textContent = pl; $('badge').className = 'badge ' + S.project;
    $('outBtn').textContent = t('signOut');
    let showOut = false; try { showOut = !!(S.liffReady && LF().isLoggedIn() && !LF().isInClient()); } catch (e) { }
    $('outBtn').classList.toggle('hide', !showOut);
    renderTabs(); renderSync();
  }
  function renderTabs() {
    const tabs = [['map', '🗺️', t('tabMap')], ['add', '📍', t('tabAdd')]];
    const pend = (S.reviewCount || 0);
    if (S.me && S.me.status === 'active' && (isRole('venue_approver') || isRole('user_approver'))) tabs.push(['review', '📋', t('tabReview') + (pend ? `<span class="dot">${pend}</span>` : '')]);
    const html = S.me && S.me.status === 'active' ? tabs.map(([k, i, l]) => `<a href="#" data-v="${k}" class="${S.view === k ? 'on' : ''}"><b>${i}</b>${l}</a>`).join('') : '';
    $('tabsMob').innerHTML = html; $('tabsDesk').innerHTML = html.replace(/<b>.*?<\/b>/g, '');
    document.querySelectorAll('.tabs a').forEach(a => a.onclick = e => { e.preventDefault(); go(a.dataset.v); });
  }
  function isRole(r) { return !!S.me && S.me.status === 'active' && (S.me.roles.includes(r) || S.me.roles.includes('admin')); }
  function fmtTime(iso) { if (!iso) return '—'; const d = new Date(iso); return d.toLocaleString(S.lang === 'th' ? 'th-TH' : 'en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Bangkok' }); }
  function renderSync() {
    const n = $('syncNote');
    if (!S.sync || !S.me || S.me.status !== 'active') { n.textContent = ''; return; }
    const last = S.sync.lastOk, staleMin = (S.config && S.config.staleAfterMin) || 45;
    const stale = !last || (Date.now() - new Date(last).getTime()) > staleMin * 60000;
    n.textContent = S.offline ? t('offline') : (stale ? '⚠️ ' + t('stale') : t('dataAsOf', fmtTime(last)));
    n.className = 'sync' + (stale || S.offline ? ' stale' : '');
  }
  function go(view) { S.view = view; S.selected = view === 'map' ? S.selected : null; renderTabs(); render(); window.scrollTo(0, 0); }
  function render() {
    banner('');
    if (S.view === 'map') renderMap(); else if (S.view === 'add') renderForm(); else if (S.view === 'review') renderReview();
  }

  // ---------------- boot ----------------
  async function boot() {
    renderShell();
    $('langBtn').onclick = () => { S.lang = S.lang === 'th' ? 'en' : 'th'; ls.set('gv_lang', S.lang); renderShell(); if (S.me && S.me.status === 'active') render(); else bootScreens(); };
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
    const b = await api('bootstrap');
    if (!b.ok) {
      if (b.code === 'reauth') return;
      if (cached && cached.me && cached.me.status === 'active') {   // offline: show last good data
        Object.assign(S, { me: cached.me, config: cached.config, venues: cached.venues, tasks: cached.tasks, catalog: cached.catalog, sync: cached.sync, offline: true });
        renderShell(); render(); banner(errText(b)); return;
      }
      $('main').innerHTML = `<div class="card">${esc(errText(b))}<div class="actions"><button class="btn" onclick="location.reload()">${esc(t('retry'))}</button></div></div>`;
      return;
    }
    S.me = b.me; S.config = b.config; S.sync = b.sync || {};
    if (S.me.status === 'active' && S.project !== 'all' && !S.me.projects.includes(S.project)) S.project = 'all';
    renderShell();
    if (S.me.status !== 'active') { bootScreens(); return; }
    if (cached && cached.venues) Object.assign(S, { venues: cached.venues, tasks: cached.tasks, catalog: cached.catalog });
    S.view = qs.get('view') === 'review' && (isRole('venue_approver') || isRole('user_approver')) ? 'review' : 'map';
    renderTabs(); render();
    await refreshData();
    if (isRole('venue_approver') || isRole('user_approver')) countReview();
    window.addEventListener('online', () => { if (S.offline) refreshData(); });
  }
  async function refreshData() {
    const r = await api('listVenues');
    if (!r.ok) { if (r.code === 'network') { S.offline = true; renderSync(); } return false; }
    S.offline = false; S.venues = r.venues; S.tasks = r.tasks; S.catalog = r.catalog; S.sync = r.sync || S.sync;
    ls.set('gv_data_v1:' + S.sub, { me: S.me, config: S.config, venues: S.venues, tasks: S.tasks, catalog: S.catalog, sync: S.sync, at: Date.now() });
    renderSync();
    if (S.view === 'map') renderMap(true);
    return true;
  }
  async function countReview() {
    let n = 0;
    if (isRole('venue_approver')) { const r = await api('listReview'); if (r.ok) { n += r.items.filter(i => i.status !== 'approved').length; S.review = r; } }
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
    const projs = (S.config.projects || []);
    m.innerHTML = `<div class="card login"><h2>${esc(t('welcome'))} ${esc(S.me.display_name || '')}</h2>
      <label class="f" for="nick">${esc(t('askNick'))}</label><input class="in" id="nick" maxlength="30" placeholder="${esc(t('nickPh'))}" autocomplete="nickname">
      <div id="nickErr" class="errtxt hide">${esc(t('req'))}</div>
      <label class="f">${esc(t('askProjects'))}</label><div class="row" id="reqP">${projs.map(p => `<button type="button" class="chip ${S.project === p.key ? 'on' : ''}" data-p="${p.key}">${esc(p.label)}</button>`).join('')}</div>
      <div class="actions"><button class="btn primary big" id="reqBtn">${esc(t('requestBtn'))}</button></div><div id="reqMsg" class="errtxt"></div></div>`;
    document.querySelectorAll('#reqP .chip').forEach(c => c.onclick = () => c.classList.toggle('on'));
    $('reqBtn').onclick = async () => {
      const nick = $('nick').value.trim();
      $('nick').classList.toggle('err', !nick); $('nickErr').classList.toggle('hide', !!nick);
      if (!nick) return;
      $('reqBtn').disabled = true; $('reqBtn').textContent = t('saving');
      const r = await api('requestAccess', { nickname: nick, projects: [...document.querySelectorAll('#reqP .chip.on')].map(c => c.dataset.p) });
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
      if (f.type && !(typesByVenue[v.uuid] && typesByVenue[v.uuid].has(f.type)) && !String(v.task_types || '').includes(f.type)) return false;
      if (q && ![v.name_th, v.name_en, v.master_id, v.address].some(x => String(x || '').toLowerCase().includes(q))) return false;
      if (proj) { const tagged = (v.projects || []).includes(proj); const unassigned = !(v.projects || []).length; const pr = (S.config.projects.find(p => p.key === proj) || {}).regions || []; if (!tagged && !(unassigned && pr.includes(v.region))) return false; }
      return true;
    });
    list.forEach(v => { v._d = S.pos && hasGps(v) ? distM(S.pos, v) : null; v._mine = proj ? (v.projects || []).includes(proj) : true; });
    list.sort((a, b) => (b._mine - a._mine) || (a._d == null) - (b._d == null) || (a._d || 0) - (b._d || 0) || String(a.master_id || 'zz').localeCompare(String(b.master_id || 'zz')) || vName(a).localeCompare(vName(b)));
    return list;
  }

  // ---------------- map view ----------------
  function renderMap(keep) {
    const m = $('main');
    if (!keep || !$('map')) {
      const regions = [...new Set(S.venues.map(v => v.region).filter(Boolean))].sort();
      const projBtns = S.me.projects.length > 1 ? `<div class="row" id="projSeg">${['all'].concat(S.me.projects).map(p => `<button type="button" class="chip ${S.project === p ? 'on' : ''}" data-p="${p}">${esc(p === 'all' ? t('all') : projLabel(p))}</button>`).join('')}</div>` : '';
      m.innerHTML = `<div class="mapview"><div class="filters">
        <input class="in" id="q" type="search" placeholder="${esc(t('search'))}" value="${esc(S.filters.q)}">
        ${projBtns}
        <div class="row"><select class="in" id="fRegion"><option value="">${esc(t('anyRegion'))}</option>${regions.map(r => `<option ${S.filters.region === r ? 'selected' : ''}>${esc(r)}</option>`).join('')}</select>
        <select class="in" id="fStatus"><option value="">${esc(t('anyStatus'))}</option>${(S.config.statuses || []).map(s => `<option ${S.filters.status === s ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select>
        <select class="in" id="fType"><option value="">${esc(t('anyTask'))}</option>${(S.config.taskTypes || []).map(s => `<option ${S.filters.type === s ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select></div>
        <div class="row"><label class="small"><input type="checkbox" id="fNoGps" ${S.filters.noGps ? 'checked' : ''}> ${esc(t('noGpsOnly'))}</label>
        <button type="button" class="chip" id="locBtn">${esc(S.pos ? '📍 ✓' : t('useMyLocation'))}</button><span class="small muted" id="cnt"></span></div></div>
        <div id="map"></div><div class="side"><div id="hereBox"></div><div class="list" id="list"></div></div></div>`;
      $('q').oninput = e => { S.filters.q = e.target.value; drawList(); };
      $('fRegion').onchange = e => { S.filters.region = e.target.value; drawList(); };
      $('fStatus').onchange = e => { S.filters.status = e.target.value; drawList(); };
      $('fType').onchange = e => { S.filters.type = e.target.value; drawList(); };
      $('fNoGps').onchange = e => { S.filters.noGps = e.target.checked; drawList(); };
      $('locBtn').onclick = locate;
      document.querySelectorAll('#projSeg .chip').forEach(c => c.onclick = () => { S.project = c.dataset.p; try { sessionStorage.setItem('gv_p', S.project); } catch (e) { } renderShell(); renderMap(); });
      S.map = L.map('map', { zoomControl: true }).setView([13.7563, 100.5018], 10);
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(S.map);
      S.layer = L.layerGroup().addTo(S.map);
      if (!S.pos && navigator.permissions && navigator.permissions.query) navigator.permissions.query({ name: 'geolocation' }).then(p => { if (p.state === 'granted') locate(); }).catch(() => { });
    }
    drawList(true);
  }
  function locate() {
    if (!navigator.geolocation) { banner(t('gpsDenied')); return; }
    $('locBtn') && ($('locBtn').textContent = t('locating'));
    navigator.geolocation.getCurrentPosition(p => {
      S.pos = { lat: p.coords.latitude, lng: p.coords.longitude, acc: Math.round(p.coords.accuracy || 0) };
      if ($('locBtn')) $('locBtn').textContent = '📍 ✓';
      drawList(true);
    }, () => { if ($('locBtn')) $('locBtn').textContent = t('useMyLocation'); banner(t('gpsDenied')); }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 });
  }
  function drawList(fit) {
    const list = filtered();
    $('cnt').textContent = t('count', list.length);
    const box = $('list');
    if (S.selected) { renderDetail(S.selected); } else {
      box.innerHTML = list.length ? list.slice(0, 300).map(v => `<button type="button" class="vrow" data-u="${esc(v.uuid)}">
        <div class="n">${esc(vName(v))}</div>
        <div class="meta"><span>${esc(v.master_id || '')}</span><span>${esc(v.region || '')}</span>${projTags(v)}${statusTags(v)}${v._d != null ? `<span>↔ ${esc(fmtDist(v._d))} (${esc(t('straight'))})</span>` : ''}</div></button>`).join('')
        : `<div class="card center muted">${esc(t('noResults'))}</div>`;
      box.querySelectorAll('.vrow').forEach(b => b.onclick = () => openDetail(b.dataset.u));
    }
    // here?
    const hereR = (S.config && S.config.hereRadiusM) || 200;
    const near = S.pos ? list.filter(v => v._d != null && v._d <= hereR)[0] : null;
    $('hereBox').innerHTML = near && !S.selected ? `<div class="here"><span>${esc(t('youAreHere', vName(near)))}</span><button class="chip" id="hereOpen">${esc(t('open'))}</button></div>` : '';
    if (near && $('hereOpen')) $('hereOpen').onclick = () => openDetail(near.uuid);
    // markers
    if (!S.layer) return;
    S.layer.clearLayers();
    const pts = [];
    list.filter(hasGps).forEach(v => {
      const pending = v.approval_status === 'pending_new';
      const pc = (v.projects || []).length === 1 && (S.config.projects.find(p => p.key === v.projects[0]) || {}).color; const col = pc || '#185FA5';
      const mk = L.circleMarker([v.lat, v.lng], { radius: pending ? 9 : 8, color: pending ? '#BA7517' : '#fff', weight: pending ? 3 : 2, dashArray: pending ? '3' : null, fillColor: col, fillOpacity: v.gps_verified ? 0.95 : 0.55 })
        .bindTooltip((v.master_id ? v.master_id + ' ' : '') + vName(v) + (pending ? ' (' + t('pending') + ')' : ''));
      mk.on('click', () => openDetail(v.uuid));
      mk.addTo(S.layer); pts.push([v.lat, v.lng]);
    });
    if (S.pos) { L.circleMarker([S.pos.lat, S.pos.lng], { radius: 7, color: '#fff', weight: 3, fillColor: '#E24B4A', fillOpacity: 1 }).bindTooltip('📍').addTo(S.layer); }
    if (fit && pts.length) { try { S.map.fitBounds(S.pos ? [[S.pos.lat, S.pos.lng]].concat(pts.slice(0, 40)) : pts, { padding: [20, 20], maxZoom: 15 }); } catch (e) { } }
    setTimeout(() => S.map && S.map.invalidateSize(), 50);
  }
  function openDetail(u) { S.selected = u; drawList(); if (window.innerWidth < 900) $('list').scrollIntoView({ behavior: 'smooth' }); }
  function venueTasks(v) { return S.tasks.filter(tk => tk.venue_uuid === v.uuid); }
  function renderDetail(u) {
    const v = S.venues.find(x => x.uuid === u); if (!v) { S.selected = null; drawList(); return; }
    const tasks = venueTasks(v);
    const byP = {}; tasks.forEach(tk => (byP[tk.project] = byP[tk.project] || []).push(tk));
    const dirUrl = hasGps(v) ? `https://www.google.com/maps/dir/?api=1&destination=${v.lat},${v.lng}` : (v.maps_url || '');
    const gpsTxt = !hasGps(v) ? t('noGps') : (v.gps_verified ? `✅ ${t('verified')}${v.gps_accuracy_m ? ' ±' + v.gps_accuracy_m + ' ' + t('m') : ''}` : `⚠ ${t('unverified')}`);
    $('list').innerHTML = `<div class="card detail"><button class="chip" id="back">← ${esc(t('backToMap'))}</button>
      <h2>${esc(vName(v))}</h2><div class="meta row">${esc(v.master_id || '')} ${projTags(v)} ${statusTags(v)}</div>
      <div class="kv"><span class="k">${esc(t('region'))}</span><span>${esc(v.region)}</span>
      <span class="k">${esc(t('industry'))}</span><span>${esc(v.industry || '—')}</span>
      <span class="k">${esc(t('contact'))}</span><span>${esc(v.contact || '—')}</span>
      <span class="k">${esc(t('address'))}</span><span>${esc(v.address || '—')}</span>
      <span class="k">GPS</span><span>${esc(gpsTxt)}${v._d != null ? ' · ↔ ' + esc(fmtDist(v._d)) + ' (' + esc(t('straight')) + ')' : ''}</span>
      ${v.notes ? `<span class="k">${esc(t('notes'))}</span><span style="white-space:pre-wrap">${esc(v.notes)}</span>` : ''}</div>
      <b>${esc(t('tasks'))}</b>${Object.keys(byP).length ? Object.keys(byP).map(p => `<div class="small"><span class="tag ${p}">${esc(projLabel(p))}</span><ul class="tasklist">${byP[p].map(tk => `<li>${esc(tk.task_type)}: ${esc(tk.name)} <span class="muted">(${esc(t(tk.posture))}, ${esc(t(tk.movement))}${tk.spot ? ', ' + esc(tk.spot) : ''})</span></li>`).join('')}</ul></div>`).join('') : `<div class="muted small">${esc(t('noTasks'))}${v.task_types ? ' · ' + esc(v.task_types) : ''}</div>`}
      <div class="actions">${dirUrl ? `<a class="btn" href="${esc(dirUrl)}" target="_blank" rel="noopener">🧭 ${esc(t('directions'))}</a>` : ''}
      ${!v.gps_verified ? `<button class="btn" id="saveHere">${esc(t('saveHere'))}</button>` : ''}
      <button class="btn primary" id="edit">✏️ ${esc(t('update'))}</button></div><div id="hereMsg" class="gpsnote"></div></div>`;
    $('back').onclick = () => { S.selected = null; drawList(); };
    $('edit').onclick = () => { S.edit = null; S.editTarget = v.uuid; go('add'); };
    if ($('saveHere')) $('saveHere').onclick = () => saveHere(v);
    if (S.map && hasGps(v)) S.map.setView([v.lat, v.lng], Math.max(S.map.getZoom(), 15));
  }
  /** One tap on site: capture phone GPS and save it to the venue (no other change). */
  function saveHere(v) {
    const msg = $('hereMsg'); msg.textContent = t('locating');
    navigator.geolocation.getCurrentPosition(async p => {
      const gps = { lat: +p.coords.latitude.toFixed(6), lng: +p.coords.longitude.toFixed(6), source: 'gps', accuracy: Math.round(p.coords.accuracy || 0) };
      const body = { submissionId: uuid(), venueUuid: v.uuid, baseVersion: v.version, venue: venuePayload(v), tasks: [], gps };
      msg.textContent = t('saving');
      const r = await submitWithConfirm(body);
      if (r.ok) { msg.textContent = t('gpsOk', gps.accuracy, gps.accuracy <= 100); await refreshData(); }
      else msg.textContent = errText(r);
    }, () => { msg.textContent = t('gpsDenied'); }, { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
  }
  function venuePayload(v) {
    return { name_th: v.name_th, name_en: v.name_en, region: v.region, projects: (v.projects || []).filter(p => S.me.projects.includes(p)).length ? (v.projects || []).filter(p => S.me.projects.includes(p)) : [S.me.projects[0]],
      industry: v.industry, environment_type: v.environment_type, op_status: v.op_status, contact: v.contact, address: v.address, maps_url: v.maps_url, notes: v.notes };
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
      }
    }
    return r;
  }

  // ---------------- add / update form ----------------
  const draftKey = u => 'gv_draft_v1:' + S.sub + ':' + (u || 'new');
  function saveDraftNow() { if (S.edit) { const d = Object.assign({}, S.edit, { phase: undefined, result: undefined }); ls.set(draftKey(S.edit.venueUuid), d); } }
  let draftTimer = null;
  const saveDraftSoon = () => { clearTimeout(draftTimer); draftTimer = setTimeout(saveDraftNow, 400); };
  function newEdit(v) {
    const myP = S.me.projects;
    const defP = S.project !== 'all' && myP.includes(S.project) ? [S.project] : (myP.length === 1 ? myP.slice() : []);
    const lastRegion = ls.get('gv_region', '');
    const projDefRegion = ((S.config.projects.find(p => p.key === defP[0]) || {}).regions || [])[0] || 'Bangkok';
    if (!v) return { venueUuid: '', baseVersion: 0, f: { name_th: '', name_en: '', region: lastRegion || projDefRegion, projects: defP, industry: '', environment_type: '', op_status: S.config.defaultStatus || 'TBC', contact: '', address: '', maps_url: '', notes: '' }, tasks: [], gps: null, submissionId: '', errors: {} };
    return { venueUuid: v.uuid, baseVersion: v.version, f: Object.assign(venuePayload(v), { notes: '' }), origNotes: v.notes, tasks: venueTasks(v).map(tk => Object.assign({}, tk)), gps: null, submissionId: '', errors: {}, masterId: v.master_id, pendingNew: v.approval_status === 'pending_new' };
  }
  function renderForm() {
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
    m.innerHTML = `<div class="formwrap"><div class="card">
      <h2 style="margin:0">${esc(target ? t('editVenue') : t('newVenue'))}</h2>${target ? `<div class="muted small">${esc(target.master_id || t('pending'))}</div>` : ''}
      ${S.draftNote ? `<div class="warnbox">${esc(t('draftRestored'))} <button class="chip" id="discard">${esc(t('discardDraft'))}</button></div>` : ''}
      <label class="f" for="name_th">${esc(t('nameTh'))} *</label><input class="in${err('name_th')}" id="name_th" maxlength="120" value="${esc(f.name_th)}">
      <label class="f" for="name_en">${esc(t('nameEn'))}</label><input class="in" id="name_en" maxlength="120" value="${esc(f.name_en)}">
      <label class="f">${esc(t('project'))} *</label><div class="row${err('projects')}" id="pChips">
        ${myP.map(p => `<button type="button" class="chip ${f.projects.includes(p) && !allOn ? 'on' : ''}" data-p="${p}">${esc(projLabel(p))}</button>`).join('')}
        ${myP.length > 1 ? `<button type="button" class="chip ${allOn ? 'on' : ''}" data-p="__all">${esc(t('all'))}</button>` : ''}</div>
      ${E.errors.projects ? `<div class="errtxt">${esc(t('req'))}</div>` : ''}
      <label class="f" for="region">${esc(t('region'))} *</label><select class="in${err('region')}" id="region">${regs.slice(0, 4).map(regOpt).join('')}<option disabled>──────</option>${regs.slice(4).sort((a, b) => a.en.localeCompare(b.en)).map(regOpt).join('')}</select>
      <label class="f">${esc(t('location'))}</label>
      <button type="button" class="btn big" id="gpsBtn">${esc(t('gpsBtn'))}</button>
      <div class="gpsnote" id="gpsNote">${esc(gpsNoteText())}</div>
      <label class="f small" for="maps_url">${esc(t('orPaste'))}</label><input class="in${err('maps_url')}" id="maps_url" inputmode="url" placeholder="${esc(t('pasteHint'))}" value="${esc(f.maps_url)}">
      <div class="small muted" style="margin-top:8px">${esc(t('orPick'))}</div><div id="mini" class="mini"></div>
      <label class="f" for="industry">${esc(t('industry'))} <span class="opt"></span></label><input class="in" id="industry" list="dlInd" maxlength="80" value="${esc(f.industry)}"><datalist id="dlInd">${industries.map(x => `<option value="${esc(x)}">`).join('')}</datalist>
      <label class="f" for="environment_type">${esc(t('envType'))}</label><select class="in" id="environment_type"><option value="">${esc(t('envNone'))}</option>${(S.config.environmentTypes || []).map(x => `<option ${f.environment_type === x ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>
      <label class="f" for="op_status">${esc(t('statusLbl'))}</label><select class="in" id="op_status">${(S.config.statuses || []).map(x => `<option ${f.op_status === x ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>
      <label class="f" for="contact">${esc(t('contact'))}</label><input class="in" id="contact" maxlength="160" placeholder="${esc(t('contactPh'))}" value="${esc(f.contact)}">
      <label class="f" for="address">${esc(t('address'))}</label><input class="in" id="address" maxlength="300" placeholder="${esc(t('addressPh'))}" value="${esc(f.address)}">
      <label class="f" for="notes">${esc(t('notes'))}</label>${E.origNotes ? `<div class="small muted" style="white-space:pre-wrap">${esc(E.origNotes)}</div>` : ''}<textarea class="in" id="notes" maxlength="1000" placeholder="${esc(t('notesPh'))}">${esc(f.notes)}</textarea>
    </div><div id="taskSecs"></div>
    <div class="sticky"><div id="formMsg"></div><button class="btn primary big" id="saveBtn">${esc(t('save'))}</button></div></div>`;
    if ($('discard')) $('discard').onclick = () => { ls.del(draftKey(E.venueUuid)); S.draftNote = false; S.edit = null; renderForm(); };
    ['name_th', 'name_en', 'industry', 'contact', 'address', 'notes', 'region', 'environment_type', 'op_status'].forEach(id => $(id).oninput = $(id).onchange = e => { f[id] = e.target.value; if (id === 'region') ls.set('gv_region', f.region); saveDraftSoon(); });
    $('maps_url').onchange = onMapsUrl;
    document.querySelectorAll('#pChips .chip').forEach(c => c.onclick = () => {
      if (c.dataset.p === '__all') f.projects = allOn ? [] : myP.slice();
      else { f.projects = f.projects.includes(c.dataset.p) ? f.projects.filter(x => x !== c.dataset.p) : f.projects.concat(c.dataset.p); }
      saveDraftSoon(); renderForm();
    });
    $('gpsBtn').onclick = captureGps;
    $('saveBtn').onclick = () => submitForm(false);
    drawTasks(); drawMini();
  }
  function gpsNoteText() {
    const E = S.edit, g = E.gps;
    if (!g) { const v = E.venueUuid && S.venues.find(x => x.uuid === E.venueUuid); return v && hasGps(v) ? (v.gps_verified ? '✅ ' + t('verified') : '⚠ ' + t('unverified')) : t('gpsNone'); }
    if (g.source === 'gps') return t('gpsOk', g.accuracy, g.accuracy <= 100);
    if (g.source === 'link') return t('gpsFromLink');
    return t('gpsPicked');
  }
  function setGps(g) { S.edit.gps = g; $('gpsNote').textContent = gpsNoteText(); drawMini(); saveDraftSoon(); }
  function captureGps() {
    if (!navigator.geolocation) { $('gpsNote').textContent = t('gpsDenied'); return; }
    $('gpsNote').textContent = t('locating');
    navigator.geolocation.getCurrentPosition(p => setGps({ lat: +p.coords.latitude.toFixed(6), lng: +p.coords.longitude.toFixed(6), source: 'gps', accuracy: Math.round(p.coords.accuracy || 0) }),
      () => { $('gpsNote').textContent = t('gpsDenied'); }, { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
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
    const E = S.edit, el = $('mini'); if (!el) return;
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
      return `<div class="card"><b><span class="tag ${p}">${esc(projLabel(p))}</span> ${esc(t('tasksFor', projLabel(p)))}</b>
        ${rows.map(([tk, i]) => taskCard(tk, i, spots)).join('')}
        <button type="button" class="btn" data-add="${p}">${esc(t('addTask'))}</button></div>`;
    }).join('');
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
  function validateForm() {
    const E = S.edit, f = E.f, er = {};
    if (!f.name_th.trim() && !f.name_en.trim()) er.name_th = 1;
    if (!f.projects.length) er.projects = 1;
    if (!f.region) er.region = 1;
    if (f.maps_url && !/^https:\/\/\S+$/i.test(f.maps_url)) er.maps_url = 1;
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
  async function submitForm(confirmDup) {
    const E = S.edit;
    if (!validateForm()) { renderForm(); formState('', `<div class="badbox">${esc(t('errFix'))}</div>`); const first = document.querySelector('.err'); first && first.scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
    E.submissionId = E.submissionId || uuid();   // same id on every retry of this entry -> no duplicates
    saveDraftNow();
    const tasks = E.tasks.filter(tk => E.f.projects.includes(tk.project) || tk.remove).map(tk => ({ uuid: tk.uuid || '', project: tk.project, task_type: tk.task_type, name: tk.name, posture: tk.posture, movement: tk.movement, spot: tk.spot || '', remove: !!tk.remove }));
    const body = { submissionId: E.submissionId, venueUuid: E.venueUuid || undefined, baseVersion: E.baseVersion || undefined, venue: E.f, tasks, gps: E.gps || undefined, confirmNotDuplicate: !!confirmDup };
    const r = await submitWithConfirm(body, st => formState(st));
    if (r.ok === false && r.code === 'duplicate') {
      E.submissionId = '';   // nothing was saved; a confirmed resend is a new submission
      formState('', `<div class="warnbox"><b>${esc(t('dupTitle'))}</b><ul>${r.candidates.map(c => `<li>${esc(c.master_id)} ${esc(c.name)} <span class="muted">(${esc(c.why.join(', '))})</span> <button class="chip" data-open="${esc(c.uuid)}">${esc(t('dupOpen'))}</button></li>`).join('')}</ul><button class="btn" id="dupNew">${esc(t('dupNew'))}</button></div>`);
      document.querySelectorAll('[data-open]').forEach(b => b.onclick = () => { ls.del(draftKey('')); S.edit = null; S.selected = b.dataset.open; go('map'); });
      $('dupNew').onclick = () => submitForm(true);
      return;
    }
    if (!r.ok) {
      if (r.code === 'conflict') {
        await refreshData(); const keep = E.f; const v = S.venues.find(x => x.uuid === E.venueUuid);
        E.baseVersion = v ? v.version : E.baseVersion; E.submissionId = ''; E.f = Object.assign({}, keep);
        formState('failed', `<div class="warnbox">${esc(t('conflict'))}</div>`); return;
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
    await refreshData();
    renderDone();
    postToLine();
  }
  function buildMessage() {
    const E = S.edit, r = E.result, v = r.venue, f = E.f, nick = S.me.nickname || S.me.display_name;
    const head = S.project === 'all' ? (v.projects || []).map(projLabel).join(' + ') : projLabel(S.project);
    const name = v.name_en && v.name_th && v.name_en !== v.name_th ? `${v.name_en} (${v.name_th})` : (v.name_en || v.name_th);
    const tasksBy = {}; E.tasks.filter(tk => !tk.remove && f.projects.includes(tk.project)).forEach(tk => (tasksBy[tk.project] = tasksBy[tk.project] || []).push(tk));
    const taskLines = Object.keys(tasksBy).map(p => `Tasks (${projLabel(p)}):\n` + tasksBy[p].map(tk => `• ${tk.task_type}: ${tk.name} (${tk.posture}, ${tk.movement}${tk.spot ? ', ' + tk.spot : ''})`).join('\n')).join('\n');
    const g = E.gps || (hasGps(v) ? { lat: v.lat, lng: v.lng, source: v.gps_source, accuracy: v.gps_accuracy_m } : null);
    const gpsLine = !g ? 'GPS: not yet' : (g.source === 'gps' ? `GPS ✅ ±${g.accuracy} m` : 'GPS: from link/map (unverified)');
    const mapLine = g ? `🗺️ https://maps.google.com/?q=${g.lat},${g.lng}` : (v.maps_url ? '🗺️ ' + v.maps_url : '');
    const review = r.changeId ? ` · waiting for review ${S.config.reviewerMention || ''}`.trimEnd() : '';
    if (r.isNew) return [`📍 NEW VENUE · ${head}`, name, [v.region, v.industry].filter(Boolean).join(' · '), `Projects: ${(v.projects || []).map(projLabel).join(', ')}`, taskLines, v.contact ? `Contact: ${v.contact}` : '', gpsLine, mapLine, `By ${nick}${review}`].filter(Boolean).join('\n');
    const changed = (r.changed || []).map(k => k === 'gps' ? 'GPS' : k === 'tasks' ? 'tasks' : k.replace(/_add$/, '').replace(/_/g, ' ')).join(', ');
    return [`✏️ VENUE UPDATED · ${head}`, `${v.master_id || 'Pending'} ${name}`, `Changed: ${changed || '—'}`, taskLines, (r.changed || []).includes('gps') ? gpsLine : '', (r.changed || []).includes('gps') ? mapLine : '', `By ${nick}${review}`].filter(Boolean).join('\n');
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
    try { const c = LF().getContext && LF().getContext(); return LF().isInClient() && c && ['group', 'room', 'utou'].includes(c.type) && LF().isApiAvailable && LF().isApiAvailable('sendMessages') !== false; } catch (e) { return false; }
  }
  async function postToLine() {
    if (!canPost()) return;
    const note = $('postNote'), msg = buildMessage();
    try { await LF().sendMessages([{ type: 'text', text: msg.slice(0, 4900) }]); note.textContent = '✅ ' + t('postedLine'); $('repost') && $('repost').classList.add('hide'); }
    catch (e) { note.textContent = t('notPosted'); $('repost') && $('repost').classList.remove('hide'); }
  }

  // ---------------- review ----------------
  async function renderReview() {
    const m = $('main');
    m.innerHTML = `<div class="revwrap"><div class="center pad muted">${esc(t('loading'))}</div></div>`;
    await countReview();
    const items = (S.review && S.review.items) || [], users = S.users || [];
    let html = '<div class="revwrap">';
    if (isRole('venue_approver')) {
      html += `<h3 class="sec">${esc(t('revVenues'))} (${items.length})</h3>`;
      if (S.review && S.review.masterError) html += `<div class="card badbox">${esc(t('masterErr'))} ${esc(S.review.masterError)}</div>`;
      html += items.length ? items.map(revCard).join('') : `<div class="card center muted">${esc(t('revEmpty'))}</div>`;
    }
    if (isRole('user_approver')) {
      const req = users.filter(u => u.status === 'requested'), act = users.filter(u => u.status !== 'requested');
      html += `<h3 class="sec">${esc(t('revStaff'))} (${req.length})</h3>` + (req.length ? req.map(userCard).join('') : `<div class="card center muted">${esc(t('revEmpty'))}</div>`);
      if (act.length) html += `<details class="card"><summary>${esc(t('staffActive'))} / ${esc(t('staffDisabled'))} (${act.length})</summary>${act.map(userCard).join('')}</details>`;
    }
    m.innerHTML = html + '</div>';
    bindReview();
  }
  function fieldVal(k, v) { if (Array.isArray(v)) return v.map(x => k === 'projects' ? projLabel(x) : x).join(', '); if (k === 'projects') return String(v || '').split(',').filter(Boolean).map(projLabel).join(', '); return v == null ? '' : String(v); }
  function revCard(it) {
    const v = it.venue || {}, p = it.proposed || {}, cur = it.current || {};
    const keys = Object.keys(p).filter(k => !k.startsWith('_') && (it.kind === 'update' || (p[k] !== '' && p[k] != null && !(Array.isArray(p[k]) && !p[k].length))));
    const rows = keys.map(k => {
      const nv = fieldVal(k, p[k]), ov = it.kind === 'new' ? '' : fieldVal(k, cur[k.replace(/_add$/, '')] != null ? cur[k.replace(/_add$/, '')] : '');
      return `<tr><th>${esc(t('f_' + k))}</th>${it.kind === 'new' ? '' : `<td>${esc(ov || '—')}</td>`}<td class="${it.kind === 'update' ? 'chg' : ''}">${k.endsWith('_add') && it.kind === 'update' ? '+ ' : ''}${esc(nv)}</td></tr>`;
    }).join('');
    const statuses = (S.review.statuses || S.config.statuses || []);
    const defStatus = p.op_status || v.op_status || S.config.defaultStatus;
    return `<div class="card" data-card="${esc(it.changeId)}">
      <div class="row"><span class="tag ${it.kind === 'new' ? 'pending' : ''}">${esc(it.kind === 'new' ? t('kindNew') : t('kindUpdate'))}</span>${projTags(v)}<span class="small muted">${esc(t('by'))} ${esc((it.contributors || []).join(', ') || it.by)} · ${esc(fmtTime(it.createdAt))}</span></div>
      <h3 style="margin:6px 0">${esc(v.master_id ? v.master_id + ' ' : '')}${esc(vName(v))}</h3>
      ${it.status === 'failed' || it.status === 'approving' ? `<div class="badbox">${esc(t('failedNote'))} ${esc(it.error || it.status)}</div>` : ''}
      ${it.conflicts && it.conflicts.length ? `<div class="warnbox"><b>${esc(t('conflictMaster'))}</b><br>${it.conflicts.map(c => `${esc(t('f_' + c.field))}: “${esc(fieldVal(c.field, c.base))}” → “${esc(fieldVal(c.field, c.current))}”`).join('<br>')}</div>` : ''}
      ${it.duplicates && it.duplicates.length ? `<div class="warnbox"><b>${esc(t('dupTitle'))}</b><br>${it.duplicates.map(d => `${esc(d.master_id)} ${esc(d.name)} (${esc(d.why.join(', '))})`).join('<br>')}</div>` : ''}
      <table class="diff"><tr><th>${esc(t('field'))}</th>${it.kind === 'new' ? '' : `<th>${esc(t('current'))}</th>`}<th>${esc(t('proposed'))}</th></tr>${rows}</table>
      ${it.tasks && it.tasks.length ? `<div class="small"><b>${esc(t('tasks'))}</b><ul class="tasklist">${it.tasks.map(tk => `<li><span class="tag ${tk.project}">${esc(projLabel(tk.project))}</span> ${esc(tk.task_type)}: ${esc(tk.name)} (${esc(t(tk.posture))}, ${esc(t(tk.movement))})</li>`).join('')}</ul></div>` : ''}
      ${v.lat != null ? `<div class="small"><a href="https://maps.google.com/?q=${esc(v.lat)},${esc(v.lng)}" target="_blank" rel="noopener">🗺️ GPS ${esc(v.gps_verified ? t('verified') : t('unverified'))}</a></div>` : ''}
      <label class="f small">${esc(t('statusLbl'))}</label><select class="in" data-status>${statuses.map(s => `<option ${s === defStatus ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select>
      <div class="revbtns"><button class="btn primary" data-act="approve">✓ ${esc(it.status === 'failed' ? t('retryApprove') : t('approve'))}</button><button class="btn danger" data-act="reject">✕ ${esc(t('reject'))}</button></div>
      <div data-extra></div></div>`;
  }
  const decideIds = {};
  function bindReview() {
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
        if (r.ok) { delete decideIds[key]; extra.innerHTML = `<div class="banner ok">${esc(decision === 'approve' ? t('approved', r.masterId || '') : t('rejectedDone'))}</div>`; card.querySelector('.revbtns').classList.add('hide'); refreshData(); countReview(); return; }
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
      card.querySelector('[data-act="reject"]').onclick = () => {
        extra.innerHTML = `<input class="in" data-reason placeholder="${esc(t('reasonPh'))}" maxlength="300"><div class="revbtns"><button class="btn danger" data-rj>${esc(t('confirmReject'))}</button><button class="btn" data-cx>${esc(t('cancel'))}</button></div>`;
        extra.querySelector('[data-cx]').onclick = () => { extra.innerHTML = ''; };
        extra.querySelector('[data-rj]').onclick = () => { const rs = extra.querySelector('[data-reason]'); if (!rs.value.trim()) { rs.classList.add('err'); return; } send('reject', { reason: rs.value.trim() }); };
      };
    });
    document.querySelectorAll('[data-user]').forEach(card => {
      const id = card.dataset.user, u = S.users.find(x => x.line_user_id === id), extra = card.querySelector('[data-extra]');
      card.querySelectorAll('[data-up]').forEach(c => c.onclick = () => c.classList.toggle('on'));
      card.querySelectorAll('[data-uact]').forEach(btn => btn.onclick = async () => {
        const act = btn.dataset.uact, projects = [...card.querySelectorAll('[data-up].on')].map(c => c.dataset.up);
        if (act !== 'disable' && !projects.length) { extra.innerHTML = `<div class="errtxt">${esc(t('pickProject'))}</div>`; return; }
        if (act === 'disable' && !confirm(t('confirmDisable', u.nickname))) return;
        const roles = card.querySelector('[data-roles]') ? [...card.querySelectorAll('[data-role]:checked')].map(c => c.dataset.role) : undefined;
        btn.disabled = true;
        const r = await api('decideUser', { submissionId: uuid(), lineUserId: id, userAction: act, projects: act === 'disable' ? undefined : projects, roles });
        btn.disabled = false;
        extra.innerHTML = r.ok ? `<div class="banner ok">✓ ${esc(r.user.status)}</div>` : `<div class="badbox">${esc(errText(r))}</div>`;
        if (r.ok) countReview();
      });
    });
  }
  function userCard(u) {
    const req = (String(u.notes || '').match(/requested: ([\w,]+)/) || [])[1] || '';
    const cur = u.status === 'requested' ? req.split(',') : String(u.projects || '').split(',');
    const opts = S.config.projects.map(p => p.key).concat(['all']);
    const admin = isRole('admin') && S.me.roles.includes('admin');
    return `<div class="card" data-user="${esc(u.line_user_id)}"><div class="row"><b>${esc(u.nickname)}</b><span class="small muted">LINE: ${esc(u.display_name)}</span>
      <span class="tag ${u.status === 'active' ? 'ok' : u.status === 'disabled' ? 'bad' : 'pending'}">${esc(t(u.status === 'active' ? 'staffActive' : u.status === 'disabled' ? 'staffDisabled' : 'staffReq'))}</span></div>
      <div class="small muted">${esc(t('roles'))}: ${esc(u.roles)} · ${esc(t('lastSeen'))}: ${esc(fmtTime(u.last_seen_at))}</div>
      <div class="row" style="margin-top:8px">${opts.map(p => `<button type="button" class="chip ${cur.includes(p) ? 'on' : ''}" data-up="${p}">${esc(p === 'all' ? t('all') : projLabel(p))}</button>`).join('')}</div>
      ${admin ? `<div class="row small" data-roles style="margin-top:6px">${['venue_approver', 'user_approver', 'admin'].map(r => `<label><input type="checkbox" data-role="${r}" ${String(u.roles).includes(r) ? 'checked' : ''}> ${r}</label>`).join('')}<input type="checkbox" data-role="staff" checked class="hide"></div>` : ''}
      <div class="revbtns">${u.status === 'active' ? `<button class="btn" data-uact="update">${esc(t('save'))}</button><button class="btn danger" data-uact="disable">${esc(t('disable'))}</button>`
        : u.status === 'disabled' ? `<button class="btn" data-uact="reactivate">${esc(t('reactivate'))}</button>`
        : `<button class="btn primary" data-uact="approve">✓ ${esc(t('activate'))}</button><button class="btn danger" data-uact="disable">✕ ${esc(t('disable'))}</button>`}</div><div data-extra></div></div>`;
  }

  boot();
})();
