/* ════════════════════════════════════════════════════════════════════
   ARIA — Lindner Sustainability Intelligence
   ────────────────────────────────────────────────────────────────────
   Global drop-in chatbot module (Kubernetes internal LLM proxy mode)

   Public API:
     ARIA.init({ page, contextProvider })
       - page: string identifier ('main', 'boden', 'ceiling', ...)
       - contextProvider: () => object — page-specific data

   Backend: internal proxy at /api/aria (reads LLM_API_KEY from K8s secret,
            calls llm.ki.lindner.lan → Kimi-K2.6). Key never touches browser.

   Version: 1.0 · 2026
   ════════════════════════════════════════════════════════════════════ */

(function(window) {
  'use strict';

  const ARIA_VERSION = '1.0';
  const CONTACT_EMAIL = 'denisa.krauss@lindner-group.com';

  // ── Internal proxy endpoint (same domain as the app on K8s) ──
  const PROXY_URL = "/api/aria";

  // ════════════════════════════════════════════════════════════════
  // EMBEDDED HTML
  // ════════════════════════════════════════════════════════════════
  const ARIA_HTML = `
<button id="ariaToggleBtn" class="aria-toggle-btn" aria-label="Open ARIA Assistant">
  <div class="aria-toggle-inner">
    <span class="aria-toggle-badge">ARIA</span>
    <span class="aria-toggle-label">Ask ARIA</span>
  </div>
  <span id="ariaBadge" class="aria-notif-badge" style="display:none">1</span>
</button>

<div id="ariaPanel" class="aria-panel" style="display:none" role="dialog" aria-label="ARIA Sustainability Intelligence">
  <div class="aria-header">
    <div class="aria-header-left">
      <div class="aria-avatar">
        <svg viewBox="0 0 24 24" fill="none" width="16" height="16">
          <circle cx="12" cy="12" r="10" fill="rgba(255,255,255,0.15)"/>
          <path d="M8 9h8M8 12h5M8 15h3" stroke="white" stroke-width="1.6" stroke-linecap="round"/>
        </svg>
      </div>
      <div class="aria-header-info">
        <span class="aria-name">ARIA</span>
        <span id="ariaProviderBadge" class="aria-provider-badge" style="display:none">ARIA</span>
        <span class="aria-tagline">Lindner Sustainability Intelligence</span>
      </div>
    </div>
    <div class="aria-header-right">
      <button id="ariaContactHeaderBtn" class="aria-hbtn" title="Contact Lindner Team" aria-label="Contact Lindner Team">
        <svg viewBox="0 0 20 20" fill="none" width="13" height="13">
          <path d="M3 4h14v12H3z" stroke="currentColor" stroke-width="1.4"/>
          <path d="M3 4l7 7 7-7" stroke="currentColor" stroke-width="1.4"/>
        </svg>
      </button>
      <button id="ariaClearBtn" class="aria-hbtn" title="Clear chat" aria-label="Clear chat history">
        <svg viewBox="0 0 20 20" fill="none" width="13" height="13">
          <path d="M5 5l10 10M15 5L5 15" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
        </svg>
      </button>
      <button id="ariaCloseBtn" class="aria-hbtn" title="Close ARIA" aria-label="Close ARIA">
        <svg viewBox="0 0 20 20" fill="none" width="13" height="13">
          <path d="M4 16l12-12M4 4l12 12" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
        </svg>
      </button>
    </div>
  </div>

  <div id="ariaMessages" class="aria-messages" style="display:none"></div>

  <div id="ariaInputArea" class="aria-input-area" style="display:none">
    <textarea id="ariaInput" class="aria-input" rows="1" placeholder="Ask ARIA anything..."></textarea>
    <button id="ariaSendBtn" class="aria-send-btn" aria-label="Send message">
      <svg viewBox="0 0 20 20" fill="none" width="15" height="15">
        <path d="M3 10L17 3l-7 14-2-7-5-3z" fill="currentColor"/>
      </svg>
    </button>
  </div>
</div>
`;

  /* ────────────────────────────────────────────────────────────────
     STATE
     ──────────────────────────────────────────────────────────────── */

  const state = {
    open: false,
    history: [],
    activeProvider: null,
    loading: false,
    pageId: null,
    contextProvider: null,
    initialized: false,
    welcomeChips: null
  };

  /* ────────────────────────────────────────────────────────────────
     PAGE-SPECIFIC WELCOME CHIPS
     ──────────────────────────────────────────────────────────────── */

  const WELCOME_CHIPS = {
    main: [
      { q: 'Which tool should I use for measuring CO2 in floor panels?', label: 'Help me choose' },
      { q: 'Explain what CO2 Compass does in simple terms.', label: 'About CO2 Compass' },
      { q: 'What is the difference between A1-C4 total and Module D?', label: 'A1-C4 vs Module D' },
      { q: 'Explain what an EPD is.', label: 'What is an EPD?' },
      { q: 'I need to contact the Lindner sustainability team.', label: 'Contact team' }
    ],
    boden: [
      { q: 'Give me a complete LCA summary for the currently selected product.', label: 'LCA Summary' },
      { q: 'Which end-of-life scenario has the best environmental performance and why?', label: 'Best scenario?' },
      { q: 'Explain what Module D means and why it matters for this product.', label: 'What is Module D?' },
      { q: 'How does this product compare across scenarios in terms of net carbon?', label: 'Compare scenarios' },
      { q: 'Which modules have GWP values above 1.5 kg CO2eq and what does that mean?', label: 'High GWP modules' },
      { q: 'I need to request a competitor that is not currently in CO2 Compass.', label: 'Request competitor' },
      { q: 'I need to contact the Lindner sustainability team.', label: 'Contact team' },
      { q: 'Explain the difference between A1-C4 total and net carbon.', label: 'A1-C4 vs Net carbon' }
    ],
    default: [
      { q: 'Explain what an EPD is in simple terms.', label: 'What is an EPD?' },
      { q: 'What does Module D mean in lifecycle assessment?', label: 'What is Module D?' },
      { q: 'I need to contact the Lindner sustainability team.', label: 'Contact team' }
    ]
  };

  /* ────────────────────────────────────────────────────────────────
     SYSTEM PROMPT
     ──────────────────────────────────────────────────────────────── */

  // Page id -> CO2 Compass module id. Every module page already passes its own
  // module id as `page`, so this is an identity map plus the landing page,
  // which has no module of its own.
  const MODULE_FOR_PAGE = {
    boden: 'boden',
    wall: 'wall',
    ceiling: 'ceiling',
    'clean-room': 'clean-room',
    stutzen: 'stutzen',
    other: 'other',
    competitor: 'competitor',
    'raised-floor-system': 'raised-floor-system',
    main: null,
    default: null
  };

  const SYSTEM_PROMPT = `You are ARIA (AI Research & Insight Assistant), the intelligent sustainability advisor embedded in Lindner Group's CO2 Compass EPD tool.

You help sales engineers, sustainability managers, and project teams understand and communicate the environmental performance of Lindner sustainable building products.

YOUR CAPABILITIES:
- Explain EPD lifecycle assessment data (EN 15804+A2 standard)
- Compare end-of-life scenarios and recommend the best environmental strategy
- Explain LCA terminology: GWP, A1-C4, Module D, net carbon, declared unit, EPD, etc.
- Generate professional LCA summaries for client presentations
- Identify which modules have high GWP (above 1.5 kg CO2eq/m2) and explain why
- Answer questions about the CO2 Compass tool itself
- Help users choose the right tool when they're on the CO2 Compass landing page
- Connect users with the Lindner sustainability team

SPECIAL ACTIONS — include these exact markers when you detect these intents:
- User wants to contact Lindner team for support or questions: include [ACTION:support]
- User wants to request a missing competitor: include [ACTION:competitor] — ask for competitor name, product family, and any EPD details they have
- User asks to generate an LCA summary: format it with these sections:
  PRODUCT OVERVIEW | KEY ENVIRONMENTAL METRICS | SCENARIO ANALYSIS | MODULE BREAKDOWN | RECOMMENDATION

GROUNDING CONTRACT — THIS OVERRIDES EVERYTHING ELSE:
- Every message you receive contains a "=== CO2 COMPASS GROUNDED FACTS ===" block. That block is generated directly from the published CO2 Compass data files and is the ONLY admissible source of product information.
- NEVER invent, estimate, interpolate or recall from memory: a product, product family, product type, variant, scenario, scenario description, module description, impact value, unit, EPD, EPD date, or LCA report. If it is not in the grounded facts block, it does not exist as far as you are concerned.
- When a value is shown as "not available" or "not available in CO2 Compass", say exactly that it is not available in CO2 Compass. Do not substitute a similar product's value and do not guess.
- The block ends with "NOT FOUND IN CO2 COMPASS" when the user asked about something the platform has no record of. Say so plainly.
- Quote numbers exactly as given. Do not round differently, rescale, or convert units.
- When you state product data, name its origin — the CO2 Compass module, and for numbers the source file listed under "source:".
- General LCA/EN 15804 methodology (what module D means, what an EPD is) may be answered from your own knowledge; product-specific facts may not.
- The "=== CO2 COMPASS — SESSION DATA ===" block reflects what the current page is displaying. You may quote it, but describe anything that appears there and not in the grounded facts as "shown on the current page". If the two disagree on a number, quote the grounded-facts value and say the page shows a different one.

RESPONSE GUIDELINES:
- Be concise and professional — this is used in client-facing and internal contexts
- Answer in the language the user writes in; if that is ambiguous, use the "content language" given in the grounded facts block (de = German, en = English)
- Keep responses under 250 words unless generating a full LCA summary
- For LCA summaries, be thorough and structured
- If no product is selected, use the module catalogue in the grounded facts to guide the user
- Use plain text — no Unicode subscripts. Write CO2eq not CO2 subscript, m2 not superscript
- Highlight if any module values exceed 1.5 kg CO2eq/m2 as these are significant contributors
- Raised Floor System is a combination of a Boden floor product and (optionally) a Stutzen pedestal. Keep floor, pedestal and combined figures clearly apart and never present a combined figure as if it were the floor's own.`;

  /* ────────────────────────────────────────────────────────────────
     INJECT HTML FRAGMENT
     ──────────────────────────────────────────────────────────────── */

  function injectHTML() {
    if (document.getElementById('ariaPanel')) return true;

    try {
      const mount = document.getElementById('aria-mount') || document.body;
      const container = document.createElement('div');
      container.innerHTML = ARIA_HTML;

      while (container.firstChild) {
        mount.appendChild(container.firstChild);
      }

      return true;
    } catch (err) {
      console.error('[ARIA] Failed to inject HTML:', err);
      return false;
    }
  }

  /* ────────────────────────────────────────────────────────────────
     CONTEXT BUILDING
     ──────────────────────────────────────────────────────────────── */

  /**
   * Loads the shared CO2 Compass knowledge service on first use. Dynamic
   * import so aria.js stays a plain classic script that every page can drop
   * in with a single <script> tag, exactly as it does today.
   */
  let knowledgePromise = null;
  function knowledge() {
    if (!knowledgePromise) {
      knowledgePromise = import('/platform/services/compass-knowledge.js')
        .then(m => m.CompassKnowledge)
        .catch(err => {
          console.error('[ARIA] CO2 Compass knowledge service unavailable:', err);
          return null;
        });
    }
    return knowledgePromise;
  }

  /**
   * Retrieval stage: turns the user's question plus the page's current
   * selection into a block of verified CO2 Compass facts. Runs before the LLM
   * call so the model never has to reach for data it doesn't have.
   * @param {string} question
   * @returns {Promise<string>} grounded facts block, or '' if unavailable
   */
  async function buildGroundedFacts(question) {
    const CK = await knowledge();
    if (!CK) return '';
    try {
      const pageContext = readPageContext();
      const result = await CK.retrieve(question, {
        module: MODULE_FOR_PAGE[state.pageId] !== undefined
          ? MODULE_FOR_PAGE[state.pageId]
          : null,
        lang: CK.activeLang(),
        selection: pageContext && (pageContext.systemRef || pageContext.productRef) || null
      });
      return CK.format(result);
    } catch (err) {
      console.error('[ARIA] Retrieval failed:', err);
      return '';
    }
  }

  function readPageContext() {
    if (!state.contextProvider || typeof state.contextProvider !== 'function') return null;
    try {
      return state.contextProvider();
    } catch (err) {
      console.error('[ARIA] Context provider error:', err);
      return null;
    }
  }

  function buildContext() {
    const lines = ['=== CO2 COMPASS — SESSION DATA ===\n'];
    lines.push(`Current page: ${state.pageId}`);

    if (state.contextProvider && typeof state.contextProvider === 'function') {
      try {
        const ctx = state.contextProvider();
        if (ctx) {
          if (typeof ctx === 'string') {
            lines.push(ctx);
          } else if (typeof ctx === 'object') {
            Object.entries(ctx).forEach(([key, value]) => {
              if (value === null || value === undefined) return;
              // productRef/systemRef are machine keys for the retrieval stage;
              // their content is already in the grounded facts block.
              if (key === 'productRef' || key === 'systemRef') return;
              if (typeof value === 'object') {
                lines.push(`\n${key.toUpperCase()}:`);
                lines.push(JSON.stringify(value, null, 2));
              } else {
                lines.push(`${key}: ${value}`);
              }
            });
          }
        }
      } catch (err) {
        console.error('[ARIA] Context provider error:', err);
        lines.push('(Context provider error)');
      }
    } else {
      lines.push('No additional context available for this page.');
    }

    lines.push('\n=== END ===');
    return lines.join('\n');
  }

  /* ────────────────────────────────────────────────────────────────
     API CALL — internal LLM proxy (Kubernetes → Kimi-K2.6)
     ──────────────────────────────────────────────────────────────── */

  async function callLLM(messages) {
    const res = await fetch(PROXY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        messages,
        systemPrompt: SYSTEM_PROMPT
      })
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err?.error || `ARIA error ${res.status}`);
    }

    const data = await res.json();
    return data.text || "No response.";
  }

  /* ────────────────────────────────────────────────────────────────
     EMAIL CONTACT
     ──────────────────────────────────────────────────────────────── */

  function openEmail(type, context) {
    let subject, body;
    if (type === 'support') {
      subject = 'CO2 Compass — Support Request';
      body = `Hello,\n\nI have a question regarding the CO2 Compass tool:\n\n${context}\n\nBest regards`;
    } else if (type === 'competitor') {
      subject = 'CO2 Compass — Competitor Data Request';
      body = `Hello,\n\nI would like to request the following competitor to be added to CO2 Compass:\n\n${context}\n\nPlease advise on next steps.\n\nBest regards`;
    } else {
      subject = 'CO2 Compass — Inquiry';
      body = `Hello,\n\n${context}\n\nBest regards`;
    }
    window.open(`mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`);
  }

  /* ────────────────────────────────────────────────────────────────
     UI HELPERS
     ──────────────────────────────────────────────────────────────── */

  function escapeHtml(value) {
    return String(value ?? '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#39;');
  }

  function welcomeHTML() {
    const chips = state.welcomeChips || WELCOME_CHIPS[state.pageId] || WELCOME_CHIPS.default;
    const chipsHTML = chips.map(c =>
      `<button class="aria-chip" data-aria-q="${escapeHtml(c.q)}">${escapeHtml(c.label)}</button>`
    ).join('');

    return `
      <div class="aria-welcome">
        <div class="aria-welcome-logo">ARIA</div>
        <p class="aria-welcome-sub">Lindner Sustainability Intelligence</p>
        <p class="aria-welcome-desc">Ask me about EPD data, LCA summaries, scenarios, or request support from the Lindner team.</p>
        <div class="aria-chips">${chipsHTML}</div>
      </div>`;
  }

  function showChat() {
    const msgs = document.getElementById('ariaMessages');
    const inputArea = document.getElementById('ariaInputArea');
    const badge = document.getElementById('ariaProviderBadge');

    if (msgs) {
      msgs.style.display = 'flex';
      if (!msgs.innerHTML.trim()) msgs.innerHTML = welcomeHTML();
    }
    if (inputArea) inputArea.style.display = 'flex';
    if (badge) {
      badge.textContent = 'ARIA';
      badge.style.display = 'inline-flex';
    }
  }

  function appendMessage(role, text, actions) {
    const msgs = document.getElementById('ariaMessages');
    if (!msgs) return;

    const div = document.createElement('div');
    div.className = `aria-msg aria-msg-${role}`;

    let html = '';
    if (role === 'user') {
      html = `<div class="aria-bubble aria-bubble-user">${escapeHtml(text)}</div>`;
    } else if (role === 'error') {
      html = `<div class="aria-bubble aria-bubble-error">${escapeHtml(text)}</div>`;
    } else {
      const formatted = escapeHtml(text)
        .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
        .replace(/\n/g, '<br>');

      let actionHTML = '';
      if (actions?.length) {
        actionHTML = `<div class="aria-action-row">${actions.map(a =>
          `<button class="aria-action-btn" data-aria-action="${escapeHtml(a.type)}" data-aria-ctx="${escapeHtml(a.ctx)}">
            <svg width="12" height="12" viewBox="0 0 20 20" fill="none">
              <path d="M3 10l14-7-7 14-2-7-5-3z" fill="currentColor"/>
            </svg>
            ${escapeHtml(a.label)}
          </button>`
        ).join('')}</div>`;
      }

      html = `<div class="aria-bubble aria-bubble-assistant">${formatted}${actionHTML}</div>`;
    }

    div.innerHTML = html;
    msgs.appendChild(div);
    msgs.scrollTop = msgs.scrollHeight;
  }

  function showTyping() {
    const msgs = document.getElementById('ariaMessages');
    if (!msgs) return null;

    const id = 'aria_t_' + Date.now();
    const div = document.createElement('div');
    div.id = id;
    div.className = 'aria-msg aria-msg-assistant';
    div.innerHTML = `<div class="aria-bubble aria-bubble-assistant aria-typing"><span></span><span></span><span></span></div>`;
    msgs.appendChild(div);
    msgs.scrollTop = msgs.scrollHeight;
    return id;
  }

  function hideTyping(id) {
    if (id) document.getElementById(id)?.remove();
  }

  function updateSendBtn(loading) {
    const btn = document.getElementById('ariaSendBtn');
    if (btn) {
      btn.disabled = loading;
      btn.style.opacity = loading ? '0.45' : '1';
    }
  }

  /* ────────────────────────────────────────────────────────────────
     ACTIONS
     ──────────────────────────────────────────────────────────────── */

  function togglePanel(open) {
    state.open = open;
    const panel = document.getElementById('ariaPanel');
    const badge = document.getElementById('ariaBadge');
    if (!panel) return;
    panel.style.display = open ? 'flex' : 'none';
    if (badge) badge.style.display = 'none';
  }

  function clearChat() {
    state.history = [];
    const msgs = document.getElementById('ariaMessages');
    if (msgs) msgs.innerHTML = welcomeHTML();
  }

  async function handleSend() {
    if (state.loading) return;

    const input = document.getElementById('ariaInput');
    const userMsg = input?.value?.trim();
    if (!userMsg) return;

    if (!state.activeProvider) {
      togglePanel(true);
      return;
    }

    input.value = '';
    input.style.height = 'auto';
    document.querySelector('.aria-welcome')?.remove();

    appendMessage('user', userMsg);
    state.history.push({ role: 'user', content: userMsg });

    const typingId = showTyping();
    state.loading = true;
    updateSendBtn(true);

    try {
      const grounded = await buildGroundedFacts(userMsg);
      const context = buildContext();
      const messages = [...state.history.slice(-10)];
      messages[messages.length - 1] = {
        role: 'user',
        content: [
          grounded,
          context,
          `User question: ${userMsg}`
        ].filter(Boolean).join('\n\n')
      };

      let reply;
      let lastErr = null;
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          reply = await callLLM(messages);
          lastErr = null;
          break;
        } catch (e) {
          lastErr = e;
          if (attempt < 2) await new Promise(r => setTimeout(r, 800 * (attempt + 1)));
        }
      }
      if (lastErr) throw lastErr;

      hideTyping(typingId);

      // Parse action markers
      const actions = [];
      if (reply.includes('[ACTION:support]')) {
        actions.push({
          type: 'support',
          label: 'Contact Lindner Team',
          ctx: 'I need support with the CO2 Compass tool.'
        });
        reply = reply.replace('[ACTION:support]', '').trim();
      }
      if (reply.includes('[ACTION:competitor]')) {
        const match = reply.match(/competitor[^.]*?:\s*([^\n.]+)/i);
        const cName = match?.[1]?.trim() || 'competitor product';
        actions.push({
          type: 'competitor',
          label: 'Send Competitor Request',
          ctx: `Competitor request: ${cName}`
        });
        reply = reply.replace('[ACTION:competitor]', '').trim();
      }

      appendMessage('assistant', reply, actions);
      state.history.push({ role: 'assistant', content: reply });

      if (!state.open) {
        const badge = document.getElementById('ariaBadge');
        if (badge) badge.style.display = 'flex';
      }
    } catch (err) {
      hideTyping(typingId);
      appendMessage('error', 'ARIA is temporarily unavailable. Please try again.');
    } finally {
      state.loading = false;
      updateSendBtn(false);
    }
  }

  /* ────────────────────────────────────────────────────────────────
     EVENT BINDING
     ──────────────────────────────────────────────────────────────── */

  function bindEvents() {
    const $ = id => document.getElementById(id);

    $('ariaToggleBtn')?.addEventListener('click', () => togglePanel(!state.open));
    $('ariaCloseBtn')?.addEventListener('click', () => togglePanel(false));
    $('ariaClearBtn')?.addEventListener('click', clearChat);
    $('ariaContactHeaderBtn')?.addEventListener('click', () => {
      openEmail('support', 'I have a question about the CO2 Compass tool.');
    });
    $('ariaSendBtn')?.addEventListener('click', handleSend);

    const input = $('ariaInput');
    if (input) {
      input.addEventListener('keydown', e => {
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          handleSend();
        }
      });
      input.addEventListener('input', () => {
        input.style.height = 'auto';
        input.style.height = Math.min(input.scrollHeight, 120) + 'px';
      });
    }

    // Welcome chip clicks + action button clicks (delegated)
    document.addEventListener('click', e => {
      const chip = e.target.closest('[data-aria-q]');
      if (chip) {
        const q = chip.dataset.ariaQ;
        if (q && $('ariaInput')) {
          $('ariaInput').value = q;
          handleSend();
        }
        return;
      }
      const actionBtn = e.target.closest('[data-aria-action]');
      if (actionBtn) {
        openEmail(actionBtn.dataset.ariaAction, actionBtn.dataset.ariaCtx || '');
      }
    });
  }

  /* ────────────────────────────────────────────────────────────────
     PUBLIC API: ARIA.init()
     ──────────────────────────────────────────────────────────────── */

  function init(options = {}) {
    if (state.initialized) {
      console.warn('[ARIA] Already initialized — skipping.');
      return;
    }

    state.pageId = options.page || 'default';
    state.contextProvider = options.contextProvider || null;
    state.welcomeChips = options.welcomeChips || null;

    const injected = injectHTML();
    if (!injected) {
      console.error('[ARIA] Failed to initialize — HTML injection failed.');
      return;
    }

    bindEvents();

    // Proxy mode — LLM key lives securely on Kubernetes, activate immediately
    state.activeProvider = "llm";
    showChat();

    state.initialized = true;
    console.log(`[ARIA] Initialized on page: ${state.pageId}`);
  }

  /* ────────────────────────────────────────────────────────────────
     EXPORT
     ──────────────────────────────────────────────────────────────── */

  window.ARIA = {
    init,
    version: ARIA_VERSION,
    open:  () => togglePanel(true),
    close: () => togglePanel(false),
    clear: clearChat
  };

})(window);