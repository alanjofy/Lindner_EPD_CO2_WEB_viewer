# Localization Platform — Stage 1 (Foundation)

Infrastructure only. **No UI is translated, no existing file is modified, no business
logic / LCA calculation / PDF / CSV is touched.** Nothing in the app imports this yet,
so application behavior is unchanged.

## Files
| File | Role |
|------|------|
| `config.json` | Platform configuration (default `de`, supported langs, fallback chains, paths). |
| `core.js` | Runtime. Wires everything; exposes `t()`, `setLang()`, `on()`, `register()`, `loadNamespace()`, `bootstrap()`. |
| `language-manager.js` | Resolves/validates active language + fallback chain. Detection: stored → navigator → default. |
| `event-bus.js` | Synchronous pub/sub (`ready`, `change`). Isolated listener errors. |
| `storage.js` | Locale persistence. `localStorage` with in-memory fallback (never throws). |
| `catalog-loader.js` | Lazy, cached, deduped JSON catalog loader. Missing file → `{}` (fail-soft). |
| `dom-binder.js` | **(Stage 2)** Declarative binding: fills `[data-i18n]` / `[data-i18n-attr]` / `[data-i18n-html]`, re-applies on switch. |
| `switcher.js` | **(Stage 2)** Accessible language-switcher widget (native buttons, `role=group`, `aria-pressed`). |
| `index.js` | **(Stage 2)** Barrel entry — single import point. |
| `messages/global/*.json` | Shared catalogs — **empty** (no UI translated yet). |
| `messages/modules/` | Per-module namespaces — populated in a later stage. |

## Usage (Stage 2 onward — not wired yet)
```js
import { bootstrap } from "./platform/localization/core.js";
const L10n = await bootstrap("platform/localization/config.json"); // also sets window.L10n
L10n.t("global.common.export");        // -> key echoed until catalogs filled
await L10n.loadNamespace("wall");      // lazy module catalog
L10n.on("change", () => {/* re-render */});
await L10n.setLang("en");              // instant switch, no reload
```

## Deliberately out of scope for Stage 1
Number/date/unit/currency formatters, chart/PDF/CSV adapters, RTL/direction handling,
preference-service & ERP providers. These belong to later stages of the platform design.

## Verify no behavior change
No `<script>`/`import` references `platform/localization/` in the existing app. These files are inert
until a page calls `bootstrap()`.
