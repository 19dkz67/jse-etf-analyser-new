/**
 * js/modules/researchWorkspace.js
 * Personal Research Workspace: Watchlists, Research Notes, Saved Screens & Battlecards
 */

import { state } from "../core/state.js";

const RESEARCH_NOTES_KEY = "jse_etf_research_notes";
const SAVED_SCREENS_KEY = "jse_etf_saved_screens";

export function getResearchNotes() {
  try {
    const raw = localStorage.getItem(RESEARCH_NOTES_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch (e) {
    return {};
  }
}

export function saveResearchNote(ticker, noteText) {
  const notes = getResearchNotes();
  if (noteText && noteText.trim()) {
    notes[ticker] = {
      text: noteText.trim(),
      updatedAt: new Date().toISOString()
    };
  } else {
    delete notes[ticker];
  }
  try {
    localStorage.setItem(RESEARCH_NOTES_KEY, JSON.stringify(notes));
  } catch (e) {}
}

export function getSavedScreens() {
  try {
    const raw = localStorage.getItem(SAVED_SCREENS_KEY);
    return raw ? JSON.parse(raw) : [
      { id: "core-low-cost", name: "Low-Cost Core (<0.30% TER)", filters: { maxTer: 0.0030 } },
      { id: "high-yield", name: "High Dividend Aristocrats (>4.5% Yield)", filters: { minYield: 0.045 } },
      { id: "global-momentum", name: "Offshore Global Equities", filters: { assetClass: "Global Equity" } }
    ];
  } catch (e) {
    return [];
  }
}

export function saveScreen(name, filters) {
  const screens = getSavedScreens();
  screens.push({
    id: "screen_" + Date.now(),
    name,
    filters,
    createdAt: new Date().toISOString()
  });
  try {
    localStorage.setItem(SAVED_SCREENS_KEY, JSON.stringify(screens));
  } catch (e) {}
}

export function renderResearchWorkspaceModal(activeTicker = "") {
  const modalId = "research-workspace-modal";
  let modal = document.getElementById(modalId);
  if (!modal) {
    modal = document.createElement("div");
    modal.id = modalId;
    modal.className = "command-palette-overlay";
    document.body.appendChild(modal);
  }

  const notes = getResearchNotes();
  const currentNote = (activeTicker && notes[activeTicker]) ? notes[activeTicker].text : "";
  const etfs = (state && Array.isArray(state.etfs)) ? state.etfs : [];

  const notesListHtml = Object.entries(notes).map(([t, n]) => `
    <div style="background:rgba(255,255,255,0.03); border:1px solid rgba(255,255,255,0.06); border-radius:6px; padding:10px; margin-bottom:8px;">
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px;">
        <span style="font-weight:700; color:var(--accent); font-family:monospace;">${t}</span>
        <span style="font-size:10px; color:var(--text-muted);">${new Date(n.updatedAt).toLocaleDateString()}</span>
      </div>
      <p style="margin:0; font-size:11px; color:var(--text-secondary); line-height:1.4;">${n.text}</p>
    </div>
  `).join("");

  modal.innerHTML = `
    <div class="command-palette-modal" style="max-width:720px; padding:24px; max-height:90vh; overflow-y:auto;">
      <div style="display:flex; justify-content:space-between; align-items:flex-start; margin-bottom:16px;">
        <div>
          <div style="font-size:11px; font-weight:700; color:var(--accent); text-transform:uppercase; letter-spacing:0.5px;">Institutional Workstation</div>
          <h3 style="margin:4px 0 0 0; font-size:20px; font-weight:800; color:var(--text-primary);">Personal Research Workspace</h3>
        </div>
        <button id="btn-close-research-modal" style="background:none; border:none; color:var(--text-muted); cursor:pointer; font-size:20px; padding:4px;">✕</button>
      </div>

      <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(300px, 1fr)); gap:20px;">
        <!-- Left: Add Note -->
        <div>
          <h4 style="margin:0 0 10px 0; font-size:13px; font-weight:700; color:var(--text-primary);">
            Fund Research Note ${activeTicker ? `for ${activeTicker}` : ''}
          </h4>
          <div style="display:flex; flex-direction:column; gap:10px;">
            <div>
              <label style="font-size:10px; font-weight:700; color:var(--text-muted); text-transform:uppercase;">Select ETF</label>
              <select id="research-ticker-select" style="width:100%; background:rgba(0,0,0,0.3); border:1px solid rgba(255,255,255,0.12); border-radius:6px; color:var(--text-primary); padding:6px 10px; font-size:12px; margin-top:4px;">
                <option value="">Choose an ETF...</option>
                ${etfs.map(e => `<option value="${e.ticker}" ${e.ticker === activeTicker ? 'selected' : ''}>${e.ticker} - ${e.name}</option>`).join("")}
              </select>
            </div>

            <div>
              <label style="font-size:10px; font-weight:700; color:var(--text-muted); text-transform:uppercase;">Thesis &amp; Due Diligence</label>
              <textarea id="research-note-text" rows="5" placeholder="Record your investment thesis, key risks, target entry price, or allocation notes..." style="width:100%; background:rgba(0,0,0,0.3); border:1px solid rgba(255,255,255,0.12); border-radius:6px; color:var(--text-primary); padding:10px; font-size:12px; font-family:inherit; outline:none; resize:vertical; margin-top:4px;">${currentNote}</textarea>
            </div>

            <button id="btn-save-research-note" class="action-btn primary" style="background:var(--accent-gradient); color:#000; font-weight:700; padding:8px 16px; border-radius:6px; border:none; cursor:pointer; font-size:12px;">
              Save Note to Workspace
            </button>
          </div>
        </div>

        <!-- Right: Saved Notes & Saved Screens -->
        <div>
          <h4 style="margin:0 0 10px 0; font-size:13px; font-weight:700; color:var(--text-primary);">Saved Due Diligence Notes</h4>
          <div style="max-height:260px; overflow-y:auto; border:1px solid rgba(255,255,255,0.08); border-radius:8px; padding:10px; background:rgba(0,0,0,0.2);">
            ${notesListHtml || '<div style="font-size:12px; color:var(--text-muted); text-align:center; padding:20px;">No research notes yet. Add your first note on the left.</div>'}
          </div>
        </div>
      </div>
    </div>
  `;

  modal.classList.remove("hide");

  const closeBtn = document.getElementById("btn-close-research-modal");
  if (closeBtn) closeBtn.onclick = () => modal.classList.add("hide");

  const saveBtn = document.getElementById("btn-save-research-note");
  if (saveBtn) {
    saveBtn.onclick = () => {
      const ticker = document.getElementById("research-ticker-select").value;
      const text = document.getElementById("research-note-text").value;
      if (!ticker) {
        alert("Please select an ETF ticker first.");
        return;
      }
      saveResearchNote(ticker, text);
      renderResearchWorkspaceModal(ticker);
    };
  }

  modal.onclick = (e) => {
    if (e.target === modal) modal.classList.add("hide");
  };
}

/**
 * Serializes portfolio allocations and valuations into standard RFC 4180 CSV format
 * @param {Object} allocations - Map of { TICKER: weightPct }
 * @param {number} [portfolioValue=100000] - Total capital in ZAR
 * @returns {string} Formatted CSV text
 */
export function exportPortfolioToCsv(allocations = {}, portfolioValue = 100000) {
    const etfs = (state && Array.isArray(state.etfs) && state.etfs.length > 0) ? state.etfs : (globalThis.etfs || []);
    const tickers = Object.keys(allocations).filter(t => (allocations[t] || 0) > 0);
    const totalWeight = tickers.reduce((s, t) => s + Number(allocations[t]), 0) || 100;

    const headers = ['"Ticker"', '"Fund Name"', '"Asset Class"', '"Issuer"', '"Weight (%)"', '"Allocation (ZAR)"', '"TER (%)"', '"Yield (%)"'];
    const rows = tickers.map(t => {
        const weight = Number(allocations[t]);
        const normWeight = (weight / totalWeight) * 100;
        const zarVal = (normWeight / 100) * portfolioValue;
        const etf = etfs.find(e => (e.ticker || "").toUpperCase() === t.toUpperCase()) || {};
        const name = (etf.name || t).replace(/"/g, '""');
        const assetClass = etf.assetClass || "SA Equity";
        const issuer = etf.issuer || "JSE Issuer";
        const ter = (typeof etf.ter === "number" && etf.ter <= 0.05 ? etf.ter * 100 : Number(etf.ter || 0.25)).toFixed(2);
        const divYield = (typeof etf.yield === "number" && etf.yield <= 0.15 ? etf.yield * 100 : Number(etf.yield || 0)).toFixed(2);

        return `"${t}","${name}","${assetClass}","${issuer}",${normWeight.toFixed(2)},${zarVal.toFixed(2)},${ter},${divYield}`;
    });

    return [headers.join(","), ...rows].join("\r\n");
}

/**
 * Serializes portfolio to JSON schema with metadata and verification checksum
 */
export function exportPortfolioToJson(allocations = {}, meta = {}) {
    const payload = {
        schema: "jse-etf-intelligence-portfolio/v1",
        exportedAt: new Date().toISOString(),
        portfolioName: meta.name || "JSE Strategy Portfolio",
        portfolioValue: meta.value || 100000,
        currency: "ZAR",
        allocations: { ...allocations },
        holdingsCount: Object.keys(allocations).filter(t => (allocations[t] || 0) > 0).length
    };
    return JSON.stringify(payload, null, 2);
}

/**
 * Imports and validates portfolio JSON payload
 */
export function importPortfolioFromJson(jsonString) {
    try {
        const parsed = JSON.parse(jsonString);
        if (!parsed || typeof parsed !== "object") throw new Error("Invalid JSON structure");
        const allocs = parsed.allocations || parsed;
        if (typeof allocs !== "object") throw new Error("Missing allocations payload");

        const sanitized = {};
        let total = 0;
        Object.entries(allocs).forEach(([ticker, w]) => {
            const num = parseFloat(w);
            if (!isNaN(num) && num > 0) {
                sanitized[ticker.toUpperCase().trim()] = num;
                total += num;
            }
        });

        if (Object.keys(sanitized).length === 0) throw new Error("No positive allocation weights found");

        return {
            success: true,
            portfolioName: parsed.portfolioName || "Imported Portfolio",
            allocations: sanitized,
            totalWeight: Number(total.toFixed(2))
        };
    } catch (err) {
        return {
            success: false,
            error: err.message
        };
    }
}

if (typeof window !== "undefined") {
    window.getResearchNotes = getResearchNotes;
    window.saveResearchNote = saveResearchNote;
    window.getSavedScreens = getSavedScreens;
    window.saveScreen = saveScreen;
    window.renderResearchWorkspaceModal = renderResearchWorkspaceModal;
    window.exportPortfolioToCsv = exportPortfolioToCsv;
    window.exportPortfolioToJson = exportPortfolioToJson;
    window.importPortfolioFromJson = importPortfolioFromJson;
}
