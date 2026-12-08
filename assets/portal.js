/* The contributor portal (portal.html): the three stages of contributing and, for stage 1, the expression of interest.

   assets/pages.js opens the page for a signed-in visitor and then calls OXS_PORTAL(user).
   Which stages are open is decided by the sign-in service (backend/wrangler.toml, STAGEn_OPENS / STAGEn_CLOSES);
   this file only shows it. Stages 2 and 3 have no content yet. */
(function () {
  'use strict';

  var SIMULATORS = ['Isaac Sim', 'Isaac Lab', 'MuJoCo', 'SAPIEN', 'ManiSkill', 'Genesis', 'PyBullet', 'robosuite', 'LIBERO', 'RLBench', 'CALVIN', 'RoboCasa'];
  var EMBODIMENTS = ['Single arm', 'Bimanual', 'Mobile manipulator', 'Dexterous hand', 'Humanoid'];
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var WHY = { required: 'Required.', too_long: 'Too long.', invalid: 'Not valid.' };
  var WHY_FIELD = { email: { invalid: 'Enter a valid email address.' }, completion: { invalid: 'Pick a date.', required: 'Pick a date.' },
                    simulators: { required: 'Choose at least one, or name yours.' }, embodiments: { required: 'Choose at least one, or name yours.' } };

  var $ = function (id) { return document.getElementById(id); };
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }
  // '2027-03-01' → '1 Mar 2027'
  function day(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
    return m ? (+m[3]) + ' ' + MONTHS[+m[2] - 1] + ' ' + m[1] : '';
  }
  function dayOf(ms) { return day(new Date(ms).toISOString().slice(0, 10)); }

  window.OXS_PORTAL = function (user) {
    var auth = window.OXS_AUTH;
    var form = $('eoiForm'), list = $('eoiList'), add = $('eoiAdd'), note = $('eoiNote'), ferr = $('eoiErr');
    var submit = form.querySelector('[type=submit]'), cancel = $('eoiCancel');
    var eois = [], stages = [], editing = null;   // editing: the id being changed, 0 for a new one, null when the form is shut

    // ── the choices ──
    function chips(box, names, group) {
      names.forEach(function (n) {
        var l = el('label'), i = el('input'), s = el('span', null, n);
        i.type = 'checkbox'; i.name = group; i.value = n;
        l.appendChild(i); l.appendChild(s); box.appendChild(l);
      });
    }
    chips($('simChips'), SIMULATORS, 'simulators');
    chips($('embChips'), EMBODIMENTS, 'embodiments');

    // ── the progress bar ──
    function drawStages() {
      var open1 = stages[0] && stages[0].state === 'open';
      stages.forEach(function (st, i) {
        var li = document.querySelector('.stages [data-stage="' + st.key + '"]'), card = document.querySelector('.stage-card[data-stage="' + st.key + '"]');
        if (!li) return;
        var done = st.key === 'eoi' && eois.length > 0;
        var label = st.state === 'open' ? (st.closes ? 'Open until ' + day(st.closes) : 'Open now')
          : st.state === 'closed' ? 'Closed'
          : st.opens ? 'Opens ' + day(st.opens) : 'Not open yet';
        if (done) label = eois.length === 1 ? 'Submitted' : eois.length + ' submitted';
        li.className = (done ? 'is-done ' : '') + 'is-' + st.state;
        li.querySelector('small').textContent = label;
        li.querySelector('.n').textContent = done ? '✓' : String(i + 1);
        if (st.state === 'open') li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current');
        if (card) {
          card.classList.toggle('is-open', st.state === 'open');
          card.classList.toggle('is-locked', st.state !== 'open');
          var tag = card.querySelector('.tag');
          tag.textContent = 'Stage ' + (i + 1) + ' · ' + (st.state === 'open' ? 'Open' : st.state === 'closed' ? 'Closed' : st.opens ? 'Opens ' + day(st.opens) : 'Not open yet');
          tag.classList.toggle('tag-on', st.state === 'open');
        }
      });
      note.hidden = open1;
      if (!open1 && stages[0]) note.textContent = stages[0].state === 'closed' ? 'This stage has closed. What you filed is kept as it is.' : 'This stage is not open yet.';
    }

    // ── what has been filed ──
    function drawList() {
      var open1 = stages[0] && stages[0].state === 'open';
      list.textContent = '';
      eois.forEach(function (e) {
        var item = el('div', 'eoi-item'), text = el('div'), acts = el('div', 'acts');
        text.appendChild(el('b', null, e.dataset_name));
        text.appendChild(el('p', null, [e.simulators.join(', '), e.embodiments.join(', '), 'ready by ' + day(e.completion)].join('  ·  ')));
        text.appendChild(el('small', null, 'Filed ' + dayOf(e.created_at) + (e.updated_at > e.created_at + 60000 ? ', changed ' + dayOf(e.updated_at) : '')));
        item.appendChild(text);
        if (open1) {
          var ed = el('button', 'link-btn', 'Edit'), rm = el('button', 'link-btn danger', 'Withdraw');
          ed.type = rm.type = 'button';
          ed.addEventListener('click', function () { openForm(e); });
          rm.addEventListener('click', function () {
            if (!window.confirm('Withdraw the expression of interest for "' + e.dataset_name + '"?')) return;
            rm.disabled = true;
            auth.request('/eois/' + e.id, { method: 'DELETE' }).then(function (r) {
              if (r.status !== 200 && r.status !== 404) { rm.disabled = false; return; }
              eois = eois.filter(function (x) { return x.id !== e.id; });
              if (editing === e.id) closeForm();
              draw();
            }, function () { rm.disabled = false; });
          });
          acts.appendChild(ed); acts.appendChild(rm);
        }
        item.appendChild(acts);
        list.appendChild(item);
      });
    }
    function draw() {
      drawStages(); drawList();
      var open1 = stages[0] && stages[0].state === 'open';
      // with nothing filed yet the form is simply there; afterwards it opens on request
      if (open1 && !eois.length && editing === null) openForm(null);
      add.hidden = !open1 || editing !== null || !eois.length;
    }

    // ── the form ──
    function fields() { return form.querySelectorAll('[data-field]'); }
    function mark(name, why) {
      var box = form.querySelector('[data-field="' + name + '"]');
      if (!box) return;
      var err = box.querySelector('.err'), input = box.querySelector('input:not([type=checkbox]), textarea');
      var msg = why ? ((WHY_FIELD[name] && WHY_FIELD[name][why]) || WHY[why] || WHY.invalid) : '';
      if (err) { err.textContent = msg; err.hidden = !msg; }
      if (input && !box.querySelector('.chips')) { if (msg) input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid'); }
    }
    function clearMarks() {
      Array.prototype.forEach.call(fields(), function (b) { mark(b.getAttribute('data-field'), ''); });
      ferr.hidden = true;
    }
    // a list field is its ticked chips plus whatever is typed into "other"
    function readList(name, known) {
      var out = [];
      Array.prototype.forEach.call(form.querySelectorAll('input[name="' + name + '"]:checked'), function (i) { out.push(i.value); });
      form.elements[name + '_other'].value.split(/[,;，；]/).forEach(function (s) { s = s.trim(); if (s && out.indexOf(s) < 0) out.push(s); });
      return out;
    }
    function writeList(name, known, values) {
      Array.prototype.forEach.call(form.querySelectorAll('input[name="' + name + '"]'), function (i) { i.checked = values.indexOf(i.value) >= 0; });
      form.elements[name + '_other'].value = values.filter(function (v) { return known.indexOf(v) < 0; }).join(', ');
    }
    function read() {
      var f = form.elements;
      return {
        dataset_name: f.dataset_name.value.trim(), original: f.original.value.trim(), lead: f.lead.value.trim(), email: f.email.value.trim(),
        institutions: f.institutions.value.trim(), team: f.team.value.trim(),
        simulators: readList('simulators', SIMULATORS), embodiments: readList('embodiments', EMBODIMENTS),
        description: f.description.value.trim(), scale: f.scale.value.trim(), completion: f.completion.value, authors: f.authors.value.trim()
      };
    }
    function openForm(e) {
      var f = form.elements;
      editing = e ? e.id : 0;
      form.reset(); clearMarks();
      var v = e || { lead: user.name || user.login || '', email: user.email || '', simulators: [], embodiments: [] };
      ['dataset_name', 'original', 'lead', 'email', 'institutions', 'team', 'description', 'scale', 'completion', 'authors'].forEach(function (n) { f[n].value = v[n] || ''; });
      writeList('simulators', SIMULATORS, v.simulators || []);
      writeList('embodiments', EMBODIMENTS, v.embodiments || []);
      $('eoiFormTitle').textContent = e ? 'Change “' + e.dataset_name + '”' : eois.length ? 'Another dataset' : 'Your dataset';
      submit.textContent = e ? 'Save changes' : 'Submit expression of interest';
      cancel.hidden = !e && !eois.length;
      form.hidden = false; add.hidden = true;
      if (e || eois.length) { form.scrollIntoView({ block: 'start', behavior: 'smooth' }); }
    }
    function closeForm() { editing = null; form.hidden = true; }

    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      clearMarks();
      var data = read(), bad = null;
      ['dataset_name', 'lead', 'email', 'institutions', 'simulators', 'embodiments', 'description', 'completion'].forEach(function (n) {
        if (!data[n] || !data[n].length) { mark(n, 'required'); bad = bad || n; }
      });
      if (bad) { focusField(bad); return; }
      var was = submit.textContent, id = editing;
      submit.disabled = true; submit.textContent = 'Sending…';
      auth.request(id ? '/eois/' + id : '/eois', { method: id ? 'PUT' : 'POST', body: data }).then(function (r) {
        submit.disabled = false; submit.textContent = was;
        if (r.status === 200 || r.status === 201) {
          var saved = r.body.eoi, at = -1;
          eois.forEach(function (x, i) { if (x.id === saved.id) at = i; });
          if (at >= 0) eois[at] = saved; else eois.push(saved);
          closeForm(); draw();
          $('stage1').scrollIntoView({ block: 'start', behavior: 'smooth' });
          return;
        }
        if (r.status === 400 && r.body && r.body.fields) {
          var first = null;
          Object.keys(r.body.fields).forEach(function (n) { mark(n, r.body.fields[n]); first = first || n; });
          focusField(first); return;
        }
        say(r.status === 403 ? 'This stage is not open, so nothing can be filed or changed right now.'
          : r.body && r.body.error === 'too_many' ? 'That is the most one account can file. Write to us if you need more.'
          : 'That did not go through. Please try again.');
      }, function (e) {
        submit.disabled = false; submit.textContent = was;
        if (e && e.message === 'signed_out') { window.location.replace('login.html'); return; }
        say('The service could not be reached. Check your connection and try again.');
      });
    });
    function say(msg) { ferr.textContent = msg; ferr.hidden = false; }
    function focusField(name) {
      var box = form.querySelector('[data-field="' + name + '"]');
      if (!box) return;
      var input = box.querySelector('input, textarea');
      box.scrollIntoView({ block: 'center', behavior: 'smooth' });
      if (input) input.focus({ preventScroll: true });
    }
    cancel.addEventListener('click', function () { closeForm(); draw(); });
    add.addEventListener('click', function () { openForm(null); });

    // ── start ──
    auth.request('/eois').then(function (r) {
      if (r.status !== 200) throw new Error('unavailable');
      eois = r.body.eois || []; stages = r.body.stages || [];
      $('stagesWait').hidden = true;
      draw();
    }).catch(function (e) {
      if (e && e.message === 'signed_out') { window.location.replace('login.html'); return; }
      $('stagesWait').textContent = 'The portal could not load your details. Check your connection and reload the page.';
    });
  };
})();
