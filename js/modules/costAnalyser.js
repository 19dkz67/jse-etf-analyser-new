/**
 * js/modules/costAnalyser.js
 * "What Am I Actually Paying?" Institutional Fee Drag & Cost Intelligence Engine
 * 
 * Computes exact annual ZAR expenses, multi-year compounding fee drag (1, 5, 10, 20 yrs),
 * and calculates potential wealth preserved by switching to lower-cost index alternatives.
 */

import { state } from "../core/state.js";

/**
 * Calculate multi-year fee drag projection
 * @param {number} capital - Total invested capital (ZAR)
 * @param {Array} constituents - Array of { ticker, weight, ter }
 * @param {number} expectedReturn - Nominal gross annual return (default 0.09 or 9%)
 * @param {number} platformFeePct - Platform / broker administration fee (default 0.0025 or 0.25%)
 * @returns {Object} Comprehensive fee analysis
 */
export function calculatePortfolioCostDrag(capital = 500000, constituents = [], expectedReturn = 0.09, platformFeePct = 0.0025) {
  const cap = Math.max(1000, capital);
  
  // Default to active custom allocations or sample core basket if constituents empty
  let items = constituents;
  if (!items || items.length === 0) {
    const allEtfs = (state && Array.isArray(state.etfs) && state.etfs.length > 0) ? state.etfs : (window.etfs || []);
    if (state && state.customAllocations && Object.keys(state.customAllocations).length > 0) {
      items = Object.entries(state.customAllocations).map(([ticker, weight]) => {
        const etf = allEtfs.find(e => e.ticker === ticker);
        const rawTer = etf && typeof etf.ter === "number" ? etf.ter : 0.25;
        const normTer = rawTer > 0.05 ? rawTer / 100 : rawTer;
        return {
          ticker,
          weight: weight / 100,
          ter: normTer
        };
      });
    } else {
      // Benchmark default: 50% STX40 (0.10%), 50% SYG500 (0.40%)
      items = [
        { ticker: "STX40", weight: 0.5, ter: 0.0010 },
        { ticker: "SYG500", weight: 0.5, ter: 0.0040 }
      ];
    }
  }

  // Calculate weighted average TER
  let totalWeight = 0;
  let weightedTer = 0;
  items.forEach(it => {
    const w = it.weight || 0;
    const rawT = typeof it.ter === "number" ? it.ter : 0.0045;
    const t = rawT > 0.05 ? rawT / 100 : rawT;
    totalWeight += w;
    weightedTer += w * t;
  });

  if (totalWeight > 0) {
    weightedTer = weightedTer / totalWeight;
  } else {
    weightedTer = 0.0035;
  }

  const totalExpensePct = weightedTer + platformFeePct;

  // Annual cash drag
  const annualTerCost = Math.round(cap * weightedTer);
  const annualPlatformCost = Math.round(cap * platformFeePct);
  const totalAnnualCost = annualTerCost + annualPlatformCost;

  // Compound projections: Gross Value vs Net Value over 1, 5, 10, 20 years
  const periods = [1, 5, 10, 20];
  const projections = periods.map(years => {
    const grossVal = cap * Math.pow(1 + expectedReturn, years);
    const netVal = cap * Math.pow(1 + expectedReturn - totalExpensePct, years);
    const feeDrag = grossVal - netVal;

    // Compare with ultra-low-cost index alternative (e.g. 0.15% TER + 0.10% platform = 0.25% total)
    const lowCostTotalFee = 0.0015 + 0.0010;
    const lowCostVal = cap * Math.pow(1 + expectedReturn - lowCostTotalFee, years);
    const wealthPreserved = Math.max(0, lowCostVal - netVal);

    return {
      years,
      grossValue: Math.round(grossVal),
      netValue: Math.round(netVal),
      feeDrag: Math.round(feeDrag),
      feeDragPct: ((feeDrag / grossVal) * 100).toFixed(1),
      wealthPreserved: Math.round(wealthPreserved)
    };
  });

  return {
    capital: cap,
    weightedTerPct: (weightedTer * 100).toFixed(2),
    platformFeePct: (platformFeePct * 100).toFixed(2),
    totalExpensePct: (totalExpensePct * 100).toFixed(2),
    annualTerCost,
    annualPlatformCost,
    totalAnnualCost,
    projections,
    constituents: items
  };
}

/**
 * Open the interactive Cost Analyser Modal Drawer
 * @param {number} initialCapital 
 */
