// CO2 Compass browser audit — drives the REAL pages in a headless browser.
//
//   node tools/validation/compass-browser-audit.cjs [--pdf] [--module=boden]
//
// For every module it selects one representative real product and then:
//   * reads the values the UI actually renders,
//   * runs ARIA's retrieval stage in the page and reads the grounded facts,
//   * (with --pdf) generates the module's PDF export and saves it under
//     tools/validation/report/pdf/.
//
// It never writes to application files. Starts a loopback-only static server
// on 127.0.0.1 and closes it again.

const http = require("http");
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");

const ROOT = path.resolve(__dirname, "..", "..");
const REPORT_DIR = path.join(__dirname, "report");
const PDF_DIR = path.join(REPORT_DIR, "pdf");
const PORT = Number(process.env.AUDIT_PORT || 8123);
const BASE = `http://127.0.0.1:${PORT}`;

const args = process.argv.slice(2);
const WANT_PDF = args.includes("--pdf");
const ONLY = (args.find((a) => a.startsWith("--module=")) || "").split("=")[1] || null;

const MIME = {
  ".html": "text/html", ".js": "text/javascript", ".css": "text/css",
  ".csv": "text/csv", ".png": "image/png", ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg", ".webp": "image/webp", ".svg": "image/svg+xml",
  ".pdf": "application/pdf", ".json": "application/json", ".ico": "image/x-icon",
  ".woff2": "font/woff2", ".otf": "font/otf",
};

function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const rel = decodeURIComponent(req.url.split("?")[0]).replace(/^\/+/, "");
      const abs = path.resolve(ROOT, rel);
      if (!abs.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
      fs.stat(abs, (err, st) => {
        if (err || !st.isFile()) { res.writeHead(404); return res.end("Not found"); }
        res.writeHead(200, { "Content-Type": MIME[path.extname(abs).toLowerCase()] || "application/octet-stream" });
        fs.createReadStream(abs).pipe(res);
      });
    });
    server.listen(PORT, "127.0.0.1", () => resolve(server));
  });
}

/* ────────────────────────────────────────────────────────────────────
   Representative REAL products — one per module (see dev/PHASE_ARIA_PDF_PLAN.md)
   ──────────────────────────────────────────────────────────────────── */

