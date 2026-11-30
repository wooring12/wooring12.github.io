(function () {
  // 1. Light/Dark toggle
  var toggle = document.getElementById('theme-toggle');
  if (toggle) {
    toggle.addEventListener('click', function () {
      var cur = document.documentElement.getAttribute('data-theme');
      var next = cur === 'dark' ? 'light' : 'dark';
      document.documentElement.setAttribute('data-theme', next);
      localStorage.setItem('velog-theme', next);
    });
  }

  // 2. Home Search & Tag Filter
  var search = document.getElementById('post-search');
  var tagBtns = document.querySelectorAll('.v-tag[data-tag]');
  var cards = document.querySelectorAll('#post-feed .v-card');
  var emptyMsg = document.getElementById('search-empty');
  var activeTag = 'all';

  function applyFilter() {
    if (!cards.length) return;
    var q = (search ? search.value : '').trim().toLowerCase();
    var shown = 0;
    cards.forEach(function (card) {
      var title = card.getAttribute('data-title') || '';
      var summary = card.getAttribute('data-summary') || '';
      var tags = card.getAttribute('data-tags') || '';
      var matchTag = activeTag === 'all' || tags.indexOf(activeTag + ',') !== -1;
      var matchQ = !q || title.indexOf(q) !== -1 || summary.indexOf(q) !== -1 || tags.indexOf(q) !== -1;
      var ok = matchTag && matchQ;
      card.hidden = !ok;
      if (ok) shown++;
    });
    if (emptyMsg) emptyMsg.hidden = shown > 0;
  }

  if (search) search.addEventListener('input', applyFilter);
  tagBtns.forEach(function (btn) {
    btn.addEventListener('click', function () {
      tagBtns.forEach(function (b) { b.classList.remove('active'); });
      btn.classList.add('active');
      activeTag = btn.getAttribute('data-tag') || 'all';
      applyFilter();
    });
  });

  // 3. Series collapse toggle
  var sToggle = document.getElementById('series-toggle');
  var sList = document.getElementById('series-list');
  if (sToggle && sList) {
    sToggle.addEventListener('click', function () {
      var collapsed = sList.classList.toggle('collapsed');
      sToggle.textContent = collapsed ? '목록 보기' : '목록 숨기기';
    });
  }

  // 4. TOC Scrollspy
  var tocLinks = Array.from(document.querySelectorAll('#TableOfContents a'));
  if (tocLinks.length && 'IntersectionObserver' in window) {
    var headings = tocLinks
      .map(function (a) { return document.getElementById(decodeURIComponent(a.getAttribute('href').slice(1))); })
      .filter(Boolean);
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          var id = entry.target.id;
          tocLinks.forEach(function (a) {
            a.classList.toggle('toc-active', decodeURIComponent(a.getAttribute('href').slice(1)) === id);
          });
        }
      });
    }, { rootMargin: '-80px 0px -70% 0px', threshold: 0 });
    headings.forEach(function (h) { io.observe(h); });
  }

  // 5. Code block copy button
  document.querySelectorAll('.v-prose pre').forEach(function (pre) {
    var host = pre.parentElement && pre.parentElement.classList.contains('highlight') ? pre.parentElement : pre;
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'v-copy-code';
    btn.textContent = '복사';
    btn.addEventListener('click', function () {
      var code = pre.querySelector('code');
      var text = code ? code.innerText : pre.innerText;
      navigator.clipboard.writeText(text).then(function () {
        btn.textContent = '복사됨';
        setTimeout(function () { btn.textContent = '복사'; }, 1500);
      });
    });
    host.appendChild(btn);
  });

  // 6. Left rail actions
  var fnItems = document.querySelectorAll('.footnotes li');
  var fnCount = document.getElementById('fn-count');
  if (fnCount) fnCount.textContent = String(fnItems.length);

  var jumpFn = document.getElementById('jump-footnotes');
  if (jumpFn) {
    jumpFn.addEventListener('click', function () {
      var box = document.querySelector('.footnotes');
      if (box) box.scrollIntoView({ behavior: 'smooth' });
    });
  }
  var copyUrl = document.getElementById('copy-url-btn');
  if (copyUrl) {
    copyUrl.addEventListener('click', function () {
      navigator.clipboard.writeText(window.location.href);
      copyUrl.style.borderColor = 'var(--accent)';
      setTimeout(function () { copyUrl.style.borderColor = ''; }, 1000);
    });
  }
  var scrollTop = document.getElementById('scroll-top-btn');
  if (scrollTop) {
    scrollTop.addEventListener('click', function () { window.scrollTo({ top: 0, behavior: 'smooth' }); });
  }

  // 7. Interactive Footnote Popover (hover + click)
  var popover = document.getElementById('fn-popover');
  var hideTimer = null;

  function showPopover(ref) {
    if (!popover) return;
    var href = ref.getAttribute('href');
    if (!href || href[0] !== '#') return;
    var target = document.getElementById(decodeURIComponent(href.slice(1)));
    if (!target) return;
    var clone = target.cloneNode(true);
    clone.querySelectorAll('.footnote-backref').forEach(function (el) { el.remove(); });
    var num = ref.textContent.trim();
    popover.innerHTML =
      '<div class="fn-popover-head"><span>개념 각주 #' + num + '</span>' +
      '<button type="button" class="fn-popover-close" aria-label="닫기">×</button></div>' +
      '<div class="fn-popover-body">' + clone.innerHTML + '</div>' +
      '<a class="fn-popover-jump" href="' + href + '">하단 각주 목록에서 보기 ↓</a>';
    popover.hidden = false;

    var rect = ref.getBoundingClientRect();
    var pw = popover.offsetWidth;
    var ph = popover.offsetHeight;
    var left = Math.min(Math.max(12, rect.left - pw / 2 + rect.width / 2), window.innerWidth - pw - 12);
    var top = rect.bottom + 10;
    if (top + ph > window.innerHeight - 12) top = Math.max(12, rect.top - ph - 10);
    popover.style.left = left + 'px';
    popover.style.top = top + 'px';

    var closeBtn = popover.querySelector('.fn-popover-close');
    if (closeBtn) closeBtn.addEventListener('click', function () { popover.hidden = true; });
    var jumpLink = popover.querySelector('.fn-popover-jump');
    if (jumpLink) jumpLink.addEventListener('click', function () { popover.hidden = true; });
  }

  document.querySelectorAll('a.footnote-ref').forEach(function (ref) {
    ref.addEventListener('mouseenter', function () {
      clearTimeout(hideTimer);
      showPopover(ref);
    });
    ref.addEventListener('mouseleave', function () {
      hideTimer = setTimeout(function () { if (popover) popover.hidden = true; }, 240);
    });
    ref.addEventListener('click', function (e) {
      e.preventDefault();
      clearTimeout(hideTimer);
      showPopover(ref);
    });
  });

  if (popover) {
    popover.addEventListener('mouseenter', function () { clearTimeout(hideTimer); });
    popover.addEventListener('mouseleave', function () {
      hideTimer = setTimeout(function () { popover.hidden = true; }, 220);
    });
    document.addEventListener('click', function (e) {
      if (!popover.hidden && !popover.contains(e.target) && !e.target.closest('a.footnote-ref')) {
        popover.hidden = true;
      }
    });
  }
})();
