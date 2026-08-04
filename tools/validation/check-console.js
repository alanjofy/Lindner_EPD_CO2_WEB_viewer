// TIER C — loads each page in a headless browser and reports JavaScript
// console errors / failed network requests. Covers checklist item 8.
//
// *** DO NOT RUN without explicit approval (starts a server AND a browser). ***
//
// Requires Playwright, which is NOT currently a project dependency. This script
// intentionally does NOT install anything. If Playwright is unavailable it
// prints instructions and exits without touching the application.
//
// To enable (only if you approve adding a dev-time tool, kept out of the app):
//   npm --prefix tools/validation init -y
//   npm --prefix tools/validation i -D playwright && npx playwright install chromium
const path = require("path");
const { spawn } = require("child_process");
const http = require("http");
const { ROOT, ENTRY_PAGES, MODULES } = require("./config");

let chromium;
try { ({ chromium } = require("playwright")); }
catch (_) {
  console.error("Playwright not installed — Tier C skipped (item 8 = NOT TESTED).");
  console.error("See header of this file for opt-in install steps. No files were modified.");
  process.exit(2);
}

const PORT = Number(process.env.VALIDATION_PORT || 8099);
const HOST = "127.0.0.1";

function waitForServer(retries = 40) {
  return new Promise((resolve, reject) => {
    const tryOnce = (n) => {
      http.get({ host: HOST, port: PORT, path: "/main.html" }, (r) => { r.resume(); resolve(); })
        .on("error", () => (n <= 0 ? reject(new Error("server not up")) : setTimeout(() => tryOnce(n - 1), 250)));
    };
    tryOnce(retries);
  });
}

(async () => {
  // Reuse the Tier B static server as a child process.
  const srv = spawn(process.execPath, [path.join(__dirname, "serve-only.js")], { stdio: "inherit" });
  try {
    await waitForServer();
    const pages = [...ENTRY_PAGES, ...MODULES.map((m) => m.html)];
    const browser = await chromium.launch();
    const report = [];
    for (const p of pages) {
      const page = await browser.newPage();
      const errs = [];
      page.on("console", (msg) => { if (msg.type() === "error") errs.push(msg.text()); });
      page.on("pageerror", (e) => errs.push("pageerror: " + e.message));
      page.on("requestfailed", (r) => errs.push("requestfailed: " + r.url()));
      try {
        await page.goto(`http://${HOST}:${PORT}/${p}`, { waitUntil: "networkidle", timeout: 15000 });
      } catch (e) { errs.push("navigation: " + e.message); }
      await page.close();
      report.push({ page: p, errors: errs });
    }
    await browser.close();

    console.log("# Console-Error Check (Tier C)");
    let bad = 0;
    for (const r of report) {
      if (r.errors.length) { bad++; console.log(`FAIL  ${r.page}`); r.errors.forEach((e) => console.log("      - " + e)); }
      else console.log(`PASS  ${r.page}`);
    }
    console.log(`\n${report.length - bad}/${report.length} pages had no console errors.`);
    process.exitCode = bad ? 1 : 0;
  } finally {
    srv.kill();
  }
})();
