// platform/version-center/runtime-probe.js
// Live/observed data for the Version Center — computed in-browser at load
// time, never written to a file. Complements the immutable release JSON
// archive (declared data) with "what's actually running right now."
//
// Three signals, on purpose, no more:
//   - environment   : hostname matched against data/environments.json
//   - language      : read from the already-running L10n runtime
//   - connectivity  : per app, only for apps with a registry.json healthCheckUrl
//
// No polling. Call probe() once on load and again only on an explicit
// user-triggered refresh — a dashboard for release cadence, not a monitor.

/**
 * @param {{pattern: string, label: {en: string, de: string}}[]} environments
 * @param {string} hostname
 */
export function detectEnvironment(environments, hostname) {
  const match =
    environments.find((e) => e.pattern !== "*" && hostname === e.pattern) ||
    environments.find((e) => e.pattern === "*");
  return match ? match.label : { en: "Unknown", de: "Unbekannt" };
}

/**
 * Cross-origin "is it up" ping. Mirrors servicehubloading.html's own
 * readiness check: a no-cors fetch can't be read (opaque response), but
 * resolving vs. rejecting still tells us whether a server answered at all,
 * with zero CORS configuration required on the target.
 * @param {string} url
 * @returns {Promise<boolean>}
 */
function pingNoCors(url) {
  return fetch(url, { mode: "no-cors", cache: "no-store" })
    .then(() => true)
    .catch(() => false);
}

/**
 * Check connectivity for every registry entry that declares a healthCheckUrl.
 * Entries with healthCheckUrl === null resolve to null ("not applicable" —
 * a static tool with no backend, not a failed check).
 * @param {Record<string, {healthCheckUrl: string|null}>} registry
 * @returns {Promise<Record<string, boolean|null>>}
 */
export async function checkConnectivity(registry) {
  const entries = Object.entries(registry);
  const results = await Promise.all(
    entries.map(async ([id, app]) => {
      if (!app.healthCheckUrl) return [id, null];
      const ok = await pingNoCors(app.healthCheckUrl);
      return [id, ok];
    })
  );
  return Object.fromEntries(results);
}

/**
 * Run the full live probe.
 * @param {object} opts
 * @param {{pattern:string,label:{en:string,de:string}}[]} opts.environments
 * @param {Record<string, {healthCheckUrl: string|null}>} opts.registry
 * @param {string} opts.lang current active language
 * @returns {Promise<{environment:{en:string,de:string}, language:string, connectivity: Record<string, boolean|null>}>}
 */
export async function probeRuntime({ environments, registry, lang }) {
  const environment = detectEnvironment(environments, window.location.hostname);
  const connectivity = await checkConnectivity(registry);
  return { environment, language: lang, connectivity };
}
