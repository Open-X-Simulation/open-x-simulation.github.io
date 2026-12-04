/* Behaviour of the pages behind the home page: contribute.html, login.html, portal.html. */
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
      body = atlas(dpr, '#7fb0ff'); head = atlas(dpr, '#eaf2ff');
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

  // ── Contribute: the application form ──
  // Without a key the form writes an email in the visitor's own mail app. With a Web3Forms access key
  // (web3forms.com, created for the project address) it is sent straight to that address instead, and the
  // mail app is only the fallback when sending fails.
  var FORM_KEY = '';
  var apply = $('applyForm');
  if (apply) {
    var err = $('applyErr'), note = $('applyNote'), done = $('applyDone'), btn = apply.querySelector('[type=submit]');
    var v = function (n) { return (apply.elements[n].value || '').trim(); };
    var fail = function (el, msg) { el.setAttribute('aria-invalid', 'true'); err.textContent = msg; err.hidden = false; note.hidden = true; el.focus(); };
    var mailto = function () {
      var body = [
        'Name: ' + v('name'),
        'Lab / institution: ' + v('lab'),
        'Simulator(s): ' + v('sim'),
        'Robots / embodiments: ' + v('robots'),
        'Rough data size: ' + v('size'),
        'Task types and notes:', v('notes'), ''
      ].join('\n');
      window.location.href = 'mailto:' + CONTACT_EMAIL + '?subject=' + encodeURIComponent('[OXS] Application to contribute: ' + v('lab')) +
        '&body=' + encodeURIComponent(body);
    };
    if (FORM_KEY) {
      apply.classList.add('direct');
      btn.textContent = 'Send →';
      note.textContent = 'Goes straight to the OXS team. We reply by email.';
    }
    apply.addEventListener('submit', function (ev) {
      ev.preventDefault();
      if (btn.disabled) return;
      var email = apply.elements.email, lab = apply.elements.lab;
      email.setAttribute('aria-invalid', 'false'); lab.setAttribute('aria-invalid', 'false');
      err.hidden = true; note.hidden = false;
      if (FORM_KEY && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v('email'))) { fail(email, 'Please give an email address we can reply to.'); return; }
      if (!v('lab')) { fail(lab, 'Please tell us your lab or institution.'); return; }
      if (!FORM_KEY) { mailto(); return; }
      if (apply.elements.botcheck.checked) return;
      var label = btn.textContent;
      btn.disabled = true; btn.textContent = 'Sending…';
      var back = function () {
        btn.disabled = false; btn.textContent = label;
        note.textContent = 'Could not send from this page, so your mail app was opened with the details instead. Or write to ' + CONTACT_EMAIL + '.';
        mailto();
      };
      var ctl = window.AbortController ? new AbortController() : null;
      var timer = window.setTimeout(function () { if (ctl) ctl.abort(); }, 12000);
      window.fetch('https://api.web3forms.com/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
        signal: ctl ? ctl.signal : undefined,
        body: JSON.stringify({
          access_key: FORM_KEY,
          subject: '[OXS] Application to contribute: ' + v('lab'),
          from_name: 'OXS contribute form',
          name: v('name'),
          email: v('email'),
          lab: v('lab'),
          simulators: v('sim'),
          robots: v('robots'),
          data_size: v('size'),
          notes: v('notes')
        })
      }).then(function (r) { return r.json(); }).then(function (j) {
        window.clearTimeout(timer);
        if (!j || String(j.success) !== 'true') { back(); return; }
        $('applyDoneMail').textContent = v('email');
        apply.hidden = true; done.hidden = false;
      }).catch(function () { window.clearTimeout(timer); back(); });
    });
  }

  // ── Sign in ──
  var auth = window.OXS_AUTH, signin = $('signin');
  if (signin && auth) {
    if (auth.session()) { go('portal.html', true); return; }
    var note = $('previewNote'); if (note) note.hidden = !auth.demo;
    var pw = signin.elements.password, tog = $('pwToggle'), serr = $('signinErr'), btn = signin.querySelector('[type=submit]');
    tog.addEventListener('click', function () {
      var show = pw.type === 'password';
      pw.type = show ? 'text' : 'password'; tog.textContent = show ? 'Hide' : 'Show';
      tog.setAttribute('aria-pressed', show ? 'true' : 'false');
    });
    signin.addEventListener('submit', function (ev) {
      ev.preventDefault();
      serr.hidden = true; btn.disabled = true; btn.textContent = 'Signing in…';
      auth.signIn(signin.elements.email.value.trim(), pw.value).then(function () {
        go('portal.html');
      }, function (e) {
        serr.textContent = e.message; serr.hidden = false;
        btn.disabled = false; btn.textContent = 'Sign in';
      });
    });
  }

  // ── Portal: for signed-in contributors only ──
  var portal = $('portal');
  if (portal && auth) {
    var s = auth.session();
    if (!s) { go('login.html', true); return; }
    $('who').textContent = s.email;
    portal.hidden = false;
    $('signOut').addEventListener('click', function () { auth.signOut(); go('login.html'); });
  }
})();
