// ========================================
// TokenStore — core data model for PII mappings
// ========================================
(function(app) {
'use strict';

const CATEGORIES = {
  name:    { emoji: '👤', label: 'Name',    key: 'name' },
  phone:   { emoji: '📞', label: 'Phone',   key: 'phone' },
  email:   { emoji: '📧', label: 'Email',   key: 'email' },
  address: { emoji: '🏠', label: 'Address', key: 'address' },
  id:      { emoji: '🔢', label: 'ID',      key: 'id' },
  other:   { emoji: '🏷️', label: 'Other',   key: 'other' },
};

const STORAGE_KEY = 'pii-tokenizer-store';

class TokenStore {
  constructor() {
    // tokenKey ("Name 1") -> { category, index, original, emoji, tokenKey }
    this.mappings = new Map();
    // normalized original text -> tokenKey for O(1) duplicate lookup
    this.reverseMap = new Map();
    // per-category counters
    this.counters = {};
    for (const key of Object.keys(CATEGORIES)) {
      this.counters[key] = 0;
    }
    this.onChange = null; // callback
  }

  static normalize(text) {
    return text.trim().toLowerCase();
  }

  /**
   * Add a mapping. Returns tokenKey (e.g. "Name 1").
   * If the same original text already exists, returns the existing tokenKey.
   */
  addMapping(category, originalText) {
    const normalized = TokenStore.normalize(originalText);
    if (!normalized) return null;

    // Check if already mapped
    const existing = this.reverseMap.get(normalized);
    if (existing) return existing;

    const cat = CATEGORIES[category];
    if (!cat) return null;

    this.counters[category]++;
    const index = this.counters[category];
    const tokenKey = `${cat.label} ${index}`;

    const mapping = {
      category,
      index,
      original: originalText.trim(),
      emoji: cat.emoji,
      tokenKey,
    };

    this.mappings.set(tokenKey, mapping);
    this.reverseMap.set(normalized, tokenKey);
    this._fireChange();
    return tokenKey;
  }

  /**
   * Remove a mapping by tokenKey.
   */
  removeMapping(tokenKey) {
    const mapping = this.mappings.get(tokenKey);
    if (!mapping) return false;

    this.reverseMap.delete(TokenStore.normalize(mapping.original));
    this.mappings.delete(tokenKey);
    this._fireChange();
    return true;
  }

  getMappingByToken(tokenKey) {
    return this.mappings.get(tokenKey) || null;
  }

  getMappingByOriginal(originalText) {
    const normalized = TokenStore.normalize(originalText);
    const tokenKey = this.reverseMap.get(normalized);
    return tokenKey ? this.mappings.get(tokenKey) : null;
  }

  getTokenKeyByOriginal(originalText) {
    return this.reverseMap.get(TokenStore.normalize(originalText)) || null;
  }

  getAllMappings() {
    return Array.from(this.mappings.values());
  }

  getCount() {
    return this.mappings.size;
  }

  clear() {
    this.mappings.clear();
    this.reverseMap.clear();
    for (const key of Object.keys(CATEGORIES)) {
      this.counters[key] = 0;
    }
    this._fireChange();
  }

  serialize() {
    return JSON.stringify({
      mappings: Array.from(this.mappings.entries()),
      counters: this.counters,
    });
  }

  deserialize(json) {
    if (!json) return;
    try {
      const data = JSON.parse(json);
      this.mappings.clear();
      this.reverseMap.clear();

      if (data.counters) {
        this.counters = { ...this.counters, ...data.counters };
      }

      if (data.mappings) {
        for (const [key, mapping] of data.mappings) {
          this.mappings.set(key, mapping);
          this.reverseMap.set(TokenStore.normalize(mapping.original), key);
        }
      }
    } catch (e) {
      console.warn('Failed to deserialize TokenStore:', e);
    }
  }

  saveToStorage() {
    try {
      localStorage.setItem(STORAGE_KEY, this.serialize());
    } catch (e) {
      console.warn('Failed to save to localStorage:', e);
    }
  }

  loadFromStorage() {
    try {
      const json = localStorage.getItem(STORAGE_KEY);
      if (json) this.deserialize(json);
    } catch (e) {
      console.warn('Failed to load from localStorage:', e);
    }
  }

  clearStorage() {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch (e) {
      // ignore
    }
  }

  _fireChange() {
    if (this.onChange) this.onChange();
  }
}

app.CATEGORIES = CATEGORIES;
app.TokenStore = TokenStore;

})(window.SafePrompt = window.SafePrompt || {});
