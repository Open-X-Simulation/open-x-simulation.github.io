/* precheck.html and format.html as a step of one submission (?s=<id>, from the row of stages): the same row on top, and
   links that keep the submission. Without ?s= they are pages of their own for everybody. */
(function () {
  'use strict';
  var auth = window.OXS_AUTH, id = +(/[?&]s=(\d{1,12})\b/.exec(window.location.search) || [])[1], row = document.getElementById('stages');
  var out = document.getElementById('signOut'), admin = document.getElementById('adminLink'), s = auth && auth.session();
  if (!s) return;
  if (out) out.addEventListener('click', function () { out.disabled = true; auth.signOut().then(function () { window.location.href = 'index.html'; }); });
  function team() { return !!((auth.session() || s).user || {}).role; }
  if (admin) admin.hidden = !team();
  if (!id) return;
  Array.prototype.forEach.call(document.querySelectorAll('main a[href]'), function (a) {
    var m = /^(precheck|format|upload)\.html(#.*)?$/.exec(a.getAttribute('href'));
    if (m) a.setAttribute('href', m[1] + '.html?s=' + id + (m[2] || ''));
  });
  if (!row) return;
  // the commands on precheck.html, with the code of this submission in them (codeOf in backend/upload/src/worker.js)
  function fillCode() {
    var places = ['prompt', 'terminal'].map(function (x) { return document.getElementById(x); }), hint = document.querySelector('[data-i18n="v.nonce"]');
    if (!places[0] || !places[1] || !window.crypto || !window.crypto.subtle) return;
    window.crypto.subtle.digest('SHA-256', new TextEncoder().encode('oxs-submission:' + id)).then(function (d) {
      var code = Array.prototype.map.call(new Uint8Array(d), function (b) { return (b + 256).toString(16).slice(1); }).join('').slice(0, 48);
      function fill() {
        places.forEach(function (e) { e.textContent = e.textContent.replace('YOUR_CODE', code); });
        if (hint) { hint.setAttribute('data-i18n', 'v.noncein'); hint.textContent = window.OXS_T('v.noncein'); }
      }
      fill(); document.addEventListener('oxs:lang', fill);
    }).catch(function () {});
  }
  auth.request('/eois').then(function (r) {
    if (r.status !== 200 || !(r.body.eois || []).some(function (e) { return e.id === id; })) return;
    window.OXS_STAGE_SEEN(id);
    function draw() { window.OXS_STAGE_ROW(row, r.body.stages || [], true, { id: id, team: team(), here: 'precheck' }); row.hidden = false; }
    draw(); document.addEventListener('oxs:lang', draw);
    fillCode();
  }).catch(function () {});
})();
