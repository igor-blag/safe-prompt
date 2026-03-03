# Safe Prompt / Безопасный промт

Client-side tool for masking personal data (PII) before sending prompts to LLMs, and restoring original values in LLM responses.

Клиентский инструмент для маскировки персональных данных перед отправкой промтов в LLM и восстановления оригинальных значений в ответах.

## How it works / Как это работает

**Masking tab / Вкладка маскировки:**
1. Paste or type text containing personal data
2. Click on words or select phrases — they get replaced with tokens like `[Name 1]`, `[Phone 1]`
3. Use auto-detect to find PII patterns (names, phones, emails, addresses, IDs)
4. Copy the masked text and send it to any LLM

**Unmasking tab / Вкладка демаскировки:**
1. Paste the LLM response containing tokens
2. Tokens are automatically replaced with original values
3. Tables show which tokens were used, unused, or unknown

## Features / Возможности

- **6 PII categories**: Name, Phone, Email, Address, ID, Other
- **Auto-detection**: regex-based phone/email/ID detection + contextual Russian name detection (mid-sentence capitalized words, patronymics, initials, address markers, chaining)
- **Click-to-tokenize**: single click on a word replaces it and all identical occurrences
- **Selection tokenize**: select a phrase and click a category button
- **HTML paste support**: preserves tables, lists, and formatting from clipboard
- **Undo**: Ctrl+Z with up to 50 levels
- **Bilingual UI**: Russian / English
- **Fully client-side**: no server, no data leaves your browser
- **localStorage persistence**: dictionary survives page reloads

## Quick start / Быстрый старт

**Single file (no server needed):**

Open `safe-prompt.html` in any browser — everything is bundled in one file.

**Development version:**

Open `index.html` in a browser, or serve with any static server:

```bash
python3 -m http.server 8000
# open http://localhost:8000
```

## Build / Сборка

To regenerate the single-file version after editing source files:

```bash
./build.sh
```

This inlines all CSS and JS into `safe-prompt.html`.

## Project structure / Структура проекта

```
├── index.html           # Main HTML (modular, loads separate JS files)
├── safe-prompt.html     # Single-file build (all CSS + JS inlined)
├── build.sh             # Build script for single-file version
├── css/
│   └── style.css        # All styles
└── js/
    ├── tokenizer.js     # Data model: categories, token store, localStorage
    ├── i18n.js          # Localization (RU/EN)
    ├── detector.js      # Auto-detection: regex patterns + contextual heuristics
    ├── editor.js        # Masking editor: click/select tokenization, paste, undo
    ├── unmask.js        # Unmasking editor: token replacement, HTML sanitization
    ├── clipboard.js     # Copy interception
    └── app.js           # App entry point: UI wiring, tables, toasts
```

## License / Лицензия

MIT
