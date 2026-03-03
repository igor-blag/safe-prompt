// ========================================
// i18n — localization support
// ========================================
(function(app) {
'use strict';

const STORAGE_KEY = 'pii-tokenizer-lang';

const STRINGS = {
  ru: {
    title: 'Безопасный промт',
    subtitle: 'маскировка персональных данных перед отправкой в LLM',
    typeLabel: 'Тип:',
    catName: '👤 Имя',
    catPhone: '📞 Телефон',
    catEmail: '📧 Email',
    catAddress: '🏠 Адрес',
    catId: '🔢 Документ',
    catOther: '🏷️ Другое',
    btnDetect: '⚡ Найти',
    btnApply: '✅ Применить',
    btnCopy: '📋 Копировать',
    btnUndo: '↩️ Отменить',
    btnNewTask: '🆕 Новое',
    toastNewTask: 'Новое задание',
    tabMask: '🔒 Маскировка',
    tabUnmask: '🔓 Демаскировка',
    placeholderMask: 'Вставьте или введите текст с персональными данными. Кликайте по словам или выделяйте фразы для замены на токены...',
    placeholderUnmask: 'Вставьте ответ LLM с токенами [Name 1], [Phone 1] и т.д. для восстановления исходных данных...',
    tableTitle: '📑 Словарь',
    tableTitleResolved: '✅ Использованные',
    tableTitleUnused: '💤 Не использованные',
    tableTitleUnresolved: '❓ Неизвестные',
    thToken: 'Токен',
    thOriginal: 'Оригинал',
    emptyMask: 'Кликайте по словам или выделяйте текст для маскировки ПД',
    emptyUnmask: 'Вставьте ответ LLM с токенами для демаскировки',
    allResolved: 'Все токены использованы',
    allUsed: 'LLM использовала все токены',
    noMapping: 'нет в словаре',
    noUnknown: 'Неизвестных токенов нет',
    entries: (n) => n === 1 ? '1 запись' : `${n} записей`,
    nUnresolved: (n) => `${n} не найдено`,
    toastDetected: (n) => `Найдено ${n} совпадений`,
    toastNoDetect: 'ПД-паттерны не обнаружены',
    toastApplied: (n) => `Применено ${n} токенов`,
    toastCopied: 'Скопировано в буфер!',
    toastNothing: 'Нечего копировать',
    toastUndone: 'Отменено',
    toastCleared: 'Очищено',
    btnDeleteTitle: 'Удалить и вернуть оригинал',
    confirmNewTask: 'Очистить оба редактора и словарь? Все данные будут потеряны.',
  },
  en: {
    title: 'Safe Prompt',
    subtitle: 'mask personal data before LLM',
    typeLabel: 'Type:',
    catName: '👤 Name',
    catPhone: '📞 Phone',
    catEmail: '📧 Email',
    catAddress: '🏠 Address',
    catId: '🔢 ID',
    catOther: '🏷️ Other',
    btnDetect: '⚡ Detect',
    btnApply: '✅ Apply',
    btnCopy: '📋 Copy',
    btnUndo: '↩️ Undo',
    btnNewTask: '🆕 New',
    toastNewTask: 'New task',
    tabMask: '🔒 Masking',
    tabUnmask: '🔓 Unmasking',
    placeholderMask: 'Paste or type text with personal data here. Click on words or select phrases to replace them with tokens...',
    placeholderUnmask: 'Paste LLM response with [Name 1], [Phone 1] etc. tokens here to restore original data...',
    tableTitle: '📑 Mappings',
    tableTitleResolved: '✅ Used',
    tableTitleUnused: '💤 Unused',
    tableTitleUnresolved: '❓ Unknown',
    thToken: 'Token',
    thOriginal: 'Original',
    emptyMask: 'Click on words or select text to tokenize PII',
    emptyUnmask: 'Paste LLM response with tokens to unmask',
    allResolved: 'All tokens were used',
    allUsed: 'LLM used all tokens',
    noMapping: 'not in dictionary',
    noUnknown: 'No unknown tokens',
    entries: (n) => n === 1 ? '1 entry' : `${n} entries`,
    nUnresolved: (n) => `${n} unresolved`,
    toastDetected: (n) => `Detected ${n} PII item(s)`,
    toastNoDetect: 'No PII patterns detected',
    toastApplied: (n) => `Applied ${n} token(s)`,
    toastCopied: 'Copied to clipboard!',
    toastNothing: 'Nothing to copy',
    toastUndone: 'Undone',
    toastCleared: 'Cleared',
    btnDeleteTitle: 'Remove and restore original',
    confirmNewTask: 'Clear both editors and the dictionary? All data will be lost.',
  },
};

let currentLang = 'ru';

function initLang() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved && STRINGS[saved]) currentLang = saved;
  } catch (e) { /* ignore */ }
}

function getLang() {
  return currentLang;
}

function setLang(lang) {
  if (!STRINGS[lang]) return;
  currentLang = lang;
  try { localStorage.setItem(STORAGE_KEY, lang); } catch (e) { /* ignore */ }
}

function t(key) {
  return STRINGS[currentLang]?.[key] ?? STRINGS.en[key] ?? key;
}

app.initLang = initLang;
app.getLang = getLang;
app.setLang = setLang;
app.t = t;

})(window.SafePrompt = window.SafePrompt || {});
