// Renders the PDFs produced by compass-browser-audit.cjs to PNG pages so the
// layout can actually be looked at, and dumps each page's text layer for
// content checks. Read-only with respect to application files.
//
//   node tools/validation/pdf-render.cjs
//
// Output: tools/validation/report/pdf/<name>-p<N>.png  and  <name>.txt

const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");

const PDF_DIR = path.join(__dirname, "report", "pdf");
const PDFJS = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js";
const PDFJS_WORKER = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";

async function run() {
  const files = fs.readdirSync(PDF_DIR).filter((f) => f.endsWith(".pdf"));
  if (!files.length) {
    console.error("No PDFs found. Run: node tools/validation/compass-browser-audit.cjs --pdf");
    process.exit(1);
  }

  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
  await page.goto("about:blank");
  await page.addScriptTag({ url: PDFJS });
  await page.evaluate((worker) => {
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = worker;
  }, PDFJS_WORKER);

  for (const file of files) {
    const base = file.replace(/\.pdf$/, "");
    const bytes = fs.readFileSync(path.join(PDF_DIR, file));
    const rendered = await page.evaluate(async (data) => {
      const doc = await window.pdfjsLib.getDocument({ data: new Uint8Array(data) }).promise;
      const out = [];
      for (let i = 1; i <= doc.numPages; i += 1) {
        const pdfPage = await doc.getPage(i);
        const viewport = pdfPage.getViewport({ scale: 2 });
        const canvas = document.createElement("canvas");
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#fff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await pdfPage.render({ canvasContext: ctx, viewport }).promise;
        const text = (await pdfPage.getTextContent()).items.map((it) => it.str).join(" ");
        out.push({ png: canvas.toDataURL("image/png"), text });
      }
      return out;
    }, Array.from(bytes));

    const textParts = [];
    rendered.forEach((entry, index) => {
      fs.writeFileSync(
        path.join(PDF_DIR, `${base}-p${index + 1}.png`),
        Buffer.from(entry.png.split(",")[1], "base64")
      );
      textParts.push(`--- page ${index + 1} ---\n${entry.text}`);
    });
    fs.writeFileSync(path.join(PDF_DIR, `${base}.txt`), textParts.join("\n\n"), "utf8");
    console.log(`${base}: ${rendered.length} page(s) rendered`);
  }

  await browser.close();
}

run().catch((error) => { console.error(error); process.exit(1); });
