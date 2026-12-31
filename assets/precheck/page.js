(function () {
  'use strict';
  const prompt = document.getElementById('prompt'), notice = document.getElementById('copyResult');
  let clear;
  const mark = () => window.OXS_MARK(prompt);
  document.addEventListener('DOMContentLoaded', mark);       // prefs.js translates the page then; it was there first
  document.addEventListener('oxs:lang', mark);
  document.getElementById('copyCmd').addEventListener('click', async () => {
    let copied = false;
    try {
      await navigator.clipboard.writeText(prompt.textContent);
      copied = true;
    } catch {
      const selection = window.getSelection();
      selection.selectAllChildren(prompt);
      try { copied = document.execCommand('copy'); } catch {}
      if (copied) selection.removeAllRanges();
    }
    notice.textContent = window.OXS_T(copied ? 'v.copied' : 'v.manual');
    clearTimeout(clear);
    clear = setTimeout(() => { notice.textContent = ''; }, 3200);
  });
})();
