/* Hero globe: a world rendered as falling code.
   The stage is a fine grid of glyph cells. Columns of glyphs rain down it, and the brightness of
   every glyph is taken from a properly lit globe underneath (real coastlines, day/night shading,
   an ocean highlight, a glowing limb), so the streams of code draw the planet.
   - At rest only the top arc of the globe shows, and the participating regions burn gold.
   - On scroll the globe shrinks into a complete sphere; lines between regions appear.
     Nothing around the sphere stands still: every stream is a segment of light that keeps travelling.
   Layers: #particles (glyph pixel buffer) and #bloom (a blurred copy, for glow).
   Plain Canvas 2D, no dependencies. */
(function () {
  'use strict';

  // ── Tunables ─────────────────────────────────────────────
  // Regions that are lit up (latitude, longitude). No names are shown on the globe.
  var SITES = [
    { lat: 39.90, lon: 116.40 },   // 0  Beijing
    { lat: 31.23, lon: 121.47 },   // 1  Shanghai
    { lat: 22.32, lon: 114.17 },   // 2  Hong Kong
    { lat: 1.35, lon: 103.82 },    // 3  Singapore
    { lat: -33.87, lon: 151.21 },  // 4  Sydney
    { lat: -34.93, lon: 138.60 },  // 5  Adelaide
    { lat: 48.86, lon: 2.35 },     // 6  France: Paris
    { lat: 47.38, lon: 8.54 },     // 7  Switzerland: Zurich
    { lat: 39.95, lon: -75.19 },   // 8  Pennsylvania: Philadelphia
    { lat: 37.77, lon: -122.42 }   // 9  Bay Area: San Francisco
  ];
  // Lines once the globe is a sphere (pairs of indices into SITES): each one grows out of the first
  // region, arches over the surface and lands in the second. Every line runs between two of the lit
  // regions; no other places are used. Where two regions sit close together (Paris and Zurich, Sydney
  // and Adelaide) only one of them is tied to any far region, so no two lines run side by side.
  var LINKS = [
    [0, 9], [9, 1], [2, 9], [9, 4], [3, 9],            // across the Pacific to the Bay Area
    [8, 0], [1, 8], [4, 8], [8, 9],                    // to and from Pennsylvania
    [6, 8], [9, 7],                                    // across the Atlantic and over the pole
    [0, 7], [6, 2], [7, 3], [5, 6],                    // Europe to Asia and Australia
    [0, 1], [1, 2], [2, 3], [0, 3],                    // within Asia
    [3, 5], [4, 3], [1, 4], [5, 4]                     // Asia to Australia
  ];
  var ARC_LIFT = [0.07, 0.34];         // how high a line arches, in globe radii: a short hop, and added for half a turn of the globe
  var ARC_CYCLE = 9;                   // seconds from one departure of a line to its next
  var CELL_W = 5, CELL_H = 8;          // glyph cell, CSS px. Smaller = finer image, heavier to draw.
  var GLYPHS = '0123456789ABCDEFxyzq+-=/<>:.θτΔ∂';   // symbols a trajectory log is made of
  // Colours, per theme (assets/prefs.js sets <html data-theme>). Dark: light drawn on black. Light: the same picture
  // as ink on paper, where "brighter" means more ink.
  var PALETTE = {
    dark:  { tint: [96, 164, 255],   // the code
             hot: [232, 243, 255],   // the brightest glyphs
             gold: [255, 198, 86],   // the lit regions and the lines between them
             tip: 'rgba(255, 240, 205, ', sat: 'rgba(255, 236, 190, ', line: 'rgba(170, 202, 255, ' },
    light: { tint: [30, 84, 208], hot: [12, 40, 128], gold: [206, 104, 0],
             tip: 'rgba(132, 62, 0, ', sat: 'rgba(140, 70, 0, ', line: 'rgba(24, 66, 176, ' }
  };
  // What else differs on paper. A dark screen lets thin lines and dim rain glow; on white the same strokes look
  // faint and the same rain looks loud, and a globe that is mostly dark sea has no body. So in the light theme
  // the lines are heavier, the rain in empty space is a whisper, the rain barely stirs the globe, and the sphere
  // gets a wash of ink under its glyphs (body() below).
  var LOOK = {
    dark:  { rainBg: 0.17,    // brightness of the rain in empty space (0 = none)
             rainIn: 0.9,     // how much a passing rain tail brightens the globe
             headIn: 0.22, headOut: 0.16, headK: 1.5,   // the leading glyph of a rain column
             sea: 0.085, grid: 0.36, air: 0.6,          // the sea, its graticule, the atmosphere past the limb
             line: 1, wide: 0, arc: 1 },                // orbits: opacity ×, all lines: extra width in px, arcs: opacity ×
    light: { rainBg: 0.21, rainIn: 0.22, headIn: 0.05, headOut: 0.12, headK: 1.12,
             sea: 0.17, grid: 0.5, air: 0.3, line: 2.1, wide: 0.5, arc: 1.35 }
  };
  var LIGHT = false, TINT, HOT, GOLD, LINE, GOLD_S, HOT_S, SAT_S, LK;
  function palette() {
    LIGHT = document.documentElement.getAttribute('data-theme') === 'light';
    var p = PALETTE[LIGHT ? 'light' : 'dark'];
    LK = LOOK[LIGHT ? 'light' : 'dark'];
    TINT = p.tint; HOT = p.hot; GOLD = p.gold; LINE = p.line; HOT_S = p.tip; SAT_S = p.sat;
    GOLD_S = 'rgba(' + GOLD[0] + ',' + GOLD[1] + ',' + GOLD[2] + ',';
  }
  palette();
  document.addEventListener('oxs:theme', palette);
  // At rest the globe is far larger than the screen: only a shallow cap shows, as a horizon that runs
  // from one bottom corner of the screen to the other. That cap cannot hold every region at once, so
  // the globe spins all the time and the regions pass along the horizon in turn.
  var GLOBE_W = 0.72;    // globe radius at rest, as a share of the screen width (larger = flatter horizon)
  var GLOBE_H = 1.15;    // ...but never less than this share of the screen height
  var POLE_Y = 0.60;     // how far down the screen the top of the horizon sits
  var SINK = 0.17;       // how far the globe drops on the first stretch of scroll, in stage heights
  var VIEW_LON = 100;    // longitude facing the viewer when the page opens (East Asia on the horizon)
  var TILT_HERO = -35;   // view latitude at rest. Negative = seen from the south, which brings the
                         // mid-latitudes (China, the US, Europe) up onto the visible cap; with a
                         // positive tilt the cap would show only the Arctic.
  var SPIN_HERO = 5;     // spin speed at rest, degrees per second (a full turn takes 360 / SPIN_HERO seconds)
  var SPIN = 6;          // spin speed once it is a sphere, degrees per second
  var TILT_BALL = 14;    // view latitude once it is a sphere
  var AXIS = 23;         // once it is a sphere its axis leans this many degrees (north pole to the right), like the Earth's
  // The globe can be turned by hand: press on it and drag. The surface follows the pointer, keeps some of
  // its speed when let go, and then the globe goes back to turning by itself and to its own view latitude.
  var DRAG_TILT = [10, 55];   // how far a drag may change the view latitude, degrees: at rest, and as a sphere
  var DRAG_GLIDE = 0.9;       // seconds the globe keeps gliding after it is let go
  var DRAG_HOME = 2.4;        // seconds over which the view latitude settles back afterwards
  // Orbits around the sphere, laid out like the GPS constellation: ORBIT_N circular orbits of the same
  // size and the same inclination, their planes spaced evenly around the equator, with a few satellites
  // on each. They live in the globe's own frame, so the whole cage turns with it. They are drawn as
  // hairlines over the code, not as code.
  var ORBIT_N = 3;       // orbital planes (the real constellation has six; a few are enough beside the lines between regions)
  var ORBIT_INC = 55;    // inclination against the equator, degrees
  var ORBIT_R = 1.52;    // radius in globe radii (keep <= 1.6 or the orbits leave the screen)
  var ORBIT_SATS = 3;    // satellites per orbit
  var ORBIT_SP = 0.22;   // how fast the satellites travel, rad/s
  var ORBIT_W = 0.8;     // line width, CSS px
  var ORBIT_A = 0.7;     // opacity: quieter than the lines between regions
  var ORBITS = [];
  for (var oq = 0; oq < ORBIT_N; oq++) {
    // satellites of neighbouring planes are offset against each other, as in the real constellation
    ORBITS.push({ r: ORBIT_R, inc: ORBIT_INC, node: oq * 360 / ORBIT_N, a: ORBIT_A, w: ORBIT_W, sp: ORBIT_SP, n: ORBIT_SATS, ph: oq * 2.4 });
  }
  // ─────────────────────────────────────────────────────────

  var pcv = document.getElementById('particles');
  var bloom = document.getElementById('bloom');
  var stage = document.getElementById('stage');
  var scene = document.getElementById('scene');
  var LAND = window.OXS_LAND;
  if (!pcv || !pcv.getContext || !stage || !scene || !LAND) return;

  var pctx = pcv.getContext('2d');
  var bctx = bloom ? bloom.getContext('2d') : null;
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var D2R = Math.PI / 180, TAU = Math.PI * 2;

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function smooth(a, b, v) { var t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
  function ease(t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }
  function vec(lat, lon) {
    var p = lat * D2R, l = lon * D2R, c = Math.cos(p);
    return [c * Math.sin(l), Math.sin(p), c * Math.cos(l)];
  }
  var seed = 20261204;
  function rnd() { seed |= 0; seed = seed + 0x6D2B79F5 | 0; var t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }

  // ── Land mask, unpacked to one byte per cell for fast lookup ──
  var LW = LAND.w, LH = LAND.h, MASK = new Uint8Array(LW * LH);
  (function () {
    var bin = atob(LAND.b64);
    for (var i = 0; i < LW * LH; i++) MASK[i] = (bin.charCodeAt(i >> 3) >> (7 - (i & 7))) & 1;
  })();
  // A fixed pseudo-random value per half-degree of land, so continents are not a flat tone.
  var TERRAIN = new Float32Array(LW * LH);
  for (var ti = 0; ti < LW * LH; ti++) TERRAIN[ti] = 0.7 + 0.3 * rnd();

  SITES.forEach(function (s) { s.v = vec(s.lat, s.lon); });
  var SITE_SIGMA = 5.5 * D2R, SITE_CUT = Math.cos(3 * SITE_SIGMA);

  // Lines between regions: great circles lifted off the surface, highest halfway.
  var ARC_M = 220, ARCS = [];
  (function buildArcs() {
    for (var n = 0; n < LINKS.length; n++) {
      {
        var a = SITES[LINKS[n][0]].v, b = SITES[LINKS[n][1]].v;
        var ang = Math.acos(clamp(a[0] * b[0] + a[1] * b[1] + a[2] * b[2], -1, 1));
        if (ang < 1e-3) continue;
        var lift = ARC_LIFT[0] + ARC_LIFT[1] * ang / Math.PI, s = Math.sin(ang), pts = new Float32Array((ARC_M + 1) * 3);
        for (var m = 0; m <= ARC_M; m++) {
          var t = m / ARC_M, k1 = Math.sin((1 - t) * ang) / s, k2 = Math.sin(t * ang) / s;
          var f = 1 + lift * Math.sin(Math.PI * t);
          pts[m * 3] = (a[0] * k1 + b[0] * k2) * f;
          pts[m * 3 + 1] = (a[1] * k1 + b[1] * k2) * f;
          pts[m * 3 + 2] = (a[2] * k1 + b[2] * k2) * f;
        }
        ARCS.push({ pts: pts, a: a, b: b, off: ARCS.length * 0.618034 % 1 });
      }
    }
  })();

  // ── Sizing, glyph atlas, rain columns ──
  var W = 0, H = 0, dpr = 1, PW = 0, PH = 0, img = null, D = null, U32 = null;
  var cwD = 0, chD = 0, cols = 0, rows = 0;
  var glyphOf = null;
  var ATLAS = [];        // per glyph: { off: Int32Array (byte offsets into the buffer), val: Float32Array (coverage 0..1) }
  var COL = null;        // per column: two rain streams
  var R0, R1, cy0, cy1;

  function buildAtlas() {
    var c = document.createElement('canvas');
    c.width = cwD; c.height = chD;
    var g = c.getContext('2d', { willReadFrequently: true });
    g.font = '700 ' + Math.round(chD * 1.04) + 'px ui-monospace,"SF Mono","JetBrains Mono","Cascadia Mono",Menlo,Consolas,"DejaVu Sans Mono",monospace';
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#fff';
    ATLAS = [];
    for (var i = 0; i < GLYPHS.length; i++) {
      g.clearRect(0, 0, cwD, chD);
      g.fillText(GLYPHS[i], cwD / 2, chD / 2 + chD * 0.04);
      var d = g.getImageData(0, 0, cwD, chD).data, off = [], val = [];
      for (var y = 0; y < chD; y++) for (var x = 0; x < cwD; x++) {
        var a = d[(y * cwD + x) * 4 + 3];
        if (a > 16) { off.push((y * PW + x) * 4); val.push(Math.min(1, a / 255 * 1.6)); }
      }
      if (off.length) ATLAS.push({ off: new Int32Array(off), val: new Float32Array(val) });
    }
  }

  function resize() {
    W = stage.clientWidth; H = stage.clientHeight;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (W * H * dpr * dpr > 4.2e6) dpr = Math.max(1, Math.sqrt(4.2e6 / (W * H)));   // keep the buffer affordable on huge screens
    PW = pcv.width = Math.round(W * dpr); PH = pcv.height = Math.round(H * dpr);
    if (bloom) { bloom.width = Math.ceil(PW / 3); bloom.height = Math.ceil(PH / 3); }
    img = pctx.createImageData(PW, PH); D = img.data; U32 = new Uint32Array(D.buffer);

    cwD = Math.max(3, Math.round(CELL_W * dpr)); chD = Math.max(4, Math.round(CELL_H * dpr));
    cols = Math.floor(PW / cwD); rows = Math.floor(PH / chD);
    buildAtlas();
    var n = cols * rows, i;
    glyphOf = new Uint8Array(n);
    for (i = 0; i < n; i++) glyphOf[i] = Math.floor(Math.random() * ATLAS.length);

    // Two streams per column, each with its own speed, tail length and gap.
    COL = { sp: new Float32Array(cols * 2), len: new Float32Array(cols * 2), per: new Float32Array(cols * 2), ph: new Float32Array(cols * 2), head: new Float32Array(cols * 2) };
    for (i = 0; i < cols * 2; i++) {
      COL.sp[i] = 7 + rnd() * 20;                       // rows per second
      COL.len[i] = 8 + rnd() * rows * 0.45;             // tail length, rows
      COL.per[i] = rows + COL.len[i] + rnd() * rows * 1.4;
      COL.ph[i] = rnd() * COL.per[i];
    }

    R0 = Math.max(W * GLOBE_W, H * GLOBE_H);   // radius at rest
    cy0 = H * POLE_Y + R0;                     // centre far below the fold; only the cap above it shows
    R1 = Math.min(H * 0.21, W * 0.2);    // radius once it is a sphere: small enough that the highest lines between regions stay on screen
    cy1 = H * 0.57;
  }

  function progress() {
    var total = scene.offsetHeight - H;
    if (total <= 0) return 0;
    return clamp(-scene.getBoundingClientRect().top / total, 0, 1);
  }

  // ── Per-frame state ──
  var cx, cy, R, cl, sl, ct, st, rc = 1, rs = 0, X, Y, Z;   // rc, rs: cosine and sine of the axis' lean
  function proj(x, y, z) {
    var x1 = x * cl - z * sl, z1 = x * sl + z * cl;
    var xq = x1, yq = y * ct - z1 * st;
    X = xq * rc - yq * rs; Y = xq * rs + yq * rc; Z = y * st + z1 * ct;   // spin, view tilt, then the lean of the axis
  }

  // ── Lines over the code: the connections between regions ──
  // Drawn with the canvas pen after the code has been put on screen, in device pixels. A line is never
  // still: it grows from one region to the other, a light keeps running along it while it stands, and
  // then it is drawn in at the far end.
  function site(v, rad, al, ring) {
    proj(v[0], v[1], v[2]);
    if (Z <= 0.05 || al <= 0.01) return;                    // on the far side
    pctx.beginPath(); pctx.arc((cx + X * R) * dpr, (cy - Y * R) * dpr, rad * dpr, 0, TAU);
    if (ring) { pctx.lineWidth = 1 * dpr; pctx.strokeStyle = GOLD_S + al.toFixed(3) + ')'; pctx.stroke(); }
    else { pctx.fillStyle = HOT_S + al.toFixed(3) + ')'; pctx.fill(); }
  }
  function drawArcs(t, alpha) {
    pctx.lineCap = 'butt'; pctx.lineJoin = 'round';
    var STEP = 4, GROW = 0.24;
    for (var a = 0; a < ARCS.length; a++) {
      var arc = ARCS[a], pts = arc.pts;
      var ph = reduce ? 0.5 : (t / ARC_CYCLE + arc.off) % 1;
      // 0 .. 0.24 the line grows from the first place to the second; it stands until 0.74; then its tail follows.
      var head = ph < GROW ? ph / GROW : 1, tail = ph < 0.74 ? 0 : (ph - 0.74) / 0.22;
      if (tail >= 1) continue;
      head = head * head * (3 - 2 * head); tail = tail * tail * (3 - 2 * tail);
      var run = reduce ? -1 : (t * 0.33 + arc.off * 3) % 1;       // the light running along the standing line
      var px = 0, py = 0, pz = 0, pen = false, hx = 0, hy = 0, hv = false;
      for (var m = 0; m <= ARC_M; m += STEP) {
        var u = m / ARC_M;
        if (u < tail || u > head + STEP / ARC_M) { pen = false; continue; }
        if (u > head) u = head;
        var q = u * ARC_M, q0 = Math.min(ARC_M - 1, Math.floor(q)), qf = q - q0, o = q0 * 3;
        proj(pts[o] + (pts[o + 3] - pts[o]) * qf, pts[o + 1] + (pts[o + 4] - pts[o + 1]) * qf, pts[o + 2] + (pts[o + 5] - pts[o + 2]) * qf);
        var vis = Z > 0 || X * X + Y * Y > 1;
        var x = (cx + X * R) * dpr, y = (cy - Y * R) * dpr;
        if (vis && pen) {
          var lead = ph < GROW ? Math.max(0, 1 - (head - u) / 0.28) : 0;           // brighter just behind the growing tip
          var dr = Math.abs(u - run), glow = dr < 0.09 ? 1 - dr / 0.09 : 0;
          var k = Math.min(1, 0.52 + 0.48 * lead * lead + 0.48 * glow * glow) * (Z > 0 && pz > 0 ? 1 : 0.5);
          pctx.beginPath(); pctx.moveTo(px, py); pctx.lineTo(x, y);
          pctx.lineWidth = (1.15 + LK.wide + 0.85 * Math.max(lead, glow)) * dpr;
          pctx.strokeStyle = GOLD_S + Math.min(1, k * alpha * LK.arc).toFixed(3) + ')';
          pctx.stroke();
        }
        if (vis && u >= head && ph < GROW) { hx = x; hy = y; hv = true; }
        px = x; py = y; pz = Z; pen = vis;
        if (u >= head) break;
      }
      if (hv) { pctx.beginPath(); pctx.arc(hx, hy, 1.8 * dpr, 0, TAU); pctx.fillStyle = HOT_S + alpha.toFixed(3) + ')'; pctx.fill(); }   // the growing tip
      // where it leaves, and a ring that opens where it lands
      site(arc.a, 2.1, alpha * (1 - tail), false);
      if (ph >= GROW) {
        var land = Math.min(1, (ph - GROW) / 0.2);
        site(arc.b, 2.1, alpha * (1 - tail), false);
        site(arc.b, 2.5 + 9 * land, alpha * (1 - land), true);
      }
    }
  }

  // The light theme only: a wash of ink under the glyphs, lighter where the light falls and heavier towards the
  // limb, so that the sphere has a body and an edge on white paper. Drawn under what is already on the canvas.
  function body(a, lx, ly) {
    if (a <= 0.01) return;
    var X0 = cx * dpr, Y0 = cy * dpr, Rd = R * dpr;
    var gr = pctx.createRadialGradient(X0 + lx * Rd * 0.42, Y0 - ly * Rd * 0.42, Rd * 0.04, X0, Y0, Rd);
    gr.addColorStop(0, 'rgba(80, 132, 232, 0.035)');
    gr.addColorStop(0.62, 'rgba(56, 108, 218, 0.085)');
    gr.addColorStop(0.9, 'rgba(40, 90, 204, 0.16)');
    gr.addColorStop(1, 'rgba(28, 72, 186, 0.3)');
    pctx.save();
    pctx.globalCompositeOperation = 'destination-over';
    pctx.globalAlpha = a > 1 ? 1 : a;
    pctx.fillStyle = gr;
    pctx.beginPath(); pctx.arc(X0, Y0, Rd, 0, TAU); pctx.fill();
    pctx.restore();
  }

  // Each orbit is a circle in the globe's frame, spanned by two unit vectors (u along the equator at
  // its node, v tilted up by its inclination). Projecting it with proj() applies the globe's rotation.
  ORBITS.forEach(function (g) {
    var o = g.node * D2R, i = g.inc * D2R;
    g.u = [Math.sin(o), 0, Math.cos(o)];
    g.v = [Math.cos(i) * Math.cos(o), Math.sin(i), -Math.cos(i) * Math.sin(o)];
  });
  var BM = 240, BX = new Float32Array(BM + 1), BY = new Float32Array(BM + 1), BS = new Int8Array(BM + 1);
  // k: how far out the orbits sit (1 = their full height above the surface); they close in as they fade in.
  function drawOrbits(t, oa, k) {
    pctx.lineJoin = 'round';
    for (var q = 0; q < ORBITS.length; q++) {
      var g = ORBITS[q], r = 1 + (g.r - 1) * k, gu = g.u, gv = g.v, i;
      for (i = 0; i <= BM; i++) {
        var th = i / BM * TAU, co = Math.cos(th) * r, si = Math.sin(th) * r;
        proj(co * gu[0] + si * gv[0], co * gu[1] + si * gv[1], co * gu[2] + si * gv[2]);
        BX[i] = (cx + X * R) * dpr; BY[i] = (cy - Y * R) * dpr;
        BS[i] = Z < 0 && X * X + Y * Y < 1 ? 0 : Z >= 0 ? 2 : 1;   // 0 hidden by the globe, 1 far side, 2 near side
      }
      // the orbit itself: the far side fainter than the near side
      for (var side = 1; side <= 2; side++) {
        pctx.beginPath();
        for (i = 0; i < BM; i++) {
          if (!BS[i] || !BS[i + 1] || (BS[i] < BS[i + 1] ? BS[i] : BS[i + 1]) !== side) continue;
          pctx.moveTo(BX[i], BY[i]); pctx.lineTo(BX[i + 1], BY[i + 1]);
        }
        pctx.lineCap = 'round';
        pctx.lineWidth = (g.w + LK.wide) * dpr;
        pctx.strokeStyle = LINE + Math.min(1, g.a * oa * (side === 2 ? 0.5 : 0.2) * LK.line).toFixed(3) + ')';
        pctx.stroke();
      }
      // satellites: a gold point with a short tail fading behind it
      var dir = g.sp >= 0 ? 1 : -1, TAIL = 14;
      pctx.lineCap = 'butt';
      for (var h = 0; h < g.n; h++) {
        var head = ((g.ph + h * TAU / g.n + (reduce ? 0 : g.sp * t)) / TAU % 1 + 1) % 1 * BM, hi = Math.floor(head);
        for (var s = 0; s < TAIL; s++) {
          var i0 = ((hi - dir * s) % BM + BM) % BM, i1 = ((hi - dir * (s + 1)) % BM + BM) % BM;
          if (!BS[i0] || !BS[i1]) continue;
          var f = 1 - s / TAIL, al = f * f * oa * (BS[i0] === 2 ? 1 : 0.5);
          pctx.beginPath(); pctx.moveTo(BX[i0], BY[i0]); pctx.lineTo(BX[i1], BY[i1]);
          pctx.lineWidth = (g.w + LK.wide + 0.5 * f) * dpr;
          pctx.strokeStyle = GOLD_S + al.toFixed(3) + ')';
          pctx.stroke();
        }
        if (BS[hi]) {
          pctx.beginPath(); pctx.arc(BX[hi], BY[hi], (1.9 + LK.wide) * dpr, 0, TAU);
          pctx.fillStyle = SAT_S + (oa * (BS[hi] === 2 ? 1 : 0.55)).toFixed(3) + ')';
          pctx.fill();
        }
      }
    }
  }

  // ── Frame ──
  var lastE = -1, lastO = -1, lastS = -1, lastT = -1, lastG = -1, spinAcc = 0, lastMut = 0;
  function draw(t) {
    var p = progress();
    var e = ease(clamp((p - 0.2) / 0.6, 0, 1));   // 0 = arc at rest, 1 = complete sphere
    var sink = smooth(0, 0.26, p) * (1 - smooth(0.34, 0.8, p));   // first the globe drops away from the clips, then it comes back as a ball
    var ps = smooth(0, 0.2, p);
    if (Math.abs(ps - lastS) > 0.001) { stage.style.setProperty('--s', ps.toFixed(4)); lastS = ps; }
    var oa = smooth(0.5, 0.92, p);         // how far the sphere's own details have faded in (kept for the stylesheet's --o)
    if (Math.abs(e - lastE) > 0.001) { stage.style.setProperty('--e', e.toFixed(4)); lastE = e; }
    if (Math.abs(oa - lastO) > 0.001) { stage.style.setProperty('--o', oa.toFixed(4)); lastO = oa; }
    // The stages: they come up in the pause between the two (the clips have gone and the globe is down, so the middle
    // of the sky is free) and stay; --g is how far the globe has taken the place of the middle one, the others
    // having moved aside for it (assets/style.css, .hero-stages; its --R is R1 below).
    var pt = smooth(0.2, 0.3, p), pg = smooth(0.4, 0.66, p);
    if (Math.abs(pt - lastT) > 0.001) { stage.style.setProperty('--t', pt.toFixed(4)); lastT = pt; }
    if (Math.abs(pg - lastG) > 0.001) { stage.style.setProperty('--g', pg.toFixed(4)); lastG = pg; }

    cx = W / 2; cy = lerp(cy0, cy1, e) + H * SINK * sink; R = lerp(R0, R1, e);
    var tiltLim = lerp(DRAG_TILT[0], DRAG_TILT[1], e);
    var tilt = (lerp(TILT_HERO, TILT_BALL, e) + clamp(userTilt, -tiltLim, tiltLim)) * D2R;
    var lonC = (VIEW_LON - spinAcc - e * 40) * D2R;   // spinAcc grows every frame: the globe never stops turning
    cl = Math.cos(lonC); sl = Math.sin(lonC); ct = Math.cos(tilt); st = Math.sin(tilt);
    var roll = -AXIS * e * D2R; rc = Math.cos(roll); rs = Math.sin(roll);

    // On load the rain reveals the globe first; the steady image fills in a moment later.
    var seen = reduce ? 1 : smooth(0, 1.4, t), steady = reduce ? 0.78 : 0.78 * smooth(0.9, 3.4, t);

    // Light: from the upper front at rest, swinging to the side once it is a sphere (gives a day/night edge).
    var lx = lerp(0, -0.32, e), ly = lerp(0.55, 0.42, e), lz = lerp(0.835, 0.85, e);
    var ln = Math.sqrt(lx * lx + ly * ly + lz * lz); lx /= ln; ly /= ln; lz /= ln;
    var hx = lx, hy = ly, hz = lz + 1, hn = Math.sqrt(hx * hx + hy * hy + hz * hz); hx /= hn; hy /= hn; hz /= hn;   // half vector for the ocean highlight

    var arcA = smooth(0.25, 0.8, e);
    // Rain: where each stream's head is this frame.
    var tr = reduce ? 3 : t, i;
    for (i = 0; i < cols * 2; i++) COL.head[i] = (COL.ph[i] + tr * COL.sp[i]) % COL.per[i];
    // Glyphs flicker: a few cells pick a new symbol each frame.
    if (!reduce && t - lastMut > 0.03) {
      var nm = Math.floor(cols * rows * 0.012), ng = ATLAS.length;
      for (i = 0; i < nm; i++) glyphOf[Math.floor(Math.random() * cols * rows)] = Math.floor(Math.random() * ng);
      lastMut = t;
    }

    U32.fill(0);
    var invR = 1 / R, cellW = cwD / dpr, cellH = chD / dpr, titleFade = H * 0.42;
    var nSites = SITES.length, T0 = TINT[0], T1 = TINT[1], T2 = TINT[2];
    // Graticule: every 10 degrees on the large globe, every 20 on the small one; lines about one glyph wide at any size.
    var gN = R > 700 ? 18 : 9, gThr = Math.min(0.05, Math.max(0.003, 3.2 * gN / (Math.PI * R)));

    for (var r = 0; r < rows; r++) {
      var yc = (r + 0.5) * cellH, Yv = (cy - yc) * invR, rowBase = r * cols, pixRow = r * chD * PW * 4;
      var bgK = LK.rainBg * (yc < titleFade ? 0.55 : 1);
      for (var c = 0; c < cols; c++) {
        var idx = rowBase + c;

        // rain tail at this cell
        var c2 = c * 2, d1 = COL.head[c2] - r, d2 = COL.head[c2 + 1] - r, f = 0, isHead = false, u;
        if (d1 < 0) d1 += COL.per[c2];
        if (d2 < 0) d2 += COL.per[c2 + 1];
        if (d1 < COL.len[c2]) { u = 1 - d1 / COL.len[c2]; f = u * u; if (d1 < 1) isHead = true; }
        if (d2 < COL.len[c2 + 1]) { u = 1 - d2 / COL.len[c2 + 1]; u *= u; if (u > f) f = u; if (d2 < 1) isHead = true; }

        // the globe underneath
        var Xv = ((c + 0.5) * cellW - cx) * invR, rr = Xv * Xv + Yv * Yv, lum = 0, gold = 0, inside = rr < 1;
        if (inside) {
          var Zv = Math.sqrt(1 - rr);
          var Xu = Xv * rc + Yv * rs, Yu = -Xv * rs + Yv * rc;                 // undo the lean of the axis
          var gy = Yu * ct + Zv * st, z1 = -Yu * st + Zv * ct;
          var gx = Xu * cl + z1 * sl, gz = -Xu * sl + z1 * cl;
          var latN = Math.asin(gy < -1 ? -1 : gy > 1 ? 1 : gy) / Math.PI, lonN = Math.atan2(gx, gz) / TAU;   // -0.5..0.5
          var mr = Math.floor((0.5 - latN) * LH), mc = Math.floor((lonN + 0.5) * LW);
          if (mr >= LH) mr = LH - 1;
          if (mc >= LW) mc = 0;
          var mi = mr * LW + mc;
          var lam = Xv * lx + Yv * ly + Zv * lz; if (lam < 0) lam = 0;
          var shade = 0.3 + 1.0 * lam, rim = 1 - Zv; rim = rim * rim * rim;
          if (MASK[mi]) {
            lum = TERRAIN[mi] * shade + 0.5 * rim;
          } else {
            // ocean: dark, with a faint latitude/longitude grid and a highlight where the light glances off
            var laG = latN * gN, loG = lonN * 2 * gN;   // in graticule steps
            var gl = Math.abs(laG - Math.round(laG)) < gThr || Math.abs(loG - Math.round(loG)) < gThr ? LK.grid : 0;
            var sp = Xv * hx + Yv * hy + Zv * hz; sp = sp > 0 ? Math.pow(sp, 34) * 0.5 : 0;
            lum = (LK.sea + gl) * shade + sp + 0.55 * rim;
          }
          for (var k = 0; k < nSites; k++) {
            var sv = SITES[k].v, dd = gx * sv[0] + gy * sv[1] + gz * sv[2];
            if (dd > SITE_CUT) { var ang = Math.acos(dd > 1 ? 1 : dd) / SITE_SIGMA, hh = Math.exp(-ang * ang); lum += 1.25 * hh; if (hh > gold) gold = hh; }
          }
        } else if (rr < 1.3) {
          lum = LK.air * Math.exp(-(Math.sqrt(rr) - 1) / 0.028);   // thin atmosphere just outside the limb
        }

        var I = lum * seen * (steady + LK.rainIn * f);
        if (!inside) I += bgK * f;
        if (isHead) { I = I * LK.headK + (inside ? LK.headIn * seen : LK.headOut); glyphOf[idx] = Math.floor(Math.random() * ATLAS.length); }
        if (I < 0.035) continue;

        // colour: tint → white-hot as it gets brighter; gold in lit regions and on streams
        var Ic = I > 1 ? 1 : I, w = I > 1.1 ? (I - 1.1) * 0.9 : 0; if (w > 1) w = 1;
        var cr = T0, cg = T1, cb = T2;
        if (gold > 0.03) { var gk = gold > 1 ? 1 : gold; cr += (GOLD[0] - cr) * gk; cg += (GOLD[1] - cg) * gk; cb += (GOLD[2] - cb) * gk; }
        if (LIGHT) {
          if (inside && w < Ic * 0.45) w = Ic * 0.45;                  // on paper more light is darker ink: land goes towards navy
          if (gold > 0.03) w *= 1 - (gold > 1 ? 1 : gold);           // and a lit region stays amber instead of going to the darkest ink
        }
        cr += (HOT[0] - cr) * w; cg += (HOT[1] - cg) * w; cb += (HOT[2] - cb) * w;

        var G = ATLAS[glyphOf[idx]], off = G.off, val = G.val, base = pixRow + c * cwD * 4, q, nq = off.length, o, v;
        if (LIGHT) {
          // ink on paper: the colour stays, the amount of it is the brightness
          var A = 255 * (inside ? Math.pow(Ic, 0.72) : Ic);        // the globe is inked firmly, the rain around it only lightly
          for (q = 0; q < nq; q++) { o = base + off[q]; D[o] = cr; D[o + 1] = cg; D[o + 2] = cb; D[o + 3] = A * val[q]; }
        } else {
          cr *= Ic; cg *= Ic; cb *= Ic;
          for (q = 0; q < nq; q++) { o = base + off[q]; v = val[q]; D[o] = cr * v; D[o + 1] = cg * v; D[o + 2] = cb * v; D[o + 3] = 255; }
        }
      }
    }
    pctx.putImageData(img, 0, 0);
    if (LIGHT) body(seen * (0.62 + 0.38 * e), lx, ly);   // lighter while only the horizon shows: there the whole cap is near the limb
    if (oa > 0.01) drawOrbits(t, oa, 0.72 + 0.28 * oa);
    if (arcA > 0.01) drawArcs(t, arcA);
    if (bctx) { bctx.clearRect(0, 0, bloom.width, bloom.height); bctx.drawImage(pcv, 0, 0, bloom.width, bloom.height); }
    if (window.OXS_FAN) window.OXS_FAN(cx, cy0, R0, reduce ? 0 : t, p);   // the clips keep the horizon's resting shape while the globe leaves
  }

  // ── Loop: only while the hero is on screen ──
  var running = false, t0 = null, lastT = 0;
  function frame(now) {
    if (!running) return;
    requestAnimationFrame(frame);
    if (t0 === null) t0 = now;
    var t = (now - t0) / 1000;
    var dt = Math.min(t - lastT, 0.1);
    if (!dragging) {
      // turning by itself, plus whatever speed the hand left behind, which dies away
      spinAcc += ((reduce ? 0 : lerp(SPIN_HERO, SPIN, lastE > 0 ? lastE : 0)) + vLon) * dt;
      userTilt += vTilt * dt;
      var glide = Math.exp(-dt / DRAG_GLIDE);
      vLon *= glide; vTilt *= glide * glide;
      if (t - letGo > 1.2) userTilt *= Math.exp(-dt / DRAG_HOME);
    }
    lastT = t;
    draw(t);
  }
  function start() { if (!running) { running = true; requestAnimationFrame(frame); } }

  // ── Turning the globe by hand ──
  var dragging = false, userTilt = 0, vLon = 0, vTilt = 0, letGo = -10, px0 = 0, py0 = 0, pt0 = 0;
  function onGlobe(ev) {
    var b = stage.getBoundingClientRect(), dx = ev.clientX - b.left - cx, dy = ev.clientY - b.top - cy;
    return R > 0 && dx * dx + dy * dy <= R * R;
  }
  function dragMove(ev) {
    if (!dragging) return;
    var dx = ev.clientX - px0, dy = ev.clientY - py0, now = performance.now(), dts = Math.max((now - pt0) / 1000, 0.004);
    px0 = ev.clientX; py0 = ev.clientY; pt0 = now;
    // the pointer's move, taken back through the lean of the axis, then turned into degrees on the surface
    var k = 1 / (R * D2R), dLon = (dx * rc - dy * rs) * k, dTilt = (dx * rs + dy * rc) * k;
    var lim = lerp(DRAG_TILT[0], DRAG_TILT[1], lastE > 0 ? lastE : 0);
    spinAcc += dLon;
    userTilt = clamp(userTilt + dTilt, -lim, lim);
    vLon = lerp(vLon, clamp(dLon / dts, -260, 260), 0.35);
    vTilt = lerp(vTilt, clamp(dTilt / dts, -160, 160), 0.35);
    ev.preventDefault();
  }
  function dragEnd() {
    if (!dragging) return;
    dragging = false; letGo = lastT;
    if (performance.now() - pt0 > 120) { vLon = 0; vTilt = 0; }   // held still before letting go: no glide
    stage.style.cursor = 'grab';
    window.removeEventListener('pointermove', dragMove);
    window.removeEventListener('pointerup', dragEnd);
    window.removeEventListener('pointercancel', dragEnd);
  }
  stage.addEventListener('pointerdown', function (ev) {
    if (dragging || (ev.pointerType === 'mouse' && ev.button !== 0) || !onGlobe(ev)) return;
    dragging = true; vLon = 0; vTilt = 0;
    px0 = ev.clientX; py0 = ev.clientY; pt0 = performance.now();
    stage.style.cursor = 'grabbing';
    window.addEventListener('pointermove', dragMove, { passive: false });
    window.addEventListener('pointerup', dragEnd);
    window.addEventListener('pointercancel', dragEnd);
    ev.preventDefault();   // no text selection while the globe is being turned
  });
  stage.addEventListener('pointermove', function (ev) {
    if (!dragging) stage.style.cursor = onGlobe(ev) ? 'grab' : '';
  });
  stage.style.touchAction = 'pan-y';   // on a touch screen a vertical swipe still scrolls the page; a sideways one turns the globe
  function stop() { running = false; }

  resize();
  draw(0);
  window.addEventListener('resize', function () { resize(); draw(Math.max(lastT, 4)); });
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(function (en) { en[0].isIntersecting ? start() : stop(); }).observe(stage);
  } else {
    start();
  }
})();
