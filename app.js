/* Claw Tracker UI. All data stays on this phone (localStorage). */
(function () {
  'use strict';
  var C = window.ClawCalc;
  var KEY = 'clawTracker.v1';
  var app = document.getElementById('app');
  var state;

  // ---------- storage ----------
  function load() {
    try {
      var raw = localStorage.getItem(KEY);
      if (raw) return C.validateState(JSON.parse(raw));
    } catch (e) { console.warn('Could not read saved data', e); }
    var s = C.seedState(); save(s); return s;
  }
  function save(s) { localStorage.setItem(KEY, JSON.stringify(s || state)); }
  state = load();
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function () {});

  // ---------- helpers ----------
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function peso(n) { n = Number(n) || 0; var neg = n < 0; n = Math.abs(n); return (neg ? '−' : '') + '₱' + n.toLocaleString('en-PH', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 }); }
  function nfmt(n, d) { return (Number(n) || 0).toLocaleString('en-PH', { maximumFractionDigits: d == null ? 1 : d }); }
  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function dfmt(s) { if (!s) return ''; var p = s.split('-'); return MON[+p[1] - 1] + ' ' + (+p[2]) + ', ' + p[0]; }
  function dshort(s) { var p = s.split('-'); return MON[+p[1] - 1] + ' ' + (+p[2]); }
  function today() { return C.todayStr(); }
  function mlabel(m) { return C.MACHINE_LABEL[m]; }
  function mpill(m) { return '<span class="pill ' + m + '">' + (m === 'claw' ? 'Claw' : 'Spiral') + '</span>'; }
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
    if (i >= 0) state.entries[i] = entry; else state.entries.push(entry);
    save();
  }
  function machineSeg(sel) {
    return '<label>Machine</label><div class="seg" data-seg="machine">' + C.MACHINES.map(function (m) {
      return '<button type="button" data-val="' + m + '" class="' + (m === sel ? 'on' : '') + '">' + (m === 'claw' ? '🕹️ Claw' : '🌀 Spiral') + '</button>';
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
    var c = C.computePeriods(state), s = c.settings, p = c.current, t = p.total;
    var claw = p.machines.claw, sp = p.machines.spiral;
    var inv = C.inventoryPlan(state, today());
    var reorder = inv.summary.claw.reorderCount + inv.summary.spiral.reorderCount;
    var html = '<h1>This period</h1><p class="muted small" style="margin-top:-8px">' + dfmt(p.start) + ' → today (' + dfmt(today()) + ')</p>';
    html += '<div class="card hero"><div class="label">Pay the owner (Bayad sa owner)</div><div class="big" data-testid="owner-due">' + peso(t.owner) + '</div>' +
      '<div class="muted small">' + esc(s.locationName) + ' · ' + s.ownerPctClaw + '% of claw net' + (sp.sales ? ' + ' + s.ownerPctSpiral + '% of spiral net' : '') + '</div>' +
      (t.estimated ? '<div class="small" style="margin-top:6px">⚠️ Estimate. Do a stock count for the exact amount.</div>' : '<div class="small" style="margin-top:6px">✅ Based on real stock count.</div>') +
      '<div style="margin-top:10px" class="row"><span>Your share</span><b data-testid="my-share">' + peso(t.mine) + '</b></div>' +
      '<div class="row"><span>Total sales</span><b>' + peso(t.sales) + '</b></div></div>';
    if (reorder) html += '<a class="note bad" style="display:block;text-decoration:none" href="#/stock">🔔 ' + reorder + ' toy type' + (reorder > 1 ? 's need' : ' needs') + ' restocking. Tap to see.</a>';
    html += '<div class="grid2" style="margin-bottom:12px"><a class="btn" href="#/add/sale">＋ Sales</a><a class="btn sec" href="#/add/count">Count stock</a></div>';
    html += machineCard(claw, s) + machineCard(sp, s);
    html += '<div class="card"><h3>Both machines</h3>' + moneyRows(t, t.estimated) +
      '<div class="row"><span>Toys won' + (t.estimated ? ' <span class="pill est">estimate</span>' : '') + '</span><b>' + t.wonTotal + '</b></div>' +
      '<div class="row"><span>Toys left in machines</span><b>' + t.remainingTotal + '</b></div></div>';
    html += '<a class="btn" style="margin-top:6px" href="#/add/settle">💸 Record owner payout &amp; close period</a>';
    return html;
  }

  function machineCard(r, s) {
    var m = r.machine, isClaw = m === 'claw';
    var wonLabel = r.estimated ? 'Toys won <span class="pill est">estimate</span>' : 'Toys won <span class="pill ok">actual</span>';
    var h = '<div class="card" data-testid="card-' + m + '"><div class="mhead"><h3>' + (isClaw ? '🕹️ ' : '🌀 ') + mlabel(m) + '</h3>' + mpill(m) + '</div>';
    if (!r.sales && !r.availableTotal && !C.sumMap(r.available)) {
      h += '<p class="muted small">No sales or toys yet.' + (isClaw ? '' : ' Spiral not opened yet.') + '</p>';
    }
    h += moneyRows(r, isClaw ? r.estimated : false);
    h += '<div class="row"><span>Plays (' + peso(isClaw ? s.playPriceClaw : s.playPriceSpiral) + ' each)</span><b>' + nfmt(r.plays, 0) + '</b></div>';
    h += '<div class="row"><span>' + wonLabel + '</span><b>' + r.wonTotal + '</b></div>';
    h += '<div class="row"><span>Toys left' + (r.estimated ? ' <span class="pill est">estimate</span>' : '') + '</span><b>' + r.remainingTotal + '</b></div>';
    if (isClaw && r.estimated) h += '<div class="note">Guess: 1 win every ' + s.clawPlaysPerWin + ' plays → ' + nfmt(r.exactWinsGuess) + ' ≈ ' + r.wonTotal + ' toys. Count the toys left to get the real number.</div>';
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
    var e = q.id ? findEntry(q.id) : null, m = e ? e.machine : (q.m || 'claw');
    var inner = machineSeg(m) +
      '<label for="date">Date</label><input type="date" id="date" name="date" required value="' + (e ? e.date : today()) + '">' +
      '<label for="amount">Amount collected (₱)</label><input id="amount" name="amount" type="number" inputmode="decimal" min="0" step="any" placeholder="e.g. 1740" value="' + (e ? e.amount : '') + '">' +
      '<p class="muted small" id="plays"></p>' +
      '<label for="note">Note (optional)</label><input id="note" name="note" value="' + esc(e ? e.note : '') + '" placeholder="e.g. Sales since Nov 27">';
    return { html: formShell(e ? 'Edit sales' : 'Add sales', inner, !!e), after: function (f) {
      function upd() { var mm = f.machine.value, pr = mm === 'claw' ? state.settings.playPriceClaw : state.settings.playPriceSpiral, a = Number(f.amount.value) || 0;
        f.querySelector('#plays').textContent = a ? '≈ ' + nfmt(a / pr, 0) + ' plays at ' + peso(pr) + (mm === 'claw' ? ' · about ' + nfmt(a / pr / state.settings.clawPlaysPerWin) + ' toys won (estimate)' : ' · ' + nfmt(a / pr, 0) + ' toys out') : ''; }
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
    var e = q.id ? findEntry(q.id) : null, m = e ? e.machine : (q.m || 'claw');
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
    var e = q.id ? findEntry(q.id) : null, m = e ? e.machine : (q.m || 'claw');
    function build(machine) {
      var c = C.computePeriods(state).current.machines[machine];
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
        var after = C.computePeriods(state).current.machines[f.machine.value];
        toast('Count saved · ' + after.wonTotal + ' toys won'); go('#/home'); };
    }, entry: e };
  }

  function viewSettle(q) {
    var e = q.id ? findEntry(q.id) : null;
    var c = C.computePeriods(state), p = c.current, t = p.total;
    var inner;
    if (e) {
      inner = '<p class="muted small">Payout for period ending ' + dfmt(e.date) + '. Owner share computed then: ' + peso(e.snapshot ? e.snapshot.owner : 0) + '.</p>';
    } else {
      inner = '<div class="note info">Period ' + dfmt(p.start) + ' → the date below. After saving, a new period starts the next day.</div>' +
        '<div class="row"><span>Claw: net ' + peso(p.machines.claw.net) + ' × ' + c.settings.ownerPctClaw + '%</span><b>' + peso(p.machines.claw.owner) + '</b></div>' +
        '<div class="row"><span>Spiral: net ' + peso(p.machines.spiral.net) + ' × ' + c.settings.ownerPctSpiral + '%</span><b>' + peso(p.machines.spiral.owner) + '</b></div>' +
        '<div class="row"><span><b>Owner share due</b></span><b data-testid="settle-due">' + peso(t.owner) + '</b></div>' +
        (t.estimated ? '<div class="note">⚠️ Toys won are estimates. <a href="#/add/count">Do a stock count first</a> for the exact amount.</div>' : '');
    }
    inner += '<label for="date">Date paid</label><input type="date" id="date" name="date" value="' + (e ? e.date : today()) + '">' +
      '<label for="amount">Amount paid to owner (₱)</label><input id="amount" name="amount" type="number" inputmode="decimal" min="0" step="any" value="' + (e ? e.amount : C.round2(t.owner)) + '">' +
      '<label for="note">Note (optional)</label><input id="note" name="note" value="' + esc(e ? e.note : '') + '" placeholder="e.g. Paid cash">';
    return { html: formShell(e ? 'Edit owner payout' : 'Pay owner', inner, !!e), after: function (f) {
      f.onsubmit = function (ev) { ev.preventDefault();
        var d = f.date.value || today();
        var later = state.entries.some(function (x) { return x.kind === 'settlement' && x.id !== (e && e.id) && x.date >= d && !e; });
        if (later) return toast('There is already a payout on or after this date');
        if (!e && d < p.start) return toast('Date must be on or after ' + dfmt(p.start));
        var snap = e ? e.snapshot : { sales: t.sales, toyFee: t.toyFee, net: t.net, owner: t.owner, mine: t.mine, estimated: t.estimated, start: p.start };
        upsert({ id: e ? e.id : C.uid(), created: e ? e.created : Date.now(), kind: 'settlement', machine: 'all', date: d, amount: Number(f.amount.value) || 0, note: f.note.value.trim(), snapshot: snap });
        toast(e ? 'Payout updated' : 'Paid · new period started'); go('#/home'); };
    }, entry: e };
  }

  function viewStock() {
    var inv = C.inventoryPlan(state, today()), s = inv.settings;
    var html = '<h1>Restock plan</h1><p class="muted small" style="margin-top:-8px">From toys won per day. Lead time ' + s.leadTimeDays + 'd + safety ' + s.safetyDays + 'd; restock every ' + s.restockEveryDays + 'd.</p>';
    C.MACHINES.forEach(function (m) {
      var rows = inv.rows[m], sum = inv.summary[m];
      html += '<div class="card" data-testid="inv-' + m + '"><div class="mhead"><h3>' + (m === 'claw' ? '🕹️ ' : '🌀 ') + mlabel(m) + '</h3>' + mpill(m) + '</div>';
      if (!rows.length) { html += '<p class="muted small">No toys loaded yet.' + (m === 'spiral' ? ' Load toys when you open the spiral.' : '') + '</p></div>'; return; }
      if (sum.estimated) html += '<div class="note">Usage is an <b>estimate</b> until you do a stock count.</div>';
      var pct = Math.min(100, sum.payoutPct / Math.max(1, sum.target) * 100);
      html += '<div class="row"><span>Payout rate (toy cost ÷ sales)</span><b>' + nfmt(sum.payoutPct) + '% / target ' + sum.target + '%</b></div><div class="bar' + (sum.over ? ' over' : '') + '"><i style="width:' + pct + '%"></i></div>';
      if (sum.over) html += '<div class="note bad">⚠️ Payout is above your ' + sum.target + '% target. Toys are costing too much of the sales.' + (m === 'claw' ? ' Make wins a bit harder or use cheaper toys.' : '') + '</div>';
      html += '<table style="margin-top:10px"><thead><tr><th>Toy</th><th>Left</th><th>/day</th><th>Days</th><th>Reorder at</th><th>Par</th><th>Buy</th></tr></thead><tbody>';
      rows.forEach(function (r, i) {
        html += '<tr class="' + (r.reorderNow ? 'alert' : '') + '"><td>' + (i === 0 && r.daily > 0 ? '🔥 ' : '') + esc(r.type) + (r.reorderNow ? '<br><span class="pill bad">Reorder now</span>' : '') + '</td><td>' + r.left + '</td><td>' + nfmt(r.daily) + '</td><td>' + (r.daysLeft == null ? '—' : nfmt(r.daysLeft, 0)) + '</td><td>' + r.reorderPoint + '</td><td>' + r.par + '</td><td><b>' + r.buy + '</b></td></tr>';
      });
      html += '</tbody></table>';
      html += '<div class="row" style="margin-top:8px"><span>Buy to reach par</span><b>' + sum.buyTotal + ' toys</b></div><div class="row"><span>Cash needed (' + peso(m === 'claw' ? s.buyCostClaw : s.buyCostSpiral) + ' each)</span><b>' + peso(sum.cashTotal) + '</b></div>';
      var fast = rows.filter(function (r) { return r.daily > 0; }).slice(0, 3).map(function (r) { return esc(r.type); });
      if (fast.length) html += '<p class="small"><b>Fastest:</b> ' + fast.join(', ') + '</p>';
      html += '</div>';
    });
    html += '<div class="card small muted"><b>How to read:</b> <b>/day</b> = toys won per day. <b>Days</b> = days until empty. <b>Reorder at</b> = order when toys left reach this. <b>Par</b> = how many to have after restocking. <b>Buy</b> = par − left.</div>';
    return html;
  }

  function entryText(e) {
    if (e.kind === 'sale') return { ic: '💰', t: 'Sales ' + peso(e.amount), d: mlabel(e.machine) };
    if (e.kind === 'load') return { ic: '🧸', t: 'Loaded ' + C.sumMap(e.items) + ' toys', d: mlabel(e.machine) + ' · ' + Object.keys(e.items).map(function (k) { return esc(k) + ' ' + e.items[k]; }).join(', ') };
    if (e.kind === 'count') { var tot = C.sumMap(e.counts); return { ic: '🔢', t: 'Stock count: ' + tot + ' left', d: mlabel(e.machine) + ' · ' + Object.keys(e.counts).filter(function (k) { return e.counts[k]; }).map(function (k) { return esc(k) + ' ' + e.counts[k]; }).join(', ') }; }
    return { ic: '💸', t: 'Paid owner ' + peso(e.amount), d: 'Closed period' + (e.snapshot ? ' · sales ' + peso(e.snapshot.sales) + ', owner due ' + peso(e.snapshot.owner) + (e.snapshot.estimated ? ' (estimate)' : '') : '') };
  }

  function viewHistory() {
    var list = state.entries.slice().sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : (b.created || 0) - (a.created || 0); });
    var html = '<h1>History</h1>';
    if (!list.length) return html + '<p class="muted">Nothing yet.</p>';
    list.forEach(function (e) {
      var x = entryText(e);
      var route = { sale: 'sale', load: 'load', count: 'count', settlement: 'settle' }[e.kind];
      html += '<div class="card entry" data-id="' + e.id + '"><div class="ic">' + x.ic + '</div><div class="body"><div class="row" style="padding:0"><b>' + x.t + '</b><span class="muted small">' + dshort(e.date) + '</span></div>' +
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

  var SETTING_FIELDS = [
    ['Location', [['locationName', 'Location name', 'text'], ['firstPeriodStart', 'First period start date', 'date']]],
    ['Prices & owner share', [['playPriceClaw', 'Claw: price per play (₱)'], ['playPriceSpiral', 'Spiral: price per play (₱)'], ['ownerPctClaw', 'Owner % of claw net'], ['ownerPctSpiral', 'Owner % of spiral net (not confirmed yet)']]],
    ['Toy fees', [['clawToyFee', 'Claw: fee per toy won (₱)'], ['clawPlaysPerWin', 'Claw: about 1 win every … plays'], ['spiralToyCost', 'Spiral: toy cost per play (₱)']]],
    ['Restock plan', [['leadTimeDays', 'Supplier lead time (days)'], ['safetyDays', 'Safety stock (days)'], ['restockEveryDays', 'Days between restocks'], ['buyCostClaw', 'Cost to buy 1 claw toy (₱)'], ['buyCostSpiral', 'Cost to buy 1 spiral toy (₱)'], ['targetPayoutPct', 'Target max payout rate (%)']]]
  ];

  function viewSettings() {
    var s = state.settings;
    var html = '<h1>Settings</h1><form id="sf">';
    SETTING_FIELDS.forEach(function (g) {
      html += '<div class="card"><h3>' + g[0] + '</h3>';
      g[1].forEach(function (f) {
        var type = f[2] || 'number';
        html += '<label for="s_' + f[0] + '">' + f[1] + '</label><input id="s_' + f[0] + '" name="' + f[0] + '" type="' + type + '"' + (type === 'number' ? ' inputmode="decimal" step="any" min="0"' : '') + ' value="' + esc(s[f[0]]) + '">';
      });
      html += '</div>';
    });
    html += '<button class="btn" type="submit">Save settings</button></form>';
    html += '<div class="card" style="margin-top:12px"><h3>Toy types</h3><div class="chips">' + state.toyTypes.map(function (t, i) { return '<span class="chip">' + esc(t) + '<button type="button" data-rmtype="' + i + '" aria-label="Remove ' + esc(t) + '">✕</button></span>'; }).join('') + '</div>' +
      '<div class="inline" style="margin-top:10px"><input id="newType" placeholder="New toy type"><button type="button" class="btn sec sm" id="addType">Add</button></div><p class="muted tiny">Removing a type only hides it from forms. Old entries keep it.</p></div>';
    html += '<div class="card stack"><h3>Backup (data is only on this phone)</h3><button class="btn sec" id="exp" type="button">⬇️ Export backup (JSON)</button>' +
      '<label class="btn ghost" style="margin:10px 0 0;font-weight:700" for="imp">⬆️ Import backup</label><input id="imp" type="file" accept="application/json,.json" style="display:none">' +
      '<p class="muted tiny">Export often and keep the file in Google Drive or Messenger. Clearing the browser deletes the data.</p>' +
      '<button class="btn danger" id="reset" type="button">Reset to starting data</button></div>' +
      '<p class="muted tiny" style="text-align:center">Claw Tracker v1 · ' + state.entries.length + ' entries</p>';
    return { html: html, after: function () {
      var sf = document.getElementById('sf');
      sf.onsubmit = function (ev) { ev.preventDefault();
        SETTING_FIELDS.forEach(function (g) { g[1].forEach(function (f) { var v = sf[f[0]].value; if ((f[2] || 'number') === 'number') { v = Number(v); if (!isFinite(v) || v < 0) v = C.DEFAULT_SETTINGS[f[0]]; } else if (!v) v = C.DEFAULT_SETTINGS[f[0]]; state.settings[f[0]] = v; }); });
        if (!(state.settings.playPriceClaw > 0)) state.settings.playPriceClaw = 10;
        if (!(state.settings.playPriceSpiral > 0)) state.settings.playPriceSpiral = 10;
        if (!(state.settings.clawPlaysPerWin > 0)) state.settings.clawPlaysPerWin = 15;
        save(); header(); toast('Settings saved'); };
      app.querySelectorAll('[data-rmtype]').forEach(function (b) { b.onclick = function () { var t = state.toyTypes[+b.dataset.rmtype]; if (confirm('Remove "' + t + '" from the list?')) { state.toyTypes.splice(+b.dataset.rmtype, 1); save(); render(); } }; });
      document.getElementById('addType').onclick = function () { var v = document.getElementById('newType').value.trim(); if (v && state.toyTypes.indexOf(v) < 0) { state.toyTypes.push(v); save(); render(); toast('Added ' + v); } };
      document.getElementById('exp').onclick = exportBackup;
      document.getElementById('imp').onchange = function (ev) { importBackup(ev.target.files[0]); ev.target.value = ''; };
      document.getElementById('reset').onclick = function () { if (confirm('Erase everything and go back to the starting data (Nov 27 toys + ₱1,740 sales)? Export a backup first if unsure.')) { state = C.seedState(); save(); header(); render(); toast('Reset done'); } };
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
        state = o; save(); header(); render(); toast('Backup loaded');
      } catch (e) { alert('Could not import: ' + e.message); }
    };
    r.readAsText(file);
  }

  // ---------- router ----------
  function header() { document.getElementById('locName').textContent = state.settings.locationName; }
  function render() {
    var h = parseHash(), p = h.path, out;
    var tab = p[0];
    if (tab === 'add' && p[1]) {
      out = ({ sale: viewSale, load: viewLoad, count: viewCount, settle: viewSettle }[p[1]] || function () { return viewAdd(); })(h.q);
    } else if (tab === 'add') out = viewAdd();
    else if (tab === 'stock') out = viewStock();
    else if (tab === 'history') out = viewHistory();
    else if (tab === 'settings') out = viewSettings();
    else { tab = 'home'; out = viewHome(); }
    if (typeof out === 'string') out = { html: out };
    app.innerHTML = out.html;
    document.querySelectorAll('.tabs a').forEach(function (a) { a.classList.toggle('on', a.dataset.tab === tab); });
    var f = document.getElementById('f');
    if (out.after) out.after(f);
    if (f && out.entry) document.getElementById('del').onclick = function () { if (delEntry(out.entry.id)) go('#/history'); };
    window.scrollTo(0, 0);
  }
  window.addEventListener('hashchange', render);
  header(); render();

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    window.addEventListener('load', function () { navigator.serviceWorker.register('sw.js').catch(function (e) { console.warn('SW failed', e); }); });
  }
  window.__claw = { get state() { return state; } };
})();
