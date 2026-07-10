// platform/localization/index.js
// Barrel entry for the Localization Platform. Single import point for pages.
//
//   import { bootstrap, DomBinder, createSwitcher } from "./platform/localization/index.js";
//   const L10n = await bootstrap();
//   new DomBinder(L10n).bind();                 // fill [data-i18n] elements
//   header.appendChild(createSwitcher(L10n, { labels:{ de:"DE", en:"EN" } }).el);
//
// Importing this barrel has no side effects until bootstrap() is called.

export { LocalizationRuntime, L10n, bootstrap } from "./core.js";
export { boot } from "./boot.js";
export { DomBinder } from "./dom-binder.js";
export { createSwitcher } from "./switcher.js";
export { Formatters, createFormatters } from "./formatters.js";
export { EventBus } from "./event-bus.js";
export { StorageProvider } from "./storage.js";
export { CatalogLoader } from "./catalog-loader.js";
export { LanguageManager } from "./language-manager.js";
