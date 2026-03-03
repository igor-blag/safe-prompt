// ========================================
// PIIDetector — auto-detection via regex
// ========================================
(function(app) {
'use strict';

// --- Phase 1: Regex patterns (high confidence) ---
const PATTERNS = [
  // Phone: Russian +7/8 and international formats
  {
    category: 'phone',
    patterns: [
      /(?:\+7|8)[\s-]?\(?\d{3}\)?[\s-]?\d{3}[\s-]?\d{2}[\s-]?\d{2}/g,
      /\+\d{1,3}[\s-]?\(?\d{2,4}\)?[\s-]?\d{3,4}[\s-]?\d{2,4}/g,
    ],
  },
  // Email
  {
    category: 'email',
    patterns: [
      /[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}/g,
    ],
  },
  // ID: SNILS, passport, INN, dates (longer patterns first)
  {
    category: 'id',
    patterns: [
      /\d{3}-\d{3}-\d{3}\s?\d{2}/g,           // SNILS: 123-456-789 01
      /\b\d{2}\s\d{2}\s\d{6}\b/g,              // Passport: 12 34 567890
      /\b\d{12}\b/g,                             // INN 12-digit
      /\b\d{10}\b/g,                             // INN 10-digit
      /\b\d{2}[.\/]\d{2}[.\/]\d{4}\b/g,        // Date: DD.MM.YYYY
      /\b\d{2}[.\/]\d{2}[.\/]\d{2}\b/g,        // Date: DD.MM.YY
    ],
  },
  // Names: initials patterns only (individual words handled in Phase 2)
  {
    category: 'name',
    patterns: [
      // Surname А.В. / Surname А. В.
      /[А-ЯЁ][а-яё]+\s+[А-ЯЁ]\.\s?[А-ЯЁ]\./g,
      // А.В. Surname / А. В. Surname
      /[А-ЯЁ]\.\s?[А-ЯЁ]\.\s+[А-ЯЁ][а-яё]+/g,
      // А. Surname (single initial)
      /[А-ЯЁ]\.\s+[А-ЯЁ][а-яё]+/g,
      // Surname А.
      /[А-ЯЁ][а-яё]+\s+[А-ЯЁ]\./g,
      // Standalone initials А.В.
      /[А-ЯЁ]\.\s?[А-ЯЁ]\./g,
      // Patronymic suffix (standalone or missed by grouping)
      /\b[А-ЯЁ][а-яё]*(?:ович|евич|овна|евна)[а-яё]{0,2}\b/g,
    ],
  },
];

// --- Phase 2: Contextual constants ---

const TOPONYM_PREPS = new Set(['в', 'на', 'по', 'из']);

const ADDRESS_MARKERS = [
  'ул\\.', 'улица', 'пр\\.', 'проспект', 'пер\\.', 'переулок',
  'г\\.', 'город', 'обл\\.', 'область', 'р-н', 'район',
  'д\\.', 'деревня', 'с\\.', 'село', 'пос\\.', 'поселок',
];

const ADDRESS_RE = new RegExp(
  `(?:${ADDRESS_MARKERS.join('|')})\\s+([А-ЯЁ][а-яё]+(?:[\\s-]+[А-ЯЁ][а-яё]+)*)`,
  'gi'
);

// Single capitalized word (Cyrillic or Latin)
const CAP_WORD_CYR = /[А-ЯЁ][а-яё]+/g;
const CAP_WORD_LAT = /[A-Z][a-z]+/g;

class PIIDetector {
  constructor(editorEl) {
    this.editorEl = editorEl;
  }

  /**
   * Scan editor text nodes for PII patterns.
   * Returns array of { category, text, start, end, range }
   */
  detect() {
    // Collect text nodes (skip those inside existing tokens)
    const textNodes = [];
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
      textNodes.push(node);
    }

    // Build concatenated text with node offset mapping
    let fullText = '';
    const nodeMap = [];
    for (const tn of textNodes) {
      nodeMap.push({ node: tn, startOffset: fullText.length });
      fullText += tn.textContent;
    }

    const claimed = []; // [start, end] ranges already matched
    const results = [];

    // ── Phase 1: Regex patterns ──
    for (const patDef of PATTERNS) {
      for (const regex of patDef.patterns) {
        regex.lastIndex = 0;
        let match;
        while ((match = regex.exec(fullText)) !== null) {
          const start = match.index;
          const end = start + match[0].length;

          if (this._overlaps(claimed, start, end)) continue;

          const range = this._offsetToRange(nodeMap, start, end);
          if (range) {
            claimed.push([start, end]);
            results.push({
              category: patDef.category,
              text: match[0],
              range,
              start,
              end,
            });
          }
        }
      }
    }

    // ── Phase 2: Contextual detection ──
    this._detectAddresses(fullText, claimed, results, nodeMap);
    this._detectMidSentenceNames(fullText, claimed, results, nodeMap);
    this._chainDetections(fullText, claimed, results, nodeMap);

    return results;
  }

  // --- Phase 2a: Address markers → category 'address' ---

  _detectAddresses(fullText, claimed, results, nodeMap) {
    const regex = new RegExp(ADDRESS_RE.source, ADDRESS_RE.flags);
    let match;
    while ((match = regex.exec(fullText)) !== null) {
      const start = match.index;
      const end = start + match[0].length;

      if (this._overlaps(claimed, start, end)) continue;

      const range = this._offsetToRange(nodeMap, start, end);
      if (range) {
        claimed.push([start, end]);
        results.push({
          category: 'address',
          text: match[0],
          range,
          start,
          end,
        });
      }
    }
  }

  // --- Phase 2b: Mid-sentence capitalized words → category 'name' ---

  _detectMidSentenceNames(fullText, claimed, results, nodeMap) {
    // Cyrillic words
    this._scanCapWords(CAP_WORD_CYR, fullText, claimed, results, nodeMap);
    // Latin words
    this._scanCapWords(CAP_WORD_LAT, fullText, claimed, results, nodeMap);
  }

  _scanCapWords(pattern, fullText, claimed, results, nodeMap) {
    const regex = new RegExp(pattern.source, pattern.flags);
    let match;
    while ((match = regex.exec(fullText)) !== null) {
      const start = match.index;
      const end = start + match[0].length;

      if (this._overlaps(claimed, start, end)) continue;
      if (!this._isMidSentence(fullText, start)) continue;
      if (this._afterToponymPrep(fullText, start)) continue;

      const range = this._offsetToRange(nodeMap, start, end);
      if (range) {
        claimed.push([start, end]);
        results.push({
          category: 'name',
          text: match[0],
          range,
          start,
          end,
        });
      }
    }
  }

  /**
   * Check if position is mid-sentence (not after sentence terminator or at text start).
   */
  _isMidSentence(fullText, pos) {
    let i = pos - 1;
    // Skip whitespace backwards
    while (i >= 0 && /\s/.test(fullText[i])) i--;
    if (i < 0) return false; // start of text
    return !'.!?\n'.includes(fullText[i]);
  }

  /**
   * Check if the word immediately preceding position is a toponym preposition.
   */
  _afterToponymPrep(fullText, pos) {
    let i = pos - 1;
    while (i >= 0 && fullText[i] === ' ') i--;
    if (i < 0) return false;
    const end = i + 1;
    while (i >= 0 && /[а-яёА-ЯЁ]/.test(fullText[i])) i--;
    const word = fullText.substring(i + 1, end).toLowerCase();
    return TOPONYM_PREPS.has(word);
  }

  // --- Phase 2c: Chain adjacent capitalized words (bidirectional) ---

  _chainDetections(fullText, claimed, results, nodeMap) {
    const capWord = /[А-ЯЁ][а-яё]+|[A-Z][a-z]+/g;
    let changed = true;

    while (changed) {
      changed = false;

      for (const result of results) {
        if (result.category !== 'name' && result.category !== 'address') continue;

        // Forward: look for capitalized word right after this result
        let fwdPos = result.end;
        while (fwdPos < fullText.length && fullText[fwdPos] === ' ') fwdPos++;

        if (fwdPos < fullText.length) {
          capWord.lastIndex = fwdPos;
          const fwd = capWord.exec(fullText);
          if (fwd && fwd.index === fwdPos && !this._overlaps(claimed, fwd.index, fwd.index + fwd[0].length)) {
            const s = fwd.index;
            const e = s + fwd[0].length;
            const range = this._offsetToRange(nodeMap, s, e);
            if (range) {
              claimed.push([s, e]);
              results.push({
                category: result.category,
                text: fwd[0],
                range,
                start: s,
                end: e,
              });
              changed = true;
            }
          }
        }

        // Backward: look for capitalized word right before this result
        let bwdEnd = result.start;
        while (bwdEnd > 0 && fullText[bwdEnd - 1] === ' ') bwdEnd--;

        if (bwdEnd > 0) {
          // Find word ending at bwdEnd
          let bwdStart = bwdEnd;
          while (bwdStart > 0 && /[а-яёА-ЯЁa-zA-Z]/.test(fullText[bwdStart - 1])) bwdStart--;

          const word = fullText.substring(bwdStart, bwdEnd);
          if (word.length > 0 && /^[А-ЯЁA-Z]/.test(word) && !this._overlaps(claimed, bwdStart, bwdEnd)) {
            const range = this._offsetToRange(nodeMap, bwdStart, bwdEnd);
            if (range) {
              claimed.push([bwdStart, bwdEnd]);
              results.push({
                category: result.category,
                text: word,
                range,
                start: bwdStart,
                end: bwdEnd,
              });
              changed = true;
            }
          }
        }
      }
    }
  }

  /**
   * Wrap detected items in <mark> elements for visual highlighting.
   */
  highlightDetected(results) {
    // Process in reverse document order to preserve earlier ranges
    const sorted = [...results].sort((a, b) => b.start - a.start);

    for (const item of sorted) {
      const mark = document.createElement('mark');
      mark.className = `detected detected-${item.category}`;
      mark.dataset.detectedCategory = item.category;

      try {
        item.range.surroundContents(mark);
      } catch (e) {
        // Fallback if range crosses element boundaries
        try {
          mark.appendChild(item.range.extractContents());
          item.range.insertNode(mark);
        } catch (e2) {
          // Skip this match if DOM manipulation fails
          continue;
        }
      }
    }

    return sorted.length;
  }

  /**
   * Remove all detection highlights (unwrap <mark> tags).
   */
  clearHighlights() {
    const marks = this.editorEl.querySelectorAll('mark.detected');
    marks.forEach(mark => {
      const parent = mark.parentNode;
      while (mark.firstChild) {
        parent.insertBefore(mark.firstChild, mark);
      }
      mark.remove();
    });
    // Normalize text nodes that were split
    this.editorEl.normalize();
  }

  /**
   * Check if a range [start, end) overlaps with any claimed range.
   */
  _overlaps(claimed, start, end) {
    return claimed.some(([s, e]) =>
      (start < e && end > s)
    );
  }

  /**
   * Map a character offset range [start, end) in concatenated text
   * back to a DOM Range across the text nodes.
   */
  _offsetToRange(nodeMap, start, end) {
    let startNode = null, startOff = 0;
    let endNode = null, endOff = 0;

    for (let i = 0; i < nodeMap.length; i++) {
      const { node, startOffset } = nodeMap[i];
      const nodeEnd = startOffset + node.textContent.length;

      if (!startNode && start < nodeEnd) {
        startNode = node;
        startOff = start - startOffset;
      }
      if (!endNode && end <= nodeEnd) {
        endNode = node;
        endOff = end - startOffset;
      }

      if (startNode && endNode) break;
    }

    if (!startNode || !endNode) return null;

    try {
      const range = document.createRange();
      range.setStart(startNode, startOff);
      range.setEnd(endNode, endOff);
      return range;
    } catch (e) {
      return null;
    }
  }
}

app.PIIDetector = PIIDetector;

})(window.SafePrompt = window.SafePrompt || {});
