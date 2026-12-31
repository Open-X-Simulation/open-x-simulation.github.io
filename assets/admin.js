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
  // the plain answers of a form, in the order of the form: [field, heading, the key of the heading on the page].
  // The authors come after them, one per person. The CSV file keeps the English headings whatever the language.
  var ANSWERS = [['dataset_name', 'Dataset name', 'f.dataset'], ['affiliation', 'Affiliation', 'f.affiliation'], ['contact', 'Contact email', 'f.contact'],
                 ['sim_type', 'Simulator', 'f.simulator'], ['description', 'Dataset description', 'f.description']];
  var PERSON = [['name', 'name'], ['email', 'email'], ['openreview', 'OpenReview ID']];

  var $ = function (id) { return document.getElementById(id); };

  // The visitor's language (assets/prefs.js with assets/text-portal.js). The English written here is what shows
  // when those are missing; {name} in a text is filled from values.
  function T(key, fallback, values) {
    if (window.OXS_T) return window.OXS_T(key, fallback, values);
    return String(fallback).replace(/\{(\w+)\}/g, function (m, k) { return values && values[k] != null ? values[k] : m; });
  }
  // A line of the page that says one fixed thing keeps its key, so that it changes with the language.
  function put(e, key, fallback) { e.setAttribute('data-i18n', key); e.textContent = T(key, fallback); }
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = text;
    return e;
  }
  // What people typed (names, affiliations, dataset and simulator names, addresses) stays as they wrote it: a
  // browser's page translator is told to leave it alone.
  function raw(tag, cls, text) { var e = el(tag, cls, text); e.setAttribute('translate', 'no'); e.classList.add('notranslate'); return e; }
  function day(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || '');
    if (m && window.OXS_PREFS && window.OXS_PREFS.date) return window.OXS_PREFS.date(m[0]);   // written the way the language does
    return m ? (+m[3]) + ' ' + MONTHS[+m[2] - 1] + ' ' + m[1] : '';
  }
  function dayOf(ms) { return ms ? day(new Date(ms).toISOString()) : ''; }
  function account(a) { return (VIA[a.provider] || a.provider) + ' · ' + a.login; }
  function show(v) { return Array.isArray(v) ? v.join(', ') : (v || ''); }
  // Somebody who is not signed in goes to the sign-in page, and comes back here afterwards (assets/portal.js reads this).
  function leave(to) {
    try { window.sessionStorage.setItem('oxs.next', JSON.stringify({ to: 'admin.html', at: Date.now() })); } catch (e) {}
    window.location.replace(to);
  }

  var eois = [], users = [], stages = [], managers = [], me = null;

  // ── expressions of interest ──
  function authors(e) { return Array.isArray(e.authors) ? e.authors : []; }
  function matches(e, q) {
    if (!q) return true;
    var hay = ANSWERS.map(function (a) { return show(e[a[0]]); }).concat(authors(e).map(function (p) { return [p.name, p.email, p.openreview].join(' '); }),
      [e.account.login, e.account.name || '', '#' + e.id, managerName(e.manager)], e.submission ? [e.submission.dataset_id, e.submission.repo] : []).join('\n');
    return hay.toLowerCase().indexOf(q) >= 0;
  }
  // Where a submission stands: its data is still to come, was handed in, or was accepted (the submission service says).
  var STATES = [['waiting', 'No data yet'], ['submitted', 'Data submitted'], ['accepted', 'Accepted']];
  function stateOf(e) { return !e.submission ? 0 : e.submission.state === 'accepted' ? 2 : 1; }
  function stateName(i) { return T('ad.s.' + STATES[i][0], STATES[i][1]); }
  function changed(e) { return Math.max(e.updated_at, e.submission ? e.submission.updated_at : 0); }
  // Each submission is managed by the person behind the ModelScope account it is to invite.
  function managerOf(account) { return managers.filter(function (m) { return m.account === account; })[0]; }
  function managerName(account) { var m = managerOf(account); return m ? m.name : account || ''; }
  function isMine(e) { var m = managerOf(e.manager); return !!m && !!me && m.user_id === me.id; }
  function size(n) {
    var units = ['B', 'KB', 'MB', 'GB', 'TB'], i = 0;
    while (n >= 1000 && i < units.length - 1) { n /= 1000; i++; }
    return (i && n < 100 ? Math.round(n * 10) / 10 : Math.round(n)) + ' ' + units[i];
  }
  function stageName(i) { return stages[i] ? window.OXS_STAGE_NAME(stages[i].key) : ''; }
  var state = -1, sort = { by: 'changed', dir: -1 };                 // the column the list is in order of, and which way
  var ORDER = {
    dataset: function (e) { return String(e.dataset_name || '').toLowerCase(); },
    affiliation: function (e) { return String(e.affiliation || '').toLowerCase(); },
    state: stateOf,
    manager: function (e) { return managerName(e.manager).toLowerCase() || '\uffff'; },
    changed: changed
  };
  var opened = {};                                     // the rows that are unfolded, by id: they stay so when the list is drawn again
  // Who manages it: everybody, me, one of the others, nobody yet
  function byManager(e) { var v = $('eoiManager').value; return !v || (v === 'mine' ? isMine(e) : v === 'none' ? !e.manager : 'a:' + e.manager === v); }
  // the managers and the states to choose from, each with how many submissions there are, and the mark on the column in charge
  function drawTools() {
    var pick = $('eoiManager'), was = pick.value, row = $('eoiStates'), names = managers.map(function (m) { return m.account; });
    function many(f) { return ' (' + eois.filter(f).length + ')'; }
    function option(value, text, f) { var o = el('option', null, text + many(f)); o.value = value; pick.appendChild(o); }
    eois.forEach(function (e) { if (e.manager && names.indexOf(e.manager) < 0) names.push(e.manager); });
    pick.textContent = '';
    option('', T('ad.allmanagers', 'All managers'), function () { return true; });
    if (managers.some(function (m) { return m.user_id === me.id; })) option('mine', T('ad.mine', 'Mine'), isMine);
    names.forEach(function (a) { option('a:' + a, managerName(a), function (e) { return e.manager === a; }); });
    option('none', T('ad.nomanager', 'Not assigned yet'), function (e) { return !e.manager; });
    pick.value = was; if (pick.selectedIndex < 0) pick.value = '';
    var mine = eois.filter(byManager), had = row.contains(document.activeElement);
    row.textContent = '';
    [-1, 0, 1, 2].forEach(function (i) {
      var b = el('button', null, i < 0 ? T('ad.all', 'All') : stateName(i));
      b.type = 'button'; b.setAttribute('aria-pressed', state === i ? 'true' : 'false');
      b.appendChild(el('b', null, String(mine.filter(function (e) { return i < 0 || stateOf(e) === i; }).length)));
      b.addEventListener('click', function () { state = i; drawEois(); });
      row.appendChild(b);
      if (had && state === i) b.focus();
    });
    Array.prototype.forEach.call(document.querySelectorAll('#eoiTable th[data-sort]'), function (th) {
      var on = th.getAttribute('data-sort') === sort.by;
      th.setAttribute('aria-sort', on ? (sort.dir > 0 ? 'ascending' : 'descending') : 'none');
    });
  }
  // the third stage: the data that was handed in
  function handed(e) {
    var s = e.submission, dl = el('dl'), at = raw('a', null, s.repo);
    at.href = 'https://www.modelscope.cn/datasets/' + s.repo; at.target = '_blank'; at.rel = 'noopener';
    function fact(key, name, v) { var dd = raw('dd'); if (v && v.nodeType) dd.appendChild(v); else dd.textContent = v; dl.appendChild(el('dt', null, T(key, name))); dl.appendChild(dd); }
    fact('ad.f.repo', 'ModelScope', at);
    fact('ad.f.id', 'Dataset ID', s.dataset_id);
    if (s.hours !== null) fact('ad.f.hours', 'Hours', String(Math.round(s.hours * 100) / 100));
    fact('ad.f.files', 'Files', s.files + ' · ' + size(s.bytes));
    fact('ad.f.version', 'Version', s.revision);
    fact('ad.f.invited', 'Invited account', s.invited);
    fact('ad.th.filed', 'Submitted', dayOf(s.created_at) + (s.updated_at > s.created_at + 60000 ? T('d.changed', ', changed {date}', { date: dayOf(s.updated_at) }) : ''));
    return dl;
  }
  // the answers of the first stage: the form as it was filed
  function answers(e, team) {
    var dl = el('dl');
    ANSWERS.forEach(function (a) {
      var v = show(e[a[0]]);
      if (!v) return;
      dl.appendChild(el('dt', null, T(a[2], a[1])));
      var dd = raw('dd');
      // an email address; entries filed before the form asked for one may hold a phone number
      if (a[0] === 'contact' && /^[^\s@]+@[^\s@]+$/.test(v)) { var t = el('a', null, v); t.href = 'mailto:' + v; dd.appendChild(t); }
      else if (a[0] === 'contact' && /\d/.test(v)) { var t2 = el('a', null, v); t2.href = 'tel:' + v.replace(/[^\d+]/g, ''); dd.appendChild(t2); }
      else dd.textContent = v;
      dl.appendChild(dd);
    });
    if (team.length) {
      var dd = el('dd'), table = raw('table');
      team.forEach(function (p, i) {
        var row = el('tr'), mail = el('td'), m = el('a', null, p.email);
        m.href = 'mailto:' + p.email; mail.appendChild(m);
        row.appendChild(el('td', null, String(i + 1))); row.appendChild(el('td', null, p.name)); row.appendChild(mail); row.appendChild(el('td', null, p.openreview || ''));
        table.appendChild(row);
      });
      dd.appendChild(table);
      dl.appendChild(el('dt', null, T('f.authors', 'Authors'))); dl.appendChild(dd);
    }
    dl.appendChild(el('dt', null, T('ad.th.filed', 'Submitted')));
    // "8 Dec 2026 · by GitHub · name (Name)": the words around the account are the page's, the account is theirs
    var filed = el('dd', null, dayOf(e.created_at) + (e.updated_at > e.created_at + 60000 ? T('d.changed', ', changed {date}', { date: dayOf(e.updated_at) }) : '') + ' · ');
    var by = T('ad.by', 'by {who}', { who: '\u0001' }).split('\u0001');
    filed.appendChild(document.createTextNode(by[0]));
    filed.appendChild(raw('span', null, account(e.account) + (e.account.name ? ' (' + e.account.name + ')' : '')));
    if (by[1]) filed.appendChild(document.createTextNode(by[1]));
    dl.appendChild(filed);
    return dl;
  }
  // The team removes a submission. Its owner is told on their own pages (the service leaves them a message), with
  // the reason typed here if there is one.
  function remove(e, button) {
    var reason = window.prompt(T('ad.qdelete', 'Delete the submission “{name}” by {account}?\n\nThis cannot be undone from this page, and they will see a message saying the organising team removed it. A reason for them (optional):',
      { name: e.dataset_name, account: account(e.account) }), '');
    if (reason === null) return;
    button.disabled = true;
    auth.request('/admin/eois/' + e.id, { method: 'DELETE', body: { reason: reason.trim().slice(0, 500) } }).then(function (r) {
      if (r.status !== 200 && r.status !== 404) { button.disabled = false; window.alert(T('say.reload', 'That did not go through. Reload the page and try again.')); return; }
      eois = eois.filter(function (x) { return x.id !== e.id; });
      users.forEach(function (u) { if (u.id === e.account.id && u.eois > 0) u.eois--; });
      delete opened[e.id];
      $('count-eois').textContent = String(eois.length);
      drawEois(); drawUsers();
    }, function () { button.disabled = false; });
  }
  function drawEois() {
    var body = $('eoiRows'), q = $('eoiSearch').value.trim().toLowerCase(), n = 0;
    drawTools();
    var key = ORDER[sort.by] || ORDER.changed;
    body.textContent = '';
    eois.filter(function (e) { return matches(e, q) && byManager(e) && (state < 0 || stateOf(e) === state); }).sort(function (a, b) {
      var x = key(a), y = key(b);
      return x < y ? -sort.dir : x > y ? sort.dir : b.id - a.id;
    }).forEach(function (e) {
      n++;
      var tr = el('tr', 'row'), more = el('tr', 'more'), cell = el('td'), team = authors(e), name = raw('td', 'strong', e.dataset_name), st = el('td', 'nowrap'), who = el('td', 'nowrap'), si = stateOf(e);
      name.appendChild(el('small', null, '#' + e.id));
      st.appendChild(el('span', 'tag stage-at' + (si ? ' tag-on' : ''), stateName(si)));
      if (e.manager) { who.appendChild(raw('span', null, managerName(e.manager))); if (managerOf(e.manager)) who.appendChild(raw('small', null, e.manager)); }
      else who.appendChild(el('span', 'dim', '—'));
      [name, raw('td', null, e.affiliation), st, who, el('td', 'nowrap', dayOf(changed(e)))].forEach(function (td) { tr.appendChild(td); });
      tr.tabIndex = 0;
      cell.colSpan = 5;
      // unfolded: the row of stages of this submission, then what each stage holds
      var box = el('div', 'sub-more'), line = el('ol', 'stages'), acts = el('div', 'sub-acts'), rm = el('button', 'link-btn danger', T('ad.delete', 'Delete submission'));
      line.setAttribute('aria-label', T('st.aria', 'Stages of contributing'));
      window.OXS_STAGE_ROW(line, stages, true);
      box.appendChild(line);
      stages.forEach(function (s, i) {
        var part = el('section', 'sub-stage' + (s.key === 'submission' && e.submission ? ' is-full' : ''));
        part.appendChild(el('h4', null, T('ad.stagen', 'Stage {n} · {name}', { n: i + 1, name: stageName(i) })));
        part.appendChild(i === 0 ? answers(e, team) : s.key === 'submission' && e.submission ? handed(e) : el('p', 'dim', T('ad.nostage', 'Nothing for this stage yet.')));
        box.appendChild(part);
      });
      rm.type = 'button';
      rm.addEventListener('click', function () { remove(e, rm); });
      acts.appendChild(rm); box.appendChild(acts);
      cell.appendChild(box); more.appendChild(cell);
      function set(open) { more.hidden = !open; tr.classList.toggle('is-open', open); tr.setAttribute('aria-expanded', open ? 'true' : 'false'); if (open) opened[e.id] = 1; else delete opened[e.id]; }
      set(!!opened[e.id]);
      tr.addEventListener('click', function (ev) { if (ev.target.closest && ev.target.closest('a')) return; set(more.hidden); });
      tr.addEventListener('keydown', function (ev) { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); set(more.hidden); } });
      body.appendChild(tr); body.appendChild(more);
    });
    $('eoiEmpty').hidden = n > 0;
    if (eois.length) put($('eoiEmpty'), 'ad.nomatch', 'Nothing matches.'); else put($('eoiEmpty'), 'ad.nothing', 'There are no submissions yet.');
    $('eoiTable').hidden = n === 0;
    $('eoiCsv').disabled = !eois.length;
  }
  // The whole list as a spreadsheet file: one row per dataset, and for each author three columns side by side
  // (name, email, OpenReview ID), as many sets as the longest author list needs.
  function csv() {
    var most = eois.reduce(function (m, e) { return Math.max(m, authors(e).length); }, 0), head = ['ID'].concat(ANSWERS.map(function (a) { return a[1]; })), i;
    for (i = 1; i <= most; i++) PERSON.forEach(function (d) { head.push('Author ' + i + ' ' + d[1]); });
    head.push('Filed', 'Changed', 'Account', 'Account name', 'Status', 'Manager', 'Invite account', 'ModelScope', 'Dataset ID', 'Hours', 'Files', 'Bytes', 'Data submitted');
    var rows = [head].concat(eois.map(function (e) {
      var row = [e.id].concat(ANSWERS.map(function (a) { return show(e[a[0]]); })), team = authors(e);
      for (var k = 0; k < most; k++) PERSON.forEach(function (d) { row.push((team[k] && team[k][d[0]]) || ''); });
      return row.concat([new Date(e.created_at).toISOString().slice(0, 10), new Date(e.updated_at).toISOString().slice(0, 10), account(e.account), e.account.name || '',
        STATES[stateOf(e)][1], managerName(e.manager), e.manager || ''].concat(e.submission ? ['https://www.modelscope.cn/datasets/' + e.submission.repo, e.submission.dataset_id, e.submission.hours, e.submission.files, e.submission.bytes,
        new Date(e.submission.updated_at).toISOString().slice(0, 10)] : ['', '', '', '', '', '']));
    }));
    var text = rows.map(function (r) {
      return r.map(function (v) {
        v = String(v === null || v === undefined ? '' : v);
        if (/^[=+\-@\t\r]/.test(v)) v = "'" + v;            // a cell that starts like a formula stays text when opened in a spreadsheet
        return '"' + v.replace(/"/g, '""') + '"';
      }).join(',');
    }).join('\r\n');
    var a = el('a'), url = URL.createObjectURL(new Blob(['\ufeff' + text], { type: 'text/csv;charset=utf-8' }));
    a.href = url; a.download = 'oxs-submissions-' + new Date().toISOString().slice(0, 10) + '.csv';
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
      // what they put in their profile comes first; the account they signed in with fills the gaps
      var pr = u.profile || {}, id = el('div'), email = pr.email || u.email;
      id.appendChild(raw('span', 'strong', pr.name || u.name || u.login));
      if (pr.affiliation) id.appendChild(raw('small', null, pr.affiliation));
      who.appendChild(id);
      cell.appendChild(who); tr.appendChild(cell);
      tr.appendChild(raw('td', 'mono', account(u)));
      var mail = el('td');
      if (email) { var a = raw('a', null, email); a.href = 'mailto:' + email; mail.appendChild(a); } else mail.appendChild(el('span', 'dim', '—'));
      if (pr.openreview) mail.appendChild(raw('small', null, pr.openreview));
      tr.appendChild(mail);
      tr.appendChild(el('td', 'nowrap', dayOf(u.created_at)));
      tr.appendChild(el('td', 'nowrap', dayOf(u.last_login_at)));
      tr.appendChild(el('td', 'num', String(u.eois)));
      if (u.role) role.appendChild(el('span', 'tag' + (u.role === 'owner' ? ' tag-on' : ''), u.role === 'owner' ? T('role.owner', 'Owner') : T('role.admin', 'Admin')));
      if (owner && u.role !== 'owner') {
        var b = el('button', 'link-btn' + (u.role ? ' danger' : ''), u.role ? T('ad.remove', 'Remove') : T('ad.make', 'Make admin'));
        b.type = 'button';
        b.addEventListener('click', function () {
          var on = !u.role, name = pr.name || u.name || u.login;
          var asked = { name: name, account: account(u) };
          if (!window.confirm(on ? T('ad.qlet', 'Let {name} ({account}) open the admin pages?\n\nThey will be able to read every submission and the list of people, including email addresses.', asked)
                                 : T('ad.qtake', 'Take admin access away from {name} ({account})?', asked))) return;
          b.disabled = true;
          auth.request('/admin/roles', { method: 'POST', body: { user_id: u.id, admin: on } }).then(function (r) {
            if (r.status === 200) u.role = r.body.role;
            else window.alert(T('say.reload', 'That did not go through. Reload the page and try again.'));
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
  $('eoiManager').addEventListener('change', drawEois);
  // a column heading puts the list in its order; a second click turns it round
  Array.prototype.forEach.call(document.querySelectorAll('#eoiTable th[data-sort] button'), function (b) {
    b.addEventListener('click', function () {
      var by = b.parentNode.getAttribute('data-sort');
      sort = sort.by === by ? { by: by, dir: -sort.dir } : { by: by, dir: by === 'changed' ? -1 : 1 };
      drawEois();
    });
  });
  $('eoiCsv').addEventListener('click', csv);
  // the visitor changed the language: what this script wrote is written again
  document.addEventListener('oxs:lang', function () { if (me) { drawEois(); drawUsers(); } });
  $('signOut').addEventListener('click', function () { auth.signOut().then(function () { window.location.href = 'login.html'; }); });

  // ── start ──
  if (!auth.open) { leave('login.html'); return; }
  auth.ready.then(function () { return auth.refresh(); }).then(function (u) {
    if (!u) { leave('login.html'); return; }
    $('who').textContent = u.name || u.login;
    $('whoVia').textContent = account(u);
    return Promise.all([auth.request('/admin/eois'), auth.request('/admin/users'), auth.request('/stages')]).then(function (r) {
      if (r[0].status === 403 || r[1].status === 403) {
        put($('adminWait'), 'ad.notteam', 'This page is for the organising team. Your account is not on it.');
        $('adminBack').hidden = false; page.hidden = false; $('adminBody').hidden = true;
        return;
      }
      if (r[0].status !== 200 || r[1].status !== 200) throw new Error('unavailable');
      eois = r[0].body.eois || []; managers = r[0].body.managers || []; users = r[1].body.users || []; me = r[1].body.me;
      stages = (r[2].body && r[2].body.stages) || [];
      $('count-eois').textContent = String(eois.length); $('count-users').textContent = String(users.length);
      $('ownerNote').hidden = !(me && me.role === 'owner');
      $('adminWait').hidden = true; $('adminBody').hidden = false; page.hidden = false;
      drawEois(); drawUsers();
    });
  }).catch(function (e) {
    if (e && e.message === 'signed_out') { leave('login.html'); return; }
    page.hidden = false; $('adminBody').hidden = true;
    put($('adminWait'), 'ad.loadfail', 'The admin page could not load. Check your connection and reload.');
  });
})();
