// platform/localization/csv-language.js
// Shared CSV-language selection for every CO2 Compass module (Clean Room,
// Boden, Wall, Ceiling, Stutzen, Other - Competitor has no per-scenario/
// per-module narrative content and doesn't use this).
//
// Narrative content (scenario_info_<lang>.csv, module_info_<lang>.csv) is
// published one file per language; products/impacts data (products.csv,
// filename.csv, or each module's equivalent) stays language-independent
// and is never touched by this file. This is the ONE place "which
// language file to load" is decided - every module's script.js calls
// window.CO2Lang.activeLang() instead of each re-implementing its own
// copy (they all used to, byte-identical, before this existed).
//
// Plain classic script (no ES module syntax) so every module's index.html
// can load it with a normal <script src="..."> tag before script.js,
// exactly like every module already loads its own fetchCsv()-style
// helpers - no build step, no bundler, matches how this whole platform
// is already wired.
(function () {
  "use strict";

  /**
   * The active narrative-content language: "en" or "de". Reads
   * window.L10n.lang (the platform localization runtime each module's
   * index.html already boots via /platform/localization/boot.js).
   *
   * L10n's boot is async (an ES module promise) and can still be
   * resolving when a module's own DOMContentLoaded-triggered data load
   * runs, so window.L10n.lang may not be readable yet at that exact
   * moment. The fallback below is "de", matching platform/localization/
   * config.json's own "default": "de" - not "en". On a first-ever visit
   * (nothing in localStorage yet, detect:false so there's no other
   * signal) L10n will itself resolve to "de", so falling back to "de"
   * here means the very first fetch already requests the right file
   * instead of fetching English and then immediately re-fetching German
   * once boot catches up. Every module still re-calls its data loader
   * once boot actually resolves (see each module's L10n.on("change", ...)
   * wiring in index.html) - that self-corrects either way, this fallback
   * only decides which language loads first, and "de" is the one that
   * matches the platform's own configured default.
   * @returns {"en"|"de"}
   */
  function activeLang() {
    var lang = window.L10n && window.L10n.lang;
    return lang === "en" ? "en" : "de";
  }

  window.CO2Lang = { activeLang: activeLang };
})();
