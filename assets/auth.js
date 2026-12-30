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
  // opt.api: another service of ours that takes the same session (assets/upload.js).
  function request(path, opt) {
    opt = opt || {};
    var s = read();
    if (!s || !s.token) return Promise.reject(new Error('signed_out'));
    var headers = { Authorization: 'Bearer ' + s.token };
    if (opt.body) headers['Content-Type'] = 'application/json';
    return window.fetch((opt.api || API) + path, { method: opt.method || 'GET', headers: headers, body: opt.body ? JSON.stringify(opt.body) : undefined, cache: 'no-store' })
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

  // ── the row of stages on the home page ──
  // Its markup lights the stage that is open as this is written; the service knows the dates, so what it says wins:
  // a stage is lit while it is open and the others wait, and under each stands its time.
  var heroStages = document.querySelector('.hero-stages'), heroSaid = null;
  function heroPaint() {
    if (!heroSaid) return;
    var T = window.OXS_T || function (k, f) { return f; }, P = window.OXS_PREFS || {};
    var day = P.date, dm = P.dayMonth, span = P.range, fbAll = P.stageDates || {};
    heroSaid.forEach(function (st) {
      var li = heroStages.querySelector('[data-stage="' + st.key + '"]'), when = li && li.querySelector('em');
      if (!li) return;
      li.classList.toggle('on', st.state === 'open');
      if (st.state === 'open') li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current');
      if (!when) return;
      var fb = fbAll[st.key] || {}, opensIso = st.opens || fb.opens || '', closesIso = st.closes || fb.closes || '';
      var closesShort = dm && closesIso ? dm(closesIso) : (day && closesIso ? day(closesIso) : '');
      var opensFull = day && opensIso ? day(opensIso) : '';
      when.removeAttribute('data-i18n');     // from here on this script writes the line, in whichever language is chosen
      when.textContent = st.state === 'open' ? (closesShort ? T('hero.openuntil', 'Open now – {date}', { date: closesShort }) : T('hero.open', 'Open now'))
        : st.state === 'closed' ? T('hero.closed', 'Closed')
        : opensIso && closesIso && span ? span(opensIso, closesIso)
        : opensFull ? T('hero.opens', 'Opens {date}', { date: opensFull }) : T('hero.tba', 'To be announced');
    });
  }
  if (heroStages && window.fetch) {
    call('/stages').then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
      if (!j || !j.stages || !j.stages.length) return;
      heroSaid = j.stages; heroPaint();
      document.addEventListener('oxs:lang', heroPaint);
    }).catch(function () {});
  }

  // ── the nav ──
  // The markup of the home and sign-in pages shows "Login · currently unavailable". Once sign-in is open it becomes
  // a link: Login (on the sign-in page itself, where that would lead nowhere, Home). For somebody who is signed in
  // their picture stands there instead (the first letter of their name until it has loaded, or when the account has
  // none). The picture leads to the portal, and pointing at it, or reaching it with the keyboard, opens a menu with
  // their pages and Log out. The signed-in pages carry those links in their markup (Portal · Profile · Admin ·
  // Sign out); there the same elements are moved into the menu, so their ids and what listens to them stay.
  function account(who, items) {
    var box = document.createElement('div'), pic = document.createElement('a'), letter = document.createElement('i');
    var menu = document.createElement('div'), list = document.createElement('div'), head = document.createElement('p');
    box.className = 'nav-me'; pic.className = 'nav-me-pic'; menu.className = 'me-menu'; list.className = 'me-list'; head.className = 'me-who';
    pic.href = 'portal.html';
    pic.setAttribute('data-i18n-attr', 'aria-label:nav.account');       // prefs.js keeps it in the visitor's language
    pic.setAttribute('aria-label', T('nav.account', 'Your account'));
    letter.textContent = String(who.name || who.login || '?').charAt(0).toUpperCase();
    letter.setAttribute('aria-hidden', 'true');
    pic.appendChild(letter);
    if (who.avatar && /^https:\/\//.test(who.avatar)) {
      var img = document.createElement('img');
      img.alt = ''; img.hidden = true; img.referrerPolicy = 'no-referrer';
      img.addEventListener('load', function () { img.hidden = false; letter.hidden = true; });
      img.src = who.avatar;
      pic.appendChild(img);
    }
    head.textContent = who.name || who.login || '';
    head.setAttribute('translate', 'no');                               // a name stays as it is written when a browser translates the page
    if (who.login && who.name) { var small = document.createElement('small'); small.textContent = who.login; head.appendChild(small); }
    if (head.textContent) list.appendChild(head);
    items.forEach(function (n) { list.appendChild(n); });
    menu.appendChild(list); box.appendChild(pic); box.appendChild(menu);
    return box;
  }
  function pages(who) {
    var list = [entry('portal.html', 'nav.portal', 'Submission'), entry('profile.html', 'nav.profile', 'Profile')];
    if (who.role) list.push(entry('admin.html', 'nav.admin', 'Admin'));         // the organising team
    return list;
  }
  function entry(href, key, fallback) {
    var a = document.createElement('a');
    a.href = href; a.setAttribute('data-i18n', key); a.textContent = T(key, fallback);
    if (new RegExp('(^|/)' + href.replace('.html', '') + '(\\.html)?$').test(window.location.pathname)) a.setAttribute('aria-current', 'page');
    return a;
  }
  var off = document.querySelector('[data-auth-nav]');
  var inside = read();
  if (inside && !inside.token) inside = null;
  if (off && OPEN) {
    if (inside) {
      var who = inside.user || {}, out = document.createElement('button');
      out.type = 'button'; out.setAttribute('data-i18n', 'nav.signout'); out.textContent = T('nav.signout', 'Log out');
      out.addEventListener('click', function () { out.disabled = true; signOut().then(function () { window.location.href = 'index.html'; }); });
      off.parentNode.replaceChild(account(who, pages(who).concat(out)), off);
    } else {
      var a = document.createElement('a');
      var here = /(^|\/)login(\.html)?$/.test(window.location.pathname);
      var key = here ? 'nav.home' : 'nav.login';
      a.className = 'nav-cta';
      a.href = here ? 'index.html' : 'login.html';
      a.setAttribute('data-i18n', key);   // prefs.js keeps it in the visitor's language
      a.textContent = T(key, here ? 'Home' : 'Login');
      off.parentNode.replaceChild(a, off);
    }
  }
  var bar = document.getElementById('signOut');
  if (bar && OPEN && inside && bar.parentNode && /\bnav-links\b/.test(bar.parentNode.className)) {
    // The signed-in pages keep their links in the bar, one click away; the menu repeats them and holds the way out
    // (the page's own button, moved: its id and its listener stay).
    var links = bar.parentNode;
    bar.classList.remove('nav-cta');
    links.appendChild(account(inside.user || {}, pages(inside.user || {}).concat(bar)));
  }
  // Links to pages that open on a day (data-from="2027-01-01", UTC) stay hidden until then, except for the organising team.
  function early() {
    var s = read(), team = !!(s && s.user && s.user.role), today = new Date().toISOString().slice(0, 10);
    Array.prototype.forEach.call(document.querySelectorAll('[data-from]'), function (e) { e.hidden = !team && today < e.getAttribute('data-from'); });
  }
  early(); ready.then(early);
  // Pages for everybody (precheck.html, format.html): what only visitors, or only people who are signed in, find in the nav.
  Array.prototype.forEach.call(document.querySelectorAll(inside ? '[data-guest]' : '[data-member]'), function (e) { e.parentNode.removeChild(e); });

  // A button that invites signing in (the last card of the home page) takes a signed-in visitor straight to the portal.
  var cta = document.querySelector('[data-auth-cta]');
  if (cta && OPEN && inside) {
    cta.href = 'portal.html';
    cta.setAttribute('data-i18n', 'apply.open');
    cta.textContent = T('apply.open', 'Submit an expression of interest →');
  }
})();
