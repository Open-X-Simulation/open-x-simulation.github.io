/* Turns what a stranger wrote into plain text. No expression runs over a whole letter in a way that could take far longer than its length. */
const TEXT_MAX = 100000, HTML_MAX = 600000;
export const oneLine = (s, max) => String(s || '').slice(0, max * 4).replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]+/g, ' ').trim().slice(0, max);

// { text, cut }: cut when there is more in the original
export function wordsOf(text, html) {
  const own = typeof text === 'string' && text.trim() ? text.slice(0, TEXT_MAX + 1) : plain(String(html || '').slice(0, HTML_MAX)), s = tidy(own);
  return { text: s.slice(0, TEXT_MAX), cut: s.length > TEXT_MAX || own.length > TEXT_MAX || (!(text && text.trim()) && String(html || '').length > HTML_MAX) };
}
function tidy(s) {
  const out = []; let empty = 0;
  for (const line of s.replace(/\r\n?/g, '\n').split('\n')) { const l = line.trimEnd(); if (l) empty = 0; else if (++empty > 1) continue; out.push(l); }
  return out.join('\n').trim();
}

// The words of a letter that came as HTML only. A link keeps its address in sight, so that it cannot pretend to lead elsewhere.
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', copy: '©', reg: '®', hellip: '…', mdash: '—', ndash: '–', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', bull: '•', middot: '·', euro: '€' };
const entities = (s) => s.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,8});/gi, (all, e) => { if (e[0] !== '#') return ENT[e.toLowerCase()] || all; const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : +e.slice(1); return n > 31 && n < 0x110000 && (n < 0xd800 || n > 0xdfff) ? String.fromCodePoint(n) : ' '; });
export function plain(html) {
  const lower = html.toLowerCase(), same = lower.length === html.length ? lower : html; let out = [], i = 0, pre = 0, link = null;
  const say = (s) => { if (s) out.push(entities(pre ? s : s.replace(/[ \t\r\n\f]+/g, ' '))); };
  while (i < html.length) {
    const lt = html.indexOf('<', i); if (lt < 0) { say(html.slice(i)); break; }
    say(html.slice(i, lt));
    if (html.startsWith('<!--', lt)) { const e = html.indexOf('-->', lt + 4); i = e < 0 ? html.length : e + 3; continue; }
    const m = /^<([/!?]?)([a-z][a-z0-9]*)?/i.exec(html.slice(lt, lt + 24));
    if (!m[1] && !m[2]) { say('<'); i = lt + 1; continue; }
    let gt = lt + 1, q = '';
    for (; gt < html.length; gt++) { const c = html[gt]; if (q) { if (c === q) q = ''; } else if (c === '>') break; else if (c === '"' || c === "'") q = c; }
    if (gt >= html.length) { gt = html.indexOf('>', lt); if (gt < 0) break; }
    const tag = (m[2] || '').toLowerCase(), close = m[1] === '/'; i = gt + 1;
    if (!close && /^(script|style|title|template|textarea)$/.test(tag)) { const e = same.indexOf('</' + tag, i); if (e < 0) break; i = e; continue; }
    if (tag === 'br' || (close && /^(p|div|tr|li|h[1-6]|table|blockquote|pre|ul|ol)$/.test(tag))) out.push('\n');
    if (tag === 'td' || tag === 'th') out.push(' ');
    if (tag === 'pre') pre = Math.max(0, pre + (close ? -1 : 1));
    if (tag === 'a') {
      if (link) { const said = out.slice(link.at).join(''); if (!said.includes(link.to)) out.push(' (' + link.to + ')'); link = null; }
      if (!close) { const h = /\shref\s*=\s*(?:"([^"]{1,2000})"|'([^']{1,2000})'|([^\s"'>]{1,2000}))/i.exec(html.slice(lt, Math.min(gt, lt + 8000))), to = h && oneLine(entities(h[1] || h[2] || h[3]), 2000); if (to && /^(https?|mailto):/i.test(to)) link = { at: out.length, to }; }
    }
  }
  if (link) out.push(' (' + link.to + ')');
  return out.join('').split('\n').map((l) => l.trim()).join('\n');
}

// A name that stays a name: no folders, nothing that turns the reading direction round and hides the real ending.
export const fileName = (s) => oneLine(s, 400).replace(/[\\/:*?"<>|]+/g, '_').replace(/^\.+/, '_').replace(/[\s.]+$/, '').slice(-160);
// opening one of these can run something
const RISKY = /\.(exe|com|scr|pif|bat|cmd|ps1|vbs?|vbe|jse?|mjs|wsf|wsh|hta|msi|msix|appx?|application|lnk|url|scf|reg|jar|jnlp|iso|img|vhdx?|dll|cpl|chm|inf|dmg|pkg|command|sh|apk|html?|xhtml|shtml|mht(ml)?|svgz?|xml|docm|dotm|xlsm|xltm|xlam|xll|pptm|potm|ppam|ppsm|one|rdp|py|library-ms|settingcontent-ms)$/i;
export const risky = (name, type) => RISKY.test(name) || /^(text\/html|image\/svg|application\/(x-msdownload|x-sh|hta|java-archive))/i.test(type || '');