export function openCostAnalyserModal(initialCapital = 500000) {
  const modalId = "cost-analyser-modal";
  let modal = document.getElementById(modalId);
  if (!modal) {
    modal = document.createElement("div");
    modal.id = modalId;
    modal.className = "command-palette-overlay";
    document.body.appendChild(modal);
  }

  const renderContent = (cap) => {
    const analysis = calculatePortfolioCostDrag(cap);
    const p10 = analysis.projections.find(p => p.years === 10);
    const p20 = analysis.projections.find(p => p.years === 20);

    modal.innerHTML = `
      <div class="command-palette-modal" style="max-width:680px; padding:24px; max-height:90vh; overflow-y:auto;">
        <div style="display:flex; justify-content:space-between; align-items:flex-start; margin-bottom:16px;">
          <div>
            <div style="font-size:11px; font-weight:700; color:var(--accent); text-transform:uppercase; letter-spacing:0.5px;">Institutional Cost Intelligence</div>
            <h3 style="margin:4px 0 0 0; font-size:20px; font-weight:800; color:var(--text-primary);">What Am I Actually Paying?</h3>
          </div>
          <button id="btn-close-cost-modal" style="background:none; border:none; color:var(--text-muted); cursor:pointer; font-size:20px; padding:4px;">✕</button>
        </div>

        <div style="background:rgba(255,255,255,0.03); border:1px solid rgba(255,255,255,0.08); border-radius:10px; padding:16px; margin-bottom:20px; display:flex; gap:16px; align-items:center; flex-wrap:wrap;">
          <div style="flex:1; min-width:200px;">
            <label style="font-size:11px; font-weight:700; color:var(--text-muted); text-transform:uppercase; display:block; margin-bottom:6px;">
              Portfolio Capital (ZAR)
            </label>
            <div style="display:flex; align-items:center; background:rgba(0,0,0,0.3); border:1px solid rgba(255,255,255,0.12); border-radius:6px; padding:6px 12px;">
              <span style="color:var(--accent); font-weight:700; margin-right:6px;">R</span>
              <input type="number" id="cost-capital-input" value="${analysis.capital}" step="25000" min="10000" style="background:none; border:none; color:var(--text-primary); font-size:16px; font-weight:700; width:100%; outline:none;" />
            </div>
          </div>

          <div style="display:flex; gap:20px; border-left:1px solid rgba(255,255,255,0.08); padding-left:20px;">
            <div>
              <div style="font-size:10px; font-weight:700; color:var(--text-muted); text-transform:uppercase;">Weighted TER</div>
              <div style="font-size:16px; font-weight:800; color:#10b981;">${analysis.weightedTerPct}%</div>
            </div>
            <div>
              <div style="font-size:10px; font-weight:700; color:var(--text-muted); text-transform:uppercase;">Annual Fee Drag</div>
              <div style="font-size:16px; font-weight:800; color:#ef4444;">R ${analysis.totalAnnualCost.toLocaleString()}</div>
            </div>
          </div>
        </div>

        <!-- Multi-year Impact Cards -->
        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(130px, 1fr)); gap:10px; margin-bottom:20px;">
          ${analysis.projections.map(p => `
            <div style="background:rgba(255,255,255,0.02); border:1px solid rgba(255,255,255,0.06); border-radius:8px; padding:12px; text-align:center;">
              <div style="font-size:11px; font-weight:700; color:var(--text-muted);">${p.years} YEAR${p.years > 1 ? 'S' : ''}</div>
              <div style="font-size:15px; font-weight:800; color:#ef4444; margin:4px 0;">-R ${p.feeDrag.toLocaleString()}</div>
              <div style="font-size:10px; color:var(--text-secondary);">${p.feeDragPct}% of wealth</div>
            </div>
          `).join("")}
        </div>

        <!-- 10-Year Narrative Synthesis -->
        <div class="what-actually-matters-box" style="margin-bottom:20px;">
          <div class="synthesis-header">
            <div class="synthesis-badge">
              <span>COMPOUND COST IMPACT</span>
            </div>
            <h4 style="margin:0; font-size:13px; font-weight:700; color:var(--text-primary);">The Hidden Math of Fees</h4>
          </div>
          <p style="margin:8px 0 0 0; font-size:12px; color:var(--text-secondary); line-height:1.5;">
            At your current weighted expense ratio of <strong>${analysis.totalExpensePct}%</strong>, compounding fees will cost you approximately 
            <strong style="color:#ef4444;">R ${p10 ? p10.feeDrag.toLocaleString() : '0'}</strong> over 10 years, and 
            <strong style="color:#ef4444;">R ${p20 ? p20.feeDrag.toLocaleString() : '0'}</strong> over 20 years. 
            By consolidating into ultra-low-cost index core alternatives, you could preserve an extra 
            <strong style="color:#10b981;">R ${p10 ? p10.wealthPreserved.toLocaleString() : '0'}</strong> in net worth.
          </p>
        </div>

        <div style="display:flex; justify-content:flex-end;">
          <button id="btn-done-cost-modal" class="action-btn primary" style="background:var(--accent-gradient); color:#000; font-weight:700; padding:8px 18px; border-radius:6px; border:none; cursor:pointer;">
            Close Analyser
          </button>
        </div>
      </div>
    `;

    modal.classList.remove("hide");

    // Bind modal controls
    const closeBtn = document.getElementById("btn-close-cost-modal");
    const doneBtn = document.getElementById("btn-done-cost-modal");
    if (closeBtn) closeBtn.onclick = () => modal.classList.add("hide");
    if (doneBtn) doneBtn.onclick = () => modal.classList.add("hide");

    const capInput = document.getElementById("cost-capital-input");
    if (capInput) {
      capInput.onchange = () => {
        const val = parseFloat(capInput.value);
        if (!isNaN(val) && val > 0) {
          renderContent(val);
        }
      };
    }
  };

  renderContent(initialCapital);

  modal.onclick = (e) => {
    if (e.target === modal) modal.classList.add("hide");
  };
}

window.calculatePortfolioCostDrag = calculatePortfolioCostDrag;
window.openCostAnalyserModal = openCostAnalyserModal;
