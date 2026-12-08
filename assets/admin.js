/* The admin page (admin.html): what was filed and who registered, for the organising team.

   The page holds no data of its own. Everything comes from the sign-in service, which checks on every call that the
   signed-in account is on the team ('owner' or 'admin' in its roles table); anybody else is told so and shown nothing.
   Owners can let a registered person in, or take that away again; owners themselves are set in the database only
   (backend/README.md). Everything contributors typed is put on the page as text, never as markup. */
(function () {
  'use strict';

  var auth = window.OXS_AUTH, page = document.getElementById('admin');
  if (!page || !auth) return;

  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var VIA = { github: 'GitHub', modelscope: 'ModelScope' };
  // every answer of a form, in the order of the form: [field, heading]
  var ANSWERS = [['dataset_name', 'Dataset name'], ['original', 'Existing name or link'], ['lead', 'Dataset lead'], ['email', 'Contact email'],
    ['institutions', 'Institutions'], ['team', 'Team members'], ['simulators', 'Simulators'], ['embodiments', 'Embodiments'],
    ['description', 'What the data contains'], ['scale', 'Approximate size'], ['completion', 'Ready by'], ['authors', 'Authors']];

  var $ = function (id) { return document.getElementById(id); };
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = text;
    return e;
  }
  function day(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || '');
    return m ? (+m[3]) + ' ' + MONTHS[+m[2] - 1] + ' ' + m[1] : '';
  }
  function dayOf(ms) { return ms ? day(new Date(ms).toISOString()) : ''; }
  function account(a) { return (VIA[a.provider] || a.provider) + ' · ' + a.login; }
  function show(v) { return Array.isArray(v) ? v.join(', ') : (v || ''); }
  function leave(to) { window.location.replace(to); }

  var eois = [], users = [], me = null;

  // ── expressions of interest ──
  function matches(e, q) {
    if (!q) return true;
    var hay = ANSWERS.map(function (a) { return show(e[a[0]]); }).join('\n') + '\n' + e.account.login + '\n' + (e.account.name || '');
    return hay.toLowerCase().indexOf(q) >= 0;
  }
  function drawEois() {
    var body = $('eoiRows'), q = $('eoiSearch').value.trim().toLowerCase(), n = 0;
    body.textContent = '';
    eois.forEach(function (e) {
      if (!matches(e, q)) return;
      n++;
      var tr = el('tr', 'row'), more = el('tr', 'more'), cell = el('td'), dl = el('dl');
      [el('td', 'strong', e.dataset_name), null, el('td', null, show(e.simulators)), el('td', null, show(e.embodiments)),
       el('td', 'nowrap', day(e.completion)), el('td', 'nowrap', dayOf(e.created_at)), el('td', 'mono', account(e.account))].forEach(function (td, i) {
        if (i === 1) { td = el('td'); td.appendChild(el('span', null, e.lead)); td.appendChild(el('small', null, e.institutions)); }
        tr.appendChild(td);
      });
      tr.tabIndex = 0; tr.setAttribute('aria-expanded', 'false');
      cell.colSpan = 7;
      ANSWERS.forEach(function (a) {
        var v = show(e[a[0]]);
        if (!v) return;
        dl.appendChild(el('dt', null, a[1]));
        var dd = el('dd');
        if (a[0] === 'email') { var m = el('a', null, v); m.href = 'mailto:' + v; dd.appendChild(m); }
        else if (a[0] === 'original' && /^https?:\/\/\S+$/.test(v)) { var l = el('a', null, v); l.href = v; l.target = '_blank'; l.rel = 'noopener noreferrer'; dd.appendChild(l); }
        else dd.textContent = a[0] === 'completion' ? day(v) : v;
        dl.appendChild(dd);
      });
      dl.appendChild(el('dt', null, 'Filed'));
      dl.appendChild(el('dd', null, dayOf(e.created_at) + (e.updated_at > e.created_at + 60000 ? ', changed ' + dayOf(e.updated_at) : '') + ' · by ' + account(e.account) + (e.account.name ? ' (' + e.account.name + ')' : '')));
      cell.appendChild(dl); more.appendChild(cell); more.hidden = true;
      function toggle() { more.hidden = !more.hidden; tr.classList.toggle('is-open', !more.hidden); tr.setAttribute('aria-expanded', more.hidden ? 'false' : 'true'); }
      tr.addEventListener('click', toggle);
      tr.addEventListener('keydown', function (ev) { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); toggle(); } });
      body.appendChild(tr); body.appendChild(more);
    });
    $('eoiEmpty').hidden = n > 0;
    $('eoiEmpty').textContent = eois.length ? 'Nothing matches.' : 'Nothing has been filed yet.';
    $('eoiTable').hidden = n === 0;
    $('eoiCsv').disabled = !eois.length;
  }
  // The whole list as a spreadsheet file.
  function csv() {
    var head = ['ID'].concat(ANSWERS.map(function (a) { return a[1]; }), ['Filed', 'Changed', 'Account', 'Account name']);
    var rows = [head].concat(eois.map(function (e) {
      return [e.id].concat(ANSWERS.map(function (a) { return show(e[a[0]]); }),
        [new Date(e.created_at).toISOString().slice(0, 10), new Date(e.updated_at).toISOString().slice(0, 10), account(e.account), e.account.name || '']);
    }));
    var text = rows.map(function (r) {
      return r.map(function (v) {
        v = String(v === null || v === undefined ? '' : v);
        if (/^[=+\-@\t\r]/.test(v)) v = "'" + v;            // a cell that starts like a formula stays text when opened in a spreadsheet
        return '"' + v.replace(/"/g, '""') + '"';
      }).join(',');
    }).join('\r\n');
    var a = el('a'), url = URL.createObjectURL(new Blob(['﻿' + text], { type: 'text/csv;charset=utf-8' }));
    a.href = url; a.download = 'oxs-expressions-of-interest-' + new Date().toISOString().slice(0, 10) + '.csv';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  // ── people ──
  function drawUsers() {
    var body = $('userRows'), owner = me && me.role === 'owner';
    body.textContent = '';
    users.forEach(function (u) {
      var tr = el('tr'), cell = el('td'), who = el('div', 'who'), role = el('td', 'nowrap');
      if (u.avatar && /^https:\/\//.test(u.avatar)) { var img = el('img'); img.alt = ''; img.loading = 'lazy'; img.referrerPolicy = 'no-referrer'; img.src = u.avatar; who.appendChild(img); }
      else who.appendChild(el('i'));
      who.appendChild(el('span', 'strong', u.name || u.login));
      cell.appendChild(who); tr.appendChild(cell);
      tr.appendChild(el('td', 'mono', account(u)));
      var mail = el('td');
      if (u.email) { var a = el('a', null, u.email); a.href = 'mailto:' + u.email; mail.appendChild(a); } else mail.appendChild(el('span', 'dim', '—'));
      tr.appendChild(mail);
      tr.appendChild(el('td', 'nowrap', dayOf(u.created_at)));
      tr.appendChild(el('td', 'nowrap', dayOf(u.last_login_at)));
      tr.appendChild(el('td', 'num', String(u.eois)));
      if (u.role) role.appendChild(el('span', 'tag' + (u.role === 'owner' ? ' tag-on' : ''), u.role === 'owner' ? 'Owner' : 'Admin'));
      if (owner && u.role !== 'owner') {
        var b = el('button', 'link-btn' + (u.role ? ' danger' : ''), u.role ? 'Remove' : 'Make admin');
        b.type = 'button';
        b.addEventListener('click', function () {
          var on = !u.role, name = u.name || u.login;
          if (!window.confirm(on ? 'Let ' + name + ' (' + account(u) + ') open the admin pages?\n\nThey will be able to read every expression of interest and the list of people, including email addresses.'
                                 : 'Take admin access away from ' + name + ' (' + account(u) + ')?')) return;
          b.disabled = true;
          auth.request('/admin/roles', { method: 'POST', body: { user_id: u.id, admin: on } }).then(function (r) {
            if (r.status === 200) u.role = r.body.role;
            else window.alert('That did not go through. Reload the page and try again.');
            drawUsers();
          }, function () { b.disabled = false; });
        });
        role.appendChild(b);
      }
      tr.appendChild(role);
      body.appendChild(tr);
    });
  }

  // ── tabs ──
  function tab(name) {
    ['eois', 'users'].forEach(function (t) {
      var on = t === name;
      $('tab-' + t).setAttribute('aria-selected', on ? 'true' : 'false');
      $('panel-' + t).hidden = !on;
    });
  }
  $('tab-eois').addEventListener('click', function () { tab('eois'); });
  $('tab-users').addEventListener('click', function () { tab('users'); });
  $('eoiSearch').addEventListener('input', drawEois);
  $('eoiCsv').addEventListener('click', csv);
  $('signOut').addEventListener('click', function () { auth.signOut().then(function () { window.location.href = 'login.html'; }); });

  // ── start ──
  if (!auth.open) { leave('login.html'); return; }
  auth.ready.then(function () { return auth.refresh(); }).then(function (u) {
    if (!u) { leave('login.html'); return; }
    $('who').textContent = u.name || u.login;
    $('whoVia').textContent = account(u);
    return Promise.all([auth.request('/admin/eois'), auth.request('/admin/users')]).then(function (r) {
      if (r[0].status === 403 || r[1].status === 403) {
        $('adminWait').textContent = 'This page is for the organising team. Your account is not on it.';
        $('adminBack').hidden = false; page.hidden = false; $('adminBody').hidden = true;
        return;
      }
      if (r[0].status !== 200 || r[1].status !== 200) throw new Error('unavailable');
      eois = r[0].body.eois || []; users = r[1].body.users || []; me = r[1].body.me;
      $('count-eois').textContent = String(eois.length); $('count-users').textContent = String(users.length);
      $('ownerNote').hidden = !(me && me.role === 'owner');
      $('adminWait').hidden = true; $('adminBody').hidden = false; page.hidden = false;
      drawEois(); drawUsers();
    });
  }).catch(function (e) {
    if (e && e.message === 'signed_out') { leave('login.html'); return; }
    page.hidden = false; $('adminBody').hidden = true;
    $('adminWait').textContent = 'The admin page could not load. Check your connection and reload.';
  });
})();
