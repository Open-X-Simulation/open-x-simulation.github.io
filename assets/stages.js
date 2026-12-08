/* The row of stages one submission goes through, drawn the same way wherever it shows: on the contribute page
   (portal.html, the submission being written or changed) and on the profile page (one row per submission).

     OXS_STAGE_ROW(ol, stages, filed)
       ol       an <ol class="stages">, emptied and filled
       stages   what the sign-in service reports, in order: [{ key, state: 'upcoming' | 'open' | 'closed', opens, closes }]
       filed    true when this submission has passed the first stage (its expression of interest is in)

   A stage shows its sign in a circle, its name, and one line about when it is open. Which stages exist and when
   they open is the service's to say (backend/src/worker.js, STAGES and the STAGEn dates); a stage this file has no
   sign for still shows, with its number. */
(function () {
  'use strict';
  var NS = 'http://www.w3.org/2000/svg';
  // each sign: the shapes of a 24 × 24 line drawing
  var SIGN = {
    eoi: [['path', { d: 'M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z' }], ['path', { d: 'M14 3v5h5' }], ['path', { d: 'M9 13h6M9 17h4' }]],
    precheck: [['rect', { x: 8.5, y: 2.5, width: 7, height: 4, rx: 1 }],
               ['path', { d: 'M15.5 4.5H18a2 2 0 0 1 2 2V19.5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6.5a2 2 0 0 1 2-2h2.5' }], ['path', { d: 'm9 14 2.2 2.2L15.2 12' }]],
    submission: [['path', { d: 'M20.5 15v3.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2V15' }], ['path', { d: 'm16.5 8-4.5-4.5L7.5 8' }], ['path', { d: 'M12 3.5V15' }]],
    verification: [['path', { d: 'M12 21.5s7.5-3.6 7.5-9.5V5.3L12 2.5 4.5 5.3V12c0 5.9 7.5 9.5 7.5 9.5z' }], ['path', { d: 'm8.8 11.9 2.3 2.3 4.1-4.2' }]],
    authorship: [['circle', { cx: 9, cy: 7.5, r: 3.7 }], ['path', { d: 'M2.5 20.5v-1.5a4.5 4.5 0 0 1 4.5-4.5h4a4.5 4.5 0 0 1 4.5 4.5v1.5' }], ['path', { d: 'm16.3 10.8 2 2 3.7-3.8' }]]
  };
  var NAME = {
    eoi: ['st.eoi', 'Expression of interest'], precheck: ['st.precheck', 'Pre-submission check'], submission: ['st.submission', 'Data submission'],
    verification: ['st.verification', 'Data verification'], authorship: ['st.authorship', 'Authorship confirmation']
  };
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  function T(key, fallback, values) { return window.OXS_T ? window.OXS_T(key, fallback, values) : String(fallback).replace(/\{(\w+)\}/g, function (m, n) { return values && n in values ? values[n] : m; }); }
  // '2027-03-01' → '1 Mar 2027', or the way the visitor's language writes it
  function day(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
    if (m && window.OXS_PREFS && window.OXS_PREFS.date) return window.OXS_PREFS.date(m[0]);
    return m ? (+m[3]) + ' ' + MONTHS[+m[2] - 1] + ' ' + m[1] : '';
  }
  function sign(key, n) {
    var box = document.createElement('span');
    box.className = 'n';
    if (!SIGN[key]) { box.textContent = String(n); return box; }
    var svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true');
    SIGN[key].forEach(function (s) {
      var shape = document.createElementNS(NS, s[0]);
      Object.keys(s[1]).forEach(function (a) { shape.setAttribute(a, s[1][a]); });
      svg.appendChild(shape);
    });
    box.appendChild(svg);
    return box;
  }

  window.OXS_STAGE_ROW = function (ol, stages, filed) {
    ol.textContent = '';
    ol.style.gridTemplateColumns = 'repeat(' + Math.max(1, stages.length) + ', 1fr)';
    stages.forEach(function (st, i) {
      var li = document.createElement('li'), name = document.createElement('b'), when = document.createElement('small');
      var done = filed && i === 0, known = NAME[st.key];
      li.className = (done ? 'is-done ' : '') + 'is-' + st.state;
      li.setAttribute('data-stage', st.key);
      if (st.state === 'open') li.setAttribute('aria-current', 'step');
      name.textContent = known ? T(known[0], known[1]) : st.key;
      when.textContent = done ? T('st.submitted', 'Submitted')
        : st.state === 'open' ? (st.closes ? T('st.openuntil', 'Open until {date}', { date: day(st.closes) }) : T('st.opennow', 'Open now'))
        : st.state === 'closed' ? T('st.closed', 'Closed')
        : st.opens ? T('st.opens', 'Opens {date}', { date: day(st.opens) }) : T('st.notyet', 'Not open yet');
      li.appendChild(sign(st.key, i + 1)); li.appendChild(name); li.appendChild(when);
      ol.appendChild(li);
    });
  };
})();
