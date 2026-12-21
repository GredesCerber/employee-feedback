// The existing tests describe the Russian UI (the catalog's source language). jsdom reports en-US,
// so pin the browser language to Russian; tests of language detection override it themselves.
Object.defineProperty(window.navigator, 'languages', { value: ['ru-RU', 'ru'], configurable: true });
Object.defineProperty(window.navigator, 'language', { value: 'ru-RU', configurable: true });
