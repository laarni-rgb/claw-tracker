/* Claw Tracker - business math (no DOM). Works in browser (window.ClawCalc) and Node (require). */
(function (root) {
  'use strict';

  var MACHINES = ['claw', 'spiral'];            // always computed (old behaviour); extra claws: 'claw2', 'claw3', ...
  var MACHINE_LABEL = { claw: 'Claw machine', spiral: 'Spiral machine' };
  function kind(m) { return /^spiral/.test(String(m)) ? 'spiral' : 'claw'; }
  function validMachine(m) { return /^(claw([2-9]|[1-9]\d)?|spiral)$/.test(String(m)); }
  function clawNo(m) { return m === 'claw' ? 1 : parseInt(String(m).slice(4), 10) || 1; }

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

  // ---------- locations ----------
  // Settings that belong to one location (each place has its own prices, owner % and period dates).
  // Everything else in state.settings (restock plan, buy costs, target) is shared by all locations.
  var LOC_KEYS = ['firstPeriodStart', 'playPriceClaw', 'playPriceSpiral', 'ownerPctClaw', 'ownerPctSpiral', 'clawToyFee', 'clawPlaysPerWin', 'spiralToyCost'];
  var OLD_DEFAULT_NAME = 'Samgyupsal Place';
  var FIRST_LOC_NAME = 'Samgyupsal (rename me)';
  var ALLEN_LOAD = { 'Regular bear': 8, 'Care bear': 4, 'Fluffy ball': 3, 'Labubu': 4, 'Labubu box': 4, 'Wonder egg': 6, 'Keromi': 2, 'Squish': 2 };
  var ALLEN_TYPES = ['Fluffy ball', 'Wonder egg', 'Keromi', 'Squish'];

  // Samgyupsal 2nd claw machine (Dec 2, 2026): 31 toys. Applied only when Laarni taps "Add it" (or for new installs).
  var CHEAP_TOYS = ['Gum drop', 'King Joy'];
  var CLAW2_LOAD = { 'Regular bear': 10, 'Care bear': 3, 'Labubu box': 4, 'Kitty chain': 2, 'Keromi box': 2, 'Squish': 2, 'Gum drop': 4, 'King Joy': 4 };
  var CLAW2_TYPES = ['Kitty chain', 'Gum drop', 'King Joy', 'Squish'];
  function nextClawId(loc) { for (var i = 2; i < 100; i++) if (loc.machines.indexOf('claw' + i) < 0) return 'claw' + i; return 'claw99'; }
  function samgyupsalLoc(state) {
    var l = (state.locations || []).filter(function (x) { return /samgyup/i.test(x.name); })[0];
    return l || (state.locations || []).filter(function (x) { return x.id === 'loc1'; })[0] || (state.locations || [])[0];
  }
  function claw2Pending(state) { var f = state.flags || {}; return !f.claw2Added && !f.claw2Dismissed && !!samgyupsalLoc(state); }
  function addSamgyupsalClaw2(state) {
    state.flags = state.flags || {};
    if (state.flags.claw2Added) return null;
    var loc = samgyupsalLoc(state); if (!loc) return null;
    state.flags.claw2Added = true;
    if (state.entries.some(function (e) { return e.id === 'samg-claw2-load-20261202'; })) return null;
    var id = nextClawId(loc);
    loc.machines.splice(loc.machines.indexOf('claw') + 1, 0, id);
    loc.machineCfg = loc.machineCfg || {};
    loc.machineCfg[id] = { name: 'Claw machine 2', playPrice: 10, playsPerWin: 15 };
    if (!loc.machineCfg.claw) loc.machineCfg.claw = {};
    if (!loc.machineCfg.claw.name) loc.machineCfg.claw.name = 'Claw machine 1';
    CLAW2_TYPES.forEach(function (t) { if (state.toyTypes.indexOf(t) < 0) state.toyTypes.push(t); });
    state.settings.toyFees = state.settings.toyFees || {};
    CHEAP_TOYS.forEach(function (t) { if (state.settings.toyFees[t] === undefined) state.settings.toyFees[t] = 10; });
    state.entries.push({ id: 'samg-claw2-load-20261202', created: Date.parse('2026-12-02T17:00:00+08:00'), kind: 'load', machine: id, loc: loc.id,
      date: '2026-12-02', items: Object.assign({}, CLAW2_LOAD), note: 'First load (2nd claw machine)' });
    return id;
  }

  function pick(o, keys) { var r = {}; keys.forEach(function (k) { if (o && o[k] !== undefined) r[k] = o[k]; }); return r; }
  function newLocation(name, opt) {
    opt = opt || {};
    return {
      id: opt.id || ('L' + uid()), name: name || 'New location',
      machines: opt.machines || ['claw'], shareWithOwner: !!opt.share,
      settings: Object.assign(pick(DEFAULT_SETTINGS, LOC_KEYS), opt.settings || {})
    };
  }
  function findLoc(state, id) { var l = (state.locations || []).filter(function (x) { return x.id === id; })[0]; return l || (state.locations || [])[0]; }

  // One-time update (Dec 1, 2026): second location Allen One Store with its first toy load.
  function addAllenOneStore(state) {
    state.flags = state.flags || {};
    if (state.flags.allenOneStore) return false;
    state.flags.allenOneStore = true;
    if (state.locations.some(function (l) { return /allen\s*one/i.test(l.name); })) return false;
    var id = state.locations.some(function (l) { return l.id === 'loc2'; }) ? 'L' + uid() : 'loc2';
    state.locations.push(newLocation('Allen One Store', { id: id, machines: ['claw'], share: false,
      settings: { firstPeriodStart: '2026-12-01', playPriceClaw: 10, ownerPctClaw: 20, clawToyFee: 30, clawPlaysPerWin: 15 } }));
    ALLEN_TYPES.forEach(function (t) { if (state.toyTypes.indexOf(t) < 0) state.toyTypes.push(t); });
    state.entries.push({ id: 'allen-load-20261201', created: Date.parse('2026-12-01T20:00:00+08:00'), kind: 'load', machine: 'claw', loc: id,
      date: '2026-12-01', items: Object.assign({}, ALLEN_LOAD), note: 'First load (Allen One Store)' });
    return true;
  }

  var _n = 0;
  function uid() { return 'e' + Date.now().toString(36) + (_n++).toString(36) + Math.random().toString(36).slice(2, 6); }

  function seedState() {
    var t0 = Date.parse('2026-12-01T12:00:00+08:00');
    var k = 0;
    function e(o) { o.id = 'seed' + (k++); o.created = t0 + k; return o; }
    var st = {
      version: 2,
      settings: Object.assign({}, DEFAULT_SETTINGS),
      toyTypes: DEFAULT_TOY_TYPES.slice(),
      locations: [newLocation(FIRST_LOC_NAME, { id: 'loc1', machines: ['claw', 'spiral'], share: true, settings: pick(DEFAULT_SETTINGS, LOC_KEYS) })],
      entries: [
        e({ kind: 'load', machine: 'claw', date: '2026-11-27', items: { 'Labubu': 5, 'Labubu box': 3, 'Care bear': 5, 'Keromi box': 3, 'Regular bear': 8, 'Surprise egg': 10 }, note: 'First load' }),
        e({ kind: 'load', machine: 'claw', date: '2026-11-28', items: { 'Keromi box': 4 }, note: '' }),
        e({ kind: 'load', machine: 'claw', date: '2026-12-01', items: { 'Regular bear': 3, 'Surprise egg': 2 }, note: '' }),
        e({ kind: 'sale', machine: 'claw', date: '2026-12-01', amount: 1740, note: 'Total sales since Nov 27' })
      ]
    };
    st.entries.forEach(function (x) { x.loc = 'loc1'; });
    addAllenOneStore(st);
    st.settings.toyFees = { 'Gum drop': 10, 'King Joy': 10 }; st.flags.cheapToyFees = true;
    addSamgyupsalClaw2(st);
    return st;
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

  function cfgOf(s, m) { return (s && s.machineCfg && s.machineCfg[m]) || {}; }
  // Price per play: extra claw machines can have their own price (falls back to the location's claw price).
  function playPrice(s, m) {
    if (kind(m) === 'spiral') return num(s.playPriceSpiral, 10) || 10;
    var c = cfgOf(s, m);
    return (m !== 'claw' && num(c.playPrice) > 0 ? num(c.playPrice) : num(s.playPriceClaw, 10)) || 10;
  }
  function playsPerWin(s, m) {
    var c = cfgOf(s, m);
    return (m !== 'claw' && num(c.playsPerWin) > 0 ? num(c.playsPerWin) : num(s.clawPlaysPerWin, 15)) || 15;
  }
  function ownerPct(s, m) { return num(kind(m) === 'claw' ? s.ownerPctClaw : s.ownerPctSpiral); }
  // Toy fee for one toy type: per-toy override (Settings → Toy types), else the location's claw toy fee.
  function toyFee(s, type) {
    var f = s && s.toyFees;
    if (f && f[type] !== undefined && f[type] !== null && f[type] !== '' && isFinite(Number(f[type]))) return Number(f[type]);
    return num(s.clawToyFee);
  }
  function machineName(s, m) {
    var c = cfgOf(s, m);
    if (c.name) return String(c.name);
    if (kind(m) === 'spiral') return MACHINE_LABEL.spiral;
    var list = (s && s.machineList) || [];
    var claws = list.filter(function (x) { return kind(x) === 'claw'; });
    if (m === 'claw' && claws.length <= 1) return MACHINE_LABEL.claw;
    return 'Claw machine ' + clawNo(m);
  }

  // Money split for one machine. Claw: sum of each won toy's fee (wonMap) or toysWon × location fee.
  function settle(machine, sales, toysWon, s, wonMap) {
    var toyFeeTotal;
    if (kind(machine) === 'claw') {
      if (wonMap) { toyFeeTotal = 0; for (var t in wonMap) toyFeeTotal += num(wonMap[t]) * toyFee(s, t); }
      else toyFeeTotal = toysWon * num(s.clawToyFee);
    } else toyFeeTotal = (sales / playPrice(s, 'spiral')) * num(s.spiralToyCost);
    var toyFee_ = toyFeeTotal;
    var net = sales - toyFee_;
    var owner = net > 0 ? net * ownerPct(s, machine) / 100 : 0;
    return { sales: round2(sales), toyFee: round2(toyFee_), net: round2(net), owner: round2(owner), mine: round2(net - owner) };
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

    function estWins(p) { return kind(machine) === 'claw' ? Math.round(p / playsPerWin(s, machine)) : Math.round(p); }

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
    var money = settle(machine, sales, wonTotal, s, won);
    // claw: when nothing counted, toys won guess = plays / playsPerWin
    var payoutPct = sales > 0 ? money.toyFee / sales * 100 : 0;
    return Object.assign(money, {
      machine: machine, plays: round2(plays), loaded: loaded, startStock: startStock, available: available,
      won: won, wonTotal: wonTotal, remaining: remaining, remainingTotal: sumMap(remaining),
      estimated: estimated, countDate: countDate, payoutPct: round2(payoutPct),
      exactWinsGuess: kind(machine) === 'claw' ? round2(plays / playsPerWin(s, machine)) : round2(plays)
    });
  }

  function combine(list) {
    var o = { sales: 0, toyFee: 0, net: 0, owner: 0, mine: 0, remainingTotal: 0, wonTotal: 0, estimated: false };
    list.forEach(function (a) {
      ['sales', 'toyFee', 'net', 'owner', 'mine'].forEach(function (k) { o[k] = round2(o[k] + a[k]); });
      o.remainingTotal += a.remainingTotal; o.wonTotal += a.wonTotal; o.estimated = o.estimated || a.estimated;
    });
    return o;
  }
  // Machines to compute: claw + spiral always, plus the location's extra machines and any found in entries.
  function machineList(state) {
    var out = MACHINES.slice();
    ((state.location && state.location.machines) || []).concat((state.entries || []).map(function (e) { return e.machine; }))
      .forEach(function (m) { if (validMachine(m) && out.indexOf(m) < 0) out.push(m); });
    return out;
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
    var ml = machineList(state), stock = {};
    ml.forEach(function (m) { stock[m] = {}; });
    periods.forEach(function (p) {
      p.machines = {};
      ml.forEach(function (m) {
        var r = machinePeriod(m, p.list, stock[m], s);
        p.machines[m] = r;
        stock[m] = clone(r.remaining);
      });
      p.total = combine(ml.map(function (m) { return p.machines[m]; }));
    });
    return { settings: s, periods: periods, current: periods[periods.length - 1] };
  }

  // Inventory strategy per machine + toy type.
  function inventoryPlan(state, today) {
    today = today || todayStr();
    var c = computePeriods(state), s = c.settings;
    var lead = num(s.leadTimeDays), safety = num(s.safetyDays), every = num(s.restockEveryDays);
    var out = {}, summary = {};
    machineList(state).forEach(function (m) {
      var wonAll = {}, firstLoad = {}, estimated = false;
      c.periods.forEach(function (p) {
        addInto(wonAll, p.machines[m].won);
        if (p.machines[m].estimated && p.machines[m].wonTotal > 0) estimated = true;
        p.list.forEach(function (e) {
          if (e.machine === m && e.kind === 'load') for (var k in (e.items || {})) if (!firstLoad[k] || e.date < firstLoad[k]) firstLoad[k] = e.date;
        });
      });
      var remaining = c.current.machines[m].remaining;
      var cost = num(kind(m) === 'claw' ? s.buyCostClaw : s.buyCostSpiral);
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

  // Checks a saved state / backup and upgrades old (v1, single-location) data without losing anything:
  // the old data becomes the first location; every old entry is assigned to it.
  function validateState(o) {
    if (!o || typeof o !== 'object' || !Array.isArray(o.entries)) throw new Error('Not a Claw Tracker backup file.');
    var rawName = o.settings && typeof o.settings.locationName === 'string' ? o.settings.locationName.trim() : '';
    o.settings = Object.assign({}, DEFAULT_SETTINGS, o.settings || {});
    o.toyTypes = Array.isArray(o.toyTypes) && o.toyTypes.length ? o.toyTypes : DEFAULT_TOY_TYPES.slice();
    if (!Array.isArray(o.locations) || !o.locations.length) {
      var name = rawName && rawName !== OLD_DEFAULT_NAME ? rawName : FIRST_LOC_NAME;
      o.locations = [newLocation(name, { id: 'loc1', machines: ['claw', 'spiral'], share: true, settings: pick(o.settings, LOC_KEYS) })];
    }
    var seen = {};
    o.locations.forEach(function (l, i) {
      if (!l.id || seen[l.id]) l.id = 'L' + uid();
      seen[l.id] = true;
      l.name = String(l.name || ('Location ' + (i + 1))).trim() || ('Location ' + (i + 1));
      l.machines = (Array.isArray(l.machines) ? l.machines : MACHINES).filter(function (m, j, a) { return validMachine(m) && a.indexOf(m) === j; });
      if (!l.machines.some(function (m) { return kind(m) === 'claw'; })) l.machines.unshift('claw');
      l.machineCfg = l.machineCfg && typeof l.machineCfg === 'object' ? l.machineCfg : {};
      l.shareWithOwner = !!l.shareWithOwner;
      l.settings = Object.assign(pick(o.settings, LOC_KEYS), l.settings || {});
    });
    // Per-toy fees (v1.3). Old data had none = every toy uses the location fee, so nothing changes for it.
    o.settings.toyFees = o.settings.toyFees && typeof o.settings.toyFees === 'object' ? Object.assign({}, o.settings.toyFees) : {};
    o.flags = o.flags || {};
    if (!o.flags.cheapToyFees) {
      o.flags.cheapToyFees = true;
      CHEAP_TOYS.forEach(function (t) { if (o.settings.toyFees[t] === undefined) o.settings.toyFees[t] = 10; });
    }
    var first = o.locations[0].id;
    o.entries.forEach(function (e) {
      if (!e.id) e.id = uid();
      if (!e.date || !/^\d{4}-\d{2}-\d{2}$/.test(e.date)) throw new Error('Bad date in backup.');
      if (['sale', 'load', 'count', 'settlement'].indexOf(e.kind) < 0) throw new Error('Unknown entry type: ' + e.kind);
      if (!e.loc || !seen[e.loc]) e.loc = first;
      if (e.kind !== 'settlement' && !validMachine(e.machine)) e.machine = 'claw';
    });
    o.version = 2;
    return o;
  }

  // The data of one location, shaped like the old single-location state, so all the math above works unchanged.
  function locState(state, id) {
    var loc = findLoc(state, id);
    return {
      version: state.version, location: loc, toyTypes: state.toyTypes,
      settings: Object.assign({}, DEFAULT_SETTINGS, state.settings || {}, loc.settings || {}, { locationName: loc.name, machineCfg: loc.machineCfg || {}, machineList: (loc.machines || []).slice() }),
      entries: (state.entries || []).filter(function (e) { return e.loc === loc.id; })
    };
  }

  // Current period of every location + grand totals (money only; each owner is still paid per location).
  function overview(state) {
    var list = (state.locations || []).map(function (l) {
      var c = computePeriods(locState(state, l.id));
      return { location: l, current: c.current, total: c.current.total, settings: c.settings };
    });
    var total = { sales: 0, toyFee: 0, net: 0, owner: 0, mine: 0, wonTotal: 0, remainingTotal: 0, estimated: false };
    list.forEach(function (x) {
      ['sales', 'toyFee', 'net', 'owner', 'mine'].forEach(function (k) { total[k] = round2(total[k] + x.total[k]); });
      total.wonTotal += x.total.wonTotal; total.remainingTotal += x.total.remainingTotal;
      total.estimated = total.estimated || (x.total.estimated && x.total.wonTotal > 0);
    });
    return { locations: list, total: total };
  }

  var api = {
    MACHINES: MACHINES, MACHINE_LABEL: MACHINE_LABEL, DEFAULT_SETTINGS: DEFAULT_SETTINGS, DEFAULT_TOY_TYPES: DEFAULT_TOY_TYPES,
    seedState: seedState, settle: settle, distribute: distribute, machinePeriod: machinePeriod,
    computePeriods: computePeriods, inventoryPlan: inventoryPlan, validateState: validateState,
    LOC_KEYS: LOC_KEYS, FIRST_LOC_NAME: FIRST_LOC_NAME, ALLEN_LOAD: ALLEN_LOAD, newLocation: newLocation, findLoc: findLoc,
    addAllenOneStore: addAllenOneStore, locState: locState, overview: overview,
    kind: kind, validMachine: validMachine, playPrice: playPrice, playsPerWin: playsPerWin, toyFee: toyFee, machineName: machineName,
    machineList: machineList, nextClawId: nextClawId, CLAW2_LOAD: CLAW2_LOAD, claw2Pending: claw2Pending, addSamgyupsalClaw2: addSamgyupsalClaw2,
    todayStr: todayStr, addDays: addDays, daysBetween: daysBetween, uid: uid, sumMap: sumMap, round2: round2
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ClawCalc = api;
})(this);
