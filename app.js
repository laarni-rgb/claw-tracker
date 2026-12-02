/* Claw Tracker UI. Data lives on this phone (localStorage); optional live sharing with the owner (sync.js). */
(function () {
  'use strict';
  var C = window.ClawCalc;
  var S = window.ClawSync;
  var KEY = 'clawTracker.v1';
  var app = document.getElementById('app');
  var state;
  // Owner link (#owner=<id>&k=<key>): read-only view. Never reads or writes this browser's saved data.
  var OWNER = S.parseOwnerHash(location.hash);

  // ---------- storage ----------
  function load() {
    try {
      var raw = localStorage.getItem(KEY);
      if (raw) {
        var parsed = JSON.parse(raw), oldVersion = parsed.version;
        var o = C.validateState(parsed);
        var added = C.addAllenOneStore(o);
        if (added || oldVersion !== 2) save(o); // keep the upgraded data (old single-location data -> first location)
        return o;
      }
    } catch (e) { console.warn('Could not read saved data', e); }
    var s = C.seedState(); save(s); return s;
  }
  var rev = 0;
  function save(s) {
    s = s || state;
    if (OWNER) return;
    var sharing = s.sync && s.sync.enabled;
    if (sharing) { s.sync.dirty = true; rev++; }
    localStorage.setItem(KEY, JSON.stringify(s));
    if (sharing && s === state) schedulePush();
  }
  function saveQuiet() { if (!OWNER) localStorage.setItem(KEY, JSON.stringify(state)); }
  if (!OWNER) {
    state = load();
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function () {});
  }

  // ---------- locations ----------
  var LOCKEY = 'clawTracker.loc'; // which location is selected (kept apart so switching never triggers an upload)
  var V = null; // data of the location being shown (C.locState)
  function multi() { return state.locations.length > 1; }
  function hasLoc(id) { return state.locations.some(function (l) { return l.id === id; }); }
  function getCur() {
    if (!multi()) return state.locations[0].id;
    var v = null; try { v = localStorage.getItem(LOCKEY); } catch (e) { v = null; }
    return v && hasLoc(v) ? v : 'all';
  }
  function setCur(v) { if (OWNER) return; try { localStorage.setItem(LOCKEY, v); } catch (e) { /* ignore */ } }
  function locName(id) { var l = C.findLoc(state, id); return l ? l.name : ''; }
  function locBar(allowAll) {
    if (!multi()) return '';
    var cur = getCur();
    function chip(id, label, on) { return '<button type="button" data-loc="' + id + '" class="' + (on ? 'on' : '') + '">' + label + '</button>'; }
    return '<div class="locbar" data-testid="locbar">' + (allowAll ? chip('all', '🌐 All locations', cur === 'all') : '') +
      state.locations.map(function (l) { return chip(l.id, '📍 ' + esc(l.name), cur === l.id); }).join('') + '</div>';
  }
  function viewPickLoc(title) {
    return '<h1>' + title + '</h1><p class="muted">Which location?</p>' + state.locations.map(function (l) {
      return '<button class="btn sec" style="margin-bottom:10px" data-loc="' + l.id + '" type="button">📍 ' + esc(l.name) + '</button>';
    }).join('');
  }
  if (!OWNER) app.addEventListener('click', function (ev) {
    if (ev.target.closest('#claw2Add')) { addClaw2(); return; }
    if (ev.target.closest('#claw2Hide')) { state.flags = state.flags || {}; state.flags.claw2Dismissed = true; save(); render(); toast('Hidden. You can still add it in Settings.'); return; }
    var b = ev.target.closest('[data-loc]'); if (!b) return;
    setCur(b.dataset.loc); header(); render();
  });

  // ---------- live sharing (editor side) ----------
  var syncTimer = null, syncBusy = false, syncAgain = false, failCount = 0, syncPhase = '';
  function syncOn() { return !OWNER && state && state.sync && state.sync.enabled && S.validId(state.sync.id); }
  function schedulePush(ms) { if (!syncOn()) return; clearTimeout(syncTimer); syncTimer = setTimeout(syncPush, ms == null ? 1500 : ms); }
  function syncPush() {
    clearTimeout(syncTimer);
    if (!syncOn()) return Promise.resolve(false);
    if (syncBusy) { syncAgain = true; return Promise.resolve(false); }
    if (navigator.onLine === false) { syncPhase = 'offline'; showSync(); return Promise.resolve(false); }
    syncBusy = true; syncAgain = false; syncPhase = 'sending'; showSync();
    var sy = state.sync, r = rev, okFlag = false;
    return S.buildPayload(state, sy).then(function (body) { return S.push(sy.id, body); }).then(function () {
      okFlag = true; failCount = 0; syncPhase = '';
      if (!state.sync || state.sync.id !== sy.id) return;
      state.sync.lastPush = Date.now(); state.sync.lastError = '';
      if (rev === r) state.sync.dirty = false;
      saveQuiet();
    }).catch(function (e) {
      failCount++; syncPhase = navigator.onLine === false ? 'offline' : 'error';
      if (state.sync && state.sync.id === sy.id) { state.sync.lastError = (e && e.message) || 'Upload failed'; saveQuiet(); }
      schedulePush(Math.min(300000, 15000 * Math.pow(2, failCount - 1)));
    }).then(function () {
      syncBusy = false; showSync();
      if (okFlag && (syncAgain || (state.sync && state.sync.dirty))) schedulePush(300);
      return okFlag;
    });
  }
  function syncText() {
    var sy = state.sync; if (!sy) return '';
    if (syncPhase === 'sending') return '⏳ Sending latest numbers…';
    if (syncPhase === 'offline' || (sy.dirty && navigator.onLine === false)) return '📴 No internet. Changes will be sent when you are back online.';
    if (syncPhase === 'error' || (sy.dirty && sy.lastError)) return '⚠️ Could not send yet (' + esc(sy.lastError || 'error') + '). Will retry automatically.';
    if (sy.dirty) return '⏳ Waiting to send…';
    if (sy.lastPush) return '✅ Owner sees your latest numbers (sent ' + tfmt(sy.lastPush) + ')';
    return '⏳ Waiting to send…';
  }
  function showSync() { var el = document.getElementById('syncStatus'); if (el) el.innerHTML = syncText(); }
  function shareBase() { return location.href.split('#')[0].split('?')[0].replace(/index\.html$/, ''); }
  function tfmt(ms) { var d = new Date(ms); return d.toLocaleString('en-PH', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }); }
  function enableSharing() {
    var b = document.getElementById('shareOn'); if (b) { b.disabled = true; b.textContent = 'Turning on…'; }
    return S.genKeys().catch(function () { return null; }).then(function (k) {
      state.sync = { id: S.newId(), priv: k ? k.priv : null, pub: k ? k.pub : null, enabled: true, dirty: true, created: Date.now() };
      rev++; saveQuiet(); render(); toast('Live sharing on');
      return syncPush();
    });
  }
  function stopSharing() {
    if (!state.sync) return Promise.resolve();
    if (!confirm('Stop sharing with the owner? The old owner link will stop working. You can turn sharing on again later (it makes a new link).')) return Promise.resolve();
    var id = state.sync.id;
    delete state.sync; clearTimeout(syncTimer); syncPhase = ''; saveQuiet();
    render();
    return S.push(id, S.stoppedPayload()).then(function () { toast('Sharing stopped'); })
      .catch(function () { toast('Stopped. (Offline: the old link keeps the last numbers it got.)'); });
  }
  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text).then(function () { return true; }, function () { return legacyCopy(text); });
    return Promise.resolve(legacyCopy(text));
  }
  function legacyCopy(text) {
    var ta = document.createElement('textarea'); ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select(); var ok = false; try { ok = document.execCommand('copy'); } catch (e) { ok = false; } ta.remove(); return ok;
  }
  function shareCard() {
    var sy = state.sync;
    var privacy = '<div class="note info small">🔒 <b>Privacy:</b> a copy of your data (sales, toys, entries and settings) is stored on a free public service (textdb.dev) under a long random link. There is no password: <b>anyone who has the link can see it</b>, so only send it to the owner. The owner view is read-only. Your phone stays the main copy.</div>';
    if (!sy || !sy.enabled) {
      return '<div class="card stack" data-testid="share-card"><h3>👀 Share with owner (live)</h3>' +
        '<p class="small" style="margin:0">Let the restaurant owner open the app on his own phone and see the owner share, sales, toy fees and toys. It updates by itself every time you save something here.</p>' +
        '<p class="small" style="margin:0">One link for all owners you choose: it shows only the locations with <b>Include in owner link</b> on (under Locations below).</p>' +
        privacy + '<button class="btn" id="shareOn" type="button">Turn on live sharing</button></div>';
    }
    var link = S.ownerLink(shareBase(), sy);
    var inc = state.locations.filter(function (l) { return l.shareWithOwner; }).map(function (l) { return esc(l.name); });
    var incNote = '<div class="small" data-testid="share-included">📍 This one link shows only locations with <b>Include in owner link</b> on (change it under Locations below): ' +
      (inc.length ? '<b>' + inc.join(', ') + '</b>' : '<b>none right now</b>, so the owner sees nothing') + '.</div>';
    return '<div class="card stack" data-testid="share-card"><h3>👀 Share with owner (live)</h3>' +
      '<div class="small" id="syncStatus" data-testid="sync-status">' + syncText() + '</div>' +
      '<label for="ownerLink" style="margin-bottom:0">Owner link (send this to the owner)</label><input id="ownerLink" readonly value="' + esc(link) + '" data-testid="owner-link" style="font-size:14px">' +
      '<div class="grid2"><button class="btn" id="copyLink" type="button">📋 Copy link</button>' +
      (navigator.share ? '<button class="btn sec" id="shareLink" type="button">📤 Send…</button>' : '<button class="btn sec" id="syncNow" type="button">🔄 Send now</button>') + '</div>' +
      (navigator.share ? '<button class="btn ghost" id="syncNow" type="button">🔄 Send numbers now</button>' : '') +
      incNote + privacy + '<button class="btn danger" id="shareOff" type="button">Stop sharing</button></div>';
  }
  function bindShareCard() {
    var on = document.getElementById('shareOn'); if (on) on.onclick = enableSharing;
    var off = document.getElementById('shareOff'); if (off) off.onclick = stopSharing;
    var now = document.getElementById('syncNow'); if (now) now.onclick = function () { failCount = 0; syncPush().then(function (ok) { if (ok) toast('Sent'); }); };
    var cp = document.getElementById('copyLink'), inp = document.getElementById('ownerLink');
    if (cp) cp.onclick = function () { copyText(inp.value).then(function (ok) { if (ok) toast('Link copied'); else { inp.select(); toast('Select the link and copy it'); } }); };
    var sh = document.getElementById('shareLink');
    if (sh) sh.onclick = function () { navigator.share({ title: 'Claw Tracker (owner view)', text: 'Live numbers for the claw & spiral machines:', url: inp.value }).catch(function () {}); };
    if (inp) inp.onfocus = function () { inp.select(); };
  }
  if (!OWNER) {
    window.addEventListener('online', function () { if (syncOn() && state.sync.dirty) { failCount = 0; schedulePush(500); } showSync(); });
    window.addEventListener('offline', showSync);
    document.addEventListener('visibilitychange', function () { if (!document.hidden && syncOn() && state.sync.dirty) schedulePush(500); });
  }

  // ---------- helpers ----------
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function peso(n) { n = Number(n) || 0; var neg = n < 0; n = Math.abs(n); return (neg ? '−' : '') + '₱' + n.toLocaleString('en-PH', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 }); }
  function nfmt(n, d) { return (Number(n) || 0).toLocaleString('en-PH', { maximumFractionDigits: d == null ? 1 : d }); }
  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function dfmt(s) { if (!s) return ''; var p = s.split('-'); return MON[+p[1] - 1] + ' ' + (+p[2]) + ', ' + p[0]; }
  function dshort(s) { var p = s.split('-'); return MON[+p[1] - 1] + ' ' + (+p[2]); }
  function today() { return C.todayStr(); }
  function curS(s) { return s || (V && V.settings) || {}; }
  function mlabel(m, s) { return C.machineName(curS(s), m); }
  function multiClaw(s) { return (curS(s).machineList || []).filter(function (x) { return C.kind(x) === 'claw'; }).length > 1; }
  function mshort(m, s) { return C.kind(m) === 'spiral' ? 'Spiral' : multiClaw(s) ? 'Claw ' + (m === 'claw' ? 1 : m.slice(4)) : 'Claw'; }
  function micon(m) { return C.kind(m) === 'spiral' ? '🌀 ' : '🕹️ '; }
  function mpill(m, s) { return '<span class="pill ' + C.kind(m) + '">' + mshort(m, s) + '</span>'; }
  // Toys in this list whose fee differs from the location's toy fee, e.g. "Gum drop ₱10, King Joy ₱10".
  function feeNote(s, types) {
    s = curS(s);
    var odd = types.filter(function (t) { return C.toyFee(s, t) !== Number(s.clawToyFee); });
    return odd.length ? odd.map(function (t) { return esc(t) + ' ' + peso(C.toyFee(s, t)); }).join(', ') : '';
  }
  function toast(msg) { var t = document.getElementById('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toast._t); toast._t = setTimeout(function () { t.classList.remove('show'); }, 2200); }
  function go(h) { location.hash = h; }
  function findEntry(id) { return state.entries.filter(function (e) { return e.id === id; })[0]; }
  function parseHash() {
    var h = location.hash.replace(/^#\/?/, '') || 'home';
    var q = {}, parts = h.split('?');
    (parts[1] || '').split('&').forEach(function (kv) { if (kv) { var a = kv.split('='); q[a[0]] = decodeURIComponent(a[1] || ''); } });
    return { path: parts[0].split('/'), q: q };
  }
  function upsert(entry) {
    var i = state.entries.findIndex(function (e) { return e.id === entry.id; });
    if (!entry.loc) entry.loc = i >= 0 && state.entries[i].loc ? state.entries[i].loc : V.location.id;
    if (i >= 0) state.entries[i] = entry; else state.entries.push(entry);
    save();
  }
  function machineSeg(sel) {
    var ms = V.location.machines.slice(); if (ms.indexOf(sel) < 0) ms.push(sel);
    if (ms.length === 1) return '<label>Machine</label><p style="margin:0;font-weight:600">' + micon(sel) + esc(mlabel(sel)) + '</p><input type="hidden" name="machine" value="' + sel + '">';
    return '<label>Machine</label><div class="seg" data-seg="machine">' + ms.map(function (m) {
      return '<button type="button" data-val="' + m + '" class="' + (m === sel ? 'on' : '') + '">' + micon(m) + mshort(m) + '</button>';
    }).join('') + '</div><input type="hidden" name="machine" value="' + sel + '">';
  }
  function bindSeg(root, onChange) {
    root.querySelectorAll('[data-seg]').forEach(function (seg) {
      seg.addEventListener('click', function (ev) {
        var b = ev.target.closest('button'); if (!b) return;
        seg.querySelectorAll('button').forEach(function (x) { x.classList.toggle('on', x === b); });
        root.querySelector('input[name="' + seg.dataset.seg + '"]').value = b.dataset.val;
        if (onChange) onChange(b.dataset.val);
      });
    });
  }
  function bindSteppers(root) {
    root.addEventListener('click', function (ev) {
      var b = ev.target.closest('[data-step]'); if (!b) return;
      var inp = b.parentNode.querySelector('input');
      var v = Math.max(0, (parseInt(inp.value, 10) || 0) + Number(b.dataset.step));
      inp.value = v;
    });
  }
  function readMap(form, prefix, keepBlank) {
    var m = {}, blanks = [];
    form.querySelectorAll('input[data-type]').forEach(function (inp) {
      var t = inp.dataset.type;
      if (inp.value === '') { blanks.push(t); if (keepBlank) m[t] = 0; return; }
      var v = Math.max(0, parseInt(inp.value, 10) || 0);
      if (v || keepBlank) m[t] = v;
    });
    return { map: m, blanks: blanks };
  }

  // ---------- screens ----------
  function moneyRows(r, estimated) {
    var e = estimated ? ' <span class="pill est">estimate</span>' : '';
    return '<div class="row"><span>Sales</span><b>' + peso(r.sales) + '</b></div>' +
      '<div class="row"><span>Toy fees' + e + '</span><b>− ' + peso(r.toyFee) + '</b></div>' +
      '<div class="row"><span>Net</span><b>' + peso(r.net) + '</b></div>' +
      '<div class="row"><span>Owner share</span><b>' + peso(r.owner) + '</b></div>' +
      '<div class="row"><span><b>Your share</b></span><b>' + peso(r.mine) + '</b></div>';
  }

  function viewHome() {
    var c = C.computePeriods(V), s = c.settings, p = c.current, t = p.total;
    var claw = p.machines.claw, sp = p.machines.spiral, ms = V.location.machines;
    var inv = C.inventoryPlan(V, today());
    var reorder = ms.reduce(function (a, m) { return a + (inv.summary[m] ? inv.summary[m].reorderCount : 0); }, 0);
    var html = claw2Banner() + '<h1>This period</h1><p class="muted small" style="margin-top:-8px">' + dfmt(p.start) + ' → today (' + dfmt(today()) + ')</p>';
    html += '<div class="card hero"><div class="label">Pay the owner (Bayad sa owner)</div><div class="big" data-testid="owner-due">' + peso(t.owner) + '</div>' +
      '<div class="muted small">' + esc(s.locationName) + ' · ' + s.ownerPctClaw + '% of claw net' + (sp.sales ? ' + ' + s.ownerPctSpiral + '% of spiral net' : '') + '</div>' +
      (t.estimated ? '<div class="small" style="margin-top:6px">⚠️ Estimate. Do a stock count for the exact amount.</div>' : '<div class="small" style="margin-top:6px">✅ Based on real stock count.</div>') +
      '<div style="margin-top:10px" class="row"><span>Your share</span><b data-testid="my-share">' + peso(t.mine) + '</b></div>' +
      '<div class="row"><span>Total sales</span><b>' + peso(t.sales) + '</b></div></div>';
    if (reorder) html += '<a class="note bad" style="display:block;text-decoration:none" href="#/stock">🔔 ' + reorder + ' toy type' + (reorder > 1 ? 's need' : ' needs') + ' restocking. Tap to see.</a>';
    html += '<div class="grid2" style="margin-bottom:12px"><a class="btn" href="#/add/sale">＋ Sales</a><a class="btn sec" href="#/add/count">Count stock</a></div>';
    html += ms.map(function (m) { return machineCard(p.machines[m], s); }).join('');
    if (ms.length > 1 || sp.sales) html += '<div class="card"><h3>' + (ms.length > 2 ? 'All machines' : 'Both machines') + '</h3>' + moneyRows(t, t.estimated) +
      '<div class="row"><span>Toys won' + (t.estimated ? ' <span class="pill est">estimate</span>' : '') + '</span><b>' + t.wonTotal + '</b></div>' +
      '<div class="row"><span>Toys left in machines</span><b>' + t.remainingTotal + '</b></div></div>';
    html += '<a class="btn" style="margin-top:6px" href="#/add/settle?loc=' + V.location.id + '">💸 Record owner payout &amp; close period</a>';
    return html;
  }

  function claw2Banner() {
    if (!C.claw2Pending(state)) return '';
    var items = C.CLAW2_LOAD, l = state.locations.filter(function (x) { return /samgyup/i.test(x.name); })[0] || state.locations[0];
    return '<div class="card" data-testid="claw2-offer" style="border:2px solid var(--pri)"><h3>🆕 2nd claw machine at ' + esc(l.name) + '</h3>' +
      '<p class="small" style="margin:0 0 6px">Add it with the 31 toys loaded on Dec 2: ' + Object.keys(items).map(function (k) { return esc(k) + ' ' + items[k]; }).join(', ') +
      '. ₱10 per play, about 1 win every 15 plays. Gum drop and King Joy have a ₱10 toy fee, the rest ₱30. Your other data stays as it is.</p>' +
      '<div class="grid2"><button class="btn" type="button" id="claw2Add">✅ Add it</button><button class="btn ghost" type="button" id="claw2Hide">Not now</button></div></div>';
  }
  function addClaw2() {
    var id = C.addSamgyupsalClaw2(state);
    save(); header(); render();
    toast(id ? '2nd claw machine added with 31 toys' : 'Already added');
  }

  function viewHomeAll() {
    var o = C.overview(state), t = o.total;
    var html = claw2Banner() + '<h1>All locations</h1><p class="muted small" style="margin-top:-8px">Current period of each location · today ' + dfmt(today()) + '</p>';
    html += '<div class="card hero"><div class="label">Owners to pay, all locations</div><div class="big" data-testid="all-owner">' + peso(t.owner) + '</div>' +
      '<div class="muted small">Each owner is paid separately. Settle per location below.</div>' +
      '<div style="margin-top:10px" class="row"><span>Total sales</span><b data-testid="all-sales">' + peso(t.sales) + '</b></div>' +
      '<div class="row"><span>Toy fees' + (t.estimated ? ' (estimate)' : '') + '</span><b data-testid="all-fees">− ' + peso(t.toyFee) + '</b></div>' +
      '<div class="row"><span>Net</span><b data-testid="all-net">' + peso(t.net) + '</b></div>' +
      '<div class="row"><span>Your share</span><b data-testid="all-mine">' + peso(t.mine) + '</b></div>' +
      '<div class="row"><span>Toys left in machines</span><b>' + t.remainingTotal + '</b></div></div>';
    o.locations.forEach(function (x) {
      var l = x.location, r = x.total, est = r.estimated && r.wonTotal > 0;
      html += '<div class="card" data-testid="loc-card-' + l.id + '"><div class="mhead"><h3>📍 ' + esc(l.name) + '</h3>' + (l.shareWithOwner ? '<span class="pill">👀 in owner link</span>' : '') + '</div>' +
        '<p class="muted tiny" style="margin:0 0 4px">Since ' + dfmt(x.current.start) + ' · ' + (function () { var n = l.machines.filter(function (m) { return C.kind(m) === 'claw'; }).length; return (n > 1 ? n + ' claws' : 'Claw') + (l.machines.indexOf('spiral') >= 0 ? ' + Spiral' : ''); })() + ' · owner ' + x.settings.ownerPctClaw + '%</p>' +
        moneyRows(r, est) + '<div class="row"><span>Toys left</span><b>' + r.remainingTotal + '</b></div>' +
        '<div class="grid2" style="margin-top:8px"><button class="btn sec" type="button" data-loc="' + l.id + '">Open</button><a class="btn" href="#/add/settle?loc=' + l.id + '">💸 Pay owner</a></div></div>';
    });
    return html;
  }

  function machineCard(r, s) {
    var m = r.machine, isClaw = C.kind(m) === 'claw';
    var wonLabel = r.estimated ? 'Toys won <span class="pill est">estimate</span>' : 'Toys won <span class="pill ok">actual</span>';
    var h = '<div class="card" data-testid="card-' + m + '"><div class="mhead"><h3>' + micon(m) + esc(mlabel(m, s)) + '</h3>' + mpill(m, s) + '</div>';
    if (!r.sales && !r.availableTotal && !C.sumMap(r.available)) {
      h += '<p class="muted small">No sales or toys yet.' + (isClaw ? '' : ' Spiral not opened yet.') + '</p>';
    }
    h += moneyRows(r, isClaw ? r.estimated : false);
    h += '<div class="row"><span>Plays (' + peso(C.playPrice(s, m)) + ' each)</span><b>' + nfmt(r.plays, 0) + '</b></div>';
    h += '<div class="row"><span>' + wonLabel + '</span><b>' + r.wonTotal + '</b></div>';
    h += '<div class="row"><span>Toys left' + (r.estimated ? ' <span class="pill est">estimate</span>' : '') + '</span><b>' + r.remainingTotal + '</b></div>';
    var fn = isClaw ? feeNote(s, Object.keys(r.available).filter(function (t) { return r.available[t] > 0; })) : '';
    if (fn) h += '<div class="muted tiny">Toy fee ' + peso(s.clawToyFee) + ' each, except ' + fn + '.</div>';
    if (isClaw && r.estimated) h += '<div class="note">Guess: 1 win every ' + C.playsPerWin(s, m) + ' plays → ' + nfmt(r.exactWinsGuess) + ' ≈ ' + r.wonTotal + ' toys. Count the toys left to get the real number.</div>';
    if (isClaw && r.countDate) h += '<div class="note ok">Last stock count: ' + dfmt(r.countDate) + '</div>';
    if (!isClaw) h += '<div class="note info">Every play gives 1 toy (' + peso(s.spiralToyCost) + '). Owner gets ' + s.ownerPctSpiral + '% of spiral net — <b>not confirmed yet</b>, change in Settings.</div>';
    return h + '</div>';
  }

  function viewAdd() {
    return '<h1>Add</h1><div class="grid2">' +
      '<a class="btn bigbtn" href="#/add/sale"><span class="ic">💰</span>Sales<small>Coins collected</small></a>' +
      '<a class="btn bigbtn" href="#/add/load"><span class="ic">🧸</span>Load toys<small>Toys put in</small></a>' +
      '<a class="btn bigbtn" href="#/add/count"><span class="ic">🔢</span>Stock count<small>Toys left inside</small></a>' +
      '<a class="btn bigbtn" href="#/add/settle"><span class="ic">💸</span>Pay owner<small>Close the period</small></a>' +
      '</div><p class="muted small">Tip: when you open the machine, do <b>Stock count</b> and <b>Sales</b> first, then <b>Pay owner</b>. That gives exact numbers instead of estimates.</p>';
  }

  function formShell(title, inner, editing) {
    return '<h1>' + title + '</h1><form class="card" id="f" novalidate>' + inner +
      '<button class="btn" style="margin-top:16px" type="submit">' + (editing ? 'Save changes' : 'Save') + '</button>' +
      (editing ? '<button class="btn danger" style="margin-top:10px" type="button" id="del">Delete this entry</button>' : '') +
      '<a class="btn ghost" style="margin-top:10px" href="' + (editing ? '#/history' : '#/add') + '">Cancel</a></form>';
  }

  function viewSale(q) {
    var e = q.id ? findEntry(q.id) : null, m = e ? e.machine : (q.m || V.location.machines[0]);
    var inner = machineSeg(m) +
      '<label for="date">Date</label><input type="date" id="date" name="date" required value="' + (e ? e.date : today()) + '">' +
      '<label for="amount">Amount collected (₱)</label><input id="amount" name="amount" type="number" inputmode="decimal" min="0" step="any" placeholder="e.g. 1740" value="' + (e ? e.amount : '') + '">' +
      '<p class="muted small" id="plays"></p>' +
      '<label for="note">Note (optional)</label><input id="note" name="note" value="' + esc(e ? e.note : '') + '" placeholder="e.g. Sales since Nov 27">';
    return { html: formShell(e ? 'Edit sales' : 'Add sales', inner, !!e), after: function (f) {
      function upd() { var mm = f.machine.value, pr = C.playPrice(V.settings, mm), a = Number(f.amount.value) || 0;
        f.querySelector('#plays').textContent = a ? '≈ ' + nfmt(a / pr, 0) + ' plays at ' + peso(pr) + (C.kind(mm) === 'claw' ? ' · about ' + nfmt(a / pr / C.playsPerWin(V.settings, mm)) + ' toys won (estimate)' : ' · ' + nfmt(a / pr, 0) + ' toys out') : ''; }
      bindSeg(f, upd); f.amount.addEventListener('input', upd); upd();
      f.onsubmit = function (ev) { ev.preventDefault();
        var a = Number(f.amount.value);
        if (!f.date.value) return toast('Pick a date');
        if (!(a > 0)) return toast('Enter the amount');
        upsert({ id: e ? e.id : C.uid(), created: e ? e.created : Date.now(), kind: 'sale', machine: f.machine.value, date: f.date.value, amount: a, note: f.note.value.trim() });
        toast('Sales saved'); go('#/home'); };
    }, entry: e };
  }

  function typeRows(types, values, hints) {
    return types.map(function (t) {
      var v = values && values[t] != null ? values[t] : '';
      return '<div class="qty"><div class="name">' + esc(t) + (hints && hints[t] != null ? '<small>' + hints[t] + '</small>' : '') + '</div>' +
        '<button type="button" data-step="-1" aria-label="minus">−</button><input type="number" inputmode="numeric" min="0" data-type="' + esc(t) + '" value="' + v + '" placeholder="0" aria-label="' + esc(t) + '"><button type="button" data-step="1" aria-label="plus">+</button></div>';
    }).join('');
  }

  function newTypeBox() {
    return '<div class="inline" style="margin-top:10px"><input id="newType" placeholder="New toy type"><button type="button" class="btn sec sm" id="addType">Add</button></div>';
  }
  function bindNewType(f, rerender) {
    var b = f.querySelector('#addType'); if (!b) return;
    b.onclick = function () { var v = f.querySelector('#newType').value.trim(); if (!v) return;
      if (state.toyTypes.indexOf(v) < 0) { state.toyTypes.push(v); save(); }
      rerender(); toast('Added ' + v); };
  }

  function viewLoad(q) {
    var e = q.id ? findEntry(q.id) : null, m = e ? e.machine : (q.m || V.location.machines[0]);
    var types = state.toyTypes.slice();
    if (e) Object.keys(e.items || {}).forEach(function (t) { if (types.indexOf(t) < 0) types.push(t); });
    var inner = machineSeg(m) +
      '<label for="date">Date loaded</label><input type="date" id="date" name="date" value="' + (e ? e.date : today()) + '">' +
      '<label>How many of each toy did you put in?</label><div id="rows">' + typeRows(types, e ? e.items : null) + '</div>' + newTypeBox() +
      '<p class="small" id="tot"></p><label for="note">Note (optional)</label><input id="note" name="note" value="' + esc(e ? e.note : '') + '">';
    return { html: formShell(e ? 'Edit toys loaded' : 'Load toys', inner, !!e), after: function (f) {
      bindSeg(f); bindSteppers(f);
      function tot() { f.querySelector('#tot').textContent = 'Total: ' + C.sumMap(readMap(f).map) + ' toys'; }
      f.addEventListener('input', tot); f.addEventListener('click', function () { setTimeout(tot); }); tot();
      bindNewType(f, function () { var cur = readMap(f).map; f.querySelector('#rows').innerHTML = typeRows(state.toyTypes.concat(types.filter(function (t) { return state.toyTypes.indexOf(t) < 0; })), cur); f.querySelector('#newType').value = ''; tot(); });
      f.onsubmit = function (ev) { ev.preventDefault();
        var items = readMap(f).map;
        if (!C.sumMap(items)) return toast('Add at least 1 toy');
        upsert({ id: e ? e.id : C.uid(), created: e ? e.created : Date.now(), kind: 'load', machine: f.machine.value, date: f.date.value || today(), items: items, note: f.note.value.trim() });
        toast('Toys saved'); go('#/home'); };
    }, entry: e };
  }

  function viewCount(q) {
    var e = q.id ? findEntry(q.id) : null, m = e ? e.machine : (q.m || V.location.machines[0]);
    function build(machine) {
      var c = C.computePeriods(V).current.machines[machine];
      var types = Object.keys(c.available).filter(function (t) { return c.available[t] > 0; });
      state.toyTypes.forEach(function (t) { if (types.indexOf(t) < 0) types.push(t); });
      if (e) Object.keys(e.counts || {}).forEach(function (t) { if (types.indexOf(t) < 0) types.push(t); });
      var hints = {}; types.forEach(function (t) { hints[t] = c.available[t] ? 'Put in ' + c.available[t] + ' · guess left ' + (c.remaining[t] || 0) : 'none loaded'; });
      return typeRows(types, e ? e.counts : null, hints);
    }
    var inner = machineSeg(m) +
      '<label for="date">Date counted</label><input type="date" id="date" name="date" value="' + (e ? e.date : today()) + '">' +
      '<div class="note info">Count the toys <b>still inside</b> the machine. Toys won = put in − left. Blank = 0.</div>' +
      '<div id="rows">' + build(m) + '</div>';
    return { html: formShell(e ? 'Edit stock count' : 'Stock count', inner, !!e), after: function (f) {
      bindSeg(f, function (mm) { f.querySelector('#rows').innerHTML = build(mm); }); bindSteppers(f);
      f.onsubmit = function (ev) { ev.preventDefault();
        var r = readMap(f, '', true);
        upsert({ id: e ? e.id : C.uid(), created: e ? e.created : Date.now(), kind: 'count', machine: f.machine.value, date: f.date.value || today(), counts: r.map, note: '' });
        var after = C.computePeriods(C.locState(state, V.location.id)).current.machines[f.machine.value];
        toast('Count saved · ' + after.wonTotal + ' toys won'); go('#/home'); };
    }, entry: e };
  }

  function viewSettle(q) {
    var e = q.id ? findEntry(q.id) : null;
    var c = C.computePeriods(V), p = c.current, t = p.total;
    var inner;
    if (e) {
      inner = '<p class="muted small">Payout for period ending ' + dfmt(e.date) + '. Owner share computed then: ' + peso(e.snapshot ? e.snapshot.owner : 0) + '.</p>';
    } else {
      inner = '<div class="note info">Period ' + dfmt(p.start) + ' → the date below. After saving, a new period starts the next day.</div>' +
        V.location.machines.concat(p.machines.spiral.sales && V.location.machines.indexOf('spiral') < 0 ? ['spiral'] : []).map(function (m) {
          var r = p.machines[m]; return '<div class="row"><span>' + mshort(m) + ': net ' + peso(r.net) + ' × ' + (C.kind(m) === 'claw' ? c.settings.ownerPctClaw : c.settings.ownerPctSpiral) + '%</span><b>' + peso(r.owner) + '</b></div>';
        }).join('') +
        '<div class="row"><span><b>Owner share due</b></span><b data-testid="settle-due">' + peso(t.owner) + '</b></div>' +
        (t.estimated ? '<div class="note">⚠️ Toys won are estimates. <a href="#/add/count">Do a stock count first</a> for the exact amount.</div>' : '');
    }
    inner += '<label for="date">Date paid</label><input type="date" id="date" name="date" value="' + (e ? e.date : today()) + '">' +
      '<label for="amount">Amount paid to owner (₱)</label><input id="amount" name="amount" type="number" inputmode="decimal" min="0" step="any" value="' + (e ? e.amount : C.round2(t.owner)) + '">' +
      '<label for="note">Note (optional)</label><input id="note" name="note" value="' + esc(e ? e.note : '') + '" placeholder="e.g. Paid cash">';
    return { html: formShell(e ? 'Edit owner payout' : 'Pay owner', inner, !!e), after: function (f) {
      f.onsubmit = function (ev) { ev.preventDefault();
        var d = f.date.value || today();
        var later = V.entries.some(function (x) { return x.kind === 'settlement' && x.id !== (e && e.id) && x.date >= d && !e; });
        if (later) return toast('There is already a payout on or after this date');
        if (!e && d < p.start) return toast('Date must be on or after ' + dfmt(p.start));
        var snap = e ? e.snapshot : { sales: t.sales, toyFee: t.toyFee, net: t.net, owner: t.owner, mine: t.mine, estimated: t.estimated, start: p.start };
        upsert({ id: e ? e.id : C.uid(), created: e ? e.created : Date.now(), kind: 'settlement', machine: 'all', date: d, amount: Number(f.amount.value) || 0, note: f.note.value.trim(), snapshot: snap });
        toast(e ? 'Payout updated' : 'Paid · new period started'); go('#/home'); };
    }, entry: e };
  }

  function viewStock() {
    var inv = C.inventoryPlan(V, today()), s = inv.settings;
    var html = '<h1>Restock plan</h1><p class="muted small" style="margin-top:-8px">From toys won per day. Lead time ' + s.leadTimeDays + 'd + safety ' + s.safetyDays + 'd; restock every ' + s.restockEveryDays + 'd.</p>';
    V.location.machines.forEach(function (m) {
      var rows = inv.rows[m], sum = inv.summary[m];
      html += '<div class="card" data-testid="inv-' + m + '"><div class="mhead"><h3>' + micon(m) + esc(mlabel(m)) + '</h3>' + mpill(m) + '</div>';
      if (!rows.length) { html += '<p class="muted small">No toys loaded yet.' + (m === 'spiral' ? ' Load toys when you open the spiral.' : '') + '</p></div>'; return; }
      if (sum.estimated) html += '<div class="note">Usage is an <b>estimate</b> until you do a stock count.</div>';
      var pct = Math.min(100, sum.payoutPct / Math.max(1, sum.target) * 100);
      html += '<div class="row"><span>Payout rate (toy cost ÷ sales)</span><b>' + nfmt(sum.payoutPct) + '% / target ' + sum.target + '%</b></div><div class="bar' + (sum.over ? ' over' : '') + '"><i style="width:' + pct + '%"></i></div>';
      if (sum.over) html += '<div class="note bad">⚠️ Payout is above your ' + sum.target + '% target. Toys are costing too much of the sales.' + (C.kind(m) === 'claw' ? ' Make wins a bit harder or use cheaper toys.' : '') + '</div>';
      html += '<table style="margin-top:10px"><thead><tr><th>Toy</th><th>Left</th><th>/day</th><th>Days</th><th>Reorder at</th><th>Par</th><th>Buy</th></tr></thead><tbody>';
      rows.forEach(function (r, i) {
        html += '<tr class="' + (r.reorderNow ? 'alert' : '') + '"><td>' + (i === 0 && r.daily > 0 ? '🔥 ' : '') + esc(r.type) + (r.reorderNow ? '<br><span class="pill bad">Reorder now</span>' : '') + '</td><td>' + r.left + '</td><td>' + nfmt(r.daily) + '</td><td>' + (r.daysLeft == null ? '—' : nfmt(r.daysLeft, 0)) + '</td><td>' + r.reorderPoint + '</td><td>' + r.par + '</td><td><b>' + r.buy + '</b></td></tr>';
      });
      html += '</tbody></table>';
      html += '<div class="row" style="margin-top:8px"><span>Buy to reach par</span><b>' + sum.buyTotal + ' toys</b></div><div class="row"><span>Cash needed (' + peso(C.kind(m) === 'claw' ? s.buyCostClaw : s.buyCostSpiral) + ' each)</span><b>' + peso(sum.cashTotal) + '</b></div>';
      var fast = rows.filter(function (r) { return r.daily > 0; }).slice(0, 3).map(function (r) { return esc(r.type); });
      if (fast.length) html += '<p class="small"><b>Fastest:</b> ' + fast.join(', ') + '</p>';
      html += '</div>';
    });
    html += '<div class="card small muted"><b>How to read:</b> <b>/day</b> = toys won per day. <b>Days</b> = days until empty. <b>Reorder at</b> = order when toys left reach this. <b>Par</b> = how many to have after restocking. <b>Buy</b> = par − left.</div>';
    return html;
  }

  function entryText(e, es) {
    function mlabel(m) { return C.machineName(es || (state ? C.locState(state, e.loc).settings : {}), m); }
    if (e.kind === 'sale') return { ic: '💰', t: 'Sales ' + peso(e.amount), d: mlabel(e.machine) };
    if (e.kind === 'load') return { ic: '🧸', t: 'Loaded ' + C.sumMap(e.items) + ' toys', d: mlabel(e.machine) + ' · ' + Object.keys(e.items).map(function (k) { return esc(k) + ' ' + e.items[k]; }).join(', ') };
    if (e.kind === 'count') { var tot = C.sumMap(e.counts); return { ic: '🔢', t: 'Stock count: ' + tot + ' left', d: mlabel(e.machine) + ' · ' + Object.keys(e.counts).filter(function (k) { return e.counts[k]; }).map(function (k) { return esc(k) + ' ' + e.counts[k]; }).join(', ') }; }
    return { ic: '💸', t: 'Paid owner ' + peso(e.amount), d: 'Closed period' + (e.snapshot ? ' · sales ' + peso(e.snapshot.sales) + ', owner due ' + peso(e.snapshot.owner) + (e.snapshot.estimated ? ' (estimate)' : '') : '') };
  }

  function viewHistory() {
    var cur = getCur(), sc = {};
    function sOf(id) { return sc[id] || (sc[id] = C.locState(state, id).settings); }
    var list = state.entries.filter(function (e) { return cur === 'all' || e.loc === cur; }).sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : (b.created || 0) - (a.created || 0); });
    var html = '<h1>History</h1>';
    if (!list.length) return html + '<p class="muted">Nothing yet.</p>';
    list.forEach(function (e) {
      var x = entryText(e, sOf(e.loc));
      var route = { sale: 'sale', load: 'load', count: 'count', settlement: 'settle' }[e.kind];
      html += '<div class="card entry" data-id="' + e.id + '"><div class="ic">' + x.ic + '</div><div class="body"><div class="row" style="padding:0"><b>' + x.t + '</b><span class="muted small">' + dshort(e.date) + '</span></div>' +
        (multi() ? '<div class="tiny" data-testid="entry-loc"><span class="pill">📍 ' + esc(locName(e.loc)) + '</span></div>' : '') +
        '<div class="muted small">' + x.d + '</div>' + (e.note ? '<div class="small">📝 ' + esc(e.note) + '</div>' : '') +
        '<div class="acts"><a class="btn sec sm" href="#/add/' + route + '?id=' + e.id + '">Edit</a><button class="btn danger sm" data-del="' + e.id + '">Delete</button></div></div></div>';
    });
    return { html: html, after: function () {
      app.querySelectorAll('[data-del]').forEach(function (b) { b.onclick = function () { if (delEntry(b.dataset.del)) render(); }; });
    } };
  }
  function delEntry(id) {
    var e = findEntry(id); if (!e) return;
    if (!confirm('Delete this entry? (' + entryText(e).t + ', ' + dfmt(e.date) + ')')) return false;
    state.entries = state.entries.filter(function (x) { return x.id !== id; }); save(); toast('Deleted'); return true;
  }

  // Per-location fields (each location has its own prices, owner % and period start).
  var LOC_FIELDS = [['firstPeriodStart', 'First period start date', 'date'], ['ownerPctClaw', 'Owner % of claw net'],
    ['clawToyFee', 'Claw: toy fee per toy won (₱), for toys without their own fee'],
    ['playPriceSpiral', 'Spiral: price per play (₱)', null, 'spiral'], ['ownerPctSpiral', 'Owner % of spiral net (not confirmed yet)', null, 'spiral'], ['spiralToyCost', 'Spiral: toy cost per play (₱)', null, 'spiral']];
  var SETTING_FIELDS = [
    ['Restock plan (all locations)', [['leadTimeDays', 'Supplier lead time (days)'], ['safetyDays', 'Safety stock (days)'], ['restockEveryDays', 'Days between restocks'], ['buyCostClaw', 'Cost to buy 1 claw toy (₱)'], ['buyCostSpiral', 'Cost to buy 1 spiral toy (₱)'], ['targetPayoutPct', 'Target max payout rate (%)']]]
  ];

  function viewSettings() {
    var s = state.settings;
    var html = '<h1>Settings</h1>' + shareCard() + '<form id="sf"><h2>Locations</h2>';
    state.locations.forEach(function (l, i) {
      var ls = l.settings, hasSp = l.machines.indexOf('spiral') >= 0;
      var used = state.entries.some(function (e) { return e.loc === l.id; });
      html += '<div class="card" data-testid="loc-set-' + i + '"><h3>📍 ' + esc(l.name) + '</h3>' +
        '<label for="s_name_' + i + '">Location name</label><input id="s_name_' + i + '" name="name_' + i + '" value="' + esc(l.name) + '">' +
        '<label>Claw machines here</label>' + l.machines.filter(function (m) { return C.kind(m) === 'claw'; }).map(function (m) {
          var cfg = (l.machineCfg || {})[m] || {}, k = i + '_' + m, ls2 = C.locState(state, l.id).settings;
          var usedM = state.entries.some(function (e) { return e.loc === l.id && e.machine === m; });
          return '<div class="mach" data-testid="mach-' + k + '"><label for="s_mname_' + k + '">Name</label><input id="s_mname_' + k + '" value="' + esc(C.machineName(ls2, m)) + '">' +
            '<div class="grid2"><div><label for="s_mprice_' + k + '">₱ per play</label><input id="s_mprice_' + k + '" type="number" inputmode="decimal" step="any" min="0" value="' + esc(C.playPrice(ls2, m)) + '"></div>' +
            '<div><label for="s_mppw_' + k + '">1 win every … plays</label><input id="s_mppw_' + k + '" type="number" inputmode="decimal" step="any" min="0" value="' + esc(C.playsPerWin(ls2, m)) + '"></div></div>' +
            (m !== 'claw' && !usedM ? '<button class="btn danger sm" style="margin-top:8px" type="button" data-rmmach="' + i + ':' + m + '">Remove this machine</button>' : '') + '</div>';
        }).join('') +
        '<button class="btn sec sm" style="margin-top:8px" type="button" data-addclaw="' + i + '">＋ Add claw machine</button>' +
        '<label class="chk"><input type="checkbox" id="s_mspiral_' + i + '"' + (hasSp ? ' checked' : '') + '> 🌀 Spiral machine here</label>' +
        '<label class="chk"><input type="checkbox" id="s_share_' + i + '"' + (l.shareWithOwner ? ' checked' : '') + '> 👀 Include in owner link</label>';
      LOC_FIELDS.forEach(function (f) {
        if (f[3] === 'spiral' && !hasSp) return;
        var type = f[2] || 'number', id = 's_' + f[0] + '_' + i;
        html += '<label for="' + id + '">' + f[1] + '</label><input id="' + id + '" type="' + type + '"' + (type === 'number' ? ' inputmode="decimal" step="any" min="0"' : '') + ' value="' + esc(ls[f[0]]) + '">';
      });
      if (!used && multi()) html += '<button class="btn danger sm" style="margin-top:12px" type="button" data-rmloc="' + i + '">Remove this location</button>';
      html += '</div>';
    });
    html += '<button class="btn sec" type="button" id="addLoc" style="margin-bottom:12px">＋ Add location</button>';
    SETTING_FIELDS.forEach(function (g) {
      html += '<div class="card"><h3>' + g[0] + '</h3>';
      g[1].forEach(function (f) {
        var type = f[2] || 'number';
        html += '<label for="s_' + f[0] + '">' + f[1] + '</label><input id="s_' + f[0] + '" name="' + f[0] + '" type="' + type + '"' + (type === 'number' ? ' inputmode="decimal" step="any" min="0"' : '') + ' value="' + esc(s[f[0]]) + '">';
      });
      html += '</div>';
    });
    html += '<button class="btn" type="submit">Save settings</button></form>';
    html += '<div class="card" style="margin-top:12px" data-testid="toy-card"><h3>Toy types &amp; toy fees</h3>' +
      '<p class="muted tiny" style="margin:0 0 6px">Toy fee = amount taken from sales for each toy won (before the owner\'s %). Blank = the location\'s claw toy fee (' + peso(state.locations[0].settings.clawToyFee) + '). Same fee at every location.</p>' +
      state.toyTypes.map(function (t, i) {
        var f = (s.toyFees || {})[t], has = f !== undefined && f !== null && f !== '';
        return '<div class="toyrow"><span class="name">' + esc(t) + '</span><span class="muted small">₱</span><input id="s_fee_' + i + '" aria-label="Toy fee for ' + esc(t) + '" type="number" inputmode="decimal" step="any" min="0" placeholder="' + esc(state.locations[0].settings.clawToyFee) + '" value="' + (has ? esc(f) : '') + '">' +
          '<button type="button" class="rm" data-rmtype="' + i + '" aria-label="Remove ' + esc(t) + '">✕</button></div>';
      }).join('') +
      '<button type="button" class="btn sec" id="saveFees" style="margin-top:10px">Save toy fees</button>' +
      '<div class="inline" style="margin-top:10px"><input id="newType" placeholder="New toy type"><button type="button" class="btn sec sm" id="addType">Add</button></div><p class="muted tiny">Removing a type only hides it from forms. Old entries keep it.</p></div>';
    if (!(state.flags && state.flags.claw2Added)) html += '<div class="card"><button class="btn sec" type="button" id="claw2Settings">🆕 Add the 2nd Samgyupsal claw machine (31 toys)</button></div>';
    html += '<div class="card stack"><h3>Backup</h3><button class="btn sec" id="exp" type="button">⬇️ Export backup (JSON)</button>' +
      '<label class="btn ghost" style="margin:10px 0 0;font-weight:700" for="imp">⬆️ Import backup</label><input id="imp" type="file" accept="application/json,.json" style="display:none">' +
      '<p class="muted tiny">Export often and keep the file in Google Drive or Messenger. Clearing the browser deletes the data.</p>' +
      '<button class="btn danger" id="reset" type="button">Reset to starting data</button></div>' +
      '<p class="muted tiny" style="text-align:center">Claw Tracker v1.3 · ' + state.locations.length + ' locations · ' + state.entries.length + ' entries</p>';
    return { html: html, after: function () {
      var sf = document.getElementById('sf');
      function collect() {
        state.locations.forEach(function (l, i) {
          var nm = (document.getElementById('s_name_' + i).value || '').trim(); if (nm) l.name = nm;
          l.machineCfg = l.machineCfg || {};
          var claws = l.machines.filter(function (m) { return C.kind(m) === 'claw'; });
          claws.forEach(function (m) {
            var k = i + '_' + m, cfg = l.machineCfg[m] = l.machineCfg[m] || {};
            var name = (document.getElementById('s_mname_' + k).value || '').trim();
            var price = Number(document.getElementById('s_mprice_' + k).value), ppw = Number(document.getElementById('s_mppw_' + k).value);
            if (name) cfg.name = name; else delete cfg.name;
            if (m === 'claw') { if (price > 0) l.settings.playPriceClaw = price; if (ppw > 0) l.settings.clawPlaysPerWin = ppw; }
            else { cfg.playPrice = price > 0 ? price : 10; cfg.playsPerWin = ppw > 0 ? ppw : 15; }
          });
          l.machines = claws.concat(document.getElementById('s_mspiral_' + i).checked ? ['spiral'] : []);
          l.shareWithOwner = document.getElementById('s_share_' + i).checked;
          LOC_FIELDS.forEach(function (f) {
            var el = document.getElementById('s_' + f[0] + '_' + i); if (!el) return;
            var v = el.value;
            if ((f[2] || 'number') === 'number') { v = Number(v); if (!isFinite(v) || v < 0) v = C.DEFAULT_SETTINGS[f[0]]; } else if (!v) v = C.DEFAULT_SETTINGS[f[0]];
            l.settings[f[0]] = v;
          });
          if (!(l.settings.playPriceClaw > 0)) l.settings.playPriceClaw = 10;
          if (!(l.settings.playPriceSpiral > 0)) l.settings.playPriceSpiral = 10;
          if (!(l.settings.clawPlaysPerWin > 0)) l.settings.clawPlaysPerWin = 15;
        });
        state.settings.toyFees = state.settings.toyFees || {};
        state.toyTypes.forEach(function (t, j) {
          var el = document.getElementById('s_fee_' + j); if (!el) return;
          var v = el.value.trim();
          // blank = use the location's toy fee (kept as null so the default ₱10 for Gum drop / King Joy is not re-added)
          state.settings.toyFees[t] = v === '' || !isFinite(Number(v)) || Number(v) < 0 ? null : Number(v);
        });
        SETTING_FIELDS.forEach(function (g) { g[1].forEach(function (f) { var v = sf[f[0]].value; if ((f[2] || 'number') === 'number') { v = Number(v); if (!isFinite(v) || v < 0) v = C.DEFAULT_SETTINGS[f[0]]; } else if (!v) v = C.DEFAULT_SETTINGS[f[0]]; state.settings[f[0]] = v; }); });
      }
      sf.onsubmit = function (ev) { ev.preventDefault(); collect(); save(); header(); render(); toast('Settings saved'); };
      document.getElementById('saveFees').onclick = function () { collect(); save(); render(); toast('Toy fees saved'); };
      var c2 = document.getElementById('claw2Settings'); if (c2) c2.onclick = function () { collect(); addClaw2(); };
      app.querySelectorAll('[data-addclaw]').forEach(function (b) { b.onclick = function () {
        collect(); var l = state.locations[+b.dataset.addclaw], id = C.nextClawId(l);
        var lastClaw = l.machines.filter(function (m) { return C.kind(m) === 'claw'; }).pop();
        l.machines.splice(l.machines.indexOf(lastClaw) + 1, 0, id);
        l.machineCfg = l.machineCfg || {};
        l.machineCfg[id] = { name: 'Claw machine ' + id.slice(4), playPrice: Number(l.settings.playPriceClaw) || 10, playsPerWin: Number(l.settings.clawPlaysPerWin) || 15 };
        if (!l.machineCfg.claw) l.machineCfg.claw = {};
        if (!l.machineCfg.claw.name) l.machineCfg.claw.name = 'Claw machine 1';
        save(); render(); toast('Claw machine added to ' + l.name);
      }; });
      app.querySelectorAll('[data-rmmach]').forEach(function (b) { b.onclick = function () {
        var parts = b.dataset.rmmach.split(':'), l = state.locations[+parts[0]], m = parts[1];
        if (!l || m === 'claw' || state.entries.some(function (e) { return e.loc === l.id && e.machine === m; })) return;
        if (!confirm('Remove ' + C.machineName(C.locState(state, l.id).settings, m) + '?')) return;
        collect(); l.machines = l.machines.filter(function (x) { return x !== m; }); if (l.machineCfg) delete l.machineCfg[m];
        save(); render();
      }; });
      document.getElementById('addLoc').onclick = function () {
        state.locations.push(C.newLocation('New location', { machines: ['claw'], share: false, settings: { firstPeriodStart: today() } }));
        save(); render(); toast('Location added. Rename it below.');
      };
      app.querySelectorAll('[data-rmloc]').forEach(function (b) { b.onclick = function () {
        var l = state.locations[+b.dataset.rmloc];
        if (!l || state.entries.some(function (e) { return e.loc === l.id; })) return;
        if (confirm('Remove location "' + l.name + '"?')) { state.locations.splice(+b.dataset.rmloc, 1); save(); header(); render(); }
      }; });
      app.querySelectorAll('[data-rmtype]').forEach(function (b) { b.onclick = function () { var t = state.toyTypes[+b.dataset.rmtype]; if (confirm('Remove "' + t + '" from the list?')) { state.toyTypes.splice(+b.dataset.rmtype, 1); save(); render(); } }; });
      document.getElementById('addType').onclick = function () { var v = document.getElementById('newType').value.trim(); if (v && state.toyTypes.indexOf(v) < 0) { state.toyTypes.push(v); save(); render(); toast('Added ' + v); } };
      bindShareCard();
      document.getElementById('exp').onclick = exportBackup;
      document.getElementById('imp').onchange = function (ev) { importBackup(ev.target.files[0]); ev.target.value = ''; };
      document.getElementById('reset').onclick = function () { if (confirm('Erase everything and go back to the starting data (both locations: Nov 27 toys + ₱1,740 sales, Allen One Store Dec 1 toys)? Export a backup first if unsure.')) { var sy = state.sync; state = C.seedState(); if (sy) state.sync = sy; save(); header(); render(); toast('Reset done'); } };
    } };
  }

  function exportBackup() {
    var data = JSON.stringify(Object.assign({ app: 'claw-tracker', exportedAt: new Date().toISOString() }, state), null, 2);
    var blob = new Blob([data], { type: 'application/json' });
    var file = 'claw-tracker-backup-' + today() + '.json';
    try {
      var f = new File([blob], file, { type: 'application/json' });
      if (navigator.canShare && navigator.canShare({ files: [f] }) && /Android|iPhone|iPad/i.test(navigator.userAgent)) {
        navigator.share({ files: [f], title: 'Claw Tracker backup' }).catch(function () { download(blob, file); });
        return;
      }
    } catch (e) { /* fall back */ }
    download(blob, file);
  }
  function download(blob, file) {
    var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = file; document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000); toast('Backup saved');
  }
  function importBackup(file) {
    if (!file) return;
    var r = new FileReader();
    r.onload = function () {
      try {
        var o = C.validateState(JSON.parse(r.result));
        delete o.app; delete o.exportedAt;
        if (!confirm('Replace all data on this phone with this backup (' + o.entries.length + ' entries)?')) return;
        if (!o.sync && state.sync) o.sync = state.sync;
        C.addAllenOneStore(o); // old (single-location) backups also get the Allen One Store location
        state = o; save(); header(); render(); toast('Backup loaded');
      } catch (e) { alert('Could not import: ' + e.message); }
    };
    r.readAsText(file);
  }

  // ---------- router ----------
  function header() { var cur = getCur(); document.getElementById('locName').textContent = cur === 'all' ? 'All locations' : locName(cur); }
  function render() {
    if (S.parseOwnerHash(location.hash)) { location.reload(); return; }
    var h = parseHash(), p = h.path, out;
    var tab = p[0];
    if (h.q.loc && hasLoc(h.q.loc)) setCur(h.q.loc);
    var cur = getCur(), editing = h.q.id ? findEntry(h.q.id) : null;
    var vid = editing ? editing.loc : (cur === 'all' ? null : cur);
    V = vid ? C.locState(state, vid) : null;
    var bar = '';
    if (tab === 'add') {
      var form = { sale: viewSale, load: viewLoad, count: viewCount, settle: viewSettle }[p[1]];
      if (!V) out = viewPickLoc(form ? { sale: 'Add sales', load: 'Load toys', count: 'Stock count', settle: 'Pay owner' }[p[1]] : 'Add');
      else {
        out = form ? form(h.q) : viewAdd();
        bar = editing ? (multi() ? '<div class="note info small">📍 ' + esc(V.location.name) + '</div>' : '') : locBar(false);
      }
    } else if (tab === 'stock') {
      bar = locBar(true);
      if (V) out = viewStock();
      else out = '<h1>Restock plan</h1>' + state.locations.map(function (l) {
        V = C.locState(state, l.id);
        return viewStock().replace('<h1>Restock plan</h1>', '<h2>📍 ' + esc(l.name) + '</h2>');
      }).join('');
    } else if (tab === 'history') { bar = locBar(true); out = viewHistory(); }
    else if (tab === 'settings') out = viewSettings();
    else { tab = 'home'; bar = locBar(true); out = V ? viewHome() : viewHomeAll(); }
    if (typeof out === 'string') out = { html: out };
    out.html = bar + out.html;
    header();
    app.innerHTML = out.html;
    document.querySelectorAll('.tabs a').forEach(function (a) { a.classList.toggle('on', a.dataset.tab === tab); });
    var f = document.getElementById('f');
    if (out.after) out.after(f);
    if (f && out.entry) document.getElementById('del').onclick = function () { if (delEntry(out.entry.id)) go('#/history'); };
    window.scrollTo(0, 0);
  }
  // ---------- owner view (read-only) ----------
  var own = { data: null, updatedAt: null, verified: false, checkedAt: null, error: null, busy: false, lastTry: 0 };
  function ownerStart() {
    document.body.classList.add('owner');
    var tabs = document.querySelector('.tabs'); if (tabs) tabs.remove();
    var man = document.querySelector('link[rel="manifest"]'); if (man) man.remove(); // "Add to Home screen" keeps this owner link
    document.title = 'Claw Tracker · Owner view';
    document.getElementById('locName').textContent = 'Owner view';
    window.addEventListener('hashchange', function () { location.reload(); });
    if (!OWNER.valid) { own.error = { code: 'badlink' }; renderOwner(); return; }
    renderOwner(); ownerPoll(true);
    setInterval(function () { if (!document.hidden) ownerPoll(); }, 30000);
    window.addEventListener('focus', function () { ownerPoll(); });
    window.addEventListener('online', function () { ownerPoll(true); });
    document.addEventListener('visibilitychange', function () { if (!document.hidden) ownerPoll(); });
  }
  function ownerPoll(force) {
    if (own.busy || (!force && Date.now() - own.lastTry < 4000)) return Promise.resolve();
    own.busy = true; own.lastTry = Date.now();
    return S.pull(OWNER.id).then(function (text) { return S.parsePayload(text, OWNER.pub); }).then(function (r) {
      own.data = r.data; own.updatedAt = r.updatedAt; own.verified = r.verified; own.error = null;
    }).catch(function (e) {
      var code = e && e.code;
      if (code === 'empty' || code === 'stopped' || code === 'unverified' || code === 'bad') own.data = null;
      own.error = { code: code || 'net', msg: e && e.message };
    }).then(function () { own.checkedAt = Date.now(); own.busy = false; renderOwner(); });
  }
  function ownerMsg(code) {
    var m = {
      badlink: ['🔗 This link is incomplete', 'Please ask Laarni to send the owner link again (copy the whole link).'],
      empty: ['⏳ Nothing shared yet', 'The link works, but no numbers have arrived yet. This page checks again every 30 seconds.'],
      stopped: ['⏸️ Sharing was stopped', 'Laarni turned off sharing for this link. Ask her for a new link if needed.'],
      unverified: ['⚠️ Numbers could not be verified', 'The data at this link was not saved by Laarni\'s app, so it is not shown. Please tell Laarni.'],
      bad: ['⚠️ Could not read the numbers', 'Ask Laarni to open her app once (with internet) and send the link again.'],
      nolocs: ['📍 No locations shared', 'Laarni has not included any location in this link right now. This page checks again every 30 seconds.'],
      net: ['📴 Can\'t load the numbers right now', 'Check your internet connection. This page keeps trying every 30 seconds.']
    };
    return m[code] || m.net;
  }
  function ago(ms) {
    var s = Math.max(0, Math.round((Date.now() - ms) / 1000));
    if (s < 60) return 'just now'; if (s < 3600) return Math.round(s / 60) + ' min ago';
    if (s < 86400) return Math.round(s / 3600) + ' h ago'; return Math.round(s / 86400) + ' d ago';
  }
  function ownerMoney(r, pct, est) {
    var e = est ? ' <span class="pill est">estimate</span>' : '';
    return '<div class="row"><span>Sales</span><b>' + peso(r.sales) + '</b></div>' +
      '<div class="row"><span>Toy fees' + e + '</span><b>− ' + peso(r.toyFee) + '</b></div>' +
      '<div class="row"><span>Net</span><b>' + peso(r.net) + '</b></div>' +
      '<div class="row"><span><b>Owner share' + (pct != null ? ' (' + pct + '%)' : '') + '</b></span><b>' + peso(r.owner) + '</b></div>' +
      '<div class="row"><span>Laarni\'s share</span><b>' + peso(r.mine) + '</b></div>';
  }
  function ownerSection(d, many) {
    var c = C.computePeriods(d), s = c.settings, p = c.current, t = p.total, claw = p.machines.claw, sp = p.machines.spiral, loc = d.location;
    var spOn = loc.machines.indexOf('spiral') >= 0 && (sp.sales > 0 || C.sumMap(sp.available) > 0);
    var shown = loc.machines.filter(function (m) { return C.kind(m) === 'claw'; }).concat(spOn ? ['spiral'] : []);
    var html = '<section data-testid="owner-section-' + loc.id + '">' + (many ? '<h2>📍 ' + esc(loc.name) + '</h2>' : '');
    html += '<div class="card hero"><div class="label">' + (many ? '' : '📍 ' + esc(loc.name) + ' · ') + 'Owner share this period</div><div class="big" data-testid="owner-share">' + peso(t.owner) + '</div>' +
      '<div class="muted small">' + dfmt(p.start) + ' → ' + dfmt(today()) + ' · ' + s.ownerPctClaw + '% of claw net' + (spOn ? ' + ' + s.ownerPctSpiral + '% of spiral net' : '') + '</div>' +
      (t.estimated ? (t.wonTotal > 0 ? '<div class="small" style="margin-top:6px">⚠️ Toys won are estimated until the next stock count.</div>' : '') : '<div class="small" style="margin-top:6px">✅ Based on a real stock count.</div>') +
      '<div style="margin-top:10px" class="row"><span>Total sales</span><b data-testid="owner-sales">' + peso(t.sales) + '</b></div>' +
      '<div class="row"><span>Toy fees</span><b>− ' + peso(t.toyFee) + '</b></div>' +
      '<div class="row"><span>Net</span><b>' + peso(t.net) + '</b></div>' +
      '<div class="row"><span>Laarni\'s share</span><b data-testid="owner-laarni">' + peso(t.mine) + '</b></div></div>';
    shown.map(function (m) { return p.machines[m]; }).forEach(function (r) {
      var isClaw = C.kind(r.machine) === 'claw', fn = isClaw ? feeNote(s, Object.keys(r.available).filter(function (t) { return r.available[t] > 0; })) : '';
      html += '<div class="card" data-testid="owner-card-' + r.machine + '"><div class="mhead"><h3>' + micon(r.machine) + esc(mlabel(r.machine, s)) + '</h3>' + mpill(r.machine, s) + '</div>' +
        ownerMoney(r, isClaw ? s.ownerPctClaw : s.ownerPctSpiral, isClaw && r.estimated && r.wonTotal > 0) +
        '<div class="row"><span>Plays (' + peso(C.playPrice(s, r.machine)) + ' each)</span><b>' + nfmt(r.plays, 0) + '</b></div>' +
        '<div class="row"><span>Toys in machine this period</span><b>' + C.sumMap(r.available) + '</b></div>' +
        '<div class="row"><span>Toys won' + (r.estimated ? ' <span class="pill est">estimate</span>' : ' <span class="pill ok">actual</span>') + '</span><b>' + r.wonTotal + '</b></div>' +
        '<div class="row"><span>Toys left' + (r.estimated ? ' <span class="pill est">estimate</span>' : '') + '</span><b>' + r.remainingTotal + '</b></div>' +
        (isClaw ? '<div class="muted tiny">Toy fee ' + peso(s.clawToyFee) + ' per toy won' + (fn ? ' (' + fn + ')' : '') + '.' + (r.countDate ? ' Last stock count: ' + dfmt(r.countDate) + '.' : '') + '</div>' : '<div class="muted tiny">Every play gives 1 toy (' + peso(s.spiralToyCost) + ').</div>') +
        '</div>';
    });
    var paid = d.entries.filter(function (e) { return e.kind === 'settlement'; }).sort(function (a, b) { return a.date < b.date ? 1 : -1; });
    if (paid.length) {
      html += '<div class="card"><h3>💸 Past payouts</h3>' + paid.map(function (e) {
        return '<div class="row"><span>' + dfmt(e.date) + (e.snapshot ? '<br><span class="muted tiny">Owner share due ' + peso(e.snapshot.owner) + (e.snapshot.estimated ? ' (estimate)' : '') + '</span>' : '') + '</span><b>' + peso(e.amount) + '</b></div>';
      }).join('') + '</div>';
    }
    var list = d.entries.slice().sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : (b.created || 0) - (a.created || 0); }).slice(0, many ? 8 : 12);
    html += '<h3 style="margin:14px 0 8px">Recent activity' + (many ? ' · ' + esc(loc.name) : '') + '</h3>';
    if (!list.length) html += '<p class="muted">Nothing yet.</p>';
    list.forEach(function (e) {
      var x = entryText(e, s);
      html += '<div class="card entry" data-testid="owner-entry"><div class="ic">' + x.ic + '</div><div class="body"><div class="row" style="padding:0"><b>' + x.t + '</b><span class="muted small">' + dshort(e.date) + '</span></div>' +
        '<div class="muted small">' + x.d + '</div>' + (e.note ? '<div class="small">📝 ' + esc(e.note) + '</div>' : '') + '</div></div>';
    });
    return html + '</section>';
  }
  function renderOwner() {
    var html = '<div class="note info owner-banner" data-testid="owner-banner">👀 <b>Owner view - updates automatically</b><div class="tiny">Read-only. Numbers come straight from Laarni\'s Claw Tracker.</div></div>';
    if (!own.data) {
      if (!own.error) html += '<div class="card"><p class="muted" data-testid="owner-loading">Loading the latest numbers…</p></div>';
      else { var mm = ownerMsg(own.error.code); html += '<div class="card" data-testid="owner-error"><h3>' + mm[0] + '</h3><p class="small muted" style="margin:0">' + mm[1] + '</p></div>'; }
      app.innerHTML = html; return;
    }
    if (own.error) html += '<div class="note small" data-testid="owner-stale">📴 Could not refresh just now. Showing the numbers from ' + (own.updatedAt ? ago(Date.parse(own.updatedAt)) : 'before') + '. Will keep trying.</div>';
    var data;
    try { data = C.validateState(JSON.parse(JSON.stringify(own.data))); } catch (e) { data = null; }
    var locsShown = data ? data.locations : [];
    if (!locsShown.length) {
      var m2 = ownerMsg('nolocs'); html += '<div class="card" data-testid="owner-error"><h3>' + m2[0] + '</h3><p class="small muted" style="margin:0">' + m2[1] + '</p></div>';
      document.getElementById('locName').textContent = 'Owner view';
    } else {
      var many = locsShown.length > 1;
      document.getElementById('locName').textContent = (many ? locsShown.length + ' locations' : locsShown[0].name) + ' · Owner view';
      locsShown.forEach(function (l) { html += ownerSection(C.locState(data, l.id), many); });
    }
    html += '<p class="muted tiny" style="text-align:center" data-testid="owner-updated">Numbers saved by Laarni: ' + (own.updatedAt ? tfmt(Date.parse(own.updatedAt)) + ' (' + ago(Date.parse(own.updatedAt)) + ')' : '—') +
      '<br>Last checked: ' + (own.checkedAt ? tfmt(own.checkedAt) : '—') + (own.verified ? ' · ✅ verified' : '') + '</p>';
    app.innerHTML = html;
  }

  if (OWNER) ownerStart();
  else {
    window.addEventListener('hashchange', render);
    header(); render();
    if (syncOn() && state.sync.dirty) schedulePush(800);
  }

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    window.addEventListener('load', function () { navigator.serviceWorker.register('sw.js').catch(function (e) { console.warn('SW failed', e); }); });
    // When a new version takes over, reload once so the new code runs (not in the middle of a form).
    var hadCtrl = !!navigator.serviceWorker.controller, reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', function () {
      if (!hadCtrl || reloaded || (!OWNER && /^#\/?add\//.test(location.hash))) return;
      reloaded = true; location.reload();
    });
  }
  window.__claw = { get state() { return state; }, get owner() { return OWNER ? own : null; }, syncPush: syncPush };
})();
