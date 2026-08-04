// TIER B — starts a LOCAL static file server and checks every primary page
// returns HTTP 200. Covers checklist items 1 and 2.
//
// *** DO NOT RUN without explicit approval (it opens a listening socket). ***
//
// Read-only: serves files with GET only; never writes to application files.
// Uses only Node core modules (http, fs, path) — no dependencies to install.
const http = require("http");
const fs = require("fs");
const path = require("path");
const { ROOT, ENTRY_PAGES, MODULES } = require("./config");

const PORT = Number(process.env.VALIDATION_PORT || 8099);
const HOST = "127.0.0.1";

const MIME = {
  ".html": "text/html", ".js": "text/javascript", ".css": "text/css",
  ".csv": "text/csv", ".png": "image/png", ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg", ".webp": "image/webp", ".svg": "image/svg+xml",
  ".pdf": "application/pdf", ".json": "application/json", ".ico": "image/x-icon",
};

// GET-only static server rooted at the repo. Path traversal is blocked.
const server = http.createServer((req, res) => {
  if (req.method !== "GET") { res.writeHead(405); return res.end(); }
  const urlPath = decodeURIComponent(req.url.split("?")[0]);
  const rel = urlPath.replace(/^\/+/, "");
  const abs = path.resolve(ROOT, rel);
  if (!abs.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.stat(abs, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404); return res.end("Not found"); }
    res.writeHead(200, { "Content-Type": MIME[path.extname(abs).toLowerCase()] || "application/octet-stream" });
    fs.createReadStream(abs).pipe(res);
  });
});

function get(urlPath) {
  return new Promise((resolve) => {
    http.get({ host: HOST, port: PORT, path: urlPath }, (res) => {
      res.resume();
      resolve({ urlPath, code: res.statusCode });
    }).on("error", (e) => resolve({ urlPath, code: 0, error: e.message }));
  });
}

server.listen(PORT, HOST, async () => {
  const pages = [...ENTRY_PAGES, ...MODULES.map((m) => m.html)];
  const out = [];
  for (const p of pages) out.push(await get("/" + p));
  server.close();

  const fail = out.filter((r) => r.code !== 200);
  console.log(`# HTTP 200 Check (Tier B) — http://${HOST}:${PORT}`);
  for (const r of out) console.log(`${r.code === 200 ? "PASS" : "FAIL"}  ${r.code}  ${r.urlPath}${r.error ? "  (" + r.error + ")" : ""}`);
  console.log(`\n${out.length - fail.length}/${out.length} pages returned 200.`);
  process.exitCode = fail.length ? 1 : 0;
});
