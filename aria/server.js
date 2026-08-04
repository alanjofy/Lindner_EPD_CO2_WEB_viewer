process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";

import express from "express";
import path from "path";
import { fileURLToPath } from "url";
// ... rest of your file unchanged


const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.use(express.json());

// Serve files directly from THIS folder (aria/) — no public folder
app.use(express.static(__dirname));

// ── Your aria-proxy handler (unchanged) ──
async function ariaHandler(req, res) {
  const LLM_API_KEY = process.env.LLM_API_KEY;
  if (!LLM_API_KEY) return res.status(500).json({ error: "Server not configured (missing LLM_API_KEY)" });

  try {
    const { messages, systemPrompt } = req.body || {};
    if (!messages || !Array.isArray(messages)) {
      return res.status(400).json({ error: "Invalid request: messages required" });
    }

    const llmRes = await fetch("https://llm.ki.lindner.lan/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${LLM_API_KEY}`
      },
      body: JSON.stringify({
        model: "moonshotai/Kimi-K2.6",
        messages: [
          { role: "system", content: systemPrompt || "" },
          ...messages
        ],
        max_tokens: 1600,
        temperature: 0.6
      })
    });

    if (!llmRes.ok) {
      const err = await llmRes.json().catch(() => ({}));
      console.error("[ARIA LLM ERROR]", llmRes.status, err);   // ← add this line
      return res.status(llmRes.status).json({ error: err?.error?.message || `LLM error ${llmRes.status}` });
    }

    const data = await llmRes.json();
    const text = data.choices?.[0]?.message?.content || "No response.";
    return res.status(200).json({ text });
  } catch (err) {
    console.error("[ARIA PROXY ERROR]", err);   // ← add this line
    return res.status(500).json({ error: "Proxy error: " + (err.message || "unknown") });
  }
}

app.post("/api/aria", ariaHandler);

const PORT = 3000;
app.listen(PORT, () => console.log(`ARIA local running → http://localhost:${PORT}`));