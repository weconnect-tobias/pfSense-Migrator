/*
 * Minimal i18n for the migrator. Each language lives in lang/<code>.js and calls
 *   I18N.add("sv", "Svenska", { key: "text with {placeholders}" });
 * The language is picked from (1) the user's saved choice, (2) the browser's
 * languages (navigator.languages), (3) English. Plain script files, so it works
 * both on GitHub Pages and when index.html is opened straight from disk.
 */
(function (root) {
  "use strict";
  const langs = {};          // code -> { name, strings }
  const FALLBACK = "en";
  const STORAGE_KEY = "netgate-migrator-lang";
  // Browser codes that should map to one of our languages
  const ALIASES = { no: "nb", nn: "nb", nb: "nb" };
  let current = FALLBACK;

  function add(code, name, strings) { langs[code] = { name, strings }; }

  function t(key, params) {
    const s = (langs[current] && langs[current].strings[key]) ?? (langs[FALLBACK] && langs[FALLBACK].strings[key]) ?? key;
    if (!params) return s;
    return s.replace(/\{(\w+)\}/g, (m, k) => (params[k] !== undefined && params[k] !== null ? String(params[k]) : m));
  }

  function normalize(code) {
    if (!code) return null;
    const c = String(code).toLowerCase();
    if (langs[c]) return c;
    const base = c.split(/[-_]/)[0];
    if (ALIASES[base] && langs[ALIASES[base]]) return ALIASES[base];
    return langs[base] ? base : null;
  }

  function detect() {
    try { const saved = normalize(localStorage.getItem(STORAGE_KEY)); if (saved) return saved; } catch (e) { /* storage blocked */ }
    const list = (root.navigator && (root.navigator.languages || [root.navigator.language])) || [];
    for (const l of list) { const n = normalize(l); if (n) return n; }
    return FALLBACK;
  }

  function set(code, remember) {
    current = normalize(code) || FALLBACK;
    if (remember) { try { localStorage.setItem(STORAGE_KEY, current); } catch (e) { /* ignore */ } }
    if (root.document) {
      root.document.documentElement.lang = current;
      apply(root.document);
    }
    return current;
  }

  /** Fill elements marked with data-i18n / data-i18n-html / data-i18n-placeholder / data-i18n-title */
  function apply(doc) {
    doc.querySelectorAll("[data-i18n]").forEach(el => { el.textContent = t(el.dataset.i18n); });
    doc.querySelectorAll("[data-i18n-html]").forEach(el => { el.innerHTML = t(el.dataset.i18nHtml); });
    doc.querySelectorAll("[data-i18n-placeholder]").forEach(el => { el.placeholder = t(el.dataset.i18nPlaceholder); });
    doc.querySelectorAll("[data-i18n-title]").forEach(el => { el.title = t(el.dataset.i18nTitle); });
    if (langs[current] && langs[current].strings["app.title"]) doc.title = t("app.title");
  }

  function list() { return Object.keys(langs).map(code => ({ code, name: langs[code].name })).sort((a, b) => a.name.localeCompare(b.name)); }

  root.I18N = { add, t, set, detect, apply, list, get lang() { return current; } };
})(typeof window !== "undefined" ? window : globalThis);
