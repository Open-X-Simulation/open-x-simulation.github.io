/* Contributor session, shared by every page.

   SWITCHED OFF FOR NOW: there is no server behind it, so sign-in is unavailable (OPEN = false). The login page shows
   its form disabled and nobody gets a session, which also keeps the portal closed.
   To connect a real backend: make signIn() ask the server (see the comment inside), then set OPEN to true.
   DEMO = true accepts any email and password, for looking at the interface locally only; never ship it.
   The pages only use OXS_AUTH.session(), .signIn(), .signOut(), .open and .demo. */
(function () {
  'use strict';

  var OPEN = false;
  var DEMO = false;
  var KEY = 'oxs.session';
  var mem = null;

  function stored() {
    try { var s = window.sessionStorage.getItem(KEY); if (s) return JSON.parse(s); } catch (e) {}
    try { var n = JSON.parse(window.name); if (n && n[KEY]) return n[KEY]; } catch (e) {}
    return mem;
  }
  function read() {
    var s = stored();
    // a session left over from the demo, or from before sign-in was switched off, does not count
    if (s && ((!OPEN && !DEMO) || (s.demo && !DEMO))) { write(null); return null; }
    return s;
  }
  function write(v) {
    mem = v;
    try { if (v) window.sessionStorage.setItem(KEY, JSON.stringify(v)); else window.sessionStorage.removeItem(KEY); } catch (e) {}
    // window.name survives page changes where storage is unavailable (sandboxed previews)
    try { var o = {}; if (v) o[KEY] = v; window.name = v ? JSON.stringify(o) : ''; } catch (e) {}
  }

  function signIn(email, password) {
    return new Promise(function (resolve, reject) {
      if (!OPEN && !DEMO) return reject(new Error('Sign-in is not available yet.'));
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

  window.OXS_AUTH = { demo: DEMO, open: OPEN || DEMO, session: read, signIn: signIn, signOut: function () { write(null); } };

  // The nav's Login link leads to the portal once signed in.
  var link = document.querySelector('[data-auth-link]');
  if (link && read()) { link.textContent = 'Portal'; link.setAttribute('href', 'portal.html'); }
})();
