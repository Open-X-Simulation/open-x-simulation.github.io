/* The profile page (profile.html): who the signed-in person is and what they filed.

   Two things live here. Their details (name, email, affiliation, contact number, OpenReview ID): all optional, kept by
   the sign-in service, used to fill in the forms they start and shown to the organising team. And every expression of
   interest they filed, in full; changing one happens in the portal's form (portal.html#edit=<id>), withdrawing one
   happens here. Everything typed by people is put on the page as text, never as markup. */
(function () {
  'use strict';

  var auth = window.OXS_AUTH, page = document.getElementById('profile');
  if (!page || !auth) return;

  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var VIA = { github: 'GitHub', modelscope: 'ModelScope' };
  var DETAILS = [['name', 'Name'], ['email', 'Email'], ['affiliation', 'Affiliation'], ['contact', 'Contact number'], ['openreview', 'OpenReview ID']];
  var WHY = { too_long: 'Too long.', invalid: 'Not valid.' };
  var WHY_FIELD = { email: { invalid: 'Enter a valid email address.' }, contact: { invalid: 'Enter a phone number.' } };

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
  // Somebody who is not signed in goes to the sign-in page, and comes back here afterwards (assets/portal.js reads this).
  function leave() {
    try { window.sessionStorage.setItem('oxs.next', JSON.stringify({ to: 'profile.html', at: Date.now() })); } catch (e) {}
    window.location.replace('login.html');
  }

  var user = null, profile = {}, eois = [], stages = [];
  var form = $('detailsForm'), ferr = $('detailsErr');

  // ── who you are ──
  // What is shown for a detail: what they saved, or else what their account gave us.
  function shown(k) { return profile[k] || (k === 'name' ? user.name || user.login : k === 'email' ? user.email : '') || ''; }
  function drawAbout() {
    var via = VIA[user.provider] || user.provider, name = shown('name'), dl = $('details'), pic = $('mePic'), initial = $('meInitial');
    $('aboutName').textContent = name;
    $('meVia').textContent = via + ' · ' + user.login + (user.created_at ? ' · joined ' + dayOf(user.created_at) : '');
    initial.textContent = (name || '?').charAt(0).toUpperCase();
    if (user.avatar && /^https:\/\//.test(user.avatar) && !pic.src) {
      pic.addEventListener('load', function () { pic.hidden = false; initial.hidden = true; });
      pic.referrerPolicy = 'no-referrer'; pic.src = user.avatar;
    }
    $('meRole').hidden = !user.role;
    $('meRole').textContent = user.role === 'owner' ? 'Owner' : 'Admin';
    dl.textContent = '';
    DETAILS.forEach(function (d) {
      var v = shown(d[0]), dd = el('dd', v ? null : 'unset', v || 'Not set');
      // a name or email that was never saved here comes from the account they signed in with
      if (v && !profile[d[0]]) dd.appendChild(el('small', null, 'from your ' + via + ' account'));
      dl.appendChild(el('dt', null, d[1])); dl.appendChild(dd);
    });
  }
  function mark(name, why) {
    var box = form.querySelector('[data-field="' + name + '"]');
    if (!box) return false;
    var err = box.querySelector('.err'), input = box.querySelector('input');
    var msg = why ? ((WHY_FIELD[name] && WHY_FIELD[name][why]) || WHY[why] || WHY.invalid) : '';
    err.textContent = msg; err.hidden = !msg;
    if (msg) input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid');
    return true;
  }
  function editing(on) {
    form.hidden = !on; $('details').hidden = on; $('detailsEdit').hidden = on;
    DETAILS.forEach(function (d) { mark(d[0], ''); });
    ferr.hidden = true;
    if (on) {
      DETAILS.forEach(function (d) { form.elements[d[0]].value = shown(d[0]); });
      form.elements.name.focus();
    }
  }
  $('detailsEdit').addEventListener('click', function () { editing(true); });
  $('detailsCancel').addEventListener('click', function () { editing(false); });
  form.addEventListener('submit', function (ev) {
    ev.preventDefault();
    var data = {}, submit = form.querySelector('[type=submit]'), was = submit.textContent;
    DETAILS.forEach(function (d) { data[d[0]] = form.elements[d[0]].value.trim(); mark(d[0], ''); });
    ferr.hidden = true;
    submit.disabled = true; submit.textContent = 'Saving…';
    function say(msg) { ferr.textContent = msg; ferr.hidden = false; }
    auth.request('/profile', { method: 'PUT', body: data }).then(function (r) {
      submit.disabled = false; submit.textContent = was;
      if (r.status === 200) { profile = r.body.profile || data; editing(false); drawAbout(); return; }
      if (r.status === 400 && r.body && r.body.fields) {
        var first = null;
        Object.keys(r.body.fields).forEach(function (n) { if (mark(n, r.body.fields[n])) first = first || n; });
        if (first) { form.elements[first].focus(); return; }
      }
      say('That did not go through. Please try again.');
    }, function (e) {
      submit.disabled = false; submit.textContent = was;
      if (e && e.message === 'signed_out') { leave(); return; }
      say('The service could not be reached. Check your connection and try again.');
    });
  });

  // ── what you filed ──
  function drawEois() {
    var box = $('eoiCards'), open1 = stages[0] && stages[0].state === 'open', state = $('eoiState');
    box.textContent = '';
    eois.forEach(function (e) {
      var card = el('article', 'stage-card eoi-card'), head = el('header'), title = el('div'), acts = el('div', 'acts'), dl = el('dl', 'facts');
      title.appendChild(el('span', 'tag tag-on', 'Stage 1 · Filed'));
      title.appendChild(el('h3', null, e.dataset_name));
      title.appendChild(el('small', null, 'Filed ' + dayOf(e.created_at) + (e.updated_at > e.created_at + 60000 ? ' · last changed ' + dayOf(e.updated_at) : '')));
      head.appendChild(title);
      if (open1) {
        var ed = el('a', 'link-btn', 'Edit'), rm = el('button', 'link-btn danger', 'Withdraw');
        ed.href = 'portal.html#edit=' + e.id;
        rm.type = 'button';
        rm.addEventListener('click', function () {
          if (!window.confirm('Withdraw the expression of interest for "' + e.dataset_name + '"?')) return;
          rm.disabled = true;
          auth.request('/eois/' + e.id, { method: 'DELETE' }).then(function (r) {
            if (r.status !== 200 && r.status !== 404) { rm.disabled = false; window.alert('That did not go through. Reload the page and try again.'); return; }
            eois = eois.filter(function (x) { return x.id !== e.id; });
            drawEois();
          }, function (err) { rm.disabled = false; if (err && err.message === 'signed_out') leave(); });
        });
        acts.appendChild(ed); acts.appendChild(rm);
        head.appendChild(acts);
      }
      card.appendChild(head);
      [['Affiliation', e.affiliation], ['Contact number', e.contact], ['Simulator', (e.sim_type || []).join(', ')], ['Dataset description', e.description]].forEach(function (a) {
        if (!a[1]) return;
        dl.appendChild(el('dt', null, a[0])); dl.appendChild(el('dd', null, a[1]));
      });
      if (e.authors && e.authors.length) {
        var dd = el('dd'), table = el('table');
        e.authors.forEach(function (p, i) {
          var row = el('tr');
          [String(i + 1), p.name, p.email, p.openreview || ''].forEach(function (v) { row.appendChild(el('td', null, v)); });
          table.appendChild(row);
        });
        dd.appendChild(table);
        dl.appendChild(el('dt', null, 'Authors')); dl.appendChild(dd);
      }
      card.appendChild(dl);
      box.appendChild(card);
    });
    $('eoiCount').hidden = !eois.length; $('eoiCount').textContent = String(eois.length);
    $('eoiNone').hidden = eois.length > 0;
    $('eoiNew').hidden = !open1 || !eois.length;
    $('eoiFirst').hidden = !open1;
    state.hidden = !!open1;
    if (!open1 && stages[0]) {
      state.textContent = stages[0].state === 'closed' ? 'Stage 1 has closed. What you filed is kept as it is.' : 'Stage 1 is not open yet.';
    }
  }

  $('signOut').addEventListener('click', function () { auth.signOut().then(function () { window.location.href = 'login.html'; }); });

  // ── start ──
  if (!auth.open) { leave(); return; }
  auth.ready.then(function () { return auth.refresh(); }).then(function (u) {
    if (!u) { leave(); return; }
    user = u;
    if (u.role) $('adminLink').hidden = false;          // the organising team gets a way into admin.html
    return auth.request('/eois').then(function (r) {
      if (r.status !== 200) throw new Error('unavailable');
      eois = r.body.eois || []; stages = r.body.stages || []; profile = r.body.profile || {};
      $('profileWait').hidden = true; $('profileBody').hidden = false; page.hidden = false;
      drawAbout(); drawEois();
    });
  }).catch(function (e) {
    if (e && e.message === 'signed_out') { leave(); return; }
    page.hidden = false;
    $('profileWait').textContent = 'Your profile could not load. Check your connection and reload the page.';
  });
})();
