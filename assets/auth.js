/* Contributor session, shared by every page.

   INTERFACE ONLY FOR NOW: there is no server behind it. In demo mode any email and password is accepted and the
   "session" is just a note in this browser tab, so nothing here protects anything.
   To connect a real backend: set DEMO to false and make signIn() ask the server (see the comment inside);
   the pages only use OXS_AUTH.session(), .signIn(), .signOut() and .demo. */
(function () {
  'use strict';

  var DEMO = true;
  var KEY = 'oxs.session';
  var mem = null;

  function read() {
    try { var s = window.sessionStorage.getItem(KEY); if (s) return JSON.parse(s); } catch (e) {}
    try { var n = JSON.parse(window.name); if (n && n[KEY]) return n[KEY]; } catch (e) {}
    return mem;
  }
  function write(v) {
    mem = v;
    try { if (v) window.sessionStorage.setItem(KEY, JSON.stringify(v)); else window.sessionStorage.removeItem(KEY); } catch (e) {}
    // window.name survives page changes where storage is unavailable (sandboxed previews)
    try { var o = {}; if (v) o[KEY] = v; window.name = v ? JSON.stringify(o) : ''; } catch (e) {}
  }

  function signIn(email, password) {
    return new Promise(function (resolve, reject) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return reject(new Error('Enter a valid email address.'));
      if (!password) return reject(new Error('Enter your password.'));
      if (DEMO) {
        var s = { email: email, demo: true, at: Date.now() };
        write(s);
        return setTimeout(function () { resolve(s); }, 450);
      }
      // Real backend goes here, for example:
      //   fetch('/api/login', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
      //                         body: JSON.stringify({ email: email, password: password }) })
      //     .then(function (r) { if (!r.ok) throw new Error('Wrong email or password.'); return r.json(); })
      //     .then(function (s) { write(s); resolve(s); }, reject);
      reject(new Error('Sign-in is not available yet.'));
    });
  }

  window.OXS_AUTH = { demo: DEMO, session: read, signIn: signIn, signOut: function () { write(null); } };

  // The nav's Login link leads to the portal once signed in.
  var link = document.querySelector('[data-auth-link]');
  if (link && read()) { link.textContent = 'Portal'; link.setAttribute('href', 'portal.html'); }
})();
