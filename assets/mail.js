/* The mail page (mail.html): write to the people of OXS and answer what comes in. Everything is done by the mail service
   (backend/mail), which checks on every call that the signed-in account is on the team. What others wrote is put on the
   page as text, never as markup; the preview of our own letter sits in a frame that can run nothing.
   English and Chinese only, for the team; the other languages show the English. */
(function () {
  'use strict';
  var auth = window.OXS_AUTH, page = document.getElementById('mail');
  if (!page || !auth) return;
  var API = 'https://mailer.open-x-simulation.com';
  if (window.OXS_PREFS) window.OXS_PREFS.add({ en: {
    'ml.title': "Mail · Open X-Simulation (OXS)", 'ml.back': "← Admin", 'ml.h': "Mail", 'ml.in': "Inbox", 'ml.write': "Write", 'ml.out': "Sent and drafts", 'ml.subject': "Subject", 'ml.message': "Message", 'ml.hint': "{name} becomes the name of each person. Web addresses become links.", 'ml.preview': "Save and preview", 'ml.find': "Name or email"
  }, zh: {
    'ml.title': '邮件 · Open X-Simulation (OXS)', 'ml.back': '← 管理', 'ml.h': '邮件', 'ml.in': '收件箱', 'ml.write': '写邮件', 'ml.out': '已发送和草稿',
    'ml.subject': '主题', 'ml.message': '正文', 'ml.find': '搜索姓名或邮箱', 'ml.hint': '{name} 会换成每个人的名字。网址会自动变成链接。', 'ml.preview': '保存并预览',
    'ml.to': '收件人：已选 {n} 人', 'ml.all': '所有注册用户', 'ml.contacts': '意向表联系人', 'ml.authors': '意向表作者', 'ml.none': '清空',
    'ml.today': '今天已用 {n} / {max} 封（收发合计，北京时间 8:00 重置）', 'ml.nosend': '发信还没有接通。', 'ml.noin': '收信还没有接通。来信暂时请在 Gmail 里看。', 'ml.empty': '还没有邮件。', 'ml.pick': '选择一封邮件查看。',
    'ml.stopped': '不再群发：{why}', 'ml.w.asked': '对方要求', 'ml.w.bounced': '退信', 'ml.w.complained': '被投诉为垃圾邮件',
    'ml.pvh': '将发给 {n} 人，每人单独一封，互相看不到地址', 'ml.pvname': '下面是发给 {who} 的样子：', 'ml.left': '{n} 人已停止接收，不会发送。', 'ml.days': '每天最多群发 {n} 封，发不完的第二天自动继续。',
    'ml.test': '先发一封给我自己', 'ml.send': '发送给 {n} 人', 'ml.sure': '确定发送给 {n} 人？\n\n主题：{subject}\n\n发出后无法撤回。', 'ml.tested': '测试邮件已发到 {to}。', 'ml.sending': '正在发送…',
    'ml.from': '{who} · {when}', 'ml.doubt': '注意：这封信没有通过发件人验证，发件人可能是假冒的。', 'ml.files': '附件：{list}。请在 Gmail 里打开。', 'ml.notext': '正文还没有取到，请稍后再看，或在 Gmail 里查看。',
    'ml.lose': '回复还没有发送，要放弃吗？', 'ml.replyto': '回复给 {to}', 'ml.sendreply': '发送回复', 'ml.replied': '{who} 回复于 {when} · {state}', 'ml.stop1': '不再给此人群发', 'ml.stop0': '恢复给此人群发', 'ml.answered': '已回复',
    'ml.s.draft': '草稿', 'ml.s.sending': '发送中', 'ml.s.stopped': '已暂停', 'ml.s.done': '已发送',
    'ml.r.waiting': '等待发送', 'ml.r.sending': '发送中', 'ml.r.sent': '已发出', 'ml.r.delivered': '已送达', 'ml.r.bounced': '退信', 'ml.r.complained': '被投诉', 'ml.r.failed': '失败', 'ml.r.unknown': '不确定是否发出',
    'ml.edit': '继续编辑', 'ml.drop': '删除草稿', 'ml.dropq': '删除这份草稿？', 'ml.pause': '暂停发送', 'ml.go': '继续发送', 'ml.by': '{who} · {when}',
    'ml.e.net': '没有成功，请检查网络后重试。', 'ml.e.invalid': '请填写主题和正文。', 'ml.e.nobody': '请至少选择一位收件人。', 'ml.e.changed': '内容或名单刚刚被改过，请重新预览。', 'ml.e.sent_already': '这封邮件已经发过了。',
    'ml.e.day_full': '今天的额度已经用完，请明天再发。', 'ml.e.not_set_up': '发信还没有接通。', 'ml.e.no_email': '没有可用的邮箱地址。请先在个人资料里填写邮箱。', 'ml.e.not_known': '有收件人已不在名单里，请刷新页面。', 'ml.e.forbidden': '这个页面仅限组织团队使用。'
  } });

  var $ = function (id) { return document.getElementById(id); };
  function T(key, fallback, values) { return window.OXS_T(key, fallback, values); }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function raw(tag, cls, text) { var e = el(tag, cls, text); e.setAttribute('translate', 'no'); return e; }
  function button(cls, text, act) { var b = el('button', cls, text); b.type = 'button'; b.addEventListener('click', function () { act(b); }); return b; }
  function when(ms) { var d = new Date(ms); function p(n) { return (n < 10 ? '0' : '') + n; } return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()); }
  function key() { return Array.prototype.map.call(window.crypto.getRandomValues(new Uint8Array(16)), function (b) { return ('0' + b.toString(16)).slice(-2); }).join(''); }
  function leave() { try { window.sessionStorage.setItem('oxs.next', JSON.stringify({ to: 'mail.html', at: Date.now() })); } catch (e) {} window.location.replace('login.html'); }

  var ERR = { net: 'That did not go through. Check your connection and try again.', invalid: 'Fill in the subject and the message.', nobody: 'Choose at least one person.', changed: 'The text or the list has just been changed. Preview it again.',
    sent_already: 'This email has already been sent.', day_full: 'The limit for today is used up. Try again tomorrow.', not_set_up: 'Sending is not connected yet.', no_email: 'There is no usable email address. Add yours to your profile.',
    not_known: 'Somebody on the list is no longer known. Reload the page.', forbidden: 'This page is for the organising team.' };
  function why(code) { return ERR[code] ? T('ml.e.' + code, ERR[code]) : T('ml.e.net', ERR.net); }
  // Answers the body, or fails with a sentence to show.
  function ask(path, method, body) {
    return auth.request(path, { api: API, method: method || (body ? 'POST' : 'GET'), body: body }).then(function (r) {
      if (r.status >= 200 && r.status < 300 && r.body) return r.body;
      var e = new Error(why(r.body && r.body.error)); e.code = r.body && r.body.error; throw e;
    }, function (e) { if (e && e.message === 'signed_out') leave(); throw new Error(why('net')); });
  }
  function busy(b, p, where) {
    b.disabled = true; where.hidden = true;
    return p.then(function (v) { b.disabled = false; return v; }, function (e) { b.disabled = false; where.textContent = e.message; where.className = 'form-err'; where.hidden = false; throw e; }).catch(function () {});
  }
  var status = {}, people = [], chosen = {}, draft = 0, shown = null, inbox = [], mails = [], openIn = 0, openOut = 0, tabNow = 'in';
  var WHY = { asked: 'they asked for it', bounced: 'bounced', complained: 'marked as spam' };
  function stoppedText(w) { return T('ml.stopped', 'No group emails: {why}', { why: T('ml.w.' + w, WHY[w] || w) }); }
  var RS = { waiting: 'Waiting', sending: 'Being sent', sent: 'Sent', delivered: 'Delivered', bounced: 'Bounced', complained: 'Marked as spam', failed: 'Failed', unknown: 'Not sure it was sent' };
  function rs(s) { return T('ml.r.' + s, RS[s] || s); }
  var MS = { draft: 'Draft', sending: 'Being sent', stopped: 'Paused', done: 'Sent' };

  function drawStatus() {
    $('unread').textContent = String(status.unread || 0);
    $('today').textContent = status.sending ? T('ml.today', '{n} of {max} emails used today (sent and received, new day at 00:00 UTC)', { n: status.used, max: status.limit }) : T('ml.nosend', 'Sending is not connected yet.');
  }
  function loadStatus() { return ask('/status').then(function (s) { status = s; drawStatus(); }); }

  // ── inbox ──
  function drawInbox() {
    var box = $('inList'); box.textContent = '';
    if (!inbox.length) box.appendChild(el('p', 'pad meta', status.receiving ? T('ml.empty', 'No emails yet.') : T('ml.noin', 'The inbox is not connected yet. For now, read replies in Gmail.')));
    inbox.forEach(function (m) {
      var b = button(m.read_at ? '' : 'unread', null, function () { openLetter(m.id); });
      b.appendChild(el('small', null, (m.answered ? T('ml.answered', 'Answered') + ' · ' : '') + when(m.received_at).slice(5)));
      b.appendChild(raw('b', null, m.name || m.sender)); b.appendChild(raw('span', 'subject', m.subject || '—')); b.appendChild(raw('span', null, m.start || ''));
      if (m.id === openIn) b.setAttribute('aria-current', 'true');
      box.appendChild(b);
    });
    if (!openIn) { $('inOne').textContent = ''; $('inOne').appendChild(el('p', 'meta', T('ml.pick', 'Choose an email to read it.'))); }
  }
  function loadInbox() { return ask('/inbox').then(function (r) { inbox = r.inbox; drawInbox(); }); }
  function openLetter(id, said) {
    if (id !== openIn && typing()) return;
    return ask('/inbox/' + id).then(function (r) {
      var m = r.letter, box = $('inOne'), row = inbox.filter(function (x) { return x.id === id; })[0];
      if (row && !row.read_at) { row.read_at = Date.now(); status.unread = Math.max(0, status.unread - 1); drawStatus(); }
      openIn = id; drawInbox(); box.textContent = '';
      box.appendChild(raw('h2', null, m.subject || '—'));
      box.appendChild(raw('p', 'meta', T('ml.from', '{who} · {when}', { who: m.name ? m.name + ' <' + m.sender + '>' : m.sender, when: when(m.received_at) })));
      if (m.doubtful) box.appendChild(el('p', 'warn', T('ml.doubt', 'Careful: this email failed the sender check. Somebody else may have written it.')));
      box.appendChild(m.text === null ? el('p', 'meta', T('ml.notext', 'The text has not arrived yet. Look again later, or read it in Gmail.')) : raw('div', 'words', m.text));
      if (m.files.length) box.appendChild(raw('p', 'meta', T('ml.files', 'Attachments: {list}. Open them in Gmail.', { list: m.files.join(', ') })));
      r.replies.forEach(function (a) {
        var d = el('div', 'said'); d.appendChild(raw('p', 'meta', T('ml.replied', '{who} answered {when} · {state}', { who: a.by_name, when: when(a.sent_at), state: rs(a.state) }) + (a.error ? ' · ' + a.error : ''))); d.appendChild(raw('div', 'words', a.body)); box.appendChild(d);
      });
      var f = el('div', 'said'), l = el('label', 'field'), t = el('textarea'), e = el('p', 'form-err'), acts = el('div', 'acts'), k = key(); e.hidden = true; e.setAttribute('role', 'alert'); t.id = 'replyText'; t.maxLength = 20000;
      l.appendChild(raw('span', null, T('ml.replyto', 'Reply to {to}', { to: m.answer_to }))); l.appendChild(t); f.appendChild(l); f.appendChild(e);
      acts.style.marginTop = '12px';
      acts.appendChild(button('btn btn-gold', T('ml.sendreply', 'Send the reply'), function (b) {
        if (!t.value.trim()) { t.focus(); return; }
        busy(b, ask('/inbox/' + id + '/reply', 'POST', { body: t.value, key: k }), e).then(function (a) { if (!a) return; t.value = ''; if (row) row.answered = 1; loadStatus(); openLetter(id); });
      }));
      acts.appendChild(button('link-btn', m.stopped ? T('ml.stop0', 'Include them in group emails again') : T('ml.stop1', 'No more group emails to this person'), function (b) {
        busy(b, ask('/stops', 'POST', { email: m.sender, on: !m.stopped }), e).then(function (a) { if (a) { loadPeople(); m.stopped = m.stopped ? null : 'asked'; b.textContent = m.stopped ? T('ml.stop0', 'Include them in group emails again') : T('ml.stop1', 'No more group emails to this person'); } });
      }));
      f.appendChild(acts); box.appendChild(f);
    }).catch(function (e) { $('inOne').textContent = e.message; });
  }
  function typing() { var t = $('replyText'); return !!(t && t.value.trim()) && !window.confirm(T('ml.lose', 'The reply has not been sent. Leave it?')); }

  // ── write ──
  function picked() { return people.filter(function (p) { return chosen[p.email] && !p.stopped; }); }
  function drawTo() {
    $('toLabel').textContent = T('ml.to', 'To: {n} chosen', { n: picked().length });
    var q = $('find').value.trim().toLowerCase(), box = $('toList'); box.textContent = '';
    people.forEach(function (p) {
      if (q && (p.name + ' ' + p.email).toLowerCase().indexOf(q) < 0) return;
      var l = raw('label', p.stopped ? 'off' : ''), c = el('input'), d = el('span'); c.type = 'checkbox'; c.checked = !!chosen[p.email] && !p.stopped; c.disabled = !!p.stopped;
      c.addEventListener('change', function () { if (c.checked) chosen[p.email] = true; else delete chosen[p.email]; $('toLabel').textContent = T('ml.to', 'To: {n} chosen', { n: picked().length }); stale(); });
      d.appendChild(el('b', null, p.name || p.email)); d.appendChild(el('br')); d.appendChild(document.createTextNode(p.email + (p.stopped ? ' · ' + stoppedText(p.stopped) : '')));
      l.appendChild(c); l.appendChild(d); box.appendChild(l);
    });
    var picks = $('picks'); picks.textContent = '';
    [['registered', 'ml.all', 'Everybody registered'], ['contact', 'ml.contacts', 'Contacts of submissions'], ['author', 'ml.authors', 'Authors of submissions']].forEach(function (g) {
      var who = people.filter(function (p) { return p.groups.indexOf(g[0]) >= 0 && !p.stopped; });
      picks.appendChild(button('', '+ ' + T(g[1], g[2]) + ' (' + who.length + ')', function () { who.forEach(function (p) { chosen[p.email] = true; }); stale(); drawTo(); }));
    });
    picks.appendChild(button('', T('ml.none', 'Clear'), function () { chosen = {}; stale(); drawTo(); }));
  }
  function loadPeople() { return ask('/people').then(function (r) { people = r.people; drawTo(); }); }
  // whatever was previewed is no longer what would be sent
  function stale() { shown = null; $('preview').hidden = true; }
  function fresh() { draft = 0; chosen = {}; $('subject').value = ''; $('message').value = ''; $('writeErr').hidden = true; stale(); drawTo(); }
  function drawPreview() {
    var box = $('preview'), v = shown; if (!v) return;
    box.textContent = ''; box.hidden = false;
    box.appendChild(el('h2', null, T('ml.pvh', 'This goes to {n} people, one email each; nobody sees the others', { n: v.count })));
    if (v.left_out) box.appendChild(el('p', 'meta', T('ml.left', '{n} of them get no more emails and are left out.', { n: v.left_out })));
    if (v.count > status.group_limit - status.used) box.appendChild(el('p', 'meta', T('ml.days', 'At most {n} group emails go out per day. The rest follows by itself the next day.', { n: status.group_limit })));
    box.appendChild(raw('p', 'meta', T('ml.pvname', 'As {who} will see it:', { who: v.first })));
    box.appendChild(raw('p', 'words', v.subject));
    var f = el('iframe', 'shown'); f.setAttribute('sandbox', ''); f.title = v.subject; f.srcdoc = v.html; box.appendChild(f);
    var e = el('p', 'form-err'), acts = el('div', 'acts'); e.hidden = true; e.setAttribute('role', 'status'); acts.style.marginTop = '14px';
    acts.appendChild(button('btn btn-line', T('ml.test', 'Send it to myself first'), function (b) {
      busy(b, ask('/mails/' + v.id + '/test', 'POST', {}), e).then(function (r) {
        if (!r) return; var ok = r.state !== 'failed' && !r.error;
        e.className = ok ? 'form-ok' : 'form-err'; e.textContent = ok ? T('ml.tested', 'The test was sent to {to}.', { to: r.to }) : r.error || rs(r.state); e.hidden = false; loadStatus();
      });
    }));
    acts.appendChild(button('btn btn-gold', T('ml.send', 'Send to {n} people', { n: v.count }), function (b) {
      if (shown !== v || !window.confirm(T('ml.sure', 'Send to {n} people?\n\nSubject: {subject}\n\nThis cannot be taken back.', { n: v.count, subject: v.subject }))) return;
      busy(b, ask('/mails/' + v.id + '/send', 'POST', { version: v.version, count: v.count }), e).then(function (r) { if (!r) return; fresh(); loadStatus(); tab('out'); openMail(v.id); });
    }));
    box.appendChild(e); box.appendChild(acts);
  }
  $('form').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var b = $('form').querySelector('[type=submit]');
    stale();
    busy(b, ask('/mails', 'POST', { id: draft || undefined, subject: $('subject').value, body: $('message').value, to: people.filter(function (p) { return chosen[p.email]; }).map(function (p) { return p.email; }) }), $('writeErr')).then(function (v) {
      if (!v) return; draft = v.id; shown = v; drawPreview(); $('preview').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    });
  });
  $('subject').addEventListener('input', stale); $('message').addEventListener('input', stale); $('find').addEventListener('input', drawTo);

  // ── sent and drafts ──
  function total(m) { return Object.keys(m.counts).reduce(function (n, k) { return n + m.counts[k]; }, 0); }
  function drawMails() {
    var box = $('outList'); box.textContent = '';
    if (!mails.length) box.appendChild(el('p', 'pad meta', T('ml.empty', 'No emails yet.')));
    mails.forEach(function (m) {
      var b = button('', null, function () { openMail(m.id); }), n = total(m);
      b.appendChild(el('small', null, when(m.sent_at || m.created_at).slice(5))); b.appendChild(el('b', null, T('ml.s.' + m.state, MS[m.state])));
      b.appendChild(raw('span', 'subject', m.subject)); b.appendChild(raw('span', null, n > 1 ? (m.first + ' +' + (n - 1)) : m.first || ''));
      if (m.id === openOut) b.setAttribute('aria-current', 'true');
      box.appendChild(b);
    });
    if (!openOut) { $('outOne').textContent = ''; $('outOne').appendChild(el('p', 'meta', T('ml.pick', 'Choose an email to read it.'))); }
  }
  function loadMails() { return ask('/mails').then(function (r) { mails = r.mails; drawMails(); }); }
  function openMail(id) {
    openOut = id;
    return Promise.all([ask('/mails/' + id), loadMails()]).then(function (r) {
      var m = r[0].mail, to = r[0].to, box = $('outOne'), e = el('p', 'form-err'), acts = el('div', 'acts'); e.hidden = true; box.textContent = '';
      box.appendChild(raw('h2', null, m.subject));
      box.appendChild(raw('p', 'meta', T('ml.s.' + m.state, MS[m.state]) + ' · ' + T('ml.by', '{who} · {when}', { who: m.by_name, when: when(m.sent_at || m.created_at) })));
      if (m.error) box.appendChild(raw('p', 'warn', m.error));
      if (m.state !== 'draft') box.appendChild(el('p', null, Object.keys(m.counts).map(function (k) { return rs(k) + ' ' + m.counts[k]; }).join(' · ')));
      if (m.state === 'draft') {
        acts.appendChild(button('btn btn-gold', T('ml.edit', 'Continue writing'), function () { fresh(); draft = m.id; $('subject').value = m.subject; $('message').value = m.body; to.forEach(function (p) { chosen[p.email] = true; }); drawTo(); tab('write'); }));
        acts.appendChild(button('link-btn danger', T('ml.drop', 'Delete the draft'), function (b) { if (!window.confirm(T('ml.dropq', 'Delete this draft?'))) return; busy(b, ask('/mails/' + id, 'DELETE'), e).then(function (a) { if (!a) return; if (draft === id) fresh(); openOut = 0; loadMails(); }); }));
      }
      if (m.state === 'sending') acts.appendChild(button('btn btn-line', T('ml.pause', 'Pause'), function (b) { busy(b, ask('/mails/' + id + '/stop', 'POST', {}), e).then(function (a) { if (a) openMail(id); }); }));
      if (m.state === 'stopped' && m.kind === 'group') acts.appendChild(button('btn btn-gold', T('ml.go', 'Go on sending'), function (b) { busy(b, ask('/mails/' + id + '/send', 'POST', { version: m.version, count: to.length }), e).then(function (a) { if (a) { openMail(id); loadStatus(); } }); }));
      box.appendChild(e); if (acts.childNodes.length) { acts.style.margin = '14px 0'; box.appendChild(acts); }
      var w = raw('div', 'said'); w.appendChild(raw('div', 'words', m.body)); box.appendChild(w);
      var wrap = el('div', 'table-wrap'), t = raw('table', 'grid'), tb = el('tbody'); t.appendChild(tb); wrap.appendChild(t); box.appendChild(wrap);
      to.forEach(function (p) { var tr = el('tr'), td = el('td'), s = el('td', null, rs(p.state)); td.appendChild(el('span', 'strong', p.name || p.email)); td.appendChild(el('small', null, p.email)); if (p.error) s.appendChild(el('small', null, p.error)); tr.appendChild(td); tr.appendChild(s); tb.appendChild(tr); });
    }).catch(function (e) { $('outOne').textContent = e.message; });
  }

  // ── tabs ──
  function tab(name) {
    tabNow = name;
    ['in', 'write', 'out'].forEach(function (t) { var on = t === name; $('tab-' + t).setAttribute('aria-selected', on ? 'true' : 'false'); $('panel-' + t).hidden = !on; });
  }
  ['in', 'write', 'out'].forEach(function (t) { $('tab-' + t).addEventListener('click', function () { tab(t); if (t === 'in') { loadInbox(); loadStatus(); } if (t === 'out') loadMails(); }); });
  document.addEventListener('oxs:lang', function () { drawStatus(); drawInbox(); drawTo(); drawPreview(); drawMails(); if (openIn && !($('replyText') && $('replyText').value)) openLetter(openIn); if (openOut) openMail(openOut); });
  $('signOut').addEventListener('click', function () { auth.signOut().then(function () { window.location.href = 'login.html'; }); });
  window.addEventListener('beforeunload', function (ev) { var t = $('replyText'); if ((t && t.value.trim()) || (!shown && $('message').value.trim())) { ev.preventDefault(); ev.returnValue = ''; } });
  // new letters show up by themselves
  window.setInterval(function () { if (!document.hidden && tabNow === 'in') { loadInbox().catch(function () {}); loadStatus().catch(function () {}); } }, 60000);

  // ── start ──
  page.hidden = false;
  auth.ready.then(function () { return auth.refresh(); }).then(function (u) {
    if (!u) { leave(); return; }
    return loadStatus().then(function () { return Promise.all([loadInbox(), loadPeople(), loadMails()]); }).then(function () {
      $('wait').hidden = true; $('body').hidden = false; if (!status.receiving) tab('write');
    });
  }).catch(function (e) { $('wait').removeAttribute('data-i18n'); $('wait').textContent = e.message; });
})();
