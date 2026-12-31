/* The data page (upload.html): for each submission, how to check the dataset (precheck.html), upload it to
   the contributor's own ModelScope, and hand in its address and token. The service behind this page is backend/upload/.

   WHILE API IS EMPTY data submission is switched off and the page only says so. */
(function () {
  'use strict';
  var API = 'https://upload.open-x-simulation.com';      // the upload service. No slash at the end

  var auth = window.OXS_AUTH, page = document.getElementById('upload');
  if (!page || !auth) return;
  var only = +(/[?&]s=(\d{1,12})\b/.exec(window.location.search) || [])[1] || 0, row = document.getElementById('stages');     // ?s=<id>: this submission alone, with its row of stages
  var stages = [];
  var body = document.getElementById('upBody'), wait = document.getElementById('upWait');

  function T(key, fallback, values) {
    if (window.OXS_T) return window.OXS_T(key, fallback, values);
    return String(fallback).replace(/\{(\w+)\}/g, function (m, k) { return values && values[k] != null ? values[k] : m; });
  }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }
  function raw(tag, cls, text) { var e = el(tag, cls, text); e.setAttribute('translate', 'no'); e.classList.add('notranslate'); return e; }
  function button(cls, text, run) { var b = el('button', cls, text); b.type = 'button'; b.addEventListener('click', function () { run(b); }); return b; }
  function size(n) {
    var units = ['B', 'KB', 'MB', 'GB', 'TB'], i = 0;
    while (n >= 1000 && i < units.length - 1) { n /= 1000; i++; }
    return (i && n < 100 ? String(Math.round(n * 10) / 10) : Math.round(n)) + ' ' + units[i];
  }
  function day(iso) { return window.OXS_PREFS && window.OXS_PREFS.date ? window.OXS_PREFS.date(iso) : iso; }
  function leave() {
    try { window.sessionStorage.setItem('oxs.next', JSON.stringify({ to: 'upload.html' + (only ? '?s=' + only : ''), at: Date.now() })); } catch (e) {}
    window.location.replace('login.html');
  }

  // ── talking to the service ──
  function Trouble(error, more) { this.error = error; this.more = more || {}; }
  function ask(path, opt) {
    opt = opt || {};
    return auth.request(path, { api: API, method: opt.method, body: opt.body }).then(function (r) {
      if (r.status === 200) return r.body;
      throw new Trouble((r.body && r.body.error) || 'server', r.body);
    }, function (e) { throw new Trouble(e && e.message === 'signed_out' ? 'signed_out' : 'network'); });
  }
  function count(x) { return T('ul.count', '{n} files, {size}', { n: x.files, size: size(x.bytes) }); }
  function say(e) {
    var m = e.more || {};
    switch (e.error) {
      case 'invalid': return T('ul.e.invalid', 'Please fix:') + '\n' + (m.problems || []).map(function (p) { return '· ' + p; }).join('\n');
      case 'closed': return T('ul.e.closed', 'Data submission is open from {from} to {to}.', { from: day(m.opens), to: day(m.closes) });
      case 'bad_token': return T('ul.e.bad_token', 'This is not a complete token. Copy the whole content of token.txt.');
      case 'bad_repo': return T('ul.e.bad_repo', 'Enter the address of a dataset on modelscope.cn, such as https://www.modelscope.cn/datasets/owner/name.');
      case 'not_invited': return T('ul.e.not_invited', 'Choose the OXS account you invited to your dataset.');
      case 'bad_key': return T('ul.e.bad_key', 'This is not a public key. Copy the whole content of public.pem.');
      case 'private_key': return T('ul.e.private_key', 'This is your private key. Do not share it. Paste public.pem instead.');
      case 'other_key': return T('ul.e.other_key', 'This public key does not belong to the token. Use the public.pem next to the private.pem that signed it.');
      case 'bad_signature': return T('ul.e.bad_signature', 'The signature does not fit: the token was changed after the check. Copy token.txt again, or run the check again.');
      case 'old_checker': return T('ul.e.old_checker', 'This token comes from another version of the Skill. Download the current one and run the check again.');
      case 'not_passed': return T('ul.e.not_passed', 'This token is not from a passed submission check. Correct what the report lists and run it again.');
      case 'expired': return T('ul.e.expired', 'This token is older than seven days. Run the check again; if the files are unchanged, only the token has to be uploaded again.');
      case 'other_submission': return T('ul.e.other_submission', 'This token was not made for this submission. Run the check again with the code shown here.');
      case 'repo_missing': return T('ul.e.repo_missing', 'ModelScope shows no such public dataset. Check the address, and that the dataset is public.');
      case 'token_missing': return T('ul.e.token_missing', 'oxs_token.txt is not in the repository. Upload it to the top folder of the dataset.');
      case 'token_differs': return T('ul.e.token_differs', 'The repository holds a different token. Upload the newest oxs_token.txt, and paste that one here.');
      case 'files_differ': return T('ul.e.files_differ', 'The files on ModelScope are not the ones that were checked. Files checked: {a}. Files found: {b}. The guide shows how to list the differences.', { a: m.checked, b: m.found });
      case 'too_many_files': return T('ul.e.too_many_files', 'Too many files, at most {n}. Merge episodes into larger shards.', { n: m.most });
      case 'repo_moving': return T('ul.e.repo_moving', 'The dataset is being changed right now. Try again when the upload is finished.');
      case 'taken': return T('ul.e.taken', 'This dataset ID, repository or data already belongs to another submission.');
      case 'accepted': return T('ul.e.accepted', 'This dataset has been accepted. Write to the organising team to change something.');
      case 'network': return T('say.unreachable', 'The service could not be reached. Check your connection and try again.');
      case 'modelscope': return T('ul.e.hub', 'ModelScope is not answering at the moment. Please try again in a few minutes.');
      case 'blocked': return T('ul.e.blocked', 'This account may not submit data. Write to the organising team.');
      default: return T('say.reload', 'That did not go through. Reload the page and try again.');
    }
  }

  // ── what is on the page ──
  var data = null, eois = [], drafts = {}, user = {};      // drafts: what was typed, kept when the page is drawn again
  function isOpen() {
    var today = new Date().toISOString().slice(0, 10);
    return !!user.role || (today >= data.opens && today <= data.closes);
  }
  function act(b, err, run) {
    b.disabled = true; err.hidden = true;
    run().catch(function (e) {
      if (e.error === 'signed_out') { leave(); return; }
      b.disabled = false; err.hidden = false; err.textContent = say(e);
    });
  }
  function errLine() { var e = el('p', 'form-err'); e.setAttribute('role', 'alert'); e.hidden = true; return e; }
  function link(cls, text, href, away) { var a = el('a', cls, text); a.href = href; if (away) { a.target = '_blank'; a.rel = 'noopener'; } return a; }

  function step(title, text, commands, more) {
    var way = el('div', 'way'), acts = el('div', 'eoi-acts');
    way.appendChild(el('h3', null, title)); way.appendChild(el('p', null, text));
    (commands || []).forEach(function (c) {             // { name, text, prose }
      var bar = el('div', 'cmd-head'); bar.appendChild(el('span', null, c.name || ''));
      if (navigator.clipboard) bar.appendChild(button('link-btn', T('ul.copy', 'Copy'), function (b) { navigator.clipboard.writeText(c.text).then(function () { b.textContent = T('ul.copied', 'Copied'); }, function () {}); }));
      way.appendChild(bar); way.appendChild(raw('pre', 'commands' + (c.prose ? ' is-prose' : ''), c.text));
    });
    (more || []).forEach(function (a) { acts.appendChild(a); });
    if (acts.children.length) way.appendChild(acts);
    return way;
  }
  function handIn(eoi, sub) {
    var draft = drafts[eoi.id] = drafts[eoi.id] || { repo: sub ? 'https://www.modelscope.cn/datasets/' + sub.repo : '', token: '', invited: sub ? sub.invited : '', key: ((sub ? [sub] : []).concat(data.submissions).filter(function (s) { return s.public_key; })[0] || {}).public_key || '' };
    var way = step(T('ul.4', '4. Submit'), T('ul.3t', 'We compare the token with the files on ModelScope; they must match exactly. Keep the dataset public and unchanged while we review it.')), form = el('form', 'hand-in'), err = errLine();
    function field(key, name, input, hint, note) {
      var l = el('label', 'field'); l.appendChild(el('span', null, name)); l.appendChild(input);
      input.name = key; input.value = draft[key]; input.placeholder = hint; input.spellcheck = false; input.autocomplete = 'off';
      input.addEventListener('input', function () { draft[key] = input.value; }); if (note) l.appendChild(el('small', 'hint', note)); form.appendChild(l);
    }
    field('repo', T('ul.repo', 'ModelScope address'), raw('input'), 'https://www.modelscope.cn/datasets/owner/name');
    var who = el('fieldset', 'field invited'); who.appendChild(el('legend', null, T('ul.invited', 'Account you invited')));
    data.invite.forEach(function (name) {
      var l = el('label'), box = el('input'); box.type = 'radio'; box.name = 'invited'; box.value = name; box.checked = draft.invited === name;
      box.addEventListener('change', function () { draft.invited = name; });
      l.appendChild(box); l.appendChild(raw('span', null, name)); who.appendChild(l);
    });
    form.appendChild(who);
    var area = raw('textarea'); area.rows = 3; field('token', T('ul.token', 'Token'), area, 'eyJhbGciOi…');
    var pem = raw('textarea'); pem.rows = 3; field('key', T('ul.key', 'Public key'), pem, '-----BEGIN PUBLIC KEY-----…', T('ul.keyt', 'The content of ~/.oxs-supplier-key/public.pem. We verify the signature of the token with it. Never paste private.pem.'));
    var acts = el('div', 'eoi-acts'), go = el('button', 'btn btn-gold', T('ul.send', 'Submit dataset'));
    go.type = 'submit'; acts.appendChild(go); form.noValidate = true; form.appendChild(err); form.appendChild(acts);
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      if (go.disabled) return;
      go.textContent = T('ul.sending', 'Comparing with ModelScope…');
      act(go, err, function () {
        if (/PRIVATE KEY/.test(draft.key + draft.token)) {           // it must not leave this page
          [area, pem].forEach(function (x) { if (/PRIVATE KEY/.test(x.value)) x.value = draft[x.name] = ''; });
          go.textContent = T('ul.send', 'Submit dataset');
          return Promise.reject(new Trouble('private_key'));
        }
        return ask('/submissions', { method: 'POST', body: { eoi_id: eoi.id, repo: draft.repo, token: draft.token, public_key: draft.key, invited: draft.invited } })
          .then(function () { delete drafts[eoi.id]; return refresh(); }, function (e) { go.textContent = T('ul.send', 'Submit dataset'); throw e; });
      });
    });
    way.appendChild(form);
    return way;
  }
  function steps(eoi, sub) {
    var ways = el('div', 'ways'), code = data.codes[eoi.id];
    ways.appendChild(step(T('ul.1', '1. Check'), T('ul.1t', 'Download the Skill and let your AI agent run it, or run it yourself in its folder. After a PASS, the result folder holds token.txt.'), [
      { name: T('ul.agent', 'For your AI agent'), text: T('v.prompt', '').replace('YOUR_CODE', code), prose: true },
      { name: T('ul.self', 'In the terminal'), text: 'python -m pip install -r scripts/requirements.txt\n[ -e "$HOME/.oxs-supplier-key" ] || python scripts/oxs.py keygen "$HOME/.oxs-supplier-key"\n' +
        'python scripts/oxs.py run "/path/to/dataset" \\\n  --key "$HOME/.oxs-supplier-key/private.pem" \\\n  --nonce ' + code + ' \\\n  --out "$HOME/oxs-v1-$(date +%s)"' }
    ], [link('btn btn-line', T('v.download', 'Download Skill'), 'assets/precheck/oxs-validate-supplier-v1.zip?v=130'), link('link-btn', T('ul.guide', 'Guide to the check'), 'precheck.html?s=' + eoi.id + '#submission')]));
    ways.appendChild(step(T('ul.2', '2. Upload to ModelScope'), T('ul.2t', 'Create a public dataset in your own account. Upload the folder first, then the token. Replace OWNER/NAME and the two paths.'), [
      { text: 'uvx --from modelscope-hub ms login\nuvx --from modelscope-hub ms upload OWNER/NAME /path/to/dataset --repo-type dataset --sync\nuvx --from modelscope-hub ms upload OWNER/NAME /path/to/result/token.txt oxs_token.txt --repo-type dataset' }
    ], [link('link-btn', T('ul.create', 'Create a dataset on ModelScope'), 'https://modelscope.cn/datasets/create', true)]));
    var invite = step(T('ul.3', '3. Invite us'), T('ul.invite', 'In the settings of your dataset on ModelScope, invite one of these accounts as a collaborator. We need this to bring your dataset into the OXS organisation.')), names = el('ul', 'accounts');
    data.invite.forEach(function (name) {
      var li = el('li'), at = raw('a', null, name); at.href = 'https://www.modelscope.cn/profile/' + name; at.target = '_blank'; at.rel = 'noopener'; li.appendChild(at);
      if (navigator.clipboard) li.appendChild(button('link-btn', T('ul.copy', 'Copy'), function (b) { navigator.clipboard.writeText(name).then(function () { b.textContent = T('ul.copied', 'Copied'); }, function () {}); }));
      names.appendChild(li);
    });
    invite.appendChild(names); ways.appendChild(invite);
    ways.appendChild(handIn(eoi, sub));
    return ways;
  }
  function card(eoi) {
    var sub = data.submissions.filter(function (s) { return s.eoi_id === eoi.id; })[0], open = isOpen() && !(sub && sub.state === 'accepted');
    var box = el('section', 'stage-card' + (open ? ' is-open' : '')), state = !sub ? T('ul.s.none', 'Data not submitted yet') : sub.state === 'accepted' ? T('ul.s.accepted', 'Accepted') : T('ul.s.submitted', 'Submitted, waiting for review');
    box.setAttribute('data-eoi', eoi.id);
    box.appendChild(el('span', 'tag' + (sub ? ' tag-on' : ''), state));
    box.appendChild(raw('h2', null, eoi.dataset_name));
    box.appendChild(el('p', 'stage-lead', T('ul.no', 'Submission no. {n}', { n: eoi.id })));
    if (sub) {
      var dl = el('dl', 'facts'), where = raw('dd'), at = link(null, sub.repo, 'https://www.modelscope.cn/datasets/' + sub.repo, true);
      where.appendChild(at);
      [[T('ul.id', 'Dataset ID'), raw('dd', null, sub.dataset_id)], [T('ul.where', 'Repository'), where], [T('ul.invited', 'Account you invited'), raw('dd', null, sub.invited)], [T('ul.version', 'Version'), raw('dd', null, sub.revision)], [T('ul.files', 'Files'), el('dd', null, count(sub))]]
        .forEach(function (f) { dl.appendChild(el('dt', null, f[0])); dl.appendChild(f[1]); });
      box.appendChild(dl);
    }
    if (!open) return box;
    if (!sub) { box.appendChild(steps(eoi)); return box; }
    var more = el('details', 'again'); more.appendChild(el('summary', null, T('ul.again', 'Change the dataset')));
    more.open = !!(drafts[eoi.id] && drafts[eoi.id].shown);
    more.appendChild(el('p', 'stage-lead', T('ul.againt', 'Until it is accepted you can change it: check again, upload again, submit the new token.'))); more.appendChild(steps(eoi, sub));
    more.addEventListener('toggle', function () { if (drafts[eoi.id]) drafts[eoi.id].shown = more.open; });
    var foot = el('div', 'set-foot'), err = errLine();
    foot.appendChild(button('link-btn danger', T('ul.withdraw', 'Withdraw dataset'), function (b) {
      if (!window.confirm(T('ul.qwithdraw', 'Withdraw {id}? Your files on ModelScope stay as they are.', { id: sub.dataset_id }))) return;
      act(b, err, function () { return ask('/submissions/' + sub.id, { method: 'DELETE' }).then(function () { delete drafts[eoi.id]; return refresh(); }); });
    }));
    box.appendChild(more); box.appendChild(err); box.appendChild(foot);
    return box;
  }
  function note(text, href, label) {
    var box = el('section', 'stage-card'); box.appendChild(el('p', 'stage-lead', text));
    if (href) { var acts = el('div', 'eoi-acts'); acts.style.marginTop = '18px'; acts.appendChild(link('btn btn-gold', label, href)); box.appendChild(acts); }
    return box;
  }
  function draw() {
    if (!data) return;
    body.textContent = '';
    row.hidden = !only || !eois.length;
    if (!row.hidden) window.OXS_STAGE_ROW(row, stages, true, { id: only, team: !!user.role, here: 'submission' });
    if (!isOpen()) body.appendChild(note(T('ul.e.closed', 'Data submission is open from {from} to {to}.', { from: day(data.opens), to: day(data.closes) })));
    eois.forEach(function (e) { body.appendChild(card(e)); });
    if (!eois.length) body.appendChild(note(T('ul.none', 'First tell us which dataset you plan to bring. Then you can submit it here.'), 'portal.html#new', T('pf.first', 'Start a submission')));
  }
  function show(e) { wait.hidden = true; body.hidden = false; if (e) { body.textContent = ''; body.appendChild(note(say(e))); } else draw(); }
  function refresh() {
    return Promise.all([ask('/submissions'), auth.request('/eois')]).then(function (r) {
      if (r[1].status !== 200) throw new Trouble('server');
      data = r[0]; eois = r[1].body.eois || []; stages = r[1].body.stages || [];
      if (only) eois = eois.filter(function (e) { return e.id === only; });
      show();
    }).catch(function (e) {
      if (e.error === 'signed_out' || e.message === 'signed_out') { leave(); return; }
      if (data) draw(); else show(e instanceof Trouble ? e : new Trouble('server'));
    });
  }

  var out = document.getElementById('signOut');
  if (out) out.addEventListener('click', function () { out.disabled = true; auth.signOut().then(function () { window.location.href = 'index.html'; }); });
  auth.ready.then(function () {
    var s = auth.session();
    if (!s) { leave(); return; }
    user = s.user || {}; page.hidden = false;
    document.getElementById('adminLink').hidden = !user.role;
    if (!API) { wait.hidden = true; body.hidden = false; body.appendChild(note(T('ul.off', 'Data submission is not open yet.'))); return; }
    auth.refresh().then(function (u) { if (u) user = u; document.getElementById('adminLink').hidden = !user.role; return refresh(); }, refresh);
    document.addEventListener('oxs:lang', draw);
    // coming back from the terminal: show what changed meanwhile, unless something is being typed
    window.addEventListener('focus', function () { if (data && !body.contains(document.activeElement)) refresh(); });
  });
})();
