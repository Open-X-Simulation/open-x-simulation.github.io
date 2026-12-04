(function () {
  'use strict';

  // A reload starts at the top: the hero is a scroll-driven scene, and a restored scroll position would open
  // it half-way through (the globe already a ball). Links to a section (#abstract, #contribute) still work.
  try { if ('scrollRestoration' in history) history.scrollRestoration = 'manual'; } catch (e) {}
  var toTop = function () { if (!location.hash) window.scrollTo(0, 0); };
  toTop();
  window.addEventListener('pageshow', toTop);

  var CONTACT_EMAIL = 'contact@open-x-simulation.com';
  var MAIL_SUBJECT = '[OXS] Joining as a contributor';
  var MAIL_BODY = 'Lab / institution:\nSimulator(s):\nRobots / embodiments:\nRough data size:\nTask types:\n';

  var mail = document.getElementById('mailLink');
  if (mail) {
    mail.href = 'mailto:' + CONTACT_EMAIL + '?subject=' + encodeURIComponent(MAIL_SUBJECT) + '&body=' + encodeURIComponent(MAIL_BODY);
  }

  // ── Nav: gets a backdrop once the hero starts to leave ──
  var nav = document.getElementById('nav'), scene = document.getElementById('scene');
  function onScroll() {
    if (!nav || !scene) return;
    nav.classList.toggle('is-solid', scene.getBoundingClientRect().bottom < window.innerHeight * 0.92);
  }
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  // ── Gallery: a fan of clip cards standing on the globe's horizon ──
  // assets/globe.js calls OXS_FAN(cx, cy, R, t, p) every frame with the globe's resting centre and radius,
  // the time and the scroll progress of the hero (0 .. 1).
  // In units of R, at horizontal distance x from the globe's centre:
  //   the horizon has dropped by   drop(x) = 1 - sqrt(1 - x²)   below the pole
  //   the fan's lower envelope is an arc concentric with it, GAPR further out:  low(x) = 1 - sqrt((1 + GAPR)² - x²)
  //   the fan's upper envelope is the horizon mirrored:  top(x) = H0 + LIFT · drop(x)  above the pole
  // Each card is a separate, nearly upright slab: its inner edge spans the two envelopes, and it grows only a
  // little towards its outer edge (TAPER), so the next card out starts a step taller. Cards are about equally
  // wide on screen, so the tall outer ones read as turned towards the centre. They flow outwards for ever,
  // new ones rising small and faint out of the point where the fan touches the pole.
  // On scroll the globe drops away and the cards run out to both sides; the fan empties from the middle.
  var fan = document.getElementById('fan'), stageEl = document.getElementById('stage');
  var clips = window.OXS_GALLERY || [];
  if (fan && stageEl && clips.length) {
    // Tunables
    var CW = 360, CH = 960;       // card size before mapping (must match .fan-c in the stylesheet); tall, so tall cards stay sharp
    var H0 = 0.085;               // how far the fan's top is above the pole at the centre, in globe radii
    var GAPR = 0.011;             // dark gap between the globe's rim and the fan, in globe radii
    var LIFT = 0.85;              // how much of the horizon's drop is mirrored upwards: 1 = a symmetric X
    var XE = 0.84;                // the fan ends this far from the centre, in globe radii (well past the edge of the screen)
    var W0 = 0.07, W1 = 0.125, XW = 0.6;   // card width at the centre, and from XW outwards, in globe radii
    var BIRTH_X = 0.15, BIRTH_H = 0.36, BIRTH_W = 0.32;   // out to BIRTH_X a card is still growing, from these shares of its height and width
    var FADE0 = 0.012, FADE1 = 0.085;   // and fading in: nothing within FADE0 of the centre, whole from FADE1 (globe radii)
    var TAPER = 0.22;             // 0 = every card a rectangle, 1 = cards join into one continuous band
    var RAD = 0.075;              // corner radius as a share of the card's width on screen
    var CROP = 0.6;               // tall cards: this share (as an exponent) is cropped from the clip, the rest is squeezed
    var STEP = 5;                 // seconds for a card to move on by one place
    var EDGE = 0.6;               // the fan is whole within this share of the half-width; beyond it, the picture breaks up
    var FEATHER = 0.12;           // the clean cards fade out over this much more of the half-width (done before any cell comes loose: see START)
    var PART = 0.42;              // by this much scroll progress every card has run off to the sides

    var drop = function (x) { return 1 - Math.sqrt(1 - x * x); };
    var low = function (x) { return 1 - Math.sqrt((1 + GAPR) * (1 + GAPR) - x * x); };   // below the pole
    // Cards are born small at the pole and grow to full size over the first BIRTH_X: they rise out of a point on the horizon.
    var birth = function (x, k) { var b = Math.min(1, Math.abs(x) / BIRTH_X); return k + (1 - k) * b * b * (3 - 2 * b); };
    var topAt = function (x) { return H0 * birth(x, BIRTH_H) + LIFT * drop(x); };          // above the pole
    var wAt = function (x) { return (W0 + (W1 - W0) * Math.pow(Math.min(1, x / XW), 0.8)) * birth(x, BIRTH_W); };
    // Tabulate "how many cards fit between the centre and x", then invert it.
    var M = 500, TAB = new Float32Array(M + 1), acc = 0, j;
    for (j = 1; j <= M; j++) { acc += (XE / M) / wAt((j - 0.5) / M * XE); TAB[j] = acc; }
    var N = Math.max(3, Math.round(acc)), UNIT = acc / N;             // cards per wing
    var xAt = function (s) {                                          // s: place counted from the centre → x in globe radii
      if (s < 0) return -xAt(-s);                                     // behind the seam: the other side, mirrored
      if (s >= N) return Math.min(0.97, XE + (s - N) * W1);
      var target = s * UNIT, lo = 0, hi = M;
      while (hi - lo > 1) { var mid = (lo + hi) >> 1; if (TAB[mid] < target) lo = mid; else hi = mid; }
      return (lo + (target - TAB[lo]) / Math.max(1e-9, TAB[hi] - TAB[lo])) / M * XE;
    };

    // Both ends of the fan come apart into particles, and the particles are the clips' own pixels. From EDGE
    // outwards the clean cards fade (over FEATHER); under them the same cards are redrawn every frame on a
    // canvas per side as a grid of cells that belongs to the card and travels with it. Further out the cells
    // come loose one by one, each at its own moment, and fly on outwards, upwards and downwards, shrinking and
    // fading as they go. Nothing is laid over the picture: every particle is a piece of it that has left its place.
    var sheet = document.createElement('div'), smear = [], sizeKey = '';
    var CELL = 4;                                                     // the cards at the ends are made of cells about this many px across
    var START = 0.3;                                                  // cells begin to come loose this far through the zone (the clean card has faded out by then)
    var FLIGHT = 0.5;                                                 // a loose cell is gone after the card has moved on by this share of the zone
    var FLY = 0.55;                                                   // and has flown about this share of the zone's width ahead of it by then
    var RISE = 0.06;                                                  // at rest, loose cells spread up and down by about this share of the stage height
    var DIFFUSE = 0.36;                                               // by the end of the fan's scroll, by about this much more
    var energy = 0, lastP = -1;                                       // how hard the page is being scrolled right now, 0 .. 1
    var DRIFT = 90, lag = 0;                                          // loose cells are carried along by the scroll, up to this many px, and swing back
    var mkc = function (w, h) { var c = document.createElement('canvas'); c.width = w; c.height = h; c.g = c.getContext('2d'); return c; };
    [-1, 1].forEach(function (side) {
      var cv = document.createElement('canvas');
      cv.className = 'fan-s ' + (side > 0 ? 'fan-sr' : 'fan-sl');
      fan.appendChild(cv);
      smear.push({ el: cv, g: cv.getContext('2d'), side: side, list: [], z: 0 });
    });
    sheet.className = 'fan-k';
    fan.appendChild(sheet);
    var resizeSmear = function (W, H, R) {                            // the canvases span from the cut to the side of the screen
      var key = W + 'x' + H, Z;
      if (key === sizeKey || W < 10 || H < 10) return;
      sizeKey = key;
      Z = Math.max(8, Math.ceil(W * (1 - EDGE) / 2) + 1);
      smear.forEach(function (m) { m.z = Z; m.el.width = Z; m.el.height = H; m.el.style.width = Z + 'px'; m.el.style.height = H + 'px'; });
      sheet.style.setProperty('--c0', (W / 2 * EDGE).toFixed(1) + 'px'); sheet.style.setProperty('--c1', (W / 2 * (EDGE + FEATHER)).toFixed(1) + 'px');
    };

    // Each wing is clipped at the seam, so a new card slides out from behind it. One spare card per wing.
    var cards = [];
    [-1, 1].forEach(function (side) {
      var wing = document.createElement('div');
      wing.className = 'fan-w ' + (side > 0 ? 'fan-wr' : 'fan-wl');
      sheet.appendChild(wing);
      for (var i = 0; i <= N; i++) {
        var it = clips[(i * 3 + (side > 0 ? 7 : 0)) % clips.length], fig = document.createElement('figure'), v = document.createElement('video');
        fig.className = 'fan-c';
        v.muted = true; v.loop = true; v.playsInline = true; v.preload = 'none';
        if (it.poster) v.poster = it.poster;
        v.dataset.src = it.src;
        fig.appendChild(v); wing.appendChild(fig);
        cards.push({ el: fig, v: v, side: side, i: i + (side > 0 ? 0.5 : 0), on: true, a: 0, h: 0, id: cards.length, nc: 0, nr: 0, gk: '', pc: null });   // the two wings are half a step out of phase
      }
    });

    // CSS matrix that maps the CW × CH card onto the quad p0 (top left), p1 (top right), p2 (bottom right), p3 (bottom left).
    var quad = function (x0, y0, x1, y1, x2, y2, x3, y3) {
      var dx1 = x1 - x2, dx2 = x3 - x2, sx = x0 - x1 + x2 - x3, dy1 = y1 - y2, dy2 = y3 - y2, sy = y0 - y1 + y2 - y3;
      var den = dx1 * dy2 - dx2 * dy1, g = (sx * dy2 - dx2 * sy) / den, h = (dx1 * sy - sx * dy1) / den;
      var a = x1 - x0 + g * x1, b = x3 - x0 + h * x3, d = y1 - y0 + g * y1, e2 = y3 - y0 + h * y3;
      return 'matrix3d(' + [a / CW, d / CW, 0, g / CW, b / CH, e2 / CH, 0, h / CH, 0, 0, 1, 0, x0, y0, 0, 1].map(function (n) { return +n.toFixed(6); }).join(',') + ')';
    };

    var shown = true, last = '', lastQ = -1, prevT = 0;
    window.OXS_FAN = function (cx, cy, R, t, p) {
      var k, u = Math.min(1, Math.max(0, p / PART)), q = (N + 1) * u * u * (3 - 2 * u);   // places every card has been pushed outwards
      var dtf = Math.min(0.1, Math.max(0, t - prevT)), vel = lastP < 0 || dtf <= 0 ? 0 : Math.min(1, Math.abs(p - lastP) / dtf * 1.6);
      var sv = lastP < 0 || dtf <= 0 ? 0 : Math.max(-1, Math.min(1, (p - lastP) / dtf * 1.1));     // signed: which way, how fast
      lag += (sv * DRIFT - lag) * (dtf <= 0 ? 0 : 1 - Math.exp(-dtf / 0.16));
      lastP = p;
      energy = vel > energy ? energy + (vel - energy) * 0.5 : energy * Math.exp(-dtf / 0.45);   // jumps up with the scroll, dies away after it
      var key = cx.toFixed(1) + ',' + cy.toFixed(1) + ',' + R.toFixed(1);
      if (key !== last) {                                                     // a disc a little larger than the globe keeps the gap clear
        fan.style.setProperty('--gx', cx.toFixed(1) + 'px'); fan.style.setProperty('--gy', cy.toFixed(1) + 'px'); fan.style.setProperty('--gr', (R * (1 + GAPR)).toFixed(1) + 'px');
        resizeSmear(Math.round(2 * cx), stageEl.clientHeight, R);
        sheet.style.setProperty('--b0', (R * FADE0).toFixed(1) + 'px'); sheet.style.setProperty('--b1', (R * FADE1).toFixed(1) + 'px');
        last = key;
      }
      if (Math.abs(q - lastQ) > 0.002) {                                      // the fan dissolves from the middle outwards
        fan.classList.toggle('is-parting', q > 0);
        fan.style.setProperty('--fi', (R * xAt(q)).toFixed(1) + 'px');
        fan.style.setProperty('--fo', (R * xAt(q + 1.6 * Math.min(1, q))).toFixed(1) + 'px');
        lastQ = q;
      }
      if (u >= 1) { if (shown) { fan.style.visibility = 'hidden'; shown = false; } prevT = t; return; }
      if (!shown) { fan.style.visibility = ''; shown = true; }
      var pole = cy - R, xe = EDGE * cx / R;                                   // the cut, in globe radii
      smear[0].list.length = 0; smear[1].list.length = 0;
      for (k = 0; k < cards.length; k++) {
        var c = cards[k], s = ((c.i + t / STEP) % (N + 1) + N + 1) % (N + 1) - 1 + q;   // -1 .. N at rest; past N it has left
        var xa = s < N ? xAt(s) : 1, xb = xAt(s + 1);                         // inner and outer edge, in globe radii
        if (R * xa > cx + 2) { c.nc = 0; if (c.on) { c.el.style.visibility = 'hidden'; c.on = false; } continue; }   // off the side of the screen
        if (!c.on) { c.el.style.visibility = ''; c.on = true; }
        var ta = pole - R * topAt(xa), ba = pole + R * low(xa);               // inner edge: from one envelope to the other
        var tb = ta + TAPER * (pole - R * topAt(xb) - ta), bb = ba + TAPER * (pole + R * low(xb) - ba);   // outer edge: only a little taller
        var pa = cx + c.side * R * xa, pb = cx + c.side * (R * xb + 0.5);
        c.el.style.transform = c.side > 0 ? quad(pa, ta, pb, tb, pb, bb, pa, ba) : quad(pb, tb, pa, ta, pa, ba, pb, bb);
        var hp = ba - ta, wp = Math.max(1, R * (xb - xa)), asp = hp / wp;     // size and height / width on screen
        if (xb > xe) {                                                        // reaches into the zone that comes apart
          if (!c.nc || c.gk !== sizeKey) { c.nc = Math.max(4, Math.min(96, Math.round(wp / CELL))); c.nr = Math.max(8, Math.min(256, Math.round(hp / CELL))); c.gk = sizeKey; }   // its grid of cells, kept for as long as it is there
          smear[c.side > 0 ? 1 : 0].list.push({ c: c, xa: xa, xb: xb, ta: ta, tb: tb, ba: ba, bb: bb, asp: asp });
        } else c.nc = 0;
        if (Math.abs(asp - c.a) > 0.015 * asp) {
          c.a = asp;
          c.el.style.borderRadius = (RAD * CW).toFixed(1) + 'px / ' + (RAD * CH / asp).toFixed(1) + 'px';   // round on screen, not in the card's own space
          c.v.style.transform = 'scaleX(' + (CW / CH * Math.pow(Math.max(1, asp), CROP)).toFixed(3) + ')';  // crop tall cards rather than only squeezing them
        }
      }
      prevT = t;
      // The two ends, cell by cell. How far a cell has come loose depends only on where its own place in the card
      // is on screen (and on the scroll), so the particles stream off as the cards move out, and come back
      // when the page is scrolled back.
      var span = (1 - START) * (1 - 0.3 * u - 0.12 * energy), vert = RISE + DIFFUSE * (0.85 * u + 0.5 * energy);
      for (k = 0; k < 2; k++) {
        var m = smear[k], g2 = m.g, Z = m.z, HH = m.el.height, L = m.list, sd = m.side, n, i, jj;
        if (!g2 || !Z) continue;
        g2.clearRect(0, 0, Z, HH);
        g2.imageSmoothingEnabled = false;
        var ox = sd > 0 ? 2 * cx - Z : 0;                                     // the canvas' left edge on the stage
        for (n = 0; n < L.length; n++) {
          var it = L[n], cc = it.c, vv = cc.v, nc = cc.nc, nr = cc.nr, pc = cc.pc;
          if (vv.readyState < 2 || !vv.videoWidth) continue;
          if (!pc) pc = cc.pc = mkc(nc, nr);
          if (pc.width !== nc || pc.height !== nr) { pc.width = nc; pc.height = nr; }
          var vw = vv.videoWidth, vh = vv.videoHeight, sq = Math.min(vw, vh), kk = Math.pow(Math.max(1, it.asp), CROP);
          pc.g.imageSmoothingQuality = 'high';
          try { pc.g.drawImage(vv, (vw - sq) / 2 + sq * (0.5 - 0.5 / kk), (vh - sq) / 2, sq / kk, sq, 0, 0, nc, nr); } catch (err) { continue; }   // what the card shows of its clip, one pixel per cell
          var x0c = (sd > 0 ? cx + R * it.xa : cx - R * it.xb) - ox, wpx = R * (it.xb - it.xa), rpx = RAD * wpx;
          for (i = 0; i < nc; i++) {                                          // columns, from the card's left edge on screen
            var X0 = Math.round(x0c + wpx * i / nc), X1 = Math.round(x0c + wpx * (i + 1) / nc), cw = X1 - X0;
            if (X1 <= 0 || X0 >= Z || cw < 1) continue;
            var fm = (i + 0.5) / nc, ffm = sd > 0 ? fm : 1 - fm, far = ((X0 + X1) / 2) / Z;
            if (sd < 0) far = 1 - far;
            var yt = it.ta + ffm * (it.tb - it.ta), yb = it.ba + ffm * (it.bb - it.ba), chh = (yb - yt) / nr, D = (far - START) / span;
            var De = Math.pow(Math.max(0, D), 1.35) * 1.1;                     // comes on gently
            // The card's rounded corners: columns within the corner radius of either side start lower and end higher.
            var edge = wpx * Math.min(fm, 1 - fm), cut = 0;
            if (edge < rpx) { cut = rpx - Math.sqrt(Math.max(0, rpx * rpx - (rpx - edge) * (rpx - edge))); if (cut > (yb - yt) / 2) cut = (yb - yt) / 2; }
            var ytc = yt + cut, ybc = yb - cut;
            if (D <= 0) {                                                     // nothing loose yet: the column in one piece
              var rt = Math.round(ytc), rb = Math.round(ybc);
              if (rb > rt) g2.drawImage(pc, i, cut / chh, 1, nr - 2 * cut / chh, X0, rt, cw, rb - rt);
              continue;
            }
            for (jj = 0; jj < nr; jj++) {
              var hs = Math.imul((cc.id * 977 + i) * 73856093 ^ jj * 19349663, 1274126177); hs = (hs ^ (hs >>> 15)) >>> 0;
              var up = (jj + 0.5) / nr * 2 - 1;                               // -1 at the card's top, 1 at its bottom
              var th = (hs % 1000) / 1000 * (0.5 + 0.5 * (1 - up * up));      // cells near the top and bottom go first: the card frays from its edges
              var f = (De - th) / FLIGHT;
              if (f >= 1) continue;                                           // gone
              var y0 = yt + jj * chh;
              if (cut > 0 && (y0 + chh <= ytc || y0 >= ybc)) continue;        // outside the rounded corner: there is no card here
              if (f <= 0) {                                                   // still in its place
                var c0 = y0 < ytc ? ytc : y0, c1 = y0 + chh > ybc ? ybc : y0 + chh;
                g2.drawImage(pc, i, jj, 1, 1, X0, Math.floor(c0), cw, Math.ceil(c1) - Math.floor(c0));
                continue;
              }
              var h1 = ((hs >>> 10) % 613) / 613, h2 = ((hs >>> 5) % 211) / 211, h3 = ((hs >>> 17) % 127) / 127, loose = 0.25 + 1.5 * h1 * h1;
              var go = Math.pow(f, 1.4), w1 = t * (0.7 + 1.6 * h3) + h2 * 6.283;
              var dx = sd * Z * FLY * go * (0.25 + 0.9 * h2) + Math.cos(w1 * 0.8) * 5 * f;
              var dy = (up + (h3 * 2 - 1) * 0.75) * HH * vert * go * loose + Math.sin(w1) * 7 * f - lag * f * (0.3 + h2);
              var sz = 1 - 0.55 * f, al = Math.min(1, (1 - f) * 2.4), px = X0 + dx + cw * (1 - sz) / 2, py = y0 + dy + chh * (1 - sz) / 2;
              g2.globalAlpha = al;
              g2.drawImage(pc, i, jj, 1, 1, px, py, Math.max(1.5, cw * sz), Math.max(1.5, chh * sz));
              if (h2 < 0.15 && f > 0.12) {                                    // some turn into plain data on the way: blue, a few gold
                g2.globalAlpha = al * Math.min(1, (f - 0.12) * 4) * 0.85;
                g2.fillStyle = h2 < 0.03 ? '#ffc861' : '#60a4ff';
                g2.fillRect(px, py, Math.max(1.5, cw * sz), Math.max(1.5, chh * sz));
              }
            }
            g2.globalAlpha = 1;
          }
        }
      }
    };

    // Clips load and play only while the hero is on screen.
    var run = function (on) {
      cards.forEach(function (c) {
        if (on) {
          if (!c.v.getAttribute('src')) c.v.src = c.v.dataset.src;
          var p = c.v.play(); if (p && p.catch) p.catch(function () {});
        } else {
          c.v.pause();
        }
      });
    };
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (en) { run(en[0].isIntersecting); }).observe(stageEl);
    } else {
      run(true);
    }
  }
})();
