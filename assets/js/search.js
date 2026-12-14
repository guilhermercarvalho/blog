(function () {
  'use strict';

  var indexCache = new Map();

  function fetchIndex(url) {
    if (!indexCache.has(url)) {
      indexCache.set(
        url,
        fetch(url)
          .then(function (res) { return res.ok ? res.json() : []; })
          .catch(function () { return []; })
      );
    }
    return indexCache.get(url);
  }

  function normalize(value) {
    return String(value || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
  }

  function normalizeMap(value) {
    var norm = '';
    var map = [];
    for (var i = 0; i < value.length; i += 1) {
      var chunk = normalize(value[i]);
      for (var j = 0; j < chunk.length; j += 1) {
        norm += chunk[j];
        map.push(i);
      }
    }
    return { norm: norm, map: map };
  }

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function tokenize(query) {
    return normalize(query)
      .split(/\s+/)
      .filter(function (token) { return token.length >= 2; });
  }

  function highlight(text, tokens) {
    var source = String(text || '');
    var nm = normalizeMap(source);
    var ranges = [];

    tokens.forEach(function (token) {
      var from = 0;
      var idx;
      while ((idx = nm.norm.indexOf(token, from)) !== -1) {
        ranges.push([nm.map[idx], nm.map[idx + token.length - 1] + 1]);
        from = idx + token.length;
      }
    });

    if (!ranges.length) return escapeHtml(source);

    ranges.sort(function (a, b) { return a[0] - b[0]; });
    var merged = [];
    ranges.forEach(function (range) {
      var last = merged[merged.length - 1];
      if (last && range[0] <= last[1]) {
        last[1] = Math.max(last[1], range[1]);
      } else {
        merged.push([range[0], range[1]]);
      }
    });

    var out = '';
    var pos = 0;
    merged.forEach(function (range) {
      out += escapeHtml(source.slice(pos, range[0]));
      out += '<mark>' + escapeHtml(source.slice(range[0], range[1])) + '</mark>';
      pos = range[1];
    });
    return out + escapeHtml(source.slice(pos));
  }

  function prepare(items) {
    return (Array.isArray(items) ? items : []).map(function (item) {
      return {
        item: item,
        title: normalize(item.title),
        summary: normalize(item.summary),
        content: normalize(item.content)
      };
    });
  }

  function score(doc, tokens) {
    var total = 0;
    for (var i = 0; i < tokens.length; i += 1) {
      var token = tokens[i];
      var points = 0;
      var inTitle = doc.title.indexOf(token);
      if (inTitle !== -1) points = inTitle === 0 ? 16 : 12;
      else if (doc.summary.indexOf(token) !== -1) points = 6;
      else if (doc.content.indexOf(token) !== -1) points = 2;
      if (!points) return 0;
      total += points;
    }
    return total;
  }

  function makeSnippet(doc, tokens) {
    var raw = String(doc.item.summary || doc.item.content || '').replace(/\s+/g, ' ').trim();
    var nm = normalizeMap(raw);
    var pos = -1;
    tokens.forEach(function (token) {
      var idx = nm.norm.indexOf(token);
      if (idx !== -1 && (pos === -1 || idx < pos)) pos = idx;
    });
    var start = pos > 70 ? Math.max(0, nm.map[pos] - 70) : 0;
    var end = Math.min(raw.length, start + 190);
    var text = raw.slice(start, end);
    return (start > 0 ? '…' : '') + highlight(text, tokens) + (end < raw.length ? '…' : '');
  }

  function runSearch(docs, query, limit) {
    var tokens = tokenize(query);
    if (!tokens.length) return [];

    var hits = [];
    docs.forEach(function (doc) {
      var points = score(doc, tokens);
      if (points > 0) hits.push({ doc: doc, points: points });
    });

    hits.sort(function (a, b) {
      return b.points - a.points || a.doc.item.title.localeCompare(b.doc.item.title);
    });

    return hits.slice(0, limit).map(function (hit) {
      return {
        item: hit.doc.item,
        titleHtml: highlight(hit.doc.item.title, tokens),
        snippetHtml: makeSnippet(hit.doc, tokens)
      };
    });
  }

  function debounce(fn, delay) {
    var timer = null;
    return function () {
      var args = arguments;
      clearTimeout(timer);
      timer = setTimeout(function () { fn.apply(null, args); }, delay);
    };
  }

  /* ---------------- navbar search ---------------- */

  function initNavbar() {
    var root = document.getElementById('nav-search');
    if (!root) return;

    var input = document.getElementById('nav-search-input');
    var toggle = document.getElementById('nav-search-toggle');
    var panel = document.getElementById('nav-search-panel');
    var list = document.getElementById('nav-search-results');
    var empty = document.getElementById('nav-search-empty');
    var allLink = document.getElementById('nav-search-all');
    if (!input || !panel || !list) return;

    var indexUrl = root.dataset.index;
    var pageUrl = root.dataset.page;
    var emptyLabel = root.dataset.empty || 'No results for';
    var docsPromise = null;
    var results = [];
    var active = -1;

    function ensureDocs() {
      if (!docsPromise) docsPromise = fetchIndex(indexUrl).then(prepare);
      return docsPromise;
    }

    function close() {
      panel.hidden = true;
      input.setAttribute('aria-expanded', 'false');
      input.removeAttribute('aria-activedescendant');
      active = -1;
    }

    function closeMobile() {
      root.classList.remove('open');
      if (toggle) toggle.setAttribute('aria-expanded', 'false');
      close();
    }

    function syncActive() {
      var items = list.querySelectorAll('li');
      items.forEach(function (li, idx) {
        li.setAttribute('aria-selected', String(idx === active));
      });
      if (active >= 0 && items[active]) {
        input.setAttribute('aria-activedescendant', items[active].id);
        items[active].scrollIntoView({ block: 'nearest' });
      } else {
        input.removeAttribute('aria-activedescendant');
      }
    }

    function render() {
      list.innerHTML = results
        .map(function (result, idx) {
          return (
            '<li id="nav-search-option-' + idx + '" role="option" aria-selected="' + (idx === active) + '">' +
            '<a href="' + escapeHtml(result.item.permalink) + '" tabindex="-1">' +
            '<span class="search-result-title">' + result.titleHtml + '</span>' +
            '<span class="search-result-snippet">' + result.snippetHtml + '</span>' +
            '</a></li>'
          );
        })
        .join('');

      var query = input.value.trim();
      if (empty) {
        empty.hidden = results.length > 0;
        empty.textContent = results.length ? '' : emptyLabel + ' “' + query + '”';
      }
      if (allLink) {
        allLink.hidden = !query;
        allLink.href = pageUrl + '?q=' + encodeURIComponent(query);
      }

      panel.hidden = false;
      input.setAttribute('aria-expanded', 'true');
      syncActive();
    }

    function update() {
      var query = input.value.trim();
      if (query.length < 2) {
        results = [];
        close();
        return;
      }
      ensureDocs().then(function (docs) {
        if (input.value.trim() !== query) return;
        results = runSearch(docs, query, 6);
        active = -1;
        render();
      });
    }

    var debouncedUpdate = debounce(update, 90);

    input.addEventListener('input', debouncedUpdate);
    input.addEventListener('focus', function () {
      ensureDocs();
      if (input.value.trim().length >= 2) update();
    });

    input.addEventListener('keydown', function (event) {
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        if (panel.hidden) {
          update();
        } else if (results.length) {
          active = (active + 1) % results.length;
          syncActive();
        }
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        if (results.length) {
          active = (active - 1 + results.length) % results.length;
          syncActive();
        }
      } else if (event.key === 'Enter') {
        if (!panel.hidden && active >= 0 && results[active]) {
          event.preventDefault();
          window.location.href = results[active].item.permalink;
        }
      } else if (event.key === 'Escape') {
        if (root.classList.contains('open')) {
          closeMobile();
          input.blur();
        } else {
          close();
        }
      }
    });

    document.addEventListener('click', function (event) {
      if (!root.contains(event.target)) {
        close();
      }
    });

    if (toggle) {
      toggle.addEventListener('click', function () {
        var open = root.classList.toggle('open');
        toggle.setAttribute('aria-expanded', String(open));
        if (open) {
          input.focus();
          ensureDocs();
        } else {
          close();
        }
      });
    }

    function openAndFocus() {
      if (window.matchMedia('(max-width: 900px)').matches) {
        root.classList.add('open');
        if (toggle) toggle.setAttribute('aria-expanded', 'true');
      }
      input.focus();
      input.select();
      ensureDocs();
    }

    document.addEventListener('keydown', function (event) {
      var target = event.target;
      var typing =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if ((event.key === 'k' || event.key === 'K') && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        openAndFocus();
      } else if (event.key === '/' && !typing && !event.metaKey && !event.ctrlKey && !event.altKey) {
        event.preventDefault();
        openAndFocus();
      }
    });
  }

  /* ---------------- search page ---------------- */

  function initSearchPage() {
    var root = document.getElementById('search-page');
    if (!root) return;

    var input = document.getElementById('search-page-input');
    var list = document.getElementById('search-page-results');
    var count = document.getElementById('search-page-count');
    var empty = document.getElementById('search-page-empty');
    if (!input || !list) return;

    var indexUrl = root.dataset.index;
    var emptyLabel = root.dataset.empty || 'No results for';
    var resultsLabel = root.dataset.resultsLabel || 'results';
    var resultLabel = root.dataset.resultLabel || 'result';
    var docsPromise = null;
    var results = [];
    var active = -1;

    function ensureDocs() {
      if (!docsPromise) docsPromise = fetchIndex(indexUrl).then(prepare);
      return docsPromise;
    }

    function render() {
      list.innerHTML = results
        .map(function (result, idx) {
          return (
            '<li id="search-page-option-' + idx + '" role="option" aria-selected="' + (idx === active) + '">' +
            '<a href="' + escapeHtml(result.item.permalink) + '">' +
            '<span class="search-result-title">' + result.titleHtml + '</span>' +
            '<span class="search-result-snippet">' + result.snippetHtml + '</span>' +
            '</a></li>'
          );
        })
        .join('');

      var query = input.value.trim();
      if (!query || query.length < 2) {
        list.hidden = true;
        if (count) count.textContent = '';
        if (empty) empty.hidden = true;
        return;
      }

      list.hidden = false;
      if (count) {
        count.textContent = results.length
          ? results.length + ' ' + (results.length === 1 ? resultLabel : resultsLabel)
          : '';
      }
      if (empty) {
        empty.hidden = results.length > 0;
        empty.textContent = results.length ? '' : emptyLabel + ' “' + query + '”';
      }
    }

    function syncActive() {
      var items = list.querySelectorAll('li');
      items.forEach(function (li, idx) {
        li.setAttribute('aria-selected', String(idx === active));
      });
      if (active >= 0 && items[active]) {
        items[active].scrollIntoView({ block: 'nearest' });
        input.setAttribute('aria-activedescendant', items[active].id);
      } else {
        input.removeAttribute('aria-activedescendant');
      }
    }

    function updateUrl(query) {
      var url = window.location.pathname + (query ? '?q=' + encodeURIComponent(query) : '');
      window.history.replaceState(null, '', url);
    }

    function run(updateHistory) {
      var query = input.value.trim();
      if (updateHistory) updateUrl(query);
      if (query.length < 2) {
        results = [];
        active = -1;
        render();
        return;
      }
      ensureDocs().then(function (docs) {
        if (input.value.trim() !== query) return;
        results = runSearch(docs, query, 50);
        active = -1;
        render();
      });
    }

    var debouncedRun = debounce(function () { run(true); }, 90);

    input.addEventListener('input', debouncedRun);
    input.addEventListener('focus', ensureDocs);

    input.addEventListener('keydown', function (event) {
      if (event.key === 'ArrowDown' && results.length) {
        event.preventDefault();
        active = (active + 1) % results.length;
        syncActive();
      } else if (event.key === 'ArrowUp' && results.length) {
        event.preventDefault();
        active = (active - 1 + results.length) % results.length;
        syncActive();
      } else if (event.key === 'Enter' && active >= 0 && results[active]) {
        event.preventDefault();
        window.location.href = results[active].item.permalink;
      } else if (event.key === 'Escape') {
        input.value = '';
        run(true);
      }
    });

    var initial = new URLSearchParams(window.location.search).get('q') || '';
    if (initial) {
      input.value = initial;
      run(false);
    } else {
      render();
    }
  }

  function init() {
    initNavbar();
    initSearchPage();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
