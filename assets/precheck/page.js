(function () {
  'use strict';
  const byId = id => document.getElementById(id);
  const modes = Array.from(document.querySelectorAll('[data-mode]'));
  const notice = byId('copyResult');
  const profiles = Array.from(document.querySelectorAll('[data-profile]'));
  let active = 'agent', profile = 'preflight', clear;
  function selectedId() {
    if (profile === 'preflight') return active === 'agent' ? 'samplePrompt' : 'sampleTerminal';
    return active === 'agent' ? 'prompt' : 'terminal';
  }
  function render() {
    modes.forEach(tab => {
      const selected = tab.dataset.mode === active;
      tab.setAttribute('aria-pressed', String(selected));
      byId(tab.dataset.mode+'Help').hidden = !selected;
    });
    profiles.forEach(tab => tab.setAttribute('aria-pressed',String(tab.dataset.profile === profile)));
    document.querySelectorAll('[data-for]').forEach(node => {node.hidden = node.dataset.for !== profile;});
    for (const id of ['prompt','terminal','samplePrompt','sampleTerminal']) byId(id).hidden = id !== selectedId();
    byId('codeType').textContent = active === 'agent' ? 'PROMPT' : 'BASH';
    notice.textContent = '';
  }
  modes.forEach(button => button.addEventListener('click', () => { active = button.dataset.mode; render(); }));
  profiles.forEach(button => button.addEventListener('click', () => { profile = button.dataset.profile; render(); }));
  if (location.hash === '#submission') profile = 'submission';
  render();
  byId('copyCmd').addEventListener('click', async () => {
    const node = byId(selectedId());
    let copied = false;
    try {
      await navigator.clipboard.writeText(node.textContent);
      copied = true;
    } catch {
      const selection = window.getSelection();
      selection.selectAllChildren(node);
      try { copied = document.execCommand('copy'); } catch {}
      if (copied) selection.removeAllRanges();
    }
    notice.textContent = window.OXS_T(copied ? 'v.copied' : 'v.manual');
    clearTimeout(clear);
    clear = setTimeout(() => { notice.textContent = ''; }, 3200);
  });
})();
