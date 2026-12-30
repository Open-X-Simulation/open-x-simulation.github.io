/* format.html holds the text in Chinese and in English; page.css shows one of them by the language of the page. An address
   such as format.html#CA06 or #card leads to that place in the language that is shown. */
(function () {
  'use strict';
  function shown() { return document.documentElement.lang.slice(0, 2) === 'zh' ? 'zh' : 'en'; }
  function go() {
    var id = decodeURIComponent(window.location.hash.slice(1)).replace(/^(zh|en)-/, ''), to = id && document.getElementById(shown() + '-' + id);
    if (to) to.scrollIntoView();
  }
  go();
  window.addEventListener('hashchange', go);
  document.addEventListener('oxs:lang', go);
})();