const CASES = [
  {
    module: "boden", url: "/boden/index.html",
    steps: [["#floorTypeSelect", "Raised floor"], ["#productTypeSelect", "LIGNA"], ["#productVariantSelect", "LIGNA B 28 Wood-based panels for raised floor"]],
    context: "buildBodenAriaContext()",
    // Phase C issue 2: epd.csv is keyed by product type AND variant. A
    // type-only match handed every LIGNA variant the one row that has no EPD.
    probe: () => {
      const failures = [];
      const product = findSelectedRecord(state.products);
      const epd = findEpdRecord(field(product, "producttype"), field(product, "productvariant"));
      const issue = field(epd, "Issue date");
      const validTo = field(epd, "Valid to");
      const file = field(epd, "epd");
      if (!file) failures.push("selected LIGNA variant resolved no EPD document");
      if (!issue || !validTo) failures.push("selected LIGNA variant resolved no EPD dates");
      const shown = document.getElementById("issueDateValue").textContent.trim();
      if (shown !== issue) failures.push(`dashboard issue date "${shown}" != epd.csv "${issue}"`);
      return { failures, file, issue, validTo, shown };
    },
  },
  {
    module: "wall", url: "/wall/index.html",
    steps: [["#wallTypeSelect", "Glass partition walls"], ["#productSelect", "Lindner Life Stereo 125"]],
    context: "buildWallAriaContext()",
  },
  {
    module: "ceiling", url: "/ceiling/index.html",
    steps: [["#productFamilySelect", "Bandrasterdecken"], ["#productTypeSelect", "LMD-B 100"], ["#gewichtSelect", null]],
    context: "buildCeilingAriaContext()",
  },
  {
    module: "clean-room", url: "/clean-room/index.html",
    steps: [["#productFamilySelect", "Clean_room_post_cap_ceilings"], ["#productTypeSelect", "LINE_80S_typ_2"], ["#gewichtSelect", null]],
    context: "buildCleanRoomAriaContext()",
    // Phase C issue 1: scenario 2 has its own column per module (A1-A3.1 etc).
    // Reading them as duplicate-header occurrence 2 dropped A1-A3/A4/A5/C1.
    probe: () => {
      const failures = [];
      const record = findSelectedProductRecord();
      const values = {};
      ["A1-A3", "A4", "A5", "C1", "C2", "C3", "C4", "D"].forEach((key) => {
        values[key] = getScenarioModuleValue(record, key, 2);
      });
      ["A1-A3", "A4", "A5", "C1"].forEach((key) => {
        if (values[key] === null) failures.push(`scenario 2 ${key} is null - scenario-2 column not read`);
      });
      const total2 = getScenarioTotalA1C4(record, 2);
      const eolOnly = (values["C2"] || 0) + (values["C3"] || 0) + (values["C4"] || 0);
      if (!(total2 > eolOnly)) failures.push("scenario 2 A1-C4 total excludes production + construction");
      return { failures, values, total2 };
    },
  },
  {
    module: "stutzen", url: "/stutzen/index.html",
    steps: [["#classificationSelect", "Raised floor pedestals"], ["#pedestalSelect", "M1"], ["#variantSelect", "M1 15 mm"]],
    context: "buildStutzenAriaContext()",
  },
  {
    module: "other", url: "/other/index.html",
    steps: [["#productFamilySelect", "RIBline"], ["#productTypeSelect", "S1"], ["#productVariantSelect", "S1-100"]],
    context: "buildOtherAriaContext()",
    // Phase C issue 3: impacts.csv repeats "D"/"D/1"; last-occurrence-wins
    // resolved them to the trailing TODO block and wiped Module D.
    probe: () => {
      const failures = [];
      const product = findSelectedRecord(state.products);
      const impact = findSelectedRecord(state.impacts);
      const d1 = FloorEngine.getImpact(impact, 1)["D"];
      const d2 = FloorEngine.getImpact(impact, 2)["D"];
      if (d1 === null) failures.push("Module D scenario 1 is null");
      if (d2 === null) failures.push("Module D scenario 2 is null");
      // Phase C issue 6: the image cell is a TODO sentence, never a filename.
      const img = document.getElementById("productImage");
      const src = img ? img.getAttribute("src") : null;
      if (src && /todo/i.test(src)) failures.push(`image src is an authoring placeholder: ${src}`);
      return { failures, moduleD: { scenario1: d1, scenario2: d2 }, imageSrc: src };
    },
  },
  {
    module: "competitor", url: "/competitor/competitor_index.html",
    steps: [["#divisionSelect", "Floor Panels"], ["#productFamilySelect", "Raised Floor"], ["#competitorSelect", "KNAUF"], ["#productVariantSelect", "Knauf GIFAfloor DB 30 green"]],
    context: "buildCompetitorAriaContext()",
  },
  {
    module: "raised-floor-system-floor-only", url: "/raised-floor-system/index.html",
    steps: [["#floorTypeSelect", "Raised floor"], ["#productTypeSelect", "LIGNA"], ["#productVariantSelect", "LIGNA B 28 Wood-based panels for raised floor"]],
    context: "buildRaisedFloorSystemAriaContext()",
  },
  {
    module: "raised-floor-system-with-pedestal", url: "/raised-floor-system/index.html",
    steps: [
      ["#floorTypeSelect", "Raised floor"], ["#productTypeSelect", "LIGNA"], ["#productVariantSelect", "LIGNA B 28 Wood-based panels for raised floor"],
      ["#includePedestalToggle", "__check__"],
      ["#classificationSelect", "Raised floor pedestals"], ["#pedestalSelect", "M1"], ["#variantSelect", "M1 15 mm"],
    ],
    context: "buildRaisedFloorSystemAriaContext()",
  },
];

async function selectOption(page, selector, value) {
  await page.waitForSelector(selector, { timeout: 15000 });
  if (value === "__check__") {
    // The RFS toggle is a styled checkbox whose visible track intercepts
    // pointer events, so set state directly and fire the change the page
    // listens for.
    await page.$eval(selector, (el) => {
      el.checked = true;
      el.dispatchEvent(new Event("change", { bubbles: true }));
    });
  } else if (value === null) {
    // Take whatever the first real option is (weight variants are generated).
    const first = await page.$eval(selector, (el) => {
      const option = [...el.options].find((o) => o.value);
      return option ? option.value : "";
    });
    if (!first) throw new Error(`${selector} has no selectable option`);
    await page.selectOption(selector, first);
  } else {
    await page.selectOption(selector, value);
  }
  await page.waitForTimeout(250);
}

