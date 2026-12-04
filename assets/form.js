/* The contribute form on the home page (#applyForm). */
(function () {
  'use strict';

  var CONTACT_EMAIL = 'contact@open-x-simulation.com';
  var $ = function (id) { return document.getElementById(id); };

  // Without a key the form writes an email in the visitor's own mail app. With a Web3Forms access key
  // (web3forms.com, created for the project address) it is sent straight to that address instead, and the
  // mail app is only the fallback when sending fails.
  var FORM_KEY = '';
  var apply = $('applyForm');
  if (apply) {
    var err = $('applyErr'), note = $('applyNote'), done = $('applyDone'), btn = apply.querySelector('[type=submit]');
    var v = function (n) { return (apply.elements[n].value || '').trim(); };
    var fail = function (el, msg) { el.setAttribute('aria-invalid', 'true'); err.textContent = msg; err.hidden = false; note.hidden = true; el.focus(); };
    var mailto = function () {
      var body = [
        'Name: ' + v('name'),
        'Lab / institution: ' + v('lab'),
        'Simulator(s): ' + v('sim'),
        'Robots / embodiments: ' + v('robots'),
        'Rough data size: ' + v('size'),
        'Task types and notes:', v('notes'), ''
      ].join('\n');
      window.location.href = 'mailto:' + CONTACT_EMAIL + '?subject=' + encodeURIComponent('[OXS] Application to contribute: ' + v('lab')) +
        '&body=' + encodeURIComponent(body);
    };
    if (FORM_KEY) {
      apply.classList.add('direct');
      btn.textContent = 'Send →';
      note.textContent = 'Goes straight to the OXS team. We reply by email.';
    }
    apply.addEventListener('submit', function (ev) {
      ev.preventDefault();
      if (btn.disabled) return;
      var email = apply.elements.email, lab = apply.elements.lab;
      email.setAttribute('aria-invalid', 'false'); lab.setAttribute('aria-invalid', 'false');
      err.hidden = true; note.hidden = false;
      if (FORM_KEY && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v('email'))) { fail(email, 'Please give an email address we can reply to.'); return; }
      if (!v('lab')) { fail(lab, 'Please tell us your lab or institution.'); return; }
      if (!FORM_KEY) { mailto(); return; }
      if (apply.elements.botcheck.checked) return;
      var label = btn.textContent;
      btn.disabled = true; btn.textContent = 'Sending…';
      var back = function () {
        btn.disabled = false; btn.textContent = label;
        note.textContent = 'Could not send from this page, so your mail app was opened with the details instead. Or write to ' + CONTACT_EMAIL + '.';
        mailto();
      };
      var ctl = window.AbortController ? new AbortController() : null;
      var timer = window.setTimeout(function () { if (ctl) ctl.abort(); }, 12000);
      window.fetch('https://api.web3forms.com/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
        signal: ctl ? ctl.signal : undefined,
        body: JSON.stringify({
          access_key: FORM_KEY,
          subject: '[OXS] Application to contribute: ' + v('lab'),
          from_name: 'OXS contribute form',
          name: v('name'),
          email: v('email'),
          lab: v('lab'),
          simulators: v('sim'),
          robots: v('robots'),
          data_size: v('size'),
          notes: v('notes')
        })
      }).then(function (r) { return r.json(); }).then(function (j) {
        window.clearTimeout(timer);
        if (!j || String(j.success) !== 'true') { back(); return; }
        $('applyDoneMail').textContent = v('email');
        apply.hidden = true; done.hidden = false;
      }).catch(function () { window.clearTimeout(timer); back(); });
    });
  }
})();
