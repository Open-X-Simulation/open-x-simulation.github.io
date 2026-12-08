/* Open X-Simulation (OXS): the embodiments of the contribute block. Each robot is a real model (MuJoCo Menagerie),
   posed in MuJoCo and exported as a simplified mesh (assets/embodiments/*.bin). Here it is rendered live by a small
   software rasteriser (the picture is only about a hundred samples across, so no WebGL is needed), and every few
   samples of that render become one glyph of the globe's code: blue, gold where the warm rim light falls, white
   where it is brightest, with the hero's code rain running down through it.
   The robots turn by themselves and can be turned by hand: press and drag. */
(function () {
  'use strict';
  var GLYPHS = '0123456789ABCDEFxyzq+-=/<>:.θτΔ∂';
  // dark: light on black. light: ink on paper (assets/prefs.js sets <html data-theme> and tells us when it changes)
  var PALETTE = { dark: { tint: [96, 164, 255], gold: [255, 198, 86], hot: [236, 244, 255] },
                  light: { tint: [26, 80, 204], gold: [214, 120, 0], hot: [8, 24, 84] } };
  var TINT, GOLD, HOT;
  function palette() {
    var p = PALETTE[document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark'];
    TINT = p.tint; GOLD = p.gold; HOT = p.hot;
  }
  palette();
  var CELL = [3.5, 5];          // glyph cell width, CSS px: from narrow tiles to wide ones (the globe's is 5)
  var CELL_ASPECT = 1.6;        // a cell is this much taller than wide
  var TILE_ASPECT = 1.3;        // a picture is this much taller than wide
  var COLS_AT_FULL = 84;        // columns a wide tile gets
  var SS = 2;                   // render samples per glyph cell, each way
  var FPS = 30;
  var TAIL = 18;                // length of a rain streak, in cells
  var RAIN_BG = 0.085;          // brightness of the rain where there is no robot
  var BAND = 9;                 // how many neighbouring glyphs (by weight) a brightness may pick from
  var SPIN = 11;                // degrees per second a robot turns by itself
  var PITCH = 13;               // view from this many degrees above
  var PITCH_RANGE = [-6, 58];   // how far a drag may tilt the view
  var GLIDE = 0.55;             // seconds a robot keeps gliding after it is let go
  var HOME = 2.2;               // seconds over which the tilt settles back and the turning picks up again
  var START = { 'single-arm': -35, 'bimanual': 25, 'mobile': -140, 'hand': 160, 'humanoid': -115 };   // first view, degrees
  var SRC = 'assets/embodiments/';

  var nodes = document.querySelectorAll('canvas[data-body]');
  if (!nodes.length || !window.Uint8ClampedArray) return;
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var RAD = Math.PI / 180;

  var KEY = [-0.50, -0.62, 0.60], RIM = [0.80, 0.35, 0.48];   // where the lights stand, in view space (x right, y away from the viewer, z up)

  // ── Meshes ──
  function parse(buf) {
    var dv = new DataView(buf);
    if (dv.getUint32(0, true) !== 0x4253584f) return null;      // 'OXSB'
    var nv = dv.getUint32(4, true), nt = dv.getUint32(8, true), half = [dv.getFloat32(12, true), dv.getFloat32(16, true), dv.getFloat32(20, true)];
    var o = 24, pos = new Uint16Array(buf.slice(o, o + nv * 6)); o += nv * 6;
    var tone = new Uint8Array(buf.slice(o, o + nv)); o += nv + (nv & 1);
    var idx = new Uint16Array(buf.slice(o, o + nt * 6));
    // positions in metres
    var P = new Float32Array(nv * 3), i, rxy = 0;
    for (i = 0; i < nv; i++) {
      P[3 * i] = (pos[3 * i] / 65535 * 2 - 1) * half[0]; P[3 * i + 1] = (pos[3 * i + 1] / 65535 * 2 - 1) * half[1]; P[3 * i + 2] = (pos[3 * i + 2] / 65535 * 2 - 1) * half[2];
      var rr = P[3 * i] * P[3 * i] + P[3 * i + 1] * P[3 * i + 1]; if (rr > rxy) rxy = rr;
    }
    return { half: half, rxy: Math.sqrt(rxy), nv: nv, nt: nt, P: P, tone: tone, idx: idx, sx: new Float32Array(nv), sy: new Float32Array(nv), sz: new Float32Array(nv) };
  }
  function load(it) {
    if (it.loading) return; it.loading = true;
    var pre = window.OXS_BODY_DATA && window.OXS_BODY_DATA[it.name];     // the single-file preview carries the meshes inline
    function done(buf) { it.mesh = parse(buf); it.dirty = true; sync(); }
    if (pre) { var bin = atob(pre), u = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); done(u.buffer); return; }
    fetch(SRC + it.name + '.bin').then(function (r) { if (!r.ok) throw 0; return r.arrayBuffer(); }).then(done).catch(function () { it.loading = false; });
  }

  // ── Sizing and the glyph atlas ──
  var items = [], ATLAS = [], cwD = 0, chD = 0, cols = 0, rows = 0, N = 0, gw = 0, gh = 0, zb = null, lb = null, wb = null;
  function atlas() {
    var c = document.createElement('canvas'); c.width = cwD; c.height = chD;
    var g = c.getContext('2d', { willReadFrequently: true });
    g.font = '700 ' + Math.round(chD * 1.04) + 'px ui-monospace,"SF Mono","JetBrains Mono","Cascadia Mono",Menlo,Consolas,"DejaVu Sans Mono",monospace';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    ATLAS = [];
    var stride = cols * cwD * 4;
    for (var i = 0; i < GLYPHS.length; i++) {
      g.fillStyle = '#000'; g.fillRect(0, 0, cwD, chD);
      g.fillStyle = '#fff'; g.fillText(GLYPHS[i], cwD / 2, chD / 2 + chD * 0.04);
      var d = g.getImageData(0, 0, cwD, chD).data, off = [], val = [], sum = 0;
      for (var y = 0; y < chD; y++) for (var x = 0; x < cwD; x++) {
        var v = d[(y * cwD + x) * 4] / 255;
        if (v > 0.06) { off.push(y * stride + x * 4); val.push(v); sum += v; }
      }
      if (off.length) ATLAS.push({ off: new Int32Array(off), val: new Float32Array(val), ink: sum });
    }
    ATLAS.sort(function (a, b) { return a.ink - b.ink; });   // light glyphs first: the robots are shaded with them, as in ASCII art
  }
  function size() {
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var tile = nodes[0].parentNode.clientWidth || 360;
    var cell = Math.max(CELL[0], Math.min(CELL[1], tile / COLS_AT_FULL));
    var w = Math.max(2, Math.round(cell * dpr)), h = Math.round(w * CELL_ASPECT);
    var nc = Math.max(24, Math.floor(tile * dpr / w)), nr = Math.round(nc * w * TILE_ASPECT / h);
    if (w === cwD && h === chD && nc === cols && nr === rows) return;
    cwD = w; chD = h; cols = nc; rows = nr; N = cols * rows;
    atlas();
    gw = cols * SS; gh = rows * SS;
    zb = new Float32Array(gw * gh); lb = new Float32Array(gw * gh); wb = new Float32Array(gw * gh);   // depth, brightness, warmth per sample
    for (var k = 0; k < items.length; k++) {
      var it = items[k];
      it.cv.width = cols * cwD; it.cv.height = rows * chD;
      it.cv.style.width = (cols * cwD / dpr) + 'px'; it.cv.style.height = (rows * chD / dpr) + 'px';
      it.img = it.ctx.createImageData(cols * cwD, rows * chD);
      it.I = new Float32Array(N); it.W = new Float32Array(N); it.K = new Uint8Array(N); it.glyph = new Uint8Array(N);
      for (var i = 0; i < N; i++) it.glyph[i] = Math.floor(Math.random() * 256);
      it.head = new Float32Array(cols); it.speed = new Float32Array(cols); it.delay = new Float32Array(cols);
      for (var c = 0; c < cols; c++) { it.head[c] = Math.random() * (rows + TAIL) * 2; it.speed[c] = 6 + Math.random() * 10; it.delay[c] = Math.random(); }
      it.dirty = true;
    }
  }

  for (var k = 0; k < nodes.length; k++) {
    var name = nodes[k].getAttribute('data-body');
    items.push({ name: name, cv: nodes[k], ctx: nodes[k].getContext('2d'), mesh: null, loading: false, on: false, t0: -1, hover: 0, over: false, dirty: true,
      yaw: (START[name] || 0) * RAD, pitch: PITCH * RAD, vyaw: 0, drag: false, idle: 1 });
  }
  size();

  // ── One robot: rasterise it small, then turn the samples into cells ──
  function shoot(it) {
    var m = it.mesh, I = it.I, Wm = it.W, K = it.K, i;
    for (i = 0; i < N; i++) { I[i] = 0; Wm[i] = 0; K[i] = 0; }
    if (!m) return;
    var cy = Math.cos(it.yaw), sy = Math.sin(it.yaw), cp = Math.cos(it.pitch), sp = Math.sin(it.pitch);
    // one scale for every angle: the robot's widest turn fits the width, its height (seen from the usual tilt) the height
    var wpx = cols * cwD, hpx = rows * chD, c0 = Math.cos(PITCH * RAD), s0 = Math.sin(PITCH * RAD);
    var s = Math.min(0.94 * wpx / (2 * m.rxy), 0.82 * hpx / (2 * m.half[2] * c0 + 2 * m.rxy * s0));
    var kx = s * SS / cwD, ky = s * SS / chD, ox = gw / 2, oy = gh * 0.515;      // samples per metre, and where the robot's middle sits
    var P = m.P, tone = m.tone, X = m.sx, Y = m.sy, Z = m.sz, nv = m.nv;
    // vertices: view = Rx(pitch) * Rz(yaw); the viewer looks along +y
    for (i = 0; i < nv; i++) {
      var px = P[3 * i], py = P[3 * i + 1], pz = P[3 * i + 2];
      var x1 = px * cy - py * sy, y1 = px * sy + py * cy;
      X[i] = ox + x1 * kx; Y[i] = oy - (y1 * sp + pz * cp) * ky; Z[i] = y1 * cp - pz * sp;
    }
    // triangles, with a depth buffer
    var n = gw * gh, idx = m.idx, nt = m.nt;
    for (i = 0; i < n; i++) zb[i] = 1e9;
    for (var t = 0; t < nt; t++) {
      var a = idx[3 * t], b = idx[3 * t + 1], c = idx[3 * t + 2];
      var ax = X[a], ay = Y[a], bx = X[b], by = Y[b], cx = X[c], cyy = Y[c];
      var area = (bx - ax) * (cyy - ay) - (by - ay) * (cx - ax);
      if (area > -1e-6 && area < 1e-6) continue;
      var x0 = Math.max(0, Math.floor(Math.min(ax, bx, cx))), x1b = Math.min(gw - 1, Math.ceil(Math.max(ax, bx, cx)));
      var y0 = Math.max(0, Math.floor(Math.min(ay, by, cyy))), y1b = Math.min(gh - 1, Math.ceil(Math.max(ay, by, cyy)));
      if (x0 > x1b || y0 > y1b) continue;
      var inv = 1 / area, za = Z[a], zbb = Z[b], zc = Z[c];
      // one light value per face, from its own normal (turned to the viewer: the meshes do not all wind the same way)
      var e1x = (bx - ax) / kx, e1y = zbb - za, e1z = (ay - by) / ky, e2x = (cx - ax) / kx, e2y = zc - za, e2z = (ay - cyy) / ky;
      var nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x, nl = Math.sqrt(nx * nx + ny * ny + nz * nz);
      if (!nl) continue;
      if (ny > 0) nl = -nl;
      nx /= nl; ny /= nl; nz /= nl;
      var key = nx * KEY[0] + ny * KEY[1] + nz * KEY[2]; if (key < 0) key = 0;
      var rim = nx * RIM[0] + ny * RIM[1] + nz * RIM[2]; rim = rim > 0 ? Math.pow(rim, 1.6) * (1 - 0.75 * key) : 0;
      var fl0 = (tone[a] ? 0.3 : 1) * (0.16 + 0.92 * key) + 0.4 * rim, fw0 = rim * 1.5;
      for (var yy = y0; yy <= y1b; yy++) {
        var fy = yy + 0.5;
        for (var xx = x0; xx <= x1b; xx++) {
          var fx = xx + 0.5;
          var w0 = ((bx - fx) * (cyy - fy) - (by - fy) * (cx - fx)) * inv, w1 = ((cx - fx) * (ay - fy) - (cyy - fy) * (ax - fx)) * inv, w2 = 1 - w0 - w1;
          if (w0 < 0 || w1 < 0 || w2 < 0) continue;
          var z = w0 * za + w1 * zbb + w2 * zc, o = yy * gw + xx;
          if (z < zb[o]) { zb[o] = z; lb[o] = fl0; wb[o] = fw0; }
        }
      }
    }
    // samples -> cells; where there is no robot, the ground: a disc with a grid under its feet, fading outwards
    var full = SS * SS, R = m.rxy * 1.3, g = R * 0.28, hz = m.half[2], floorOn = sp > 0.04;
    for (var r = 0; r < rows; r++) for (c = 0; c < cols; c++) {
      var cov = 0, lum = 0, warm = 0;
      for (var y = 0; y < SS; y++) for (var x = 0; x < SS; x++) {
        o = (r * SS + y) * gw + c * SS + x;
        if (zb[o] < 1e8) { cov++; lum += lb[o]; warm += wb[o]; }
      }
      var id = r * cols + c;
      if (cov * 3 >= full) {
        var l = lum / cov, cf = cov / full; if (l > 1) l = 1;
        I[id] = (0.3 + 1.05 * Math.pow(l, 1.3)) * (cf > 0.7 ? 1 : 0.45 + cf * 0.8); Wm[id] = Math.min(1, warm / cov); K[id] = 1;
      } else if (floorOn) {
        var vx1 = ((c + 0.5) * SS - ox) / kx, vz1 = (oy - (r + 0.5) * SS) / ky, vy1 = (vz1 + hz * cp) / sp;      // the point of the ground seen in this cell
        var mx = vx1 * cy + vy1 * sy, my = -vx1 * sy + vy1 * cy, d = Math.sqrt(mx * mx + my * my) / R;
        if (d < 1) {
          var qx = Math.abs(mx / g + 0.5 - Math.floor(mx / g + 0.5) - 0.5) * g, qy = Math.abs(my / g + 0.5 - Math.floor(my / g + 0.5) - 0.5) * g;
          var line = Math.min(qx, qy) < R * 0.03 ? 1 : 0, fade = d < 0.25 ? 1 : 1 - (d - 0.25) / 0.75;
          var fl = fade * fade * (0.26 + 0.74 * line) * 0.24;
          if (fl > 0.03) { I[id] = fl; K[id] = 2; }
        }
      }
    }
    // the outline a touch brighter, so the shape reads
    for (r = 0; r < rows; r++) for (c = 0; c < cols; c++) {
      id = r * cols + c;
      if (K[id] !== 1) continue;
      if (r === 0 || c === 0 || r === rows - 1 || c === cols - 1 || K[id - 1] !== 1 || K[id + 1] !== 1 || K[id - cols] !== 1 || K[id + cols] !== 1) I[id] = (I[id] > 0.5 ? I[id] : 0.5) + 0.06;
    }
  }

  function draw(it, t, dt) {
    shoot(it);
    var D = it.img.data, I0 = it.I, Wm = it.W, K = it.K, gl2 = it.glyph, na = ATLAS.length;
    for (var z = 0, nz = D.length; z < nz; z++) D[z] = 0;
    var age = reduce ? 9 : t - it.t0, period = rows + TAIL + 10, hov = it.hover, W4 = cols * cwD * 4;
    if (!reduce) for (var n = 0, nn = Math.ceil(N * 0.012); n < nn; n++) gl2[Math.floor(Math.random() * N)] = Math.floor(Math.random() * 256);
    for (var c = 0; c < cols; c++) {
      if (!reduce) { it.head[c] += it.speed[c] * dt * (1 + hov); if (it.head[c] > period) it.head[c] -= period; }
      var head = it.head[c], colIn = age * 1.9 - it.delay[c] * 0.55;       // the robot comes in from the top, column by column
      for (var r = 0; r < rows; r++) {
        var idx = r * cols + c, base = I0[idx], dist = head - r, f = 0, isHead = false;
        if (!reduce && dist >= 0 && dist < TAIL) { f = 1 - dist / TAIL; f *= f; isHead = dist < 1; }
        var I, gold = 0, body = false;
        if (base > 0) {
          var rev = (colIn - r / rows) * 5; if (rev <= 0) { base = 0; rev = 0; } else if (rev > 1) rev = 1;
          if (K[idx] === 2) I = base * (0.75 + 1.1 * f) * rev;
          else { I = base * (0.86 + 0.42 * f + 0.14 * hov) * rev; gold = Wm[idx]; body = true; if (isHead) I *= 1.2; }
        }
        if (!(base > 0)) I = RAIN_BG * f * (isHead ? 2.2 : 1);
        if (isHead) gl2[idx] = Math.floor(Math.random() * 256);
        if (I < 0.03) continue;
        var Ic = I > 1 ? 1 : I, w = I > 0.92 ? (I - 0.92) * 1.5 : 0; if (w > 1) w = 1;
        var cr = TINT[0], cg = TINT[1], cb = TINT[2];
        if (gold > 0.03) { cr += (GOLD[0] - cr) * gold; cg += (GOLD[1] - cg) * gold; cb += (GOLD[2] - cb) * gold; }
        cr += (HOT[0] - cr) * w; cg += (HOT[1] - cg) * w; cb += (HOT[2] - cb) * w;
        var gi = gl2[idx] % na;
        if (body) gi = Math.floor((Ic < 0.25 ? 0 : (Ic - 0.25) / 0.75) * (na - BAND) + gl2[idx] / 256 * BAND);   // brighter = heavier glyph
        var G = ATLAS[gi], off = G.off, val = G.val, o0 = r * chD * W4 + c * cwD * 4, A = 255 * Ic;
        for (var q = 0, nq = off.length; q < nq; q++) {
          var o = o0 + off[q];
          D[o] = cr; D[o + 1] = cg; D[o + 2] = cb; D[o + 3] = A * val[q];
        }
      }
    }
    it.ctx.putImageData(it.img, 0, 0);
    it.dirty = false;
  }

  // ── Loop: only the robots on screen ──
  var running = false, last = 0;
  function step(it, dt) {
    if (it.drag) { it.idle = 0; return; }
    it.idle += (1 - it.idle) * Math.min(1, dt / HOME * 2.5);
    it.vyaw *= Math.exp(-dt / GLIDE);
    it.yaw += (it.vyaw + SPIN * RAD * it.idle) * dt;
    it.pitch += (PITCH * RAD - it.pitch) * Math.min(1, dt / HOME * 1.6) * it.idle;
  }
  function frame(now) {
    if (!running) return;
    requestAnimationFrame(frame);
    if (now - last < 1000 / FPS - 2) return;
    var dt = Math.min(0.1, (now - last) / 1000), t = now / 1000; last = now;
    for (var k = 0; k < items.length; k++) {
      var it = items[k];
      if (!it.on) continue;
      if (it.t0 < 0 && it.mesh) it.t0 = t;
      it.hover += ((it.over || it.drag ? 1 : 0) - it.hover) * Math.min(1, dt * 6);
      step(it, dt);
      draw(it, t, dt);
    }
  }
  function sync() {
    var any = false;
    for (var k = 0; k < items.length; k++) any = any || items[k].on;
    if (reduce) { for (k = 0; k < items.length; k++) if (items[k].dirty && items[k].mesh) draw(items[k], 0, 0); return; }
    if (any && !running) { running = true; last = performance.now() - 1000 / FPS; requestAnimationFrame(frame); }
    else if (!any) running = false;
  }

  if ('IntersectionObserver' in window) {
    var near = new IntersectionObserver(function (es) {            // fetch the meshes a little before they are needed
      for (var e = 0; e < es.length; e++) if (es[e].isIntersecting) { for (var k = 0; k < items.length; k++) load(items[k]); near.disconnect(); break; }
    }, { rootMargin: '900px' });
    near.observe(nodes[0]);
    var io = new IntersectionObserver(function (es) {
      for (var e = 0; e < es.length; e++) for (var k = 0; k < items.length; k++) if (items[k].cv === es[e].target) items[k].on = es[e].isIntersecting;
      sync();
    }, { rootMargin: '60px' });
    for (k = 0; k < items.length; k++) io.observe(items[k].cv);
  } else { for (k = 0; k < items.length; k++) { items[k].on = true; load(items[k]); } sync(); }

  // ── Turning by hand ──
  document.addEventListener('oxs:theme', function () { palette(); for (var k = 0; k < items.length; k++) items[k].dirty = true; sync(); });
  items.forEach(function (it) {
    var li = it.cv.parentNode, x0 = 0, y0 = 0, tm = 0;
    li.addEventListener('pointerenter', function () { it.over = true; });
    li.addEventListener('pointerleave', function () { it.over = false; });
    li.addEventListener('pointerdown', function (ev) {
      if (ev.button) return;
      it.drag = true; it.vyaw = 0; x0 = ev.clientX; y0 = ev.clientY; tm = performance.now();
      li.classList.add('is-drag');
      try { li.setPointerCapture(ev.pointerId); } catch (e) {}
      ev.preventDefault();
    });
    li.addEventListener('pointermove', function (ev) {
      if (!it.drag) return;
      var k = 3.4 / (li.clientWidth || 300), dx = (ev.clientX - x0) * k, dy = (ev.clientY - y0) * k * 0.7, now = performance.now(), dt = Math.max(1, now - tm) / 1000;
      it.yaw += dx; it.pitch = Math.max(PITCH_RANGE[0] * RAD, Math.min(PITCH_RANGE[1] * RAD, it.pitch + dy));
      it.vyaw = 0.6 * it.vyaw + 0.4 * Math.max(-9, Math.min(9, dx / dt));
      x0 = ev.clientX; y0 = ev.clientY; tm = now;
      if (reduce) draw(it, 0, 0);
    });
    function up() { if (!it.drag) return; it.drag = false; li.classList.remove('is-drag'); if (performance.now() - tm > 120) it.vyaw = 0; }
    li.addEventListener('pointerup', up); li.addEventListener('pointercancel', up); li.addEventListener('lostpointercapture', up);
  });
  var rz = 0;
  window.addEventListener('resize', function () { clearTimeout(rz); rz = setTimeout(function () { size(); sync(); }, 150); });
})();
