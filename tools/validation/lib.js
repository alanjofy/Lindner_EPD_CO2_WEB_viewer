// Shared read-only helpers. This module never writes to application files.
const fs = require("fs");
const path = require("path");

const EXTERNAL = /^(https?:|data:|mailto:|tel:|javascript:|#|\/\/)/i;

// Return list of local src/href references found in an HTML file (external skipped).
function htmlRefs(htmlAbsPath) {
  const text = fs.readFileSync(htmlAbsPath, "utf8");
  const refs = new Set();
  const re = /\b(?:src|href)\s*=\s*"([^"]+)"|\b(?:src|href)\s*=\s*'([^']+)'/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    const raw = (m[1] || m[2] || "").trim();
    if (!raw || EXTERNAL.test(raw)) continue;
    refs.add(raw.split("#")[0].split("?")[0]);
  }
  return [...refs].filter(Boolean);
}

// Return CSV paths passed to fetchCsv("...") / fetch("...") inside a script file.
function scriptCsvRefs(scriptAbsPath) {
  const text = fs.readFileSync(scriptAbsPath, "utf8");
  const refs = new Set();
  const re = /(?:fetchCsv|fetch)\(\s*["'`]([^"'`]+\.csv)["'`]/g;
  let m;
  while ((m = re.exec(text)) !== null) refs.add(m[1]);
  return [...refs];
}

// Parse CSV into a flat list of field values, honoring quoted fields (so commas
// inside a quoted filename like "Raised Floor Panel, Type NORTEC L 28.pdf" stay
// as ONE field instead of being split). Minimal RFC-4180-style parser.
function parseCsvFields(text) {
  const fields = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') { cur += '"'; i++; } // escaped quote
        else inQuotes = false;
      } else cur += c;
    } else if (c === '"') {
      inQuotes = true;
    } else if (c === "," || c === "\n" || c === "\r") {
      fields.push(cur); cur = "";
    } else {
      cur += c;
    }
  }
  if (cur.length) fields.push(cur);
  return fields;
}

// Return asset filenames referenced inside a CSV (pdf/png/jpg/...), resolved at
// the field level so comma-bearing filenames are not truncated.
function csvAssetRefs(csvAbsPath, exts) {
  const text = fs.readFileSync(csvAbsPath, "utf8");
  const extRe = new RegExp("\\.(?:" + exts.join("|") + ")$", "i");
  const refs = new Set();
  for (const field of parseCsvFields(text)) {
    const v = field.trim();
    if (v && extRe.test(v) && !/^https?:/i.test(v)) refs.add(v);
  }
  return [...refs];
}

// Resolve a reference relative to the file that declared it; report existence.
function resolveAndCheck(baseFileAbs, ref) {
  const target = path.resolve(path.dirname(baseFileAbs), ref);
  return { ref, target, exists: fs.existsSync(target) };
}

function exists(absPath) {
  return fs.existsSync(absPath);
}

// Recursively index basenames (lowercased) of every file under dir.
// Used because modules build asset paths in JS by prefixing a subfolder
// (e.g. reports/<brand>/, epd/<brand>/, lca-specific/), so an asset named in
// a CSV is "present" if it exists ANYWHERE under the module folder.
function indexBasenames(dir) {
  const set = new Set();
  const walk = (d) => {
    let entries = [];
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch (_) { return; }
    for (const e of entries) {
      const full = path.join(d, e.name);
      if (e.isDirectory()) walk(full);
      else set.add(e.name.toLowerCase());
    }
  };
  walk(dir);
  return set;
}

// Resolve an asset by exact relative path, else by basename anywhere in the
// module (modules build paths in JS by prefixing a subfolder). Suffix fallback
// is a safety net for any residual partial-name cases.
function resolveAsset(baseFileAbs, ref, basenameIndex) {
  const exact = path.resolve(path.dirname(baseFileAbs), ref);
  if (fs.existsSync(exact)) return { ref, target: exact, exists: true };
  const base = path.basename(ref).toLowerCase();
  if (basenameIndex.has(base)) return { ref, target: exact, exists: true };
  // Suffix-only fallback: an indexed full name ends with a comma-truncated ref
  // (e.g. "...Raised Floor Panel, Type NORTEC L 28.pdf" ends with the truncated
  // "type nortec l 28.pdf"). Length guard avoids masking short real filenames.
  if (base.length >= 8) {
    for (const name of basenameIndex) {
      if (name.endsWith(base)) return { ref, target: exact, exists: true };
    }
  }
  return { ref, target: exact, exists: false };
}

module.exports = { htmlRefs, scriptCsvRefs, csvAssetRefs, resolveAndCheck, exists, indexBasenames, resolveAsset };
