// ========================================
// Safe Prompt — Application Entry Point
// ========================================
(function(app) {
'use strict';

var TokenStore = app.TokenStore;
var EditorController = app.EditorController;
var ClipboardManager = app.ClipboardManager;
var PIIDetector = app.PIIDetector;
var UnmaskController = app.UnmaskController;
var initLang = app.initLang;
var getLang = app.getLang;
var setLang = app.setLang;
var t = app.t;

// --- i18n init ---
initLang();

// --- DOM References ---
const editorMaskEl   = document.getElementById('editor-mask');
const editorUnmaskEl = document.getElementById('editor-unmask');
const tableMaskEl    = document.getElementById('table-mask');
const tableUnmaskResolvedEl   = document.getElementById('table-unmask-resolved');
const tableUnmaskUnusedEl    = document.getElementById('table-unmask-unused');
const tableUnmaskUnresolvedEl = document.getElementById('table-unmask-unresolved');
const panelMaskEl    = document.getElementById('panel-mask');
const panelUnmaskEl  = document.getElementById('panel-unmask');
const mappingCountEl = document.getElementById('mapping-count');

const btnDetect = document.getElementById('btn-detect');
const btnApply  = document.getElementById('btn-apply');
const btnCopy   = document.getElementById('btn-copy');
const btnUndo   = document.getElementById('btn-undo');
const btnNewTask  = document.getElementById('btn-new-task');
const btnClearTab = document.getElementById('btn-clear-tab');
const btnLang     = document.getElementById('btn-lang');

const catButtons = document.querySelectorAll('.cat-btn');
const tabs       = document.querySelectorAll('.tab');

// --- State ---
let activeTab = 'mask';
let hasDetections = false;

// --- Prevent toolbar buttons from stealing editor focus/selection ---
document.querySelectorAll('.toolbar button, .tab, .btn-clear-tab, .lang-toggle').forEach(btn => {
  btn.addEventListener('mousedown', (e) => e.preventDefault());
});

// --- Initialize Modules ---
const store = new TokenStore();
store.loadFromStorage();

const maskEditor = new EditorController(editorMaskEl, store);
const clipboard  = new ClipboardManager(editorMaskEl);
const detector   = new PIIDetector(editorMaskEl);
const unmask     = new UnmaskController(editorUnmaskEl, store);

// --- Callbacks ---
store.onChange = () => {
  store.saveToStorage();
};

maskEditor.onUpdate = () => {
  renderMaskTable();
  updateMappingCount();
};

unmask.onUpdate = () => {
  renderUnmaskTables();
};

// --- Language Toggle ---
function applyLang() {
  const lang = getLang();
  btnLang.textContent = lang === 'ru' ? 'EN' : 'RU';

  document.querySelectorAll('[data-i18n]').forEach(el => {
    const key = el.dataset.i18n;
    const text = t(key);
    if (text) el.textContent = text;
  });

  // Update placeholders
  document.querySelectorAll('[data-placeholder-key]').forEach(el => {
    el.dataset.placeholder = t(el.dataset.placeholderKey);
  });

  // Re-render tables with new language
  renderMaskTable();
  renderUnmaskTables();
  updateMappingCount();
}

btnLang.addEventListener('click', () => {
  setLang(getLang() === 'ru' ? 'en' : 'ru');
  applyLang();
});

// --- Category Buttons ---
catButtons.forEach(btn => {
  btn.addEventListener('click', () => {
    const category = btn.dataset.category;

    // If user has a selection in the editor, tokenize it with this category
    const sel = window.getSelection();
    if (!sel.isCollapsed && editorMaskEl.contains(sel.anchorNode) && activeTab === 'mask') {
      const text = sel.toString().trim();
      if (text.length > 0) {
        maskEditor.activeCategory = category;
        maskEditor.tokenizeSelection();
      }
    }

    // Update active category
    maskEditor.activeCategory = category;
    catButtons.forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
  });
});

// --- Tab Switching ---
tabs.forEach(tab => {
  tab.addEventListener('click', () => {
    activeTab = tab.dataset.tab;
    tabs.forEach(t => t.classList.remove('active'));
    tab.classList.add('active');

    editorMaskEl.style.display   = activeTab === 'mask'   ? '' : 'none';
    editorUnmaskEl.style.display = activeTab === 'unmask' ? '' : 'none';
    panelMaskEl.style.display    = activeTab === 'mask'   ? '' : 'none';
    panelUnmaskEl.style.display  = activeTab === 'unmask' ? '' : 'none';

    // Disable mask-only buttons on unmask tab
    const maskOnly = [btnDetect, btnApply, btnUndo];
    maskOnly.forEach(b => { b.disabled = activeTab === 'unmask'; });

    updateMappingCount();
  });
});

// --- Action Buttons ---

// Auto-detect
btnDetect.addEventListener('click', () => {
  detector.clearHighlights();
  hasDetections = false;

  const results = detector.detect();
  if (results.length > 0) {
    detector.highlightDetected(results);
    hasDetections = true;
    btnApply.disabled = false;
    showToast(t('toastDetected')(results.length));
  } else {
    btnApply.disabled = true;
    showToast(t('toastNoDetect'));
  }
});

// Apply detected
btnApply.addEventListener('click', () => {
  if (!hasDetections) return;

  maskEditor.pushUndo();

  const marks = editorMaskEl.querySelectorAll('mark.detected');
  const marksArray = [...marks].reverse();
  let count = 0;

  for (const mark of marksArray) {
    const category = mark.dataset.detectedCategory;
    const text = mark.textContent;
    const tokenKey = store.addMapping(category, text);
    if (!tokenKey) continue;

    const span = maskEditor.createTokenSpan(tokenKey);
    const zwsBefore = document.createTextNode('\u200B');
    const zwsAfter = document.createTextNode('\u200B');

    mark.replaceWith(zwsBefore, span, zwsAfter);
    count++;
  }

  hasDetections = false;
  btnApply.disabled = true;
  maskEditor._fireUpdate();
  showToast(t('toastApplied')(count));
});

// Copy
btnCopy.addEventListener('click', async () => {
  let text;

  if (activeTab === 'mask') {
    text = maskEditor.getPlainTextWithTokens();
  } else {
    text = editorUnmaskEl.textContent;
  }

  if (!text || !text.trim()) {
    showToast(t('toastNothing'));
    return;
  }

  await clipboard.copyAll(() => text);
  showToast(t('toastCopied'));
});

// Undo
btnUndo.addEventListener('click', () => {
  if (activeTab === 'mask') {
    if (maskEditor.undo()) {
      showToast(t('toastUndone'));
    }
  }
});

// Clear Tab (clears only the active editor, preserves dictionary)
btnClearTab.addEventListener('click', () => {
  if (activeTab === 'mask') {
    if (!maskEditor.isEmpty()) {
      maskEditor.clear();
      detector.clearHighlights();
      hasDetections = false;
      btnApply.disabled = true;
      showToast(t('toastCleared'));
    }
  } else {
    unmask.clear();
    showToast(t('toastCleared'));
  }
});

// New Task (full reset: both editors, dictionary, localStorage)
btnNewTask.addEventListener('click', () => {
  if (!confirm(t('confirmNewTask'))) return;
  maskEditor.clear();
  unmask.clear();
  store.clear();
  store.clearStorage();
  detector.clearHighlights();
  hasDetections = false;
  btnApply.disabled = true;
  renderMaskTable();
  showToast(t('toastNewTask'));
});

// Global Ctrl+Z (when editor not focused)
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === 'z' && !e.shiftKey) {
    if (activeTab === 'mask' && document.activeElement !== editorMaskEl) {
      e.preventDefault();
      maskEditor.undo();
    }
  }
});

