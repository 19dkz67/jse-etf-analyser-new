/**
 * js/modules/alternativeFinder.js
 * Intelligent Similar & Lower-Cost JSE ETF Alternative Finder
 * Evaluates fee savings, Sharpe differential, and diversification breadth.
 */

import { state } from "../core/state.js";
import { calculateEtfQualityScore } from "./etfQualityScore.js";

/**
 * Find lower-cost or superior alternative ETFs for a given target ticker
 * @param {string} targetTicker 
 * @returns {Array} List of alternative ETF opportunities
 */
export function findEtfAlternatives(targetTicker) {
  const allEtfs = (state && Array.isArray(state.etfs) && state.etfs.length > 0) ? state.etfs : (window.etfs || []);
  if (allEtfs.length === 0) return [];

  const target = allEtfs.find(e => e.ticker === targetTicker);
  if (!target) return [];

  const rawTargetTer = typeof target.ter === "number" ? target.ter : (parseFloat(target.ter) || 0.25);
  const targetTer = rawTargetTer > 0.05 ? rawTargetTer / 100 : rawTargetTer;
  const targetMetrics = target.metrics || {};
  const targetSharpe = parseFloat(target.sharpe ?? targetMetrics.sharpe ?? 0.5);
  const targetScore = calculateEtfQualityScore(target).total;
  const targetClass = (target.assetClass || "").toLowerCase();

  const candidates = [];

  allEtfs.forEach(etf => {
    if (etf.ticker === targetTicker) return;

    const candClass = (etf.assetClass || "").toLowerCase();
    const rawCandTer = typeof etf.ter === "number" ? etf.ter : (parseFloat(etf.ter) || 0.25);
    const candTer = rawCandTer > 0.05 ? rawCandTer / 100 : rawCandTer;
    const candMetrics = etf.metrics || {};
    const candSharpe = parseFloat(etf.sharpe ?? candMetrics.sharpe ?? 0.5);
    const candScore = calculateEtfQualityScore(etf).total;

    // Check category match
    let matchScore = 0;
    if (candClass === targetClass) matchScore += 50;
    else if (
      (targetClass.includes("equity") && candClass.includes("equity")) ||
      (targetClass.includes("bond") && candClass.includes("bond")) ||
      (targetClass.includes("global") && candClass.includes("global"))
    ) {
      matchScore += 35;
    } else {
      return; // Skip completely unrelated asset classes
    }

    // Name keyword similarity (e.g., "Top 40", "S&P 500", "World")
    const tWords = (target.name || "").toLowerCase().split(/\s+/);
    const cWords = (etf.name || "").toLowerCase().split(/\s+/);
    const sharedWords = tWords.filter(w => w.length > 3 && cWords.includes(w));
    matchScore += sharedWords.length * 15;

    // Fee savings advantage
    const terDiff = targetTer - candTer;
    const isCheaper = terDiff > 0.0002; // At least 2 bps cheaper
    const annualSavingPer100k = Math.max(0, Math.round(terDiff * 100000));

    // Sharpe advantage
    const sharpeDiff = candSharpe - targetSharpe;
    const isHigherSharpe = sharpeDiff > 0.15;

    // Quality Score advantage
    const scoreDiff = candScore - targetScore;

    if (matchScore >= 35 && (isCheaper || isHigherSharpe || scoreDiff >= 5)) {
      let reason = "Lower Expense Ratio";
      let reasonClass = "badge-lowest-cost";
      if (isCheaper && isHigherSharpe) {
        reason = "Lower Cost & Higher Sharpe";
        reasonClass = "badge-best-value";
      } else if (isHigherSharpe) {
        reason = "Superior Risk-Adjusted Return";
        reasonClass = "badge-best-sharpe";
      } else if (scoreDiff >= 8) {
        reason = "Higher Overall Quality Score";
        reasonClass = "badge-highest-return";
      }

      candidates.push({
        ticker: etf.ticker,
        name: etf.name,
        issuer: etf.issuer,
        ter: candTer,
        terDisplay: (candTer * 100).toFixed(2) + "%",
        targetTerDisplay: (targetTer * 100).toFixed(2) + "%",
        annualSavingPer100k,
        sharpe: candSharpe.toFixed(2),
        qualityScore: candScore,
        matchScore: Math.min(99, matchScore),
        reason,
        reasonClass
      });
    }
  });

  // Sort by highest value advantage
  candidates.sort((a, b) => (b.annualSavingPer100k * 2 + b.qualityScore) - (a.annualSavingPer100k * 2 + a.qualityScore));

  return candidates.slice(0, 3);
}

/**
 * Render the Alternative Finder HTML widget
 * @param {string} targetTicker 
 * @returns {string} HTML string
 */
export function renderAlternativeFinderWidget(targetTicker) {
  const alts = findEtfAlternatives(targetTicker);
  if (!alts || alts.length === 0) return "";

  let itemsHtml = alts.map(alt => `
    <div style="display:flex; align-items:center; justify-content:space-between; padding:10px 14px; background:rgba(255,255,255,0.03); border:1px solid rgba(255,255,255,0.06); border-radius:8px;">
      <div style="display:flex; align-items:center; gap:10px;">
        <span style="font-family:monospace; font-weight:700; font-size:13px; color:var(--accent); background:rgba(0,242,254,0.1); padding:3px 8px; border-radius:4px;">${alt.ticker}</span>
        <div>
          <div style="font-weight:600; font-size:13px; color:var(--text-primary);">${alt.name}</div>
          <div style="font-size:11px; color:var(--text-muted);">${alt.issuer} · Quality Score: <strong>${alt.qualityScore}/100</strong></div>
        </div>
      </div>
      <div style="text-align:right;">
        <span class="battlecard-badge ${alt.reasonClass}" style="margin-bottom:4px; display:inline-block;">${alt.reason}</span>
        <div style="font-size:11px; color:var(--text-secondary);">
          ${alt.annualSavingPer100k > 0 ? `<span style="color:#10b981; font-weight:700;">Save R${alt.annualSavingPer100k}/yr</span> per R100k` : `Sharpe: ${alt.sharpe}`}
        </div>
      </div>
    </div>
  `).join("");

  return `
    <div style="margin-top:20px; background:rgba(13,21,39,0.5); border:1px solid rgba(255,255,255,0.08); border-radius:12px; padding:16px;">
      <div style="display:flex; align-items:center; justify-content:space-between; margin-bottom:12px;">
        <div style="display:flex; align-items:center; gap:8px;">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="color:var(--accent);">
            <polyline points="23 6 13.5 15.5 8.5 10.5 1 18"></polyline>
            <polyline points="17 6 23 6 23 12"></polyline>
          </svg>
          <h4 style="margin:0; font-size:13px; font-weight:700; text-transform:uppercase; letter-spacing:0.5px; color:var(--text-primary);">
            Optimisation Opportunities for ${targetTicker}
          </h4>
        </div>
        <span style="font-size:11px; color:var(--text-muted);">Lower Fee & Quality Peers</span>
      </div>
      <div style="display:flex; flex-direction:column; gap:8px;">
        ${itemsHtml}
      </div>
    </div>
  `;
}

window.findEtfAlternatives = findEtfAlternatives;
window.renderAlternativeFinderWidget = renderAlternativeFinderWidget;
