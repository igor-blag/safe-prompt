// ========================================
// UnmaskController — unmasking tab logic
// ========================================
(function(app) {
'use strict';

var CATEGORIES = app.CATEGORIES;

// Match [Name 1], [Name1], [name 1], [NAME 1] etc.
const TOKEN_RE = /\[(Name|Phone|Email|Address|ID|Other)\s*(\d+)\]/gi;

// Map lowercase category to proper label used in tokenKey
const LABEL_MAP = {};
for (const [key, cat] of Object.entries(CATEGORIES)) {
  LABEL_MAP[key] = cat.label; // name → "Name", id → "ID", etc.
}

// Tags safe to keep from clipboard HTML
const ALLOWED_TAGS = new Set([
  'P', 'DIV', 'SPAN', 'BR', 'B', 'STRONG', 'I', 'EM', 'U', 'S', 'DEL',
  'SUB', 'SUP', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6',
  'TABLE', 'THEAD', 'TBODY', 'TFOOT', 'TR', 'TH', 'TD', 'CAPTION', 'COLGROUP', 'COL',
  'UL', 'OL', 'LI', 'DL', 'DT', 'DD',
  'BLOCKQUOTE', 'PRE', 'CODE', 'A', 'HR',
]);

// Elements to remove entirely (with children)
const REMOVE_ENTIRELY = new Set([
  'SCRIPT', 'STYLE', 'LINK', 'META', 'IFRAME', 'OBJECT', 'EMBED',
  'FORM', 'INPUT', 'BUTTON', 'TEXTAREA', 'SELECT', 'NOSCRIPT',
]);

function escapeHTML(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

class UnmaskController {
  constructor(editorEl, tokenStore) {
    this.editorEl = editorEl;
    this.tokenStore = tokenStore;
    this.resolved = [];
    this.unresolved = [];
    this.unused = [];
    this.onUpdate = null;
    this._rendering = false;
    this._setupPaste();
    this._setupInput();
    this._setupHover();
  }

  _setupPaste() {
    this.editorEl.addEventListener('paste', (e) => {
      e.preventDefault();

      // Prefer text/html to preserve formatting (tables, lists, bold)
      const html = e.clipboardData.getData('text/html');
      if (html) {
        this._pasteHTML(html);
        return;
      }

      // Fallback to plain text
      const text = e.clipboardData.getData('text/plain');
      if (text) this._pasteText(text);
    });
  }

  _setupInput() {
    let timer;
    this.editorEl.addEventListener('input', () => {
      // Skip input events triggered by our own innerHTML changes
      if (this._rendering) return;
      clearTimeout(timer);
      timer = setTimeout(() => this.reparse(), 800);
    });
  }

  _setupHover() {
    this.editorEl.addEventListener('mouseover', (e) => {
      const el = e.target.closest('[data-token]');
      if (!el) return;
      this._highlightToken(el.dataset.token);
    });

    this.editorEl.addEventListener('mouseout', (e) => {
      const el = e.target.closest('[data-token]');
      if (!el) return;
      this._unhighlightAll();
    });
  }

  // --- Paste HTML: sanitize, replace tokens in text nodes ---

  _pasteHTML(rawHTML) {
    this._rendering = true;
    this.resolved = [];
    this.unresolved = [];

    const doc = new DOMParser().parseFromString(rawHTML, 'text/html');
    this._sanitize(doc.body);
    this._replaceTokensInDOM(doc.body);
    this._computeUnused();

    this.editorEl.innerHTML = doc.body.innerHTML;

    setTimeout(() => { this._rendering = false; }, 50);
    this._fireUpdate();
  }

  // --- Paste plain text: escape, convert newlines, replace tokens ---

  _pasteText(text) {
    this._rendering = true;
    this.resolved = [];
    this.unresolved = [];

    this.editorEl.innerHTML = escapeHTML(text).replace(/\n/g, '<br>');
    this._replaceTokensInDOM(this.editorEl);
    this._computeUnused();

    setTimeout(() => { this._rendering = false; }, 50);
    this._fireUpdate();
  }

  /**
   * Sanitize parsed HTML: remove dangerous elements/attributes,
   * unwrap non-whitelisted tags (keep their children).
   */
  _sanitize(root) {
    const toRemove = [];
    const toUnwrap = [];

    const walk = (node) => {
      for (const child of [...node.childNodes]) {
        if (child.nodeType !== Node.ELEMENT_NODE) continue;

        if (REMOVE_ENTIRELY.has(child.tagName)) {
          toRemove.push(child);
          continue;
        }

        if (!ALLOWED_TAGS.has(child.tagName)) {
          toUnwrap.push(child);
          // Still walk children before unwrapping
          walk(child);
          continue;
        }

        // Strip all attributes except safe structural ones
        const keep = new Set(['href', 'colspan', 'rowspan']);
        for (const attr of [...child.attributes]) {
          const name = attr.name.toLowerCase();
          if (keep.has(name)) {
            // Sanitize javascript: URLs
            if (name === 'href' && /^\s*javascript\s*:/i.test(attr.value)) {
              child.removeAttribute(attr.name);
            }
          } else {
            child.removeAttribute(attr.name);
          }
        }

        walk(child);
      }
    };

    walk(root);

    // Remove dangerous elements entirely
    toRemove.forEach(el => el.remove());

    // Unwrap non-whitelisted elements (keep children)
    toUnwrap.forEach(el => {
      while (el.firstChild) {
        el.parentNode.insertBefore(el.firstChild, el);
      }
      el.remove();
    });
  }

  /**
   * Walk text nodes within root, find [Token N] patterns,
   * replace with resolved/unresolved spans.
   */
  _replaceTokensInDOM(root) {
    let found = true;
    while (found) {
      found = false;
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      let node;
      while ((node = walker.nextNode())) {
        // Skip nodes already inside our token spans
        if (node.parentElement?.closest('.resolved-pii, .unresolved-pii')) continue;

        const text = node.textContent;
        const regex = new RegExp(TOKEN_RE.source, TOKEN_RE.flags);
        const match = regex.exec(text);
        if (!match) continue;

        const before = text.slice(0, match.index);
        const after = text.slice(match.index + match[0].length);

        const catKey = match[1].toLowerCase();
        const index = match[2];
        const label = LABEL_MAP[catKey] || match[1];
        const tokenKey = `${label} ${index}`;
        const mapping = this.tokenStore.getMappingByToken(tokenKey);

        const span = document.createElement('span');
        if (mapping) {
          this.resolved.push({
            tokenKey,
            category: catKey,
            original: mapping.original,
            emoji: mapping.emoji,
          });
          span.className = 'resolved-pii';
          span.dataset.token = tokenKey;
          span.title = `[${tokenKey}]`;
          span.textContent = mapping.original;
        } else {
          const emoji = CATEGORIES[catKey]?.emoji || '🏷️';
          this.unresolved.push({ tokenKey, category: catKey, emoji });
          span.className = 'unresolved-pii';
          span.dataset.token = tokenKey;
          span.textContent = `[${tokenKey}]`;
        }

        const parent = node.parentNode;
        if (before) parent.insertBefore(document.createTextNode(before), node);
        parent.insertBefore(span, node);
        if (after) parent.insertBefore(document.createTextNode(after), node);
        parent.removeChild(node);

        found = true;
        break; // Restart walker — DOM changed
      }
    }
  }

  /**
   * Re-parse current editor content. Unwraps existing token spans
   * back to text, then re-runs token replacement.
   * Preserves HTML structure (tables, lists, formatting).
   */
  reparse() {
    if (this._rendering) return;
    if (!this.editorEl.textContent.trim()) {
      this.resolved = [];
      this.unresolved = [];
      this.unused = [];
      this._fireUpdate();
      return;
    }

    this._rendering = true;
    this.resolved = [];
    this.unresolved = [];

    // Unwrap existing token spans back to [TokenKey] text
    this.editorEl.querySelectorAll('.resolved-pii').forEach(span => {
      const tokenKey = span.dataset.token;
      const text = document.createTextNode(tokenKey ? `[${tokenKey}]` : span.textContent);
      span.parentNode.replaceChild(text, span);
    });
    this.editorEl.querySelectorAll('.unresolved-pii').forEach(span => {
      const text = document.createTextNode(span.textContent);
      span.parentNode.replaceChild(text, span);
    });

    // Merge adjacent text nodes
    this.editorEl.normalize();

    // Re-find and replace tokens
    this._replaceTokensInDOM(this.editorEl);
    this._computeUnused();

    setTimeout(() => { this._rendering = false; }, 50);
    this._fireUpdate();
  }

  /**
   * Compute which dictionary tokens were NOT used in the LLM response.
   * Must be called after _replaceTokensInDOM (which populates this.resolved).
   */
  _computeUnused() {
    const usedKeys = new Set(this.resolved.map(r => r.tokenKey));
    this.unused = [];
    for (const mapping of this.tokenStore.getAllMappings()) {
      if (!usedKeys.has(mapping.tokenKey)) {
        this.unused.push({
          tokenKey: mapping.tokenKey,
          category: mapping.category,
          original: mapping.original,
          emoji: mapping.emoji,
        });
      }
    }
  }

  getResolved() {
    return this.resolved;
  }

  getUnresolved() {
    return this.unresolved;
  }

  getUnused() {
    return this.unused;
  }

  _highlightToken(tokenKey) {
    this._unhighlightAll();
    this.editorEl.querySelectorAll(
      `[data-token="${CSS.escape(tokenKey)}"]`
    ).forEach(s => s.classList.add('highlighted'));
    document.querySelectorAll(
      `tr[data-token="${CSS.escape(tokenKey)}"]`
    ).forEach(r => r.classList.add('highlighted'));
  }

  _unhighlightAll() {
    document.querySelectorAll('.highlighted').forEach(el =>
      el.classList.remove('highlighted')
    );
  }

  isEmpty() {
    return this.editorEl.textContent.trim().length === 0;
  }

  clear() {
    this._rendering = true;
    this.editorEl.innerHTML = '';
    this.resolved = [];
    this.unresolved = [];
    this.unused = [];
    setTimeout(() => { this._rendering = false; }, 50);
    this._fireUpdate();
  }

  _fireUpdate() {
    if (this.onUpdate) this.onUpdate();
  }
}

app.UnmaskController = UnmaskController;

})(window.SafePrompt = window.SafePrompt || {});
