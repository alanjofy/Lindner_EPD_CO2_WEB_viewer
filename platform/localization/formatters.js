// platform/localization/formatters.js
// Locale-aware formatting infrastructure — Stage 3.
//
// Thin wrappers over the native Intl family. No custom formatting algorithms,
// no external libraries. Formatter instances are lazily constructed and cached
// per {type, locale, options}. Every method is fail-soft: if Intl is missing,
// the locale/options are invalid, or the input is unusable, a sensible plain
// fallback is returned instead of throwing.
//
// DISPLAY ONLY. These wrappers never convert values (no unit/currency math) —
// e.g. `unit()` formats a number with a unit label; it does not scale it.
// LCA data therefore remains untouched.

const hasIntl = typeof Intl !== "undefined";

export class Formatters {
  /**
   * @param {string | (() => string)} locale active locale, or a getter for it
   * @param {object} [opts]
   * @param {string} [opts.currency] default ISO 4217 code (default "EUR")
   * @param {string} [opts.fallbackLocale] used when no locale resolves (default "de")
   */
  constructor(locale, opts = {}) {
    this._getLocale = typeof locale === "function" ? locale : () => locale;
    this._defaultCurrency = opts.currency || "EUR";
    this._fallbackLocale = opts.fallbackLocale || "de";
    /** @type {Map<string, Intl.NumberFormat|Intl.DateTimeFormat|Intl.RelativeTimeFormat|Intl.ListFormat|Intl.PluralRules|null>} */
    this._cache = new Map();
  }

  _locale(override) {
    return override || this._getLocale() || this._fallbackLocale;
  }

  /**
   * Lazily build + cache an Intl instance. Returns null on construction failure
   * (caller then uses its own fallback).
   */
  _instance(type, locale, options, factory) {
    const key = `${type}|${locale}|${options ? JSON.stringify(options) : ""}`;
    if (this._cache.has(key)) return this._cache.get(key);
    let inst = null;
    try {
      inst = hasIntl ? factory() : null;
    } catch {
      inst = null;
    }
    this._cache.set(key, inst);
    return inst;
  }

  // ---- numbers -------------------------------------------------------------

  /**
   * @param {number} value
   * @param {Intl.NumberFormatOptions} [options]
   * @param {string} [locale]
   * @returns {string}
   */
  number(value, options, locale) {
    const loc = this._locale(locale);
    const f = this._instance("num", loc, options, () => new Intl.NumberFormat(loc, options));
    try {
      return f ? f.format(value) : String(value);
    } catch {
      return String(value);
    }
  }

  /**
   * @param {number} value
   * @param {string} [currency] ISO 4217; defaults to constructor currency
   * @param {Intl.NumberFormatOptions} [options]
   * @param {string} [locale]
   * @returns {string}
   */
  currency(value, currency, options, locale) {
    const loc = this._locale(locale);
    const ccy = currency || this._defaultCurrency;
    const merged = { style: "currency", currency: ccy, ...options };
    const f = this._instance("cur", loc, merged, () => new Intl.NumberFormat(loc, merged));
    try {
      return f ? f.format(value) : `${value} ${ccy}`;
    } catch {
      return `${value} ${ccy}`;
    }
  }

  /**
   * Percentage. Follows Intl semantics: input is a fraction (0.25 -> "25 %").
   * @param {number} value fraction
   * @param {Intl.NumberFormatOptions} [options]
   * @param {string} [locale]
   * @returns {string}
   */
  percent(value, options, locale) {
    const loc = this._locale(locale);
    const merged = { style: "percent", ...options };
    const f = this._instance("pct", loc, merged, () => new Intl.NumberFormat(loc, merged));
    try {
      return f ? f.format(value) : `${Number(value) * 100}%`;
    } catch {
      return `${Number(value) * 100}%`;
    }
  }

