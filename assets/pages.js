/* Behaviour of the pages behind the home page: login.html, portal.html. */
(function () {
  'use strict';

  var CONTACT_EMAIL = 'contact@open-x-simulation.com';
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var $ = function (id) { return document.getElementById(id); };
  // Page changes go through here so that a single-file preview of the site can take them over (window.OXS_NAV).
  function go(url, replace) {
    if (window.OXS_NAV) window.OXS_NAV(url);
    else if (replace) window.location.replace(url);
    else window.location.href = url;
  }

  // ── Nav: gets its backdrop once the page has moved ──
  var nav = $('nav');
  function onScroll() { if (nav) nav.classList.toggle('is-solid', window.scrollY > 24); }
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  // ── Falling code: the texture the globe on the home page is drawn in, as a quiet backdrop ──
  // Every <canvas class="rain"> gets columns of glyphs falling at their own speed, each with a bright head and a fading tail.
  var GLYPHS = '0123456789ABCDEFxyzq+-=/<>:.θτΔ∂';   // same set as assets/globe.js
  var CW = 7, CH = 11;                                // cell size, CSS px
  var FONT = 'ui-monospace,"SF Mono","JetBrains Mono","Cascadia Mono",Menlo,Consolas,"DejaVu Sans Mono",monospace';
  function atlas(dpr, color) {
    var c = document.createElement('canvas'), g = c.getContext('2d');
    c.width = Math.ceil(CW * dpr) * GLYPHS.length; c.height = Math.ceil(CH * dpr);
    g.font = '700 ' + Math.round(CH * dpr * 0.86) + 'px ' + FONT;
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = color;
    for (var i = 0; i < GLYPHS.length; i++) g.fillText(GLYPHS[i], Math.ceil(CW * dpr) * (i + 0.5), c.height * 0.54);
    return c;
  }
  function rain(cv) {
    var g = cv.getContext('2d'), dpr = 1, W = 0, H = 0, rows = 0, cols = [], body, head, on = true, last = 0;
    function column(fresh) {
      var len = 8 + Math.floor(Math.random() * 22);
      return { y: fresh ? Math.random() * (rows + len) : -Math.random() * 12, v: 5 + Math.random() * 11, len: len,
               a: 0.25 + Math.random() * 0.75, seed: Math.floor(Math.random() * 997), idle: Math.random() < 0.3 };
    }
    function size() {
      dpr = Math.min(2, window.devicePixelRatio || 1);
      W = cv.clientWidth; H = cv.clientHeight; if (!W || !H) return;
      cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
      rows = Math.ceil(H / CH);
      var light = document.documentElement.getAttribute('data-theme') === 'light';   // ink on paper in the light theme
      body = atlas(dpr, light ? '#2f66d8' : '#7fb0ff'); head = atlas(dpr, light ? '#0b1f5c' : '#eaf2ff');
      cols = []; for (var i = 0; i < Math.ceil(W / CW); i++) cols.push(column(true));
    }
    function frame(t) {
      if (on && !document.hidden) window.requestAnimationFrame(frame);
      var dt = Math.min(0.1, (t - last) / 1000 || 0); last = t;
      if (!cols.length) { size(); return; }                         // was hidden when the page loaded
      var gw = Math.ceil(CW * dpr), gh = Math.ceil(CH * dpr), flick = Math.floor(t / 420);
      g.clearRect(0, 0, cv.width, cv.height);
      for (var i = 0; i < cols.length; i++) {
        var c = cols[i]; c.y += c.v * dt;
        if (c.y - c.len > rows) { cols[i] = c = column(false); }
        if (c.idle) continue;
        var top = Math.floor(c.y);
        for (var k = 0; k < c.len; k++) {
          var r = top - k; if (r < 0) break; if (r >= rows) continue;
          var f = 1 - k / c.len;
          // which glyph sits in a cell is fixed, apart from the odd one that changes now and then
          var h = (r * 73 + c.seed * 31 + ((r * 7 + c.seed) % 9 === 0 ? flick : 0)) % GLYPHS.length;
          g.globalAlpha = (k === 0 ? 1 : 0.85 * f * f) * c.a;
          g.drawImage(k === 0 ? head : body, h * gw, 0, gw, gh, Math.round(i * CW * dpr), Math.round(r * CH * dpr), gw, gh);
        }
      }
      g.globalAlpha = 1;
    }
    size();
    document.addEventListener('oxs:theme', size);
    var again; window.addEventListener('resize', function () { clearTimeout(again); again = setTimeout(size, 120); });
    if (reduce) { on = false; frame(0); return; }                 // one still frame
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (es) {
        var was = on; on = es[0].isIntersecting;
        if (on && !was) { last = performance.now(); window.requestAnimationFrame(frame); }
      }).observe(cv);
    }
    document.addEventListener('visibilitychange', function () { if (!document.hidden && on) { last = performance.now(); window.requestAnimationFrame(frame); } });
    window.requestAnimationFrame(frame);
  }
  Array.prototype.forEach.call(document.querySelectorAll('canvas.rain'), rain);

  // ── Sign in ──
  var auth = window.OXS_AUTH, signin = $('signin');
  var WHY = {
    denied: 'Sign-in was cancelled.',
    expired: 'That sign-in attempt ran out. Please try again.',
    provider: 'The account provider did not confirm the sign-in. Please try again.',
    unavailable: 'That sign-in option is not available at the moment.',
    browser: 'This browser could not start the sign-in. Please try again.',
    network: 'The sign-in service could not be reached. Check your connection and try again.',
    server: 'Something went wrong on our side. Please try again.'
  };
  function why(code) { var k = WHY[code] ? code : 'server'; return window.OXS_T ? window.OXS_T('why.' + k, WHY[k]) : WHY[k]; }
  if (signin && auth) {
    var serr = $('signinErr'), off = $('signinOff');
    var say = function (msg) { serr.textContent = msg; serr.hidden = !msg; };
    // The page ships with its buttons disabled and the "unavailable" note showing; it comes alive once sign-in is open.
    if (auth.open) {
      auth.ready.then(function () {
        if (auth.session()) { go('portal.html', true); return; }
        if (auth.error) say(why(auth.error));
        return auth.providers().then(function (list) {
          var any = false;
          Array.prototype.forEach.call(signin.querySelectorAll('[data-provider]'), function (b) {
            var on = list.indexOf(b.getAttribute('data-provider')) >= 0;
            b.disabled = !on; any = any || on;
            b.addEventListener('click', function () {
              say(''); b.disabled = true; b.classList.add('is-busy');
              auth.start(b.getAttribute('data-provider')).catch(function (e) { say(e.message); b.disabled = false; b.classList.remove('is-busy'); });
            });
          });
          if (any && off) off.hidden = true;
        }, function () { say(why('network')); });
      });
      // back from the provider's page through the browser's Back button: the buttons must work again
      window.addEventListener('pageshow', function (ev) {
        if (!ev.persisted) return;
        Array.prototype.forEach.call(signin.querySelectorAll('.is-busy'), function (b) { b.disabled = false; b.classList.remove('is-busy'); });
      });
    }
  }

  // ── Portal: for signed-in contributors only ──
  var portal = $('portal');
  if (portal && auth) {
    var VIA = { github: 'GitHub', modelscope: 'ModelScope' };
    var leave = function (why) { go('login.html' + (why ? '#error=' + why : ''), true); };
    if (!auth.open) { leave(); return; }
    auth.ready.then(function () {
      if (auth.error) { leave(auth.error); return; }
      return auth.refresh().then(function (u) {
        if (!u) { leave(); return; }
        $('who').textContent = u.name || u.login;
        $('whoVia').textContent = (VIA[u.provider] || u.provider) + ' · ' + u.login;
        var pic = $('whoPic');
        if (u.avatar && /^https:\/\//.test(u.avatar)) {
          pic.addEventListener('load', function () { pic.hidden = false; });
          pic.referrerPolicy = 'no-referrer'; pic.src = u.avatar;
        }
        if (u.role) $('adminLink').hidden = false;        // the organising team gets a way into admin.html
        portal.hidden = false;
        if (window.OXS_PORTAL) window.OXS_PORTAL(u);      // assets/portal.js: stages and the expression of interest
        $('signOut').addEventListener('click', function () { auth.signOut().then(function () { go('login.html'); }); });
      });
    });
  }
})();
