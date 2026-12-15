(function () {
  'use strict';

  var dataEl = document.getElementById('tree-data');
  var labelsEl = document.getElementById('tree-labels');
  var app = document.getElementById('tree-app');
  var canvas = document.getElementById('tree-canvas');
  var panel = document.getElementById('tree-panel');
  if (!dataEl || !app || !canvas || !panel) return;
  if (typeof window.cytoscape !== 'function') return;

  var nodes = [];
  try {
    nodes = JSON.parse(dataEl.textContent || '[]');
    if (typeof nodes === 'string') nodes = JSON.parse(nodes);
  } catch (e) {
    nodes = [];
  }

  var labels = {};
  try {
    labels = JSON.parse((labelsEl && labelsEl.textContent) || '{}');
    if (typeof labels === 'string') labels = JSON.parse(labels);
  } catch (e) {
    labels = {};
  }

  if (!Array.isArray(nodes) || !nodes.length) return;

  var byId = {};
  nodes.forEach(function (node) {
    node._parents = [];
    node._children = [];
    byId[node.id] = node;
  });

  nodes.forEach(function (node) {
    (node.parents || []).forEach(function (parentId) {
      if (parentId !== node.id && byId[parentId]) {
        node._parents.push(parentId);
        byId[parentId]._children.push(node.id);
      }
    });
  });

  function cssVar(name, fallback) {
    var value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return value || fallback;
  }

  function graphStyle() {
    var entry = cssVar('--entry', '#ffffff');
    var primary = cssVar('--primary', '#111827');
    var accent = cssVar('--accent', '#2563eb');
    var accentSoft = cssVar('--accent-soft', '#dbeafe');
    var tertiary = cssVar('--tertiary', '#cbd5e1');

    return [
      {
        selector: 'node',
        style: {
          shape: 'round-rectangle',
          width: 216,
          height: 68,
          padding: '6px',
          'background-color': entry,
          'border-color': tertiary,
          'border-width': 1.5,
          label: 'data(label)',
          color: primary,
          'font-family': 'Inter, system-ui, sans-serif',
          'font-size': 12,
          'font-weight': 600,
          'text-wrap': 'wrap',
          'text-max-width': 192,
          'text-valign': 'center',
          'text-halign': 'center',
          'overlay-opacity': 0,
        },
      },
      {
        selector: 'node[?revised]',
        style: {
          'border-color': accent,
          'border-width': 2,
        },
      },
      {
        selector: 'node.is-active',
        style: {
          'border-color': accent,
          'border-width': 2.5,
          'background-color': accentSoft,
        },
      },
      {
        selector: 'node.is-related',
        style: {
          'border-color': accent,
          'border-width': 2,
        },
      },
      {
        selector: 'node.is-dim',
        style: {
          opacity: 0.5,
        },
      },
      {
        selector: 'edge',
        style: {
          width: 1.5,
          'line-color': tertiary,
          'target-arrow-color': tertiary,
          'target-arrow-shape': 'triangle',
          'arrow-scale': 0.8,
          'curve-style': 'bezier',
          opacity: 0.9,
        },
      },
      {
        selector: 'edge.is-active',
        style: {
          width: 2.4,
          'line-color': accent,
          'target-arrow-color': accent,
          opacity: 1,
        },
      },
      {
        selector: 'edge.is-dim',
        style: {
          opacity: 0.25,
        },
      },
    ];
  }

  function truncate(text, max) {
    var value = String(text || '');
    if (value.length <= max) return value;
    return value.slice(0, max - 1).trimEnd() + '…';
  }

  var elements = [];
  nodes.forEach(function (node) {
    elements.push({
      data: {
        id: node.id,
        label: truncate(node.label || node.title, 44),
        revised: Number(node.revision) > 1,
      },
    });
  });
  nodes.forEach(function (node) {
    node._parents.forEach(function (parentId) {
      elements.push({
        data: {
          id: parentId + '--' + node.id,
          source: parentId,
          target: node.id,
        },
      });
    });
  });

  var cy = window.cytoscape({
    container: canvas,
    elements: elements,
    style: graphStyle(),
    layout: {
      name: 'dagre',
      rankDir: 'LR',
      nodeSep: 18,
      rankSep: 64,
      edgeSep: 10,
      padding: 20,
      fit: true,
      animate: false,
    },
    minZoom: 0.3,
    maxZoom: 2,
    wheelSensitivity: 0.25,
  });

  cy.fit(undefined, 24);

  var activeId = null;
  var hoverId = null;

  function applyFocus(focusId, dimOthers) {
    cy.elements().removeClass('is-active is-related is-dim');
    if (!focusId || !byId[focusId]) return;

    var focusNode = byId[focusId];
    var related = {};
    related[focusId] = true;
    focusNode._parents.forEach(function (id) {
      related[id] = true;
    });
    focusNode._children.forEach(function (id) {
      related[id] = true;
    });

    cy.nodes().forEach(function (node) {
      var id = node.id();
      if (id === focusId) node.addClass('is-active');
      else if (related[id]) node.addClass('is-related');
      else if (dimOthers) node.addClass('is-dim');
    });

    cy.edges().forEach(function (edge) {
      var data = edge.data();
      if (data.source === focusId || data.target === focusId) edge.addClass('is-active');
      else if (dimOthers) edge.addClass('is-dim');
    });
  }

  function formatDate(value) {
    if (!value) return '';
    var date = new Date(value + 'T00:00:00');
    if (isNaN(date.getTime())) return value;
    try {
      return new Intl.DateTimeFormat(labels.locale || 'pt-BR', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      }).format(date);
    } catch (e) {
      return value;
    }
  }

  function appendNodeLinks(container, ids) {
    if (!ids.length) {
      var empty = document.createElement('p');
      empty.className = 'tree-panel-empty';
      empty.textContent = labels.none || '—';
      container.appendChild(empty);
      return;
    }

    var list = document.createElement('ul');
    list.className = 'tree-panel-links';
    ids.forEach(function (id) {
      var node = byId[id];
      if (!node) return;
      var item = document.createElement('li');
      var link = document.createElement('a');
      link.href = node.url;
      link.textContent = node.title;
      item.appendChild(link);
      list.appendChild(item);
    });
    container.appendChild(list);
  }

  function renderPanel(id) {
    var node = byId[id];
    if (!node) return;
    panel.replaceChildren();

    var kickerParts = [];
    if (Number(node.revision) > 1) {
      kickerParts.push((labels.revision || 'Revisão') + ' ' + node.revision);
    }
    var formattedDate = formatDate(node.date);
    if (formattedDate) kickerParts.push(formattedDate);
    if (kickerParts.length) {
      var kicker = document.createElement('p');
      kicker.className = 'tree-panel-kicker';
      kicker.textContent = kickerParts.join(' · ');
      panel.appendChild(kicker);
    }

    var heading = document.createElement('h2');
    heading.textContent = node.title;
    panel.appendChild(heading);

    if (node.description) {
      var desc = document.createElement('p');
      desc.className = 'tree-panel-desc';
      desc.textContent = node.description;
      panel.appendChild(desc);
    }

    if (Array.isArray(node.revisions) && node.revisions.length) {
      var revTitle = document.createElement('h3');
      revTitle.textContent = labels.revisions || 'Revisões';
      panel.appendChild(revTitle);

      var revList = document.createElement('ol');
      revList.className = 'tree-revisions';
      node.revisions.forEach(function (rev) {
        var item = document.createElement('li');
        var headParts = [];
        if (rev.n) headParts.push('r' + rev.n);
        if (rev.by) headParts.push(rev.by);
        if (rev.date) headParts.push(formatDate(rev.date));
        var head = document.createElement('strong');
        head.textContent = headParts.join(' · ');
        item.appendChild(head);
        if (rev.note) {
          var note = document.createElement('span');
          note.textContent = ' — ' + rev.note;
          item.appendChild(note);
        }
        revList.appendChild(item);
      });
      panel.appendChild(revList);
    }

    if (Array.isArray(node.tags) && node.tags.length) {
      var tags = document.createElement('div');
      tags.className = 'tree-panel-tags';
      node.tags.forEach(function (tag) {
        var chip = document.createElement('span');
        chip.textContent = tag;
        tags.appendChild(chip);
      });
      panel.appendChild(tags);
    }

    var parentsBlock = document.createElement('div');
    parentsBlock.className = 'tree-panel-block';
    var parentsTitle = document.createElement('h3');
    parentsTitle.textContent = labels.parents || 'Deriva de';
    parentsBlock.appendChild(parentsTitle);
    appendNodeLinks(parentsBlock, node._parents);
    panel.appendChild(parentsBlock);

    var childrenBlock = document.createElement('div');
    childrenBlock.className = 'tree-panel-block';
    var childrenTitle = document.createElement('h3');
    childrenTitle.textContent = labels.children || 'Sustenta';
    childrenBlock.appendChild(childrenTitle);
    appendNodeLinks(childrenBlock, node._children);
    panel.appendChild(childrenBlock);

    var read = document.createElement('a');
    read.className = 'tree-read';
    read.href = node.url;
    read.textContent = labels.read || 'Ler post';
    panel.appendChild(read);
  }

  function select(id) {
    if (!byId[id]) return;
    activeId = id;
    hoverId = null;
    applyFocus(id, false);
    renderPanel(id);
  }

  cy.on('tap', 'node', function (event) {
    select(event.target.id());
  });

  cy.on('mouseover', 'node', function (event) {
    hoverId = event.target.id();
    applyFocus(hoverId, true);
    canvas.style.cursor = 'pointer';
  });

  cy.on('mouseout', 'node', function () {
    hoverId = null;
    applyFocus(activeId, false);
    canvas.style.cursor = '';
  });

  cy.on('tap', function (event) {
    if (event.target === cy) {
      activeId = null;
      hoverId = null;
      applyFocus(null, false);
    }
  });

  var observer = new MutationObserver(function () {
    cy.style().fromJson(graphStyle()).update();
    applyFocus(hoverId || activeId, Boolean(hoverId));
  });
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme'],
  });

  var resizeTimer = null;
  window.addEventListener('resize', function () {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(function () {
      cy.resize();
    }, 120);
  });

  var initial =
    byId['monorepo-nao-e-ecossistema'] ||
    nodes.filter(function (node) {
      return node._parents.length > 1;
    })[0] ||
    nodes[0];

  if (initial) select(initial.id);
})();
