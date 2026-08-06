# CO₂ Compass — Platform Architecture Spec

Status: **frozen**. Consolidates the Platform SDK design + architecture review
already agreed this session. No implementation exists yet — this document is
the contract Phase 1 code must match.

Precedent: this design does not invent new patterns. It reuses shapes already
proven in `platform/localization/`:
- `EventBus` (`platform/localization/event-bus.js`) — reused directly, not
  duplicated.
- Idempotent single-flight `boot()` lifecycle (`platform/localization/boot.js`).
- `LocalizationRuntime` singleton shape (`platform/localization/core.js`).

## 1. Goals

- One `Platform` singleton every module boots through, same way every page
  already boots through `L10n`/`boot()`.
- Platform Core stays 100% generic. Zero business logic, zero module-specific
  branching.
- Business logic lives in module Adapters or in extracted Services — never in
  Core.
- Purely additive: Phase 1 code is not imported by any existing page, so it
  carries zero regression risk by construction.

## 2. Components

### 2.1 Platform Core (`platform/core/platform.js`)

Singleton, same shape as `LocalizationRuntime`:

```js
class Platform {
  constructor() {
    this.bus = new EventBus();       // reused from localization/event-bus.js
    this.registry = new ModuleRegistry();
    this.services = new ServiceContainer();
    this.context = null;             // PlatformContext, set on init
    this._ready = false;
    this._initPromise = null;
  }

  async init(config) {
    if (this._initPromise) return this._initPromise;   // idempotent, mirrors boot.js
    this._initPromise = this._init(config);
    return this._initPromise;
  }

  async _init(config) {
    // CONFIGURE -> REGISTER -> INIT_SERVICES -> INIT_MODULES -> READY
  }
}
export const platform = new Platform();
```

Lifecycle order (fixed, generic, no module knowledge inside it):
1. **CONFIGURE** — load config, nothing module-specific.
2. **REGISTER** — modules/services register themselves via `registry.add()` /
   `services.register()`. No side effects yet.
3. **INIT_MODULES** — each registered adapter's `init()` runs (see 2.6).
   Services stay lazy (`ServiceContainer#get` instantiates on first use) so
   there is no separate eager service-init pass.
4. **READY** — `bus.emit("platform:ready")`.

### 2.2 Module Registry (`platform/core/module-registry.js`)

```js
class ModuleRegistry {
  add(id, adapter) { ... }   // throws on duplicate id
  get(id) { ... }
  all() { ... }
}
```

Purely bookkeeping. No knowledge of what a module *is*.

### 2.3 Platform Context

Not a class — a plain object, generalized from the real `state` shape found
byte-identical across boden/wall/stutzen/competitor (`theme`,
`selectedScenarios`, 4 `expanded*` flags). Raw per-module CSV data (
`products/epds/impacts/pdfMap` vs `types/results` vs `rows`) stays module-
private, never hoisted into context.

```js
/**
 * @typedef {Object} PlatformContext
 * @property {"light"|"dark"} theme
 * @property {string[]} selectedScenarios
 * @property {boolean} expandedProductStage
 * @property {boolean} expandedConstruction
 * @property {boolean} expandedEndOfLife
 * @property {boolean} expandedBenefits
 */
```

Shared, not owned by any one module — Core reads/writes the uniform fields,
adapters keep their own raw data outside it.

### 2.4 Event Bus

Re-export `platform/localization/event-bus.js`'s `EventBus` class as-is. No
new event bus implementation. `platform.bus` replaces every module's private
`window.__<module>OnLangChange` global — confirmed anti-pattern present in
all 6 modules (`__bodenOnLangChange`, `__ceilingOnLangChange`, etc., each
wired manually in its `index.html` via `L10n.on("change", ...)`).

### 2.5 Service Container (`platform/core/service-container.js`)

```js
class ServiceContainer {
  register(name, factory) { ... }
  get(name) { ... }   // lazy-instantiates via factory on first get
  has(name) { ... }
}
```

Phase 2 services (`numeric`, `csv`, `localization`, `comparison`, `charts`,
`pdf`) register here one at a time. Core never imports a service directly.

### 2.6 Adapter Interface

**Corrected during architecture review.** Originally 4 required methods
(`cacheDom`/`bindEvents`/`initTheme`/`loadData`) implying a fixed call order.
Rejected: Competitor's real bootstrap has 2 extra calls
(`updateDashboardVisibility()`, `populateCompetitors()`); Raised Floor
System's own bootstrap comment says it is "not wrapped in DOMContentLoaded"
unlike the other 5. A fixed 4-call shape does not match reality.

Final shape — one opaque required method, module owns its own internal
sequence:

```js
/**
 * @typedef {Object} ModuleAdapter
 * @property {string} id
 * @property {() => Promise<void>} init        // required, opaque
 * @property {() => void} [onLangChange]        // optional
 * @property {() => object} [getState]           // optional
 * @property {() => Promise<void>} [exportPdf]    // optional
 */
```

Platform Core calls `adapter.init()` once during INIT_MODULES and does not
inspect what happens inside it.

### 2.7 Extension API (reserved for ARIA)

```js
/**
 * @typedef {Object} PlatformExtension
 * @property {string} id
 * @property {(platform: Platform) => void} install
 */
```

Not implemented in Phase 1 beyond the typedef — reserved seam, same role as
`boot.js`'s already-present-but-unused `opts.providers` seam
(`for (const key of ["theme","settings","auth"])`).

## 3. Dependency Diagram

```
                        ┌─────────────────────┐
                        │     Platform Core     │
                        │  (generic, no logic)  │
                        └──────────┬────────────┘
              ┌────────────────────┼────────────────────┐
              ▼                    ▼                     ▼
     ┌────────────────┐  ┌──────────────────┐  ┌───────────────────┐
     │ Module Registry │  │ Service Container │  │   Extension API    │
     └────────┬─────────┘  └─────────┬─────────┘  └──────────┬──────────┘
              ▼                      ▼                       ▼
     ┌────────────────┐  ┌──────────────────┐  ┌───────────────────┐
     │ Module Adapters  │  │  Shared Services  │  │  ARIA (post-Phase6)│
     │ Boden/Wall/...   │  │ numeric/csv/l10n/ │  └───────────────────┘
     │                  │  │ comparison/charts │
     │                  │  │ /pdf              │
     └────────┬─────────┘  └─────────┬─────────┘
              ▼                      ▼
        ┌────────────────────────────────┐
        │       Shared UI Components       │
        │           (Phase 4)              │
        └────────────────────────────────┘
```

Dependency direction is strictly downward/inward. Adapters and Services may
depend on Core; Core never depends on an Adapter or Service.

## 4. Extraction order (Phase 2)

`numeric` → `csv` → `localization` → `comparison` → `charts` → `pdf`.
`numeric` first: confirmed byte-identical (MD5) across all 6 modules, zero
DOM, zero dependencies — lowest-risk first extraction.

## 5. Non-goals for this document

No code in this file. No change to any existing module. No change to
environmental/LCA calculation logic (Phase 2's `numeric`/`comparison`
extractions must preserve exact existing formulas verbatim — verified via
Node vm harness against all 6 modules' real script.js before/after).