  /**
   * Unit-labelled number (display only — no conversion).
   * @param {number} value
   * @param {string} unit a sanctioned Intl unit identifier, e.g. "kilogram"
   * @param {Intl.NumberFormatOptions} [options]
   * @param {string} [locale]
   * @returns {string}
   */
  unit(value, unit, options, locale) {
    const loc = this._locale(locale);
    const merged = { style: "unit", unit, ...options };
    const f = this._instance("unit", loc, merged, () => new Intl.NumberFormat(loc, merged));
    try {
      return f ? f.format(value) : `${value} ${unit}`;
    } catch {
      return `${value} ${unit}`;
    }
  }

  // ---- dates / times -------------------------------------------------------

  _toDate(value) {
    const d = value instanceof Date ? value : new Date(value);
    return isNaN(d.getTime()) ? null : d;
  }

  /**
   * @param {Date|number|string} value
   * @param {Intl.DateTimeFormatOptions} [options] default { dateStyle:"medium" }
   * @param {string} [locale]
   * @returns {string}
   */
  date(value, options, locale) {
    const loc = this._locale(locale);
    const opts = options || { dateStyle: "medium" };
    const d = this._toDate(value);
    if (!d) return String(value);
    const f = this._instance("date", loc, opts, () => new Intl.DateTimeFormat(loc, opts));
    try {
      return f ? f.format(d) : d.toISOString();
    } catch {
      return d.toISOString();
    }
  }

  /**
   * @param {Date|number|string} value
   * @param {Intl.DateTimeFormatOptions} [options] default { timeStyle:"short" }
   * @param {string} [locale]
   * @returns {string}
   */
  time(value, options, locale) {
    const loc = this._locale(locale);
    const opts = options || { timeStyle: "short" };
    const d = this._toDate(value);
    if (!d) return String(value);
    const f = this._instance("time", loc, opts, () => new Intl.DateTimeFormat(loc, opts));
    try {
      return f ? f.format(d) : d.toISOString();
    } catch {
      return d.toISOString();
    }
  }

  /**
   * @param {number} value signed amount (e.g. -3)
   * @param {Intl.RelativeTimeFormatUnit} unit e.g. "day"
   * @param {Intl.RelativeTimeFormatOptions} [options] default { numeric:"auto" }
   * @param {string} [locale]
   * @returns {string}
   */
  relativeTime(value, unit, options, locale) {
    const loc = this._locale(locale);
    const opts = options || { numeric: "auto" };
    const f = this._instance("rel", loc, opts, () => new Intl.RelativeTimeFormat(loc, opts));
    try {
      return f ? f.format(value, unit) : `${value} ${unit}`;
    } catch {
      return `${value} ${unit}`;
    }
  }

  // ---- lists / plural ------------------------------------------------------

  /**
   * @param {string[]} items
   * @param {Intl.ListFormatOptions} [options] default { style:"long", type:"conjunction" }
   * @param {string} [locale]
   * @returns {string}
   */
  list(items, options, locale) {
    const loc = this._locale(locale);
    const arr = Array.isArray(items) ? items.map(String) : [];
    const opts = options || { style: "long", type: "conjunction" };
    const f = this._instance("list", loc, opts, () => new Intl.ListFormat(loc, opts));
    try {
      return f ? f.format(arr) : arr.join(", ");
    } catch {
      return arr.join(", ");
    }
  }

  /**
   * Plural category ("zero"|"one"|"two"|"few"|"many"|"other").
   * Supports ICU-style pluralized messages in later stages.
   * @param {number} value
   * @param {Intl.PluralRulesOptions} [options]
   * @param {string} [locale]
   * @returns {string}
   */
  plural(value, options, locale) {
    const loc = this._locale(locale);
    const f = this._instance("plural", loc, options, () => new Intl.PluralRules(loc, options));
    try {
      return f ? f.select(value) : "other";
    } catch {
      return "other";
    }
  }

  /** Drop cached Intl instances (e.g. on default-currency change). */
  clear() {
    this._cache.clear();
  }
}

/**
 * Factory bound to a live locale getter.
 * @param {() => string} localeGetter
 * @param {object} [opts]
 * @returns {Formatters}
 */
export function createFormatters(localeGetter, opts) {
  return new Formatters(localeGetter, opts);
}
