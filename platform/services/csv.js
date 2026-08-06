// platform/services/csv.js
// Extracted from boden/wall/ceiling/stutzen/clean-room/other/competitor/
// raised-floor-system's own CSV pipelines. Only functions confirmed
// byte-identical or behaviorally identical (occurrence defaulted) across
// every module are unified. Two genuinely different variants each of
// cleanKeyText and parseCsv are kept as separate named exports rather
// than merged - forcing one version onto every module would change
// key-matching (cleanKeyText) or header-dedup (parseCsv) behavior for
// the modules that don't already do it that way.

/**
 * @param {unknown} value
 * @returns {string}
 */
export function normalizeText(value) {
  return String(value ?? "")
    .normalize("NFKC")
    .replace(/ /g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * @param {unknown} value
 * @returns {string}
 */
export function canonicalHeader(value) {
  return normalizeText(value).toLowerCase().replace(/\s+/g, "");
}

/**
 * Strips ® / ™ before matching. Matches boden/wall/ceiling/clean-room/
 * other/competitor's existing cleanKeyText.
 * @param {unknown} value
 * @returns {string}
 */
export function cleanKeyText(value) {
  return normalizeText(value)
    .toLowerCase()
    .replace(/[®™]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Does NOT strip ® / ™. Matches stutzen/raised-floor-system's existing
 * cleanKeyText - kept separate on purpose, not a bug to "fix" here.
 * @param {unknown} value
 * @returns {string}
 */
export function cleanKeyTextPlain(value) {
  return normalizeText(value).toLowerCase();
}

/**
 * @param {string} text
 * @returns {string[][]}
 */
export function csvToRows(text) {
  const rows = [];
  let row = [];
  let cell = "";
  let inQuotes = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    const next = text[i + 1];
    if (char === '"') {
      if (inQuotes && next === '"') { cell += '"'; i += 1; }
      else inQuotes = !inQuotes;
    } else if (char === "," && !inQuotes) {
      row.push(cell); cell = "";
    } else if ((char === "\n" || char === "\r") && !inQuotes) {
      if (char === "\r" && next === "\n") i += 1;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else {
      cell += char;
    }
  }
  if (cell.length || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

/**
 * Deduplicates repeated header names with __2/__3 suffixes. Matches
 * ceiling/clean-room's existing buildUniqueHeaders. Only they call this;
 * the other 6 modules' headers are assumed unique.
 * @param {string[]} rawHeaders
 * @returns {string[]}
 */
export function buildUniqueHeaders(rawHeaders) {
  const counts = {};
  return rawHeaders.map((header) => {
    const base = canonicalHeader(header);
    counts[base] = (counts[base] || 0) + 1;
    return counts[base] === 1 ? base : `${base}__${counts[base]}`;
  });
}

/**
 * Plain parse: assumes unique headers. Matches boden/wall/stutzen/
 * competitor/other/raised-floor-system's existing parseCsv.
 * @param {string} text
 * @returns {Record<string, string>[]}
 */
export function parseCsv(text) {
  const rows = csvToRows(text.replace(/^﻿/, ""));
  if (!rows.length) return [];
  const headers = rows[0].map(canonicalHeader);
  return rows
    .slice(1)
    .filter((row) => row.some((cell) => normalizeText(cell) !== ""))
    .map((row) => {
      const record = {};
      headers.forEach((header, index) => {
        record[header] = normalizeText(row[index] ?? "");
      });
      return record;
    });
}

/**
 * Parse with header deduplication. Matches ceiling/clean-room's existing
 * parseCsv.
 * @param {string} text
 * @returns {Record<string, string>[]}
 */
export function parseCsvUniqueHeaders(text) {
  const rows = csvToRows(text.replace(/^﻿/, ""));
  if (!rows.length) return [];
  const headers = buildUniqueHeaders(rows[0]);
  return rows
    .slice(1)
    .filter((row) => row.some((cell) => normalizeText(cell) !== ""))
    .map((row) => {
      const record = {};
      headers.forEach((header, index) => {
        record[header] = normalizeText(row[index] ?? "");
      });
      return record;
    });
}

/**
 * @param {string} path
 * @param {(text: string) => Record<string, string>[]} [parse]
 * @returns {Promise<Record<string, string>[]>}
 */
export async function fetchCsv(path, parse = parseCsv) {
  const response = await fetch(path);
  if (!response.ok) {
    throw new Error(`Failed to load ${path}`);
  }
  const text = await response.text();
  return parse(text);
}

/**
 * occurrence defaults to 1, matching every existing 2-arg call site
 * unchanged. Only clean-room's existing 3-arg calls use occurrence > 1.
 * @param {Record<string, string> | null | undefined} record
 * @param {string} key
 * @param {number} [occurrence]
 * @returns {string}
 */
export function field(record, key, occurrence = 1) {
  const base = canonicalHeader(key);
  const actualKey = occurrence === 1 ? base : `${base}__${occurrence}`;
  return record?.[actualKey] ?? "";
}
