/* Claw Tracker - live sharing with the restaurant owner (no accounts).
 * Laarni's phone writes a signed copy of the data to a free public text store (textdb.dev)
 * under a long random id. The owner link carries that id plus a public key, so the owner view
 * can check the numbers really came from Laarni's app (anyone else writing there is detected).
 * Works in the browser (window.ClawSync) and Node 18+ (require) for tests. */
(function (root) {
  'use strict';

  var API = 'https://textdb.dev/api/data/';
  var APP = 'claw-tracker';
  var subtle = (typeof crypto !== 'undefined' && crypto.subtle) ? crypto.subtle : null;
  var ALG = { name: 'ECDSA', namedCurve: 'P-256' }, SIG = { name: 'ECDSA', hash: 'SHA-256' };

  function b64u(buf) {
    var bytes = new Uint8Array(buf), s = '';
    for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function unb64u(str) {
    str = String(str).replace(/-/g, '+').replace(/_/g, '/');
    while (str.length % 4) str += '=';
    var s = atob(str), out = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  }
  function utf8(str) { return new TextEncoder().encode(str); }

  // Long random id = the "password" of the shared copy. 128 bits, never hardcoded.
  function newId() {
    var b = new Uint8Array(16); crypto.getRandomValues(b);
    return 'claw-' + Array.prototype.map.call(b, function (x) { return (x < 16 ? '0' : '') + x.toString(16); }).join('');
  }
  function validId(id) { return /^claw-[0-9a-f]{32}$/.test(String(id || '')); }

  function canSign() { return !!subtle; }
  function genKeys() {
    if (!subtle) return Promise.resolve(null);
    return subtle.generateKey(ALG, true, ['sign', 'verify']).then(function (kp) {
      return Promise.all([subtle.exportKey('jwk', kp.privateKey), subtle.exportKey('raw', kp.publicKey)]);
    }).then(function (r) { return { priv: r[0], pub: b64u(r[1]) }; });
  }
  function sign(privJwk, text) {
    if (!subtle || !privJwk) return Promise.resolve(null);
    return subtle.importKey('jwk', privJwk, ALG, false, ['sign'])
      .then(function (k) { return subtle.sign(SIG, k, utf8(text)); }).then(b64u);
  }
  function verify(pub, text, sig) {
    if (!subtle) return Promise.resolve(false);
    return subtle.importKey('raw', unb64u(pub), ALG, false, ['verify'])
      .then(function (k) { return subtle.verify(SIG, k, unb64u(sig), utf8(text)); })
      .catch(function () { return false; });
  }

  // Only the business data is shared, never the sync keys, and only locations marked "Include in owner link".
  function publicData(state) {
    if (!Array.isArray(state.locations)) return { version: state.version || 1, settings: state.settings, toyTypes: state.toyTypes, entries: state.entries };
    var locs = state.locations.filter(function (l) { return l.shareWithOwner; });
    var ids = locs.map(function (l) { return l.id; });
    return {
      version: state.version, settings: state.settings, toyTypes: state.toyTypes, locations: locs,
      entries: state.entries.filter(function (e) { return ids.indexOf(e.loc) >= 0; })
    };
  }

  // Envelope stored online. `data` is a JSON string so the signature covers exact bytes.
  function buildPayload(state, sync, now) {
    var data = JSON.stringify(publicData(state));
    var updatedAt = new Date(now || Date.now()).toISOString();
    var signed = updatedAt + '\n' + data;
    return sign(sync && sync.priv, signed).then(function (sig) {
      var o = { app: APP, v: 1, updatedAt: updatedAt, data: data };
      if (sig) o.sig = sig;
      return JSON.stringify(o);
    });
  }
  function stoppedPayload(now) { return JSON.stringify({ app: APP, v: 1, stopped: true, updatedAt: new Date(now || Date.now()).toISOString() }); }

  function err(code, msg) { var e = new Error(msg || code); e.code = code; return e; }

  // -> Promise<{ data, updatedAt, verified }>; rejects with e.code in
  // empty | stopped | bad | unverified
  function parsePayload(text, pub) {
    return Promise.resolve().then(function () {
      text = String(text == null ? '' : text).trim();
      if (!text || text === '""') throw err('empty', 'Nothing shared at this link yet.');
      var o;
      try { o = JSON.parse(text); } catch (e) { throw err('bad', 'The shared data is unreadable.'); }
      if (typeof o === 'string') { try { o = JSON.parse(o); } catch (e) { throw err('bad', 'The shared data is unreadable.'); } }
      if (!o || o.app !== APP) throw err('bad', 'This link does not hold Claw Tracker data.');
      if (o.stopped) throw err('stopped', 'Sharing was stopped.');
      if (typeof o.data !== 'string') throw err('bad', 'The shared data is unreadable.');
      var check = pub ? (o.sig ? verify(pub, o.updatedAt + '\n' + o.data, o.sig) : Promise.resolve(false)) : Promise.resolve(null);
      return check.then(function (ok) {
        if (pub && !ok) throw err('unverified', 'These numbers could not be verified as coming from the operator\'s app.');
        var d;
        try { d = JSON.parse(o.data); } catch (e) { throw err('bad', 'The shared data is unreadable.'); }
        if (!d || !Array.isArray(d.entries)) throw err('bad', 'The shared data is unreadable.');
        return { data: d, updatedAt: o.updatedAt, verified: ok === true };
      });
    });
  }

  function ownerLink(base, sync) {
    base = String(base).split('#')[0].split('?')[0];
    return base + '#owner=' + sync.id + (sync.pub ? '&k=' + sync.pub : '');
  }
  function parseOwnerHash(hash) {
    var m = /(?:^|[#&\/])owner=([A-Za-z0-9_-]+)/.exec(hash || '');
    if (!m) return null;
    var k = /[&?]k=([A-Za-z0-9_-]+)/.exec(hash);
    return { id: m[1], pub: k ? k[1] : null, valid: validId(m[1]) };
  }

  function push(id, body, fetchFn) {
    if (!validId(id)) return Promise.reject(err('bad', 'Bad share id'));
    // Exactly "text/plain" (no charset): a CORS "simple" request, and what textdb.dev expects.
    return (fetchFn || fetch)(API + id, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: body, cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw err('http', 'Upload failed (' + r.status + ')'); return true; });
  }
  function pull(id, fetchFn) {
    return (fetchFn || fetch)(API + id, { method: 'GET', cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw err('http', 'Download failed (' + r.status + ')'); return r.text(); });
  }

  var api = {
    API: API, newId: newId, validId: validId, canSign: canSign, genKeys: genKeys, sign: sign, verify: verify,
    publicData: publicData, buildPayload: buildPayload, stoppedPayload: stoppedPayload, parsePayload: parsePayload,
    ownerLink: ownerLink, parseOwnerHash: parseOwnerHash, push: push, pull: pull
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ClawSync = api;
})(this);
