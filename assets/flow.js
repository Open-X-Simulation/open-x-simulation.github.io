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
  auth.request('/eois').then(function (r) {
    if (r.status !== 200 || !(r.body.eois || []).some(function (e) { return e.id === id; })) return;
    window.OXS_STAGE_SEEN(id);
    function draw() { window.OXS_STAGE_ROW(row, r.body.stages || [], true, { id: id, team: team(), here: 'precheck' }); row.hidden = false; }
    draw(); document.addEventListener('oxs:lang', draw);
  }).catch(function () {});
})();
