/* The contribute page (portal.html): one submission and the stages it goes through.

   A submission is one dataset somebody brings. It starts with stage 1, the expression of interest (the form on this
   page), and moves through the later stages as they open. This page shows one submission at a time: a new one, or,
   at portal.html#edit=<id>, one that was filed, with its row of stages (assets/stages.js). Somebody with several
   datasets makes several submissions. Opened with nothing named, the page asks: a new submission (portal.html#new)
   or one to resume, from the list of theirs. profile.html lists them too, each with its own row of stages.

   assets/pages.js opens the page for a signed-in visitor and then calls OXS_PORTAL(user).
   Which stages are open is decided by the sign-in service (backend/wrangler.toml, STAGEn_OPENS / STAGEn_CLOSES);
   this file only shows it. Stages 2 and 3 have pages of their own (precheck.html, upload.html), reached from the row. (The service still calls a submission an "eoi".)

   Somebody who was sent to sign in from profile.html or admin.html lands here first (the sign-in service always
   returns to this page) and is passed on to where they were going.

   The form is kept short on purpose: dataset name, affiliation, contact email, simulator, description, and the
   authors, one row per person (name, email, OpenReview ID). The service checks the same fields (EOI_FIELDS in
   backend/src/worker.js). */
(function () {
  'use strict';

  var SIMULATORS = ['Isaac Sim', 'Isaac Gym', 'Isaac Lab', 'MuJoCo', 'SAPIEN', 'Genesis', 'robosuite', 'PyBullet'];
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  // what one author is asked: [field, placeholder, longest, kind of input, what it is called aloud]
  // ... and the keys of the placeholder and of the name, where they are translated
  var PERSON = [['name', 'Full name', 120, 'text', 'Name', 'ph.fullname', 'f.name'], ['email', 'name@lab.edu', 254, 'email', 'Email', null, 'f.email'],
                ['openreview', '~First_Last1', 120, 'text', 'OpenReview ID', null, null]];
  var TEXT = ['dataset_name', 'affiliation', 'contact', 'description'];
  var AUTHORS_MAX = 5;
  var EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  // what is wrong with an answer: [key, English]
  var WHY = { required: ['err.required', 'Required.'], too_long: ['err.too_long', 'Too long.'], invalid: ['err.invalid', 'Not valid.'] };
  var WHY_FIELD = { contact: { invalid: ['err.email', 'Enter a valid email address.'] },
                    sim_type: { required: ['err.sims', 'Choose at least one, or name yours.'] },
                    authors: { required: ['err.noauthors', 'Add at least one author.'], too_many: ['err.manyauthors', 'Up to 5 authors per dataset.'],
                               rows: ['err.authorrows', 'Each author needs a name and a valid email address.'] } };

  // The visitor's language (assets/prefs.js with assets/text-portal.js). The English written here is what shows
  // when those are missing; {name} in a text is filled from values.
  function T(key, fallback, values) {
    if (window.OXS_T) return window.OXS_T(key, fallback, values);
    return String(fallback).replace(/\{(\w+)\}/g, function (m, k) { return values && values[k] != null ? values[k] : m; });
  }
  // A line of the page that says one fixed thing keeps its key, so that it changes with the language.
  function put(e, key, fallback) { e.setAttribute('data-i18n', key); e.textContent = T(key, fallback); }

  var $ = function (id) { return document.getElementById(id); };
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }
  // What people typed (names, affiliations, dataset and simulator names, addresses) stays as they wrote it: a
  // browser's page translator is told to leave it alone.
  function raw(tag, cls, text) { var e = el(tag, cls, text); e.setAttribute('translate', 'no'); e.classList.add('notranslate'); return e; }
  // '2027-03-01' → '1 Mar 2027'
  function day(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
    if (m && window.OXS_PREFS && window.OXS_PREFS.date) return window.OXS_PREFS.date(m[0]);   // written the way the language does
    return m ? (+m[3]) + ' ' + MONTHS[+m[2] - 1] + ' ' + m[1] : '';
  }
  function dayOf(ms) { return day(new Date(ms).toISOString().slice(0, 10)); }

  window.OXS_PORTAL = function (user) {
    var auth = window.OXS_AUTH;
    // on the way to another page when asked to sign in: go there now ('oxs.next' is set by profile.js, admin.js, upload.js and early.html)
    try {
      var next = JSON.parse(window.sessionStorage.getItem('oxs.next') || 'null');
      window.sessionStorage.removeItem('oxs.next');
      if (next && Date.now() - next.at < 15 * 60 * 1000 && /^(admin|mail|profile|upload|precheck|format)\.html(\?s=\d+)?$/.test(next.to)) {
        $('portal').hidden = true; window.location.replace(next.to); return;
      }
    } catch (e) {}
    var form = $('eoiForm'), row = $('stageRow'), note = $('eoiNote'), ferr = $('eoiErr');
    var save = $('eoiSave'), onward = $('eoiNext'), cancel = $('eoiCancel'), done = $('eoiOk');
    var filled = null;                            // the open form as it was filled in or last saved, to tell whether something was typed since
    var people = $('people'), personAdd = $('personAdd');
    // This page is about one submission: `changing` is the one being changed (portal.html#edit=<id>), null for a new one.
    var eois = [], stages = [], profile = {}, editing = null;   // editing: the id the open form saves to, 0 for a new one, null when the form is shut
    var changing = null;
    var LIST = 'portal.html';                     // this page with nothing named: the choice of a new submission or one to resume
    var choosing = false;                         // true while that choice is what the page shows
    var sent = [];                                // the author rows as last read, in the order they were sent

    // ── the simulators to choose from ──
    SIMULATORS.forEach(function (n) {
      var l = el('label'), i = el('input'), s = el('span', null, n);
      i.type = 'checkbox'; i.name = 'sim_type'; i.value = n;
      l.appendChild(i); l.appendChild(s); $('simChips').appendChild(l);
    });

    // ── the row of stages of this submission, and the card of the first one ──
    function drawStages() {
      var st = stages[0], open1 = st && st.state === 'open', card = $('stage1');
      window.OXS_STAGE_ROW(row, stages, !!changing, changing && { id: changing.id, team: !!user.role, here: 'eoi' });
      if (st) {
        var tag = card.querySelector('.tag');
        card.classList.toggle('is-open', open1);
        card.classList.toggle('is-locked', !open1);
        tag.removeAttribute('data-i18n');           // from here on this script writes it
        tag.textContent = T('st.1', 'Stage 1') + ' · ' + (open1 ? T('st.open', 'Open') : st.state === 'closed' ? T('st.closed', 'Closed')
          : st.opens ? T('st.opens', 'Opens {date}', { date: day(st.opens) }) : T('st.notyet', 'Not open yet'));
        tag.classList.toggle('tag-on', open1);
      }
      note.hidden = !!open1;
      if (!open1 && st) {
        if (st.state === 'closed') put(note, 'pt.closednote', 'This stage has closed. Submissions are kept as they are.');
        else put(note, 'pt.notyetnote', 'This stage is not open yet.');
      }
    }
    // ── what the page is called, and the way to the other submissions ──
    function heads() {
      var h = $('pageTitle'), over = $('pageEyebrow'), others = $('eoiOthers'), n = eois.length;
      if (choosing) {
        put(over, 'p.eyebrow', 'Contributors');
        h.removeAttribute('translate'); put(h, 'pt.one', 'Submission');
      } else if (changing) {
        put(over, 'pt.one', 'Submission');
        h.removeAttribute('data-i18n'); h.setAttribute('translate', 'no'); h.textContent = changing.dataset_name;   // their own words
      } else {
        put(over, 'p.eyebrow', 'Contributors');
        h.removeAttribute('translate'); put(h, 'pt.h', 'New submission');
      }
      others.hidden = !n;
      $('eoiOthersN').textContent = changing || !n ? '' : n === 1 ? T('pt.have1', 'You already have 1 submission.') : T('pt.haven', 'You already have {n} submissions.', { n: n });
    }
    // ── the choice: a new submission, or one to carry on with ──
    function drawChoice() {
      var list = $('resumeList');
      list.textContent = '';
      eois.forEach(function (e) {
        var item = el('div', 'eoi-item'), text = el('div'), acts = el('div', 'acts'), go = el('a', 'link-btn', T('b.resume', 'Resume →'));
        var line = [e.affiliation, (e.sim_type || []).join(', ')].filter(Boolean).join('  ·  ');
        text.appendChild(raw('b', null, e.dataset_name));
        if (line) text.appendChild(raw('p', null, line));
        text.appendChild(el('small', null, T('d.filed', 'Submitted {date}', { date: dayOf(e.created_at) }) +
          (e.updated_at > e.created_at + 60000 ? T('d.changed', ', changed {date}', { date: dayOf(e.updated_at) }) : '')));
        go.href = 'portal.html#edit=' + e.id;
        acts.appendChild(go); item.appendChild(text); item.appendChild(acts); list.appendChild(item);
      });
    }
    function draw() {
      $('choose').hidden = !choosing; row.hidden = choosing; $('stage1').hidden = choosing;
      if (choosing) drawChoice(); else drawStages();
      heads();
      // the open form has its own buttons for the way on and back
      var nav = $('stageNav'), shut = !choosing && !!changing && !(stages[0] && stages[0].state === 'open');
      nav.hidden = true; if (shut) window.OXS_STAGE_NAV(nav, 'eoi', changing.id, stages);
    }

    // ── the authors: one row per person ──
    function rows() { return Array.prototype.slice.call(people.children); }
    function renumber() {
      var all = rows();
      all.forEach(function (row, i) {
        row.querySelector('.n').textContent = String(i + 1);
        row.querySelector('.x').hidden = all.length === 1;
        row.querySelector('.x').setAttribute('aria-label', T('pt.removeauthor', 'Remove author {n}', { n: i + 1 }));
        PERSON.forEach(function (d) {
          var input = row.querySelector('[data-person="' + d[0] + '"]');
          input.placeholder = d[5] ? T(d[5], d[1]) : d[1];
          input.setAttribute('aria-label', T('pt.fieldof', '{field} of author {n}', { field: d[6] ? T(d[6], d[4]) : d[4], n: i + 1 }));
        });
      });
      personAdd.hidden = all.length >= AUTHORS_MAX;
    }
    function addPerson(p) {
      var row = el('div', 'person'), x = el('button', 'x', '×');
      row.appendChild(el('span', 'n'));
      PERSON.forEach(function (d) {
        var i = el('input');
        i.type = d[3]; i.maxLength = d[2]; i.placeholder = d[1]; i.autocomplete = 'off'; i.setAttribute('data-person', d[0]);
        i.value = (p && p[d[0]]) || '';
        row.appendChild(i);
      });
      x.type = 'button';
      x.addEventListener('click', function () { row.remove(); renumber(); });
      row.appendChild(x); people.appendChild(row);
      renumber();
      return row;
    }
    personAdd.addEventListener('click', function () { if (rows().length >= AUTHORS_MAX) return; addPerson(null).querySelector('input').focus(); });

    // ── the form ──
    function mark(name, why) {
      var box = form.querySelector('[data-field="' + name + '"]');
      if (!box) return false;
      var err = box.querySelector('.err'), input = name === 'authors' || name === 'sim_type' ? null : box.querySelector('input, textarea');
      var msg = why ? ((WHY_FIELD[name] && WHY_FIELD[name][why]) || WHY[why] || WHY.invalid) : null;
      if (err) { if (msg) put(err, msg[0], msg[1]); else { err.removeAttribute('data-i18n'); err.textContent = ''; } err.hidden = !msg; }
      if (input) { if (msg) input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid'); }
      return true;
    }
    // one answer of one author, by its place in what was sent
    function markPerson(i, field) {
      var input = sent[i] && sent[i].querySelector('[data-person="' + field + '"]');
      if (input) input.setAttribute('aria-invalid', 'true');
      mark('authors', 'rows');
    }
    function clearMarks() {
      Array.prototype.forEach.call(form.querySelectorAll('[data-field]'), function (b) { mark(b.getAttribute('data-field'), ''); });
      Array.prototype.forEach.call(people.querySelectorAll('[aria-invalid]'), function (i) { i.removeAttribute('aria-invalid'); });
      ferr.hidden = true;
    }
    // the simulators are the ticked chips plus whatever is typed into "others"
    function readSims() {
      var out = [];
      Array.prototype.forEach.call(form.querySelectorAll('input[name="sim_type"]:checked'), function (i) { out.push(i.value); });
      form.elements.sim_type_other.value.split(/[,;，；]/).forEach(function (s) { s = s.trim(); if (s && out.indexOf(s) < 0) out.push(s); });
      return out;
    }
    function writeSims(values) {
      Array.prototype.forEach.call(form.querySelectorAll('input[name="sim_type"]'), function (i) { i.checked = values.indexOf(i.value) >= 0; });
      form.elements.sim_type_other.value = values.filter(function (v) { return SIMULATORS.indexOf(v) < 0; }).join(', ');
    }
    function read() {
      var f = form.elements, data = { sim_type: readSims(), authors: [] };
      TEXT.forEach(function (n) { data[n] = f[n].value.trim(); });
      sent = [];
      rows().forEach(function (row) {
        var p = {}, any = false;
        PERSON.forEach(function (d) { p[d[0]] = row.querySelector('[data-person="' + d[0] + '"]').value.trim(); any = any || !!p[d[0]]; });
        if (any) { data.authors.push(p); sent.push(row); }      // a row left empty is not a person
      });
      return data;
    }
    function openForm(e) {
      var f = form.elements;
      editing = e ? e.id : 0;
      form.reset(); clearMarks();
      // a new form starts from the profile (profile.html), an old one from what was filed
      TEXT.forEach(function (n) { f[n].value = (e ? e[n] : profile[n]) || ''; });
      if (!e) f.contact.value = profile.email || user.email || '';     // the contact email starts as their own address
      writeSims((e && e.sim_type) || []);
      people.textContent = '';
      // a new form starts with the person filling it in as the first author
      var team = e && e.authors && e.authors.length ? e.authors
        : [{ name: profile.name || user.name || user.login || '', email: profile.email || user.email || '', openreview: profile.openreview || '' }];
      team.forEach(addPerson);
      changing = e || null; titles();
      cancel.hidden = !eois.length;          // with nothing filed there is nowhere to go back to
      form.hidden = false; done.hidden = true;
      filled = JSON.stringify(read());
    }
    function touched() { return filled !== null && JSON.stringify(read()) !== filled; }
    // leaving with something typed and not saved: the browser asks first
    window.addEventListener('beforeunload', function (ev) { if (touched()) { ev.preventDefault(); ev.returnValue = ''; } });
    form.addEventListener('input', function () { done.hidden = true; });
    function goOn(id) { filled = null; window.location.href = 'precheck.html?s=' + id; }
    // what the open form is called and what its button says
    function titles() {
      $('eoiFormTitle').textContent = changing ? T('pt.change', 'Change “{name}”', { name: changing.dataset_name }) : T('pt.yours', 'Your dataset');
      save.hidden = !changing;
      if (!onward.disabled) onward.textContent = changing ? T('pt.savenext', 'Save and continue →') : T('pt.submit', 'Submit and continue →');
    }

    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      if (onward.disabled) return;
      var stay = ev.submitter === save && !!editing;       // "Save changes" stays here, the other button goes on to the check
      clearMarks(); done.hidden = true;
      if (editing && !stay && !touched()) { goOn(editing); return; }      // nothing to save
      var data = read(), bad = null;
      ['dataset_name', 'affiliation', 'contact', 'sim_type', 'description', 'authors'].forEach(function (n) {
        if (!data[n] || !data[n].length) { mark(n, 'required'); bad = bad || n; }
      });
      if (data.contact && !EMAIL.test(data.contact)) { mark('contact', 'invalid'); bad = bad || 'contact'; }
      if (data.authors.length > AUTHORS_MAX) { mark('authors', 'too_many'); bad = bad || 'authors'; }
      data.authors.forEach(function (p, i) {
        if (!p.name) { markPerson(i, 'name'); bad = bad || 'authors'; }
        if (!EMAIL.test(p.email)) { markPerson(i, 'email'); bad = bad || 'authors'; }
      });
      if (bad) { focusField(bad); return; }
      var b = stay ? save : onward, was = b.textContent, id = editing;
      function free() { save.disabled = onward.disabled = false; b.textContent = was; }
      save.disabled = onward.disabled = true; b.textContent = T('pt.sending', 'Sending…');
      auth.request(id ? '/eois/' + id : '/eois', { method: id ? 'PUT' : 'POST', body: data }).then(function (r) {
        free();
        if (r.status === 200 || r.status === 201) {
          if (!stay) { goOn(r.body.eoi.id); return; }
          changing = r.body.eoi; eois = eois.map(function (x) { return x.id === changing.id ? changing : x; });
          filled = JSON.stringify(data); draw(); titles(); done.hidden = false;
          return;
        }
        if (r.status === 400 && r.body && r.body.fields) {
          var first = null;
          Object.keys(r.body.fields).forEach(function (n) {
            var one = /^authors\.(\d+)\.(\w+)$/.exec(n);
            if (one) { markPerson(+one[1], one[2]); first = first || 'authors'; }
            else if (mark(n, r.body.fields[n])) first = first || n;
          });
          if (first) { focusField(first); return; }
          // the service asked for something this page does not show: this is an old copy of the page
          say('say.outdated', 'This page is out of date. Reload it and try again.'); return;
        }
        if (r.status === 403) say('say.closed', 'This stage is not open, so nothing can be filed or changed right now.');
        else if (r.body && r.body.error === 'too_many') say('say.most', 'That is the most one account can file. Write to us if you need more.');
        else say('say.failed', 'That did not go through. Please try again.');
      }, function (e) {
        free();
        if (e && e.message === 'signed_out') { window.location.replace('login.html'); return; }
        say('say.unreachable', 'The service could not be reached. Check your connection and try again.');
      });
    });
    function say(key, fallback) { put(ferr, key, fallback); ferr.hidden = false; }
    function focusField(name) {
      var box = form.querySelector('[data-field="' + name + '"]');
      if (!box) return;
      var input = box.querySelector('[aria-invalid="true"]') || box.querySelector('input, textarea');
      box.scrollIntoView({ block: 'center', behavior: 'smooth' });
      if (input) input.focus({ preventScroll: true });
    }
    cancel.addEventListener('click', function () { window.location.href = LIST; });
    // the visitor changed the language: what this script wrote is written again
    document.addEventListener('oxs:lang', function () {
      if (!stages.length) return;
      draw(); renumber();
      if (editing !== null) titles();
    });

    // ── start ──
    auth.request('/eois').then(function (r) {
      if (r.status !== 200) throw new Error('unavailable');
      eois = r.body.eois || []; stages = r.body.stages || []; profile = r.body.profile || {};
      $('stagesWait').hidden = true;
      window.OXS_NOTICES($('notices'), r.body.notices, auth);
      // which submission: the one a link from the profile page names, otherwise a new one
      var want = /^#(?:edit=(\d+)|(new))$/.exec(window.location.hash || '');
      changing = (want && want[1] && eois.filter(function (x) { return x.id === +want[1]; })[0]) || null;
      // nothing named and something to resume: ask. With no submission yet the only thing to do is start one.
      choosing = !changing && !(want && want[2]) && eois.length > 0;
      draw();
      if (!choosing && stages[0] && stages[0].state === 'open') openForm(changing);
      window.addEventListener('hashchange', function () { window.location.reload(); });
    }).catch(function (e) {
      if (e && e.message === 'signed_out') { window.location.replace('login.html'); return; }
      put($('stagesWait'), 'pt.loadfail', 'Your details could not be loaded. Check your connection and reload the page.');
    });
  };
})();
