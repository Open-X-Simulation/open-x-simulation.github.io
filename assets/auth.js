/* Contributor session, shared by every page.

   Sign-in goes through GitHub or ModelScope, by way of the sign-in service in backend/ (it holds the client secrets;
   nothing secret lives in this file). API below is that service's address.

   WHILE API IS EMPTY sign-in is switched off: the login page shows its buttons disabled with an "unavailable" note,
   nobody gets a session and the portal stays closed.

   How a sign-in runs:
     1. start() makes a random verifier, keeps it in this tab, and sends the browser to API/login/<provider> with the
        verifier's SHA-256.
     2. After the provider's page the service sends the browser to portal.html#code=<one-time code>
        (or to login.html#error=<reason>).
     3. This file trades code + verifier for a session token and remembers it.
   The pages use OXS_AUTH.open, .ready, .session(), .providers(), .start(), .refresh(), .request(), .signOut()
   and .error. */
(function () {
  'use strict';

  // The sign-in service (backend/), at a name of our own: Cloudflare's *.workers.dev addresses cannot be reached from
  // mainland China. No slash at the end; '' switches sign-in off.
  function T(key, fallback) { return window.OXS_T ? window.OXS_T(key, fallback) : fallback; }   // assets/prefs.js: the visitor's language
  var API = 'https://auth.open-x-simulation.com';
  var OPEN = !!API;
  var KEY = 'oxs.session', PENDING = 'oxs.pending';
  var mem = null;

  // ── what is remembered: { token, user } ──
  function read() {
    if (!OPEN) return null;
    try { var s = window.localStorage.getItem(KEY); if (s) return JSON.parse(s); } catch (e) {}
    return mem;
  }
  function write(v) {
    mem = v;
    try { if (v) window.localStorage.setItem(KEY, JSON.stringify(v)); else window.localStorage.removeItem(KEY); } catch (e) {}
  }

  function call(path, opt) {
    opt = opt || {};
    var headers = {};
    if (opt.token) headers.Authorization = 'Bearer ' + opt.token;
    if (opt.body) headers['Content-Type'] = 'application/json';
    return window.fetch(API + path, { method: opt.body || opt.post ? 'POST' : 'GET', headers: headers, body: opt.body ? JSON.stringify(opt.body) : undefined, cache: 'no-store' });
  }
  function b64url(bytes) {
    var s = '';
    for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return window.btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  // ── coming back from the provider ──
  // The address carries #code=… or #error=…; take it out of the address bar straight away.
  var error = null, code = null;
  var m = /^#(code|error)=([\w-]{1,200})$/.exec(window.location.hash || '');
  if (m) {
    try { window.history.replaceState(null, '', window.location.pathname + window.location.search); } catch (e) {}
    if (m[1] === 'code') code = m[2]; else error = m[2];
  }
  var ready = Promise.resolve();
  if (OPEN && code) {
    var verifier = null;
    try { verifier = window.sessionStorage.getItem(PENDING); window.sessionStorage.removeItem(PENDING); } catch (e) {}
    // without the verifier this tab did not start the sign-in, so the code is not ours to use
    if (!verifier) error = 'expired';
    else {
      ready = call('/session', { body: { code: code, verifier: verifier } }).then(function (r) {
        if (!r.ok) { error = 'expired'; return; }
        return r.json().then(function (j) { write({ token: j.token, user: j.user }); });
      }, function () { error = 'network'; });
    }
  }

  // ── for the pages ──
  // Which providers the service has set up, e.g. ['github', 'modelscope'].
  function providers() {
    if (!OPEN) return Promise.resolve([]);
    return call('/providers').then(function (r) { if (!r.ok) throw new Error('unreachable'); return r.json(); })
      .then(function (j) { return j.providers || []; });
  }
  // Leave for the provider's page.
  function start(provider) {
    if (!OPEN) return Promise.reject(new Error(T('why.notyet', 'Sign-in is not available yet.')));
    if (!window.crypto || !window.crypto.subtle) return Promise.reject(new Error(T('why.nocrypto', 'This browser cannot sign in here.')));
    var v = b64url(window.crypto.getRandomValues(new Uint8Array(32)));
    try { window.sessionStorage.setItem(PENDING, v); }
    catch (e) { return Promise.reject(new Error(T('why.storage', 'Sign-in needs this site to be allowed to store data in the browser.'))); }
    return window.crypto.subtle.digest('SHA-256', new TextEncoder().encode(v)).then(function (d) {
      window.location.href = API + '/login/' + provider + '?challenge=' + b64url(new Uint8Array(d)) +
        '&from=' + encodeURIComponent(window.location.origin);
    });
  }
  // Ask the service who we are. Answers the user, or null once the session is over.
  // If the service cannot be reached, the last known user is answered so that a network hiccup does not sign anyone out.
  function refresh() {
    var s = read();
    if (!s || !s.token) return Promise.resolve(null);
    return call('/me', { token: s.token }).then(function (r) {
      if (r.status === 401) { write(null); return null; }
      if (!r.ok) return s.user || null;
      return r.json().then(function (j) { write({ token: s.token, user: j.user }); return j.user; });
    }, function () { return s.user || null; });
  }
  // A call on behalf of the signed-in visitor. Answers { status, body }; fails with 'signed_out' once the session is over.
  function request(path, opt) {
    opt = opt || {};
    var s = read();
    if (!s || !s.token) return Promise.reject(new Error('signed_out'));
    var headers = { Authorization: 'Bearer ' + s.token };
    if (opt.body) headers['Content-Type'] = 'application/json';
    return window.fetch(API + path, { method: opt.method || 'GET', headers: headers, body: opt.body ? JSON.stringify(opt.body) : undefined, cache: 'no-store' })
      .then(function (r) {
        if (r.status === 401) { write(null); throw new Error('signed_out'); }
        return r.json().then(function (j) { return { status: r.status, body: j }; }, function () { return { status: r.status, body: null }; });
      });
  }
  function signOut() {
    var s = read();
    write(null);
    if (!s || !s.token) return Promise.resolve();
    return call('/logout', { token: s.token, post: true }).then(function () {}, function () {});
  }

  window.OXS_AUTH = {
    open: OPEN, ready: ready, providers: providers, start: start, refresh: refresh, request: request, signOut: signOut,
    session: function () { var s = read(); return s && s.token ? s : null; },
    get error() { return error; },
  };

  // The nav shows "Login · currently unavailable" in the markup. Once sign-in is open it becomes a link: Login, or
  // for somebody who is signed in their picture (the first letter of their name until it has loaded, or when the
  // account has none), which leads to the portal. On the sign-in page itself a Login link would lead to the page
  // one is already on, so there it is the way back: Home.
  var off = document.querySelector('[data-auth-nav]');
  var inside = read();
  if (off && OPEN) {
    var a = document.createElement('a');
    if (inside && inside.token) {
      var who = inside.user || {}, letter = document.createElement('i'), pic = document.createElement('img');
      a.className = 'nav-me'; a.href = 'portal.html';
      a.setAttribute('data-i18n-attr', 'aria-label:nav.portal; title:nav.portal');   // prefs.js keeps both in the visitor's language
      a.setAttribute('aria-label', T('nav.portal', 'Portal')); a.title = T('nav.portal', 'Portal');
      letter.textContent = String(who.name || who.login || '?').charAt(0).toUpperCase();
      letter.setAttribute('aria-hidden', 'true');
      a.appendChild(letter);
      if (who.avatar && /^https:\/\//.test(who.avatar)) {
        pic.alt = ''; pic.hidden = true; pic.referrerPolicy = 'no-referrer';
        pic.addEventListener('load', function () { pic.hidden = false; letter.hidden = true; });
        pic.src = who.avatar;
        a.appendChild(pic);
      }
    } else {
      var here = /(^|\/)login(\.html)?$/.test(window.location.pathname);
      var key = here ? 'nav.home' : 'nav.login';
      a.className = 'nav-cta';
      a.href = here ? 'index.html' : 'login.html';
      a.setAttribute('data-i18n', key);   // prefs.js keeps it in the visitor's language
      a.textContent = T(key, here ? 'Home' : 'Login');
    }
    off.parentNode.replaceChild(a, off);
  }
  // A button that invites signing in (the last card of the home page) takes a signed-in visitor straight to the portal.
  var cta = document.querySelector('[data-auth-cta]');
  if (cta && OPEN && inside) {
    cta.href = 'portal.html';
    cta.setAttribute('data-i18n', 'apply.open');
    cta.textContent = T('apply.open', 'Open the portal →');
  }
})();
