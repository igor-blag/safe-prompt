// ========================================
// EditorController — contenteditable management
// ========================================
(function(app) {
'use strict';

var CATEGORIES = app.CATEGORIES;

const ALLOWED_TAGS = new Set([
  'B', 'STRONG', 'I', 'EM', 'U', 'S', 'DEL', 'BR', 'P', 'DIV',
  'TABLE', 'THEAD', 'TBODY', 'TFOOT', 'TR', 'TH', 'TD', 'CAPTION',
  'UL', 'OL', 'LI', 'BLOCKQUOTE', 'PRE', 'CODE', 'HR',
]);
const MAX_UNDO = 50;

class EditorController {
  constructor(editorEl, tokenStore) {
    this.editorEl = editorEl;
    this.tokenStore = tokenStore;
    this.activeCategory = 'name';
    this.undoStack = [];
    this.onUpdate = null; // callback for table re-render
    this._setupPaste();
    this._setupClick();
    this._setupHover();
    this._setupKeyboard();
  }

  // --- Paste Sanitization ---

  _setupPaste() {
    this.editorEl.addEventListener('paste', (e) => {
      e.preventDefault();
      const html = e.clipboardData.getData('text/html');
      const text = e.clipboardData.getData('text/plain');

      this.pushUndo();

      let content;
      if (html) {
        content = this._sanitizeHTML(html);
      } else {
        content = this._plainTextToFragment(text);
      }

      const sel = window.getSelection();
      if (sel.rangeCount) {
        const range = sel.getRangeAt(0);
        range.deleteContents();
        range.insertNode(content);
        // Move cursor to end
        range.collapse(false);
        sel.removeAllRanges();
        sel.addRange(range);
      }

      this._fireUpdate();
    });
  }

  _sanitizeHTML(html) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const fragment = document.createDocumentFragment();
    this._walkAndClean(doc.body, fragment);
    return fragment;
  }

  _walkAndClean(source, target) {
    for (const child of source.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) {
        target.appendChild(document.createTextNode(child.textContent));
      } else if (child.nodeType === Node.ELEMENT_NODE) {
        if (ALLOWED_TAGS.has(child.tagName)) {
          let el;
          if (child.tagName === 'DIV') {
            el = document.createElement('p');
          } else {
            el = document.createElement(child.tagName.toLowerCase());
          }
          // Strip all attributes
          target.appendChild(el);
          this._walkAndClean(child, el);
        } else {
          // Unwrap: keep children, drop tag
          this._walkAndClean(child, target);
        }
      }
    }
  }

  _plainTextToFragment(text) {
    const fragment = document.createDocumentFragment();
    const lines = text.split('\n');
    lines.forEach((line, i) => {
      if (i > 0) fragment.appendChild(document.createElement('br'));
      if (line) fragment.appendChild(document.createTextNode(line));
    });
    return fragment;
  }

  // --- Click-to-Tokenize ---

  _setupClick() {
    // Single click on a word — tokenize it
    this.editorEl.addEventListener('click', (e) => {
      const sel = window.getSelection();

      // If there's a non-collapsed selection (drag or double-click), don't auto-tokenize
      if (!sel.isCollapsed) return;

      // If clicked on existing token, just highlight
      const tokenSpan = e.target.closest('.pii-token');
      if (tokenSpan) {
        this.highlightToken(tokenSpan.dataset.token);
        return;
      }

      // If clicked on a detection mark, tokenize the whole mark + all occurrences
      const detectedMark = e.target.closest('mark.detected');
      if (detectedMark) {
        const category = detectedMark.dataset.detectedCategory || this.activeCategory;
        this.pushUndo();
        const text = detectedMark.textContent.trim();
        if (text.length >= 2) {
          const tokenKey = this.tokenStore.addMapping(category, text);
          if (tokenKey) {
            const span = this.createTokenSpan(tokenKey);
            const zwsBefore = document.createTextNode('\u200B');
            const zwsAfter = document.createTextNode('\u200B');
            detectedMark.replaceWith(zwsBefore, span, zwsAfter);
            this._replaceAllOccurrences(tokenKey, text);
            this._fireUpdate();
          }
        }
        return;
      }

      // Find word at cursor
      if (sel.rangeCount === 0) return;
      const range = sel.getRangeAt(0);
      if (range.startContainer.nodeType !== Node.TEXT_NODE) return;

      const wordRange = this._getWordRangeAtOffset(range.startContainer, range.startOffset);
      if (!wordRange) return;

      const word = wordRange.toString().trim();
      if (word.length < 2) return;

      this.tokenizeRange(wordRange, this.activeCategory);
    });

    // Double-click selects a word — tokenize it immediately
    this.editorEl.addEventListener('dblclick', (e) => {
      if (e.target.closest('.pii-token')) return;
      if (e.target.closest('mark.detected')) return;

      const sel = window.getSelection();
      if (sel.isCollapsed || sel.rangeCount === 0) return;

      const text = sel.toString().trim();
      if (text.length < 2) return;

      this.tokenizeRange(sel.getRangeAt(0), this.activeCategory);
    });
  }

  _getWordRangeAtOffset(textNode, offset) {
    const text = textNode.textContent;
    if (!text) return null;

    let start = offset;
    let end = offset;

    // Walk left while character is a letter, number, apostrophe or hyphen (Unicode-aware)
    const wordChar = /[\p{L}\p{N}'\-]/u;
    while (start > 0 && wordChar.test(text[start - 1])) start--;
    while (end < text.length && wordChar.test(text[end])) end++;

    if (start === end) return null;

    const range = document.createRange();
    range.setStart(textNode, start);
    range.setEnd(textNode, end);
    return range;
  }

  // --- Tokenization ---

  tokenizeSelection() {
    const sel = window.getSelection();
    if (sel.isCollapsed || !this.editorEl.contains(sel.anchorNode)) return false;

    const text = sel.toString().trim();
    if (!text) return false;

    this.tokenizeRange(sel.getRangeAt(0), this.activeCategory);
    return true;
  }

  tokenizeRange(range, category) {
    const text = range.toString().trim();
    if (!text) return;

    this.pushUndo();
    const tokenKey = this.tokenStore.addMapping(category, text);
    if (!tokenKey) return;

    this._insertTokenAtRange(range, tokenKey);
    this._replaceAllOccurrences(tokenKey, text);
    this._fireUpdate();
  }

  /**
   * Replace all remaining occurrences of `text` in the editor with the token.
   * Scans text nodes, skipping existing tokens and marks.
   */
  _replaceAllOccurrences(tokenKey, text) {
    const wordChar = /[\p{L}\p{N}'\-]/u;
    let replaced = true;

    while (replaced) {
      replaced = false;
      const walker = document.createTreeWalker(
        this.editorEl, NodeFilter.SHOW_TEXT, {
          acceptNode(node) {
            if (node.parentElement.closest('.pii-token')) return NodeFilter.FILTER_REJECT;
            if (node.parentElement.closest('mark.detected')) return NodeFilter.FILTER_REJECT;
            return NodeFilter.FILTER_ACCEPT;
          }
        }
      );

      let node;
      while ((node = walker.nextNode())) {
        const content = node.textContent;
        const idx = content.indexOf(text);
        if (idx === -1) continue;

        // Check word boundaries
        const before = idx > 0 ? content[idx - 1] : '';
        const after = idx + text.length < content.length ? content[idx + text.length] : '';
        if ((before && wordChar.test(before)) || (after && wordChar.test(after))) continue;

        const range = document.createRange();
        range.setStart(node, idx);
        range.setEnd(node, idx + text.length);

        const span = this.createTokenSpan(tokenKey);
        const zwsBefore = document.createTextNode('\u200B');
        const zwsAfter = document.createTextNode('\u200B');

        range.deleteContents();
        range.insertNode(zwsAfter);
        range.insertNode(span);
        range.insertNode(zwsBefore);

        replaced = true;
        break; // restart scan after DOM mutation
      }
    }
  }

  _insertTokenAtRange(range, tokenKey) {
    const span = this.createTokenSpan(tokenKey);
    const zwsBefore = document.createTextNode('\u200B');
    const zwsAfter = document.createTextNode('\u200B');

    range.deleteContents();
    range.insertNode(zwsAfter);
    range.insertNode(span);
    range.insertNode(zwsBefore);

    // Position cursor after token
    const newRange = document.createRange();
    newRange.setStartAfter(zwsAfter);
    newRange.collapse(true);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(newRange);
  }

  createTokenSpan(tokenKey) {
    const mapping = this.tokenStore.getMappingByToken(tokenKey);
    if (!mapping) return document.createTextNode(`[${tokenKey}]`);

    const span = document.createElement('span');
    span.className = `pii-token pii-cat-${mapping.category}`;
    span.dataset.token = tokenKey;
    span.dataset.category = mapping.category;
    span.contentEditable = 'false';
    span.textContent = `${mapping.emoji}${tokenKey}`;
    return span;
  }

  // --- Remove Token ---

  removeToken(tokenKey) {
    const mapping = this.tokenStore.getMappingByToken(tokenKey);
    if (!mapping) return;

    this.pushUndo();

    // Find all spans with this tokenKey and replace with original text
    const spans = this.editorEl.querySelectorAll(
      `.pii-token[data-token="${CSS.escape(tokenKey)}"]`
    );

    spans.forEach(span => {
      const textNode = document.createTextNode(mapping.original);
      // Remove flanking zero-width spaces
      const prev = span.previousSibling;
      const next = span.nextSibling;
      if (prev && prev.nodeType === Node.TEXT_NODE && prev.textContent === '\u200B') {
        prev.remove();
      }
      if (next && next.nodeType === Node.TEXT_NODE && next.textContent === '\u200B') {
        next.remove();
      }
      span.replaceWith(textNode);
    });

    this.tokenStore.removeMapping(tokenKey);
    this._fireUpdate();
  }

  // --- Undo ---

  pushUndo() {
    const snapshot = {
      html: this.editorEl.innerHTML,
      store: this.tokenStore.serialize(),
    };
    if (this.undoStack.length >= MAX_UNDO) this.undoStack.shift();
    this.undoStack.push(snapshot);
  }

  undo() {
    const snapshot = this.undoStack.pop();
    if (!snapshot) return false;

    this.editorEl.innerHTML = snapshot.html;
    this.tokenStore.deserialize(snapshot.store);
    this._fireUpdate();
    return true;
  }

  // --- Highlight System ---

  _setupHover() {
    this.editorEl.addEventListener('mouseover', (e) => {
      const tokenSpan = e.target.closest('.pii-token');
      if (!tokenSpan) return;
      this.highlightToken(tokenSpan.dataset.token);
    });

    this.editorEl.addEventListener('mouseout', (e) => {
      const tokenSpan = e.target.closest('.pii-token');
      if (!tokenSpan) return;
      this.unhighlightAll();
    });
  }

  highlightToken(tokenKey) {
    this.unhighlightAll();
    // Highlight in editor
    this.editorEl.querySelectorAll(
      `.pii-token[data-token="${CSS.escape(tokenKey)}"]`
    ).forEach(s => s.classList.add('highlighted'));
    // Highlight in tables
    document.querySelectorAll(
      `tr[data-token="${CSS.escape(tokenKey)}"]`
    ).forEach(r => r.classList.add('highlighted'));
  }

  unhighlightAll() {
    document.querySelectorAll('.highlighted').forEach(el =>
      el.classList.remove('highlighted')
    );
  }

  // --- Keyboard ---

  _setupKeyboard() {
    this.editorEl.addEventListener('keydown', (e) => {
      // Ctrl+Z / Cmd+Z — custom undo
      if ((e.ctrlKey || e.metaKey) && e.key === 'z' && !e.shiftKey) {
        e.preventDefault();
        this.undo();
      }
    });
  }

  // --- Content Serialization ---

  getPlainTextWithTokens() {
    return this._serializeNode(this.editorEl);
  }

  _serializeNode(node) {
    let result = '';
    for (const child of node.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) {
        // Skip zero-width spaces
        const text = child.textContent.replace(/\u200B/g, '');
        result += text;
      } else if (child.nodeType === Node.ELEMENT_NODE) {
        if (child.classList && child.classList.contains('pii-token')) {
          result += `[${child.dataset.token}]`;
        } else if (child.tagName === 'BR') {
          result += '\n';
        } else if (child.tagName === 'P' || child.tagName === 'DIV') {
          const inner = this._serializeNode(child);
          if (inner) result += inner + '\n';
        } else {
          result += this._serializeNode(child);
        }
      }
    }
    return result;
  }

  // --- Utility ---

  isEmpty() {
    const text = this.editorEl.textContent.replace(/\u200B/g, '').trim();
    return text.length === 0 && this.editorEl.querySelectorAll('.pii-token').length === 0;
  }

  clear() {
    this.pushUndo();
    this.editorEl.innerHTML = '';
    this._fireUpdate();
  }

  _fireUpdate() {
    if (this.onUpdate) this.onUpdate();
  }
}

app.EditorController = EditorController;

})(window.SafePrompt = window.SafePrompt || {});
