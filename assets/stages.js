/* The row of stages one submission goes through, drawn the same way wherever it shows: on the contribute page
   (portal.html, the submission being written or changed) and on the profile page (one row per submission).

     OXS_STAGE_ROW(ol, stages, filed, one)
       ol       an <ol class="stages">, emptied and filled
       stages   what the sign-in service reports, in order: [{ key, state: 'upcoming' | 'open' | 'closed', opens, closes }]
       filed    true when this submission has passed the first stage (its expression of interest is in)

       one      { id, team, here } when the row is that of a submission somebody can carry on with: the stages that
                can be done now become links. The check follows the expression of interest; handing in data follows
                once the page of the check was opened for this submission (OXS_STAGE_SEEN(id) notes that, in this
                browser). team: of the organising team, who get there before the day. here: the stage of this page

     OXS_STAGE_NAV(box, here, id, stages)
       "previous" and "next" at the end of the page of a stage, for whoever does not see that the row on top can be
       clicked. id: the submission, or 0 on a page opened without one; stages as above, or nothing

     OXS_STAGE_NAME(key)        the name of a stage in the visitor's language
     OXS_NOTICES(box, notices, auth)
       shows the messages the organising team left this person (so far one kind: a submission of theirs was
       removed), each with a button that puts it away for good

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

  window.OXS_STAGE_NAME = function (key) { return NAME[key] ? T(NAME[key][0], NAME[key][1]) : String(key || ''); };

  window.OXS_NOTICES = function (box, notices, auth) {
    if (!box) return;
    box.textContent = '';
    (notices || []).forEach(function (n) {
      if (n.kind !== 'removed') return;
      var item = document.createElement('div'), text = document.createElement('p'), ok = document.createElement('button');
      item.className = 'notice'; item.setAttribute('role', 'status');
      // the sentence is the page's, the name inside it is theirs and stays as they wrote it
      var parts = T('nt.removed', 'The organising team removed your submission “{name}” on {date}.',
        { name: '\u0001', date: day(new Date(n.created_at).toISOString().slice(0, 10)) }).split('\u0001');
      var name = document.createElement('b');
      name.textContent = n.dataset_name || ''; name.setAttribute('translate', 'no');
      text.appendChild(document.createTextNode(parts[0])); text.appendChild(name); text.appendChild(document.createTextNode(parts[1] || ''));
      item.appendChild(text);
      if (n.reason) {
        var why = document.createElement('p'), said = document.createElement('span'), lead = T('nt.reason', 'Reason: {reason}', { reason: '\u0001' }).split('\u0001');
        why.className = 'notice-why'; said.textContent = n.reason; said.setAttribute('translate', 'no');
        why.appendChild(document.createTextNode(lead[0])); why.appendChild(said); why.appendChild(document.createTextNode(lead[1] || ''));
        item.appendChild(why);
      }
      ok.type = 'button'; ok.className = 'link-btn'; ok.textContent = T('nt.dismiss', 'Dismiss');
      ok.addEventListener('click', function () {
        ok.disabled = true;
        auth.request('/notices/' + n.id + '/read', { method: 'POST', body: { read: true } }).then(function (r) {
          if (r.status === 200 || r.status === 404) item.remove(); else ok.disabled = false;
        }, function () { ok.disabled = false; });
      });
      item.appendChild(ok);
      box.appendChild(item);
    });
    box.hidden = !box.children.length;
  };

  function seen(id) { try { return window.localStorage.getItem('oxs.seen.' + id) === '1'; } catch (e) { return true; } }
  window.OXS_STAGE_SEEN = function (id) { try { window.localStorage.setItem('oxs.seen.' + id, '1'); } catch (e) {} };
  // where a stage of a submission is done, or '' while it is not its turn
  function place(key, one, opens) {
    var begun = one.team || (!!opens && new Date().toISOString().slice(0, 10) >= opens);
    if (key === 'eoi') return 'portal.html#edit=' + one.id;
    if (key === 'precheck' && begun) return 'precheck.html?s=' + one.id + '#submission';
    if (key === 'submission' && begun && seen(one.id)) return 'upload.html?s=' + one.id;
    return '';
  }

  var PAGE = [['eoi', 'portal.html'], ['precheck', 'precheck.html'], ['submission', 'upload.html'], ['verification', ''], ['authorship', '']];
  window.OXS_STAGE_NAV = function (box, here, id, stages) {
    var P = window.OXS_PREFS || {}, at = PAGE.map(function (p) { return p[0]; }).indexOf(here);
    box.textContent = ''; box.setAttribute('aria-label', T('st.aria', 'Stages of contributing'));
    function step(to, cls, key, fallback) {
      if (!to) return;
      var name = window.OXS_STAGE_NAME(to[0]), e = document.createElement(to[1] ? 'a' : 'span');
      if (to[1]) {
        e.className = 'btn ' + cls; e.textContent = T(key, fallback, { stage: name });
        e.href = to[1] + (!id ? '' : to[0] === 'eoi' ? '#edit=' + id : '?s=' + id);
      } else {                                    // nothing to do there yet: when it is
        var st = (stages || []).filter(function (s) { return s.key === to[0]; })[0] || {}, fb = (P.stageDates || {})[to[0]] || {};
        var opens = st.opens || fb.opens, closes = st.closes || fb.closes;
        e.className = 'later';
        e.textContent = T('nv.later', 'Next: {stage}', { stage: name }) + (opens && closes && P.range ? ' · ' + P.range(opens, closes) : '');
      }
      box.appendChild(e);
    }
    step(PAGE[at - 1], 'btn-line', 'nv.prev', '← Previous: {stage}');
    step(PAGE[at + 1], 'btn-gold', 'nv.next', 'Next: {stage} →');
    box.hidden = false;
  };

  window.OXS_STAGE_ROW = function (ol, stages, filed, one) {
    var P = window.OXS_PREFS || {}, fbAll = P.stageDates || {};
    ol.textContent = '';
    ol.style.gridTemplateColumns = 'repeat(' + Math.max(1, stages.length) + ', 1fr)';
    stages.forEach(function (st, i) {
      var li = document.createElement('li'), name = document.createElement('b'), when = document.createElement('small');
      var done = filed && i === 0, known = NAME[st.key], fb = fbAll[st.key] || {};
      var opensIso = st.opens || fb.opens || '', closesIso = st.closes || fb.closes || '';
      var closesShort = P.dayMonth && closesIso ? P.dayMonth(closesIso) : day(closesIso);
      var to = one ? place(st.key, one, opensIso) : '', passed = done || (!!to && st.key === 'precheck' && seen(one.id));
      li.className = (passed ? 'is-done ' : '') + 'is-' + (!one || i > 2 || st.key === 'eoi' ? st.state : to ? 'open' : 'upcoming') + (one && one.here === st.key ? ' is-here' : '');
      li.setAttribute('data-stage', st.key);
      if (one && one.here ? one.here === st.key : st.state === 'open') li.setAttribute('aria-current', 'step');
      name.textContent = known ? T(known[0], known[1]) : st.key;
      when.textContent = done ? T('st.submitted', 'Submitted')
        : st.state === 'open' ? (closesShort ? T('st.openuntil', 'Open now – {date}', { date: closesShort }) : T('st.opennow', 'Open now'))
        : st.state === 'closed' ? T('st.closed', 'Closed')
        : opensIso && closesIso && P.range ? P.range(opensIso, closesIso)
        : opensIso ? T('st.opens', 'Opens {date}', { date: day(opensIso) }) : T('st.notyet', 'Not open yet');
      var box = li;
      if (to && one.here !== st.key) { box = document.createElement('a'); box.href = to; li.appendChild(box); }
      box.appendChild(sign(st.key, i + 1)); box.appendChild(name); box.appendChild(when);
      ol.appendChild(li);
    });
  };
})();
