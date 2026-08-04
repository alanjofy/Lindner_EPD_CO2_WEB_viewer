// Read-only validation config. Lists the pages/modules to validate.
// Paths are relative to the repository root (two levels up from this file).
const path = require("path");

const ROOT = path.resolve(__dirname, "..", "..");

// Primary entry pages (checked for HTTP 200 + reference integrity).
const ENTRY_PAGES = [
  "index.html",
  "main.html",
  "welcome/welcome.html",
  "tool/tool.html",
  "values/values.html",
];

// Product-viewer modules: each has an html page and a script that fetches CSVs.
const MODULES = [
  { name: "wall",       html: "wall/index.html",                 script: "wall/script.js" },
  { name: "ceiling",    html: "ceiling/index.html",              script: "ceiling/script.js" },
  { name: "boden",      html: "boden/index.html",                script: "boden/script.js" },
  { name: "stutzen",    html: "stutzen/index.html",              script: "stutzen/script.js" },
  { name: "raised-floor-system", html: "raised-floor-system/index.html", script: "raised-floor-system/script.js" },
  { name: "competitor", html: "competitor/competitor_index.html", script: "competitor/competitor_script.js" },
];

// Asset file extensions to verify when found referenced in HTML or CSV data.
const ASSET_EXT = ["pdf", "png", "jpg", "jpeg", "webp", "svg", "gif", "ico", "css", "js"];

module.exports = { ROOT, ENTRY_PAGES, MODULES, ASSET_EXT };