async function run() {
  fs.mkdirSync(PDF_DIR, { recursive: true });
  const server = await startServer();
  const browser = await chromium.launch();
  const rows = [];

  for (const testCase of CASES) {
    if (ONLY && !testCase.module.startsWith(ONLY)) continue;
    const context = await browser.newContext({ viewport: { width: 1600, height: 1200 }, acceptDownloads: true });
    const page = await context.newPage();
    const consoleErrors = [];
    page.on("console", (msg) => { if (msg.type() === "error") consoleErrors.push(msg.text()); });
    page.on("pageerror", (err) => consoleErrors.push(String(err.message || err)));
    const badRequests = [];
    page.on("response", (res) => { if (res.status() >= 400) badRequests.push(`${res.status()} ${res.url()}`); });

    const record = { module: testCase.module, ok: true, notes: [], consoleErrors, badRequests };
    try {
      await page.goto(BASE + testCase.url, { waitUntil: "domcontentloaded", timeout: 30000 });
      await page.waitForTimeout(2500); // CSV loads + localization boot settle
      for (const [selector, value] of testCase.steps) {
        await selectOption(page, selector, value);
      }
      await page.waitForTimeout(600);

      // 1. What the page context reports (the same object ARIA receives).
      record.pageContext = await page.evaluate(`(() => { try { return ${testCase.context}; } catch (e) { return { error: String(e) }; } })()`);

      // 2. What ARIA's retrieval stage produces for this selection.
      record.grounded = await page.evaluate(async (ctxExpr) => {
        const mod = await import("/platform/services/compass-knowledge.js");
        const CK = mod.CompassKnowledge;
        // eslint-disable-next-line no-eval
        const ctx = eval(ctxExpr);
        const selection = (ctx && (ctx.systemRef || ctx.productRef)) || null;
        const result = await CK.retrieve("Give a full LCA summary for the selected product.", {
          module: selection && selection.module ? selection.module : null,
          lang: CK.activeLang(),
          selection,
        });
        return { lang: result.lang, misses: result.misses, text: CK.format(result) };
      }, testCase.context);

      // 3. Values the UI actually renders, for the UI == ARIA comparison.
      // Every module renders its lifecycle results with the same markup:
      // .result-tile > .result-code (the EN 15804 code) + .single-value.
      record.uiValues = await page.evaluate(() => {
        const out = {};
        document.querySelectorAll(".result-tile").forEach((tile) => {
          const code = tile.querySelector(".result-code")?.textContent?.trim();
          const value = tile.querySelector(".single-value")?.textContent?.trim();
          if (code && value !== undefined) out[code] = value;
        });
        return out;
      });

      // 3b. UI == ARIA: the A1-A3 tile the page renders must equal the value
      //     ARIA's grounded facts report for the same selection.
      const uiA1A3 = record.uiValues["A1-A3"];
      // For the Raised Floor System the page renders the COMBINED value, so
      // compare against the combined block rather than the floor component.
      const groundedScope = record.grounded.text.includes("COMBINED SYSTEM VALUES:")
        ? record.grounded.text.split("COMBINED SYSTEM VALUES:")[1]
        : record.grounded.text;
      const groundedA1A3 = (groundedScope.match(/^\s*A1-A3:\s*(-?[\d.]+)/m) || [])[1];
      if (uiA1A3 !== undefined && groundedA1A3 !== undefined) {
        const same = Math.abs(Number(uiA1A3) - Number(groundedA1A3)) < 0.005;
        record.uiVsAria = { ui: uiA1A3, aria: groundedA1A3, match: same };
        if (!same) {
          record.ok = false;
          record.notes.push(`UI/ARIA mismatch on A1-A3: UI ${uiA1A3} vs ARIA ${groundedA1A3}`);
        }
      } else {
        record.uiVsAria = { ui: uiA1A3 ?? null, aria: groundedA1A3 ?? null, match: null };
        record.notes.push("A1-A3 not comparable (missing on one side)");
      }

      // 3c. Module-specific UI probes: the Phase C data-mapping fixes, checked
      //     against the page's own state rather than against the CSV, so a
      //     reader regression shows up here even if the CSV is fine.
      if (testCase.probe) {
        record.probe = await page.evaluate(testCase.probe);
        (record.probe.failures || []).forEach((message) => {
          record.ok = false;
          record.notes.push(`probe: ${message}`);
        });
      }

      // 4. PDF export — captured as a real browser download, so the page's
      //    own jsPDF save path runs exactly as it does for a user.
      if (WANT_PDF) {
        const button = await page.$("#exportPdfBtn");
        if (!button) {
          record.notes.push("no #exportPdfBtn on page");
        } else {
          const file = path.join(PDF_DIR, `${testCase.module}.pdf`);
          try {
            const [download] = await Promise.all([
              page.waitForEvent("download", { timeout: 90000 }),
              button.click(),
            ]);
            await download.saveAs(file);
            record.pdf = { filename: download.suggestedFilename(), bytes: fs.statSync(file).size, file };
          } catch (error) {
            record.ok = false;
            record.notes.push(`PDF export produced no document: ${error.message || error}`);
          }
        }
      }
    } catch (error) {
      record.ok = false;
      record.notes.push(String(error.message || error));
    }
    rows.push(record);
    console.log(`[${record.ok ? "ok" : "FAIL"}] ${testCase.module}` +
      (record.pdf ? ` -> ${path.basename(record.pdf.file)} (${record.pdf.bytes} bytes)` : "") +
      (record.notes.length ? ` :: ${record.notes.join("; ")}` : "") +
      (consoleErrors.length ? ` :: ${consoleErrors.length} console error(s)` : ""));
    await context.close();
  }

  await browser.close();
  server.close();

  fs.writeFileSync(path.join(REPORT_DIR, "compass-browser-audit.json"), JSON.stringify(rows, null, 2), "utf8");
  const failed = rows.filter((r) => !r.ok);
  console.log(`\n${rows.length} cases, ${failed.length} failed. Detail: tools/validation/report/compass-browser-audit.json`);
  process.exit(failed.length ? 1 : 0);
}

run().catch((error) => { console.error(error); process.exit(1); });