// --- Table Rendering ---

function escapeHTML(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

function renderMaskTable() {
  const tbody = tableMaskEl.querySelector('tbody');
  const mappings = store.getAllMappings();

  if (mappings.length === 0) {
    tbody.innerHTML = `<tr><td colspan="4" class="table-empty">${escapeHTML(t('emptyMask'))}</td></tr>`;
    return;
  }

  tbody.innerHTML = '';

  for (const m of mappings) {
    const tr = document.createElement('tr');
    tr.dataset.token = m.tokenKey;
    tr.className = `row-${m.category}`;

    tr.innerHTML = `
      <td class="col-emoji">${m.emoji}</td>
      <td class="col-token">[${escapeHTML(m.tokenKey)}]</td>
      <td class="col-original" title="${escapeHTML(m.original)}">${escapeHTML(m.original)}</td>
      <td class="col-actions">
        <button class="btn-delete" title="${escapeHTML(t('btnDeleteTitle'))}">🗑️</button>
      </td>
    `;

    tr.addEventListener('mouseenter', () => {
      maskEditor.highlightToken(m.tokenKey);
      tr.classList.add('highlighted');
    });
    tr.addEventListener('mouseleave', () => {
      maskEditor.unhighlightAll();
    });

    tr.querySelector('.btn-delete').addEventListener('click', () => {
      maskEditor.removeToken(m.tokenKey);
    });

    tbody.appendChild(tr);
  }
}

function renderUnmaskTables() {
  const resolvedTbody = tableUnmaskResolvedEl.querySelector('tbody');
  const unusedTbody = tableUnmaskUnusedEl.querySelector('tbody');
  const unresolvedTbody = tableUnmaskUnresolvedEl.querySelector('tbody');
  const resolved = unmask.getResolved();
  const unused = unmask.getUnused();
  const unresolved = unmask.getUnresolved();
  const empty = unmask.isEmpty();

  // --- Resolved (used by LLM) ---
  if (empty) {
    resolvedTbody.innerHTML = `<tr><td colspan="4" class="table-empty">${escapeHTML(t('emptyUnmask'))}</td></tr>`;
  } else if (resolved.length === 0) {
    resolvedTbody.innerHTML = `<tr><td colspan="4" class="table-empty">—</td></tr>`;
  } else {
    resolvedTbody.innerHTML = '';
    const seen = new Set();
    for (const entry of resolved) {
      if (seen.has(entry.tokenKey)) continue;
      seen.add(entry.tokenKey);

      const tr = document.createElement('tr');
      tr.dataset.token = entry.tokenKey;
      tr.className = `row-${entry.category}`;
      tr.innerHTML = `
        <td class="col-emoji">${entry.emoji}</td>
        <td class="col-token">[${escapeHTML(entry.tokenKey)}]</td>
        <td class="col-original" title="${escapeHTML(entry.original)}">${escapeHTML(entry.original)}</td>
        <td class="col-actions"></td>
      `;
      tr.addEventListener('mouseenter', () => {
        unmask._highlightToken(entry.tokenKey);
        tr.classList.add('highlighted');
      });
      tr.addEventListener('mouseleave', () => {
        unmask._unhighlightAll();
      });
      resolvedTbody.appendChild(tr);
    }
  }

  // --- Unused (in dictionary but LLM didn't use) ---
  if (empty) {
    unusedTbody.innerHTML = `<tr><td colspan="4" class="table-empty">—</td></tr>`;
  } else if (unused.length === 0) {
    unusedTbody.innerHTML = `<tr><td colspan="4" class="table-empty">${escapeHTML(t('allUsed'))}</td></tr>`;
  } else {
    unusedTbody.innerHTML = '';
    for (const entry of unused) {
      const tr = document.createElement('tr');
      tr.dataset.token = entry.tokenKey;
      tr.className = `row-${entry.category} unresolved`;
      tr.innerHTML = `
        <td class="col-emoji">${entry.emoji}</td>
        <td class="col-token">[${escapeHTML(entry.tokenKey)}]</td>
        <td class="col-original" title="${escapeHTML(entry.original)}">${escapeHTML(entry.original)}</td>
        <td class="col-actions"></td>
      `;
      unusedTbody.appendChild(tr);
    }
  }

  // --- Unresolved (in LLM response but not in our dictionary) ---
  if (empty) {
    unresolvedTbody.innerHTML = `<tr><td colspan="4" class="table-empty">—</td></tr>`;
  } else if (unresolved.length === 0) {
    unresolvedTbody.innerHTML = `<tr><td colspan="4" class="table-empty">${escapeHTML(t('noUnknown'))}</td></tr>`;
  } else {
    unresolvedTbody.innerHTML = '';
    const seen = new Set();
    for (const entry of unresolved) {
      if (seen.has(entry.tokenKey)) continue;
      seen.add(entry.tokenKey);

      const tr = document.createElement('tr');
      tr.dataset.token = entry.tokenKey;
      tr.className = `row-${entry.category} unresolved`;
      tr.innerHTML = `
        <td class="col-emoji">${entry.emoji}</td>
        <td class="col-token">[${escapeHTML(entry.tokenKey)}]</td>
        <td class="col-original"><em>${escapeHTML(t('noMapping'))}</em></td>
        <td class="col-actions"></td>
      `;
      tr.addEventListener('mouseenter', () => {
        unmask._highlightToken(entry.tokenKey);
        tr.classList.add('highlighted');
      });
      tr.addEventListener('mouseleave', () => {
        unmask._unhighlightAll();
      });
      unresolvedTbody.appendChild(tr);
    }
  }
}

function updateMappingCount() {
  if (activeTab === 'mask') {
    const count = store.getCount();
    mappingCountEl.textContent = t('entries')(count);
  }
}

// --- Toast Notifications ---

let toastEl = null;
let toastTimeout = null;

function showToast(message) {
  if (!toastEl) {
    toastEl = document.createElement('div');
    toastEl.className = 'toast';
    document.body.appendChild(toastEl);
  }

  toastEl.textContent = message;
  toastEl.classList.add('show');

  if (toastTimeout) clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => {
    toastEl.classList.remove('show');
  }, 1800);
}

// --- Initial Render ---
applyLang();

})(window.SafePrompt = window.SafePrompt || {});
