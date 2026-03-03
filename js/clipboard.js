// ========================================
// ClipboardManager — copy interception
// ========================================
(function(app) {
'use strict';

class ClipboardManager {
  constructor(editorEl) {
    this.editorEl = editorEl;
    this._setup();
  }

  _setup() {
    this.editorEl.addEventListener('copy', (e) => this._handleCopy(e));
    this.editorEl.addEventListener('cut', (e) => {
      this._handleCopy(e);
      const sel = window.getSelection();
      if (!sel.isCollapsed) sel.deleteFromDocument();
    });
  }

  _handleCopy(e) {
    e.preventDefault();
    const sel = window.getSelection();
    if (sel.isCollapsed) return;

    const range = sel.getRangeAt(0);
    const fragment = range.cloneContents();
    const tempDiv = document.createElement('div');
    tempDiv.appendChild(fragment);

    // Replace token spans with [Category N] text
    tempDiv.querySelectorAll('.pii-token').forEach(span => {
      const tokenKey = span.dataset.token;
      span.replaceWith(document.createTextNode(`[${tokenKey}]`));
    });

    // Strip detection highlights
    tempDiv.querySelectorAll('mark.detected').forEach(mark => {
      mark.replaceWith(...mark.childNodes);
    });

    // Remove zero-width spaces
    const plainText = tempDiv.textContent.replace(/\u200B/g, '');
    const htmlText = tempDiv.innerHTML;

    e.clipboardData.setData('text/plain', plainText);
    e.clipboardData.setData('text/html', htmlText);
  }

  /**
   * Copy entire editor content with tokens as [Category N].
   * Used by the toolbar "Copy" button.
   */
  async copyAll(serializeFn) {
    const text = serializeFn();
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (err) {
      // Fallback for non-HTTPS
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      textarea.remove();
      return true;
    }
  }
}

app.ClipboardManager = ClipboardManager;

})(window.SafePrompt = window.SafePrompt || {});
