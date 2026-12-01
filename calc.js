/* Claw Tracker - business math (no DOM). Works in browser (window.ClawCalc) and Node (require). */
(function (root) {
  'use strict';

  var MACHINES = ['claw', 'spiral'];
  var MACHINE_LABEL = { claw: 'Claw machine', spiral: 'Spiral machine' };

  var DEFAULT_SETTINGS = {
    locationName: 'Samgyupsal Place',
    firstPeriodStart: '2026-11-27',
    playPriceClaw: 10,
    playPriceSpiral: 10,
    ownerPctClaw: 20,          // % of claw net that goes to the restaurant owner
    ownerPctSpiral: 20,        // % of spiral net to owner (NOT confirmed yet)
    clawToyFee: 30,            // ₱ deducted per toy won from the claw
    clawPlaysPerWin: 15,       // about 1 win every 15 plays (estimate)
    spiralToyCost: 5,          // ₱ per toy, 1 toy every spiral play
    leadTimeDays: 3,           // supplier lead time
    safetyDays: 3,             // extra buffer
    restockEveryDays: 7,       // days between restocks
    buyCostClaw: 30,           // cash to buy 1 claw toy (planning)
    buyCostSpiral: 5,          // cash to buy 1 spiral toy (planning)
    targetPayoutPct: 40        // max toy cost / sales you want
  };

  var DEFAULT_TOY_TYPES = ['Labubu', 'Labubu box', 'Regular bear', 'Care bear', 'Surprise egg', 'Keromi box'];

  var _n = 0;
  function uid() { return 'e' + Date.now().toString(36) + (_n++).toString(36) + Math.random().toString(36).slice(2, 6); }

  function seedState() {
    var t0 = Date.parse('2026-12-01T12:00:00+08:00');
    var k = 0;
    function e(o) { o.id = 'seed' + (k++); o.created = t0 + k; return o; }
    return {
      version: 1,
      settings: Object.assign({}, DEFAULT_SETTINGS),
      toyTypes: DEFAULT_TOY_TYPES.slice(),
      entries: [
        e({ kind: 'load', machine: 'claw', date: '2026-11-27', items: { 'Labubu': 5, 'Labubu box': 3, 'Care bear': 5, 'Keromi box': 3, 'Regular bear': 8, 'Surprise egg': 10 }, note: 'First load' }),
        e({ kind: 'load', machine: 'claw', date: '2026-11-28', items: { 'Keromi box': 4 }, note: '' }),
        e({ kind: 'load', machine: 'claw', date: '2026-12-01', items: { 'Regular bear': 3, 'Surprise egg': 2 }, note: '' }),
        e({ kind: 'sale', machine: 'claw', date: '2026-12-01', amount: 1740, note: 'Total sales since Nov 27' })
      ]
    };
  }

  // ---------- helpers ----------
  function num(v, d) { v = Number(v); return isFinite(v) ? v : (d || 0); }
  function round2(n) { return Math.round(n * 100) / 100; }
  function dayNum(s) { var p = s.split('-'); return Date.UTC(+p[0], +p[1] - 1, +p[2]) / 86400000; }
  function daysBetween(a, b) { return dayNum(b) - dayNum(a); }
  function addDays(s, n) { var d = new Date((dayNum(s) + n) * 86400000); return d.toISOString().slice(0, 10); }
  function todayStr(d) {
    d = d || new Date();
    var m = d.getMonth() + 1, day = d.getDate();
    return d.getFullYear() + '-' + (m < 10 ? '0' : '') + m + '-' + (day < 10 ? '0' : '') + day;
  }
  function sumMap(m) { var t = 0; for (var k in m) t += num(m[k]); return t; }
  function addInto(a, b, sign) { sign = sign || 1; for (var k in b) a[k] = num(a[k]) + sign * num(b[k]); return a; }
  function clone(m) { return Object.assign({}, m); }
  function byDate(a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : num(a.created) - num(b.created); }

  // Split `total` units across types in proportion to `avail`, never more than avail per type.
  function distribute(total, avail) {
    var out = {}, keys = Object.keys(avail).filter(function (k) { return num(avail[k]) > 0; });
    var cap = sumMap(avail);
    total = Math.max(0, Math.min(Math.round(total), Math.max(0, cap)));
    keys.forEach(function (k) { out[k] = 0; });
    if (!total || cap <= 0) return out;
    var rems = [], used = 0;
    keys.forEach(function (k, i) {
      var exact = total * avail[k] / cap, f = Math.floor(exact);
      out[k] = f; used += f; rems.push({ k: k, r: exact - f, i: i });
    });
    rems.sort(function (a, b) { return b.r - a.r || a.i - b.i; });
    for (var j = 0; used < total && j < rems.length; j++) {
      if (out[rems[j].k] < avail[rems[j].k]) { out[rems[j].k]++; used++; }
    }
    return out;
  }

  function playPrice(s, m) { return num(m === 'claw' ? s.playPriceClaw : s.playPriceSpiral, 10) || 10; }
  function ownerPct(s, m) { return num(m === 'claw' ? s.ownerPctClaw : s.ownerPctSpiral); }

  // Money split for one machine. toysWon only matters for claw.
  function settle(machine, sales, toysWon, s) {
    var toyFee;
    if (machine === 'claw') toyFee = toysWon * num(s.clawToyFee);
    else toyFee = (sales / playPrice(s, 'spiral')) * num(s.spiralToyCost);
    var net = sales - toyFee;
    var owner = net > 0 ? net * ownerPct(s, machine) / 100 : 0;
    return { sales: round2(sales), toyFee: round2(toyFee), net: round2(net), owner: round2(owner), mine: round2(net - owner) };
  }

  // One machine within one period.
  function machinePeriod(machine, list, startStock, s) {
    var sales = 0, loaded = {}, counts = [];
    list.forEach(function (e) {
      if (e.machine !== machine) return;
      if (e.kind === 'sale') sales += num(e.amount);
      else if (e.kind === 'load') addInto(loaded, e.items || {});
      else if (e.kind === 'count') counts.push(e);
    });
    var price = playPrice(s, machine);
    var plays = sales / price;
    var available = addInto(clone(startStock), loaded);
    var won = {}, remaining, estimated, countDate = null, wonEstPart = 0;

    function estWins(p) { return machine === 'claw' ? Math.round(p / (num(s.clawPlaysPerWin, 15) || 15)) : Math.round(p); }

    if (counts.length) {
      var last = counts[counts.length - 1];
      countDate = last.date;
      var before = clone(startStock), after = {}, salesAfter = 0;
      list.forEach(function (e) {
        if (e.machine !== machine) return;
        if (e.kind === 'load') addInto(e.date <= last.date ? before : after, e.items || {});
        if (e.kind === 'sale' && e.date > last.date) salesAfter += num(e.amount);
      });
      var counted = last.counts || {};
      var keys = Object.keys(Object.assign({}, before, counted));
      keys.forEach(function (k) { won[k] = Math.max(0, num(before[k]) - num(counted[k])); });
      var rem = addInto(clone(counted), after);
      var extra = distribute(estWins(salesAfter / price), rem);
      wonEstPart = sumMap(extra);
      addInto(won, extra);
      remaining = addInto(rem, extra, -1);
      estimated = wonEstPart > 0;
    } else {
      won = distribute(estWins(plays), available);
      remaining = addInto(clone(available), won, -1);
      estimated = true;
    }
    Object.keys(remaining).forEach(function (k) { if (remaining[k] < 0) remaining[k] = 0; });
    var wonTotal = sumMap(won);
    var money = settle(machine, sales, wonTotal, s);
    // claw: when nothing counted, toys won guess = plays / playsPerWin
    var payoutPct = sales > 0 ? money.toyFee / sales * 100 : 0;
    return Object.assign(money, {
      machine: machine, plays: round2(plays), loaded: loaded, startStock: startStock, available: available,
      won: won, wonTotal: wonTotal, remaining: remaining, remainingTotal: sumMap(remaining),
      estimated: estimated, countDate: countDate, payoutPct: round2(payoutPct),
      exactWinsGuess: machine === 'claw' ? round2(plays / (num(s.clawPlaysPerWin, 15) || 15)) : round2(plays)
    });
  }

  function combine(a, b) {
    var o = {};
    ['sales', 'toyFee', 'net', 'owner', 'mine'].forEach(function (k) { o[k] = round2(a[k] + b[k]); });
    o.remainingTotal = a.remainingTotal + b.remainingTotal;
    o.wonTotal = a.wonTotal + b.wonTotal;
    o.estimated = a.estimated || b.estimated;
    return o;
  }

  // Build all periods. A settlement on date D closes the period that includes D.
  function computePeriods(state) {
    var s = Object.assign({}, DEFAULT_SETTINGS, state.settings || {});
    var entries = (state.entries || []).slice().sort(byDate);
    var settlements = entries.filter(function (e) { return e.kind === 'settlement'; });
    var periods = [];
    var start = s.firstPeriodStart;
    settlements.forEach(function (st) { periods.push({ start: start, end: st.date, settlement: st, list: [] }); start = addDays(st.date, 1); });
    periods.push({ start: start, end: null, settlement: null, list: [], current: true });
    entries.forEach(function (e) {
      if (e.kind === 'settlement') return;
      for (var i = 0; i < periods.length; i++) {
        if (periods[i].end === null || e.date <= periods[i].end) { periods[i].list.push(e); break; }
      }
    });
    var stock = { claw: {}, spiral: {} };
    periods.forEach(function (p) {
      p.machines = {};
      MACHINES.forEach(function (m) {
        var r = machinePeriod(m, p.list, stock[m], s);
        p.machines[m] = r;
        stock[m] = clone(r.remaining);
      });
      p.total = combine(p.machines.claw, p.machines.spiral);
    });
    return { settings: s, periods: periods, current: periods[periods.length - 1] };
  }

  // Inventory strategy per machine + toy type.
  function inventoryPlan(state, today) {
    today = today || todayStr();
    var c = computePeriods(state), s = c.settings;
    var lead = num(s.leadTimeDays), safety = num(s.safetyDays), every = num(s.restockEveryDays);
    var out = { claw: [], spiral: [] }, summary = {};
    MACHINES.forEach(function (m) {
      var wonAll = {}, firstLoad = {}, estimated = false;
      c.periods.forEach(function (p) {
        addInto(wonAll, p.machines[m].won);
        if (p.machines[m].estimated && p.machines[m].wonTotal > 0) estimated = true;
        p.list.forEach(function (e) {
          if (e.machine === m && e.kind === 'load') for (var k in (e.items || {})) if (!firstLoad[k] || e.date < firstLoad[k]) firstLoad[k] = e.date;
        });
      });
      var remaining = c.current.machines[m].remaining;
      var cost = num(m === 'claw' ? s.buyCostClaw : s.buyCostSpiral);
      var types = Object.keys(Object.assign({}, firstLoad, remaining));
      var rows = types.map(function (t) {
        var since = firstLoad[t] || s.firstPeriodStart;
        if (since < s.firstPeriodStart) since = s.firstPeriodStart;
        var days = Math.max(1, daysBetween(since, today) + 1);
        var used = num(wonAll[t]);
        var daily = used / days;
        var left = num(remaining[t]);
        var reorderPoint = Math.ceil(daily * (lead + safety) - 1e-9);
        var par = Math.ceil(daily * (every + lead + safety) - 1e-9);
        var buy = daily > 0 ? Math.max(0, par - left) : 0;
        return {
          type: t, machine: m, used: used, days: days, daily: round2(daily), left: left,
          daysLeft: daily > 0 ? round2(left / daily) : null,
          reorderPoint: reorderPoint, par: par,
          reorderNow: daily > 0 && left <= reorderPoint,
          buy: buy, cash: buy * cost, estimated: estimated
        };
      });
      rows.sort(function (a, b) { return b.daily - a.daily || a.type.localeCompare(b.type); });
      out[m] = rows;
      var cur = c.current.machines[m];
      summary[m] = {
        payoutPct: cur.payoutPct, target: num(s.targetPayoutPct), over: cur.sales > 0 && cur.payoutPct > num(s.targetPayoutPct),
        buyTotal: rows.reduce(function (a, r) { return a + r.buy; }, 0),
        cashTotal: rows.reduce(function (a, r) { return a + r.cash; }, 0),
        reorderCount: rows.filter(function (r) { return r.reorderNow; }).length,
        estimated: estimated
      };
    });
    return { rows: out, summary: summary, settings: s, today: today };
  }

  function validateState(o) {
    if (!o || typeof o !== 'object' || !Array.isArray(o.entries)) throw new Error('Not a Claw Tracker backup file.');
    o.settings = Object.assign({}, DEFAULT_SETTINGS, o.settings || {});
    o.toyTypes = Array.isArray(o.toyTypes) && o.toyTypes.length ? o.toyTypes : DEFAULT_TOY_TYPES.slice();
    o.entries.forEach(function (e) {
      if (!e.id) e.id = uid();
      if (!e.date || !/^\d{4}-\d{2}-\d{2}$/.test(e.date)) throw new Error('Bad date in backup.');
      if (['sale', 'load', 'count', 'settlement'].indexOf(e.kind) < 0) throw new Error('Unknown entry type: ' + e.kind);
    });
    o.version = 1;
    return o;
  }

  var api = {
    MACHINES: MACHINES, MACHINE_LABEL: MACHINE_LABEL, DEFAULT_SETTINGS: DEFAULT_SETTINGS, DEFAULT_TOY_TYPES: DEFAULT_TOY_TYPES,
    seedState: seedState, settle: settle, distribute: distribute, machinePeriod: machinePeriod,
    computePeriods: computePeriods, inventoryPlan: inventoryPlan, validateState: validateState,
    todayStr: todayStr, addDays: addDays, daysBetween: daysBetween, uid: uid, sumMap: sumMap, round2: round2
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ClawCalc = api;
})(this);
