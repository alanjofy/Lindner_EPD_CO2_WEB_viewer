// Persistent GET-only static server used by Tier C. Read-only; no app writes.
// *** DO NOT RUN without approval (opens a listening socket). ***
// Runs until killed. Only Node core modules used.
const http = require("http");
const fs = require("fs");
const path = require("path");
const { ROOT } = require("./config");

const PORT = Number(process.env.VALIDATION_PORT || 8099);
const HOST = "127.0.0.1";
const MIME = {
  ".html": "text/html", ".js": "text/javascript", ".css": "text/css",
  ".csv": "text/csv", ".png": "image/png", ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg", ".webp": "image/webp", ".svg": "image/svg+xml",
  ".pdf": "application/pdf", ".json": "application/json", ".ico": "image/x-icon",
};

http.createServer((req, res) => {
  if (req.method !== "GET") { res.writeHead(405); return res.end(); }
  const rel = decodeURIComponent(req.url.split("?")[0]).replace(/^\/+/, "");
  const abs = path.resolve(ROOT, rel);
  if (!abs.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.stat(abs, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404); return res.end("Not found"); }
    res.writeHead(200, { "Content-Type": MIME[path.extname(abs).toLowerCase()] || "application/octet-stream" });
    fs.createReadStream(abs).pipe(res);
  });
}).listen(PORT, HOST, () => console.log(`serve-only: http://${HOST}:${PORT} (root=${ROOT})`));
