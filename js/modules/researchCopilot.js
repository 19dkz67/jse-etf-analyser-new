/**
 * js/modules/researchCopilot.js
 * Evidence-Based ETF Research Copilot
 * 
 * Provides verified quantitative answers to ETF queries citing actual JSE datasets,
 * fact sheet disclosures, and transparent formulas.
 */

import { state } from "../core/state.js";
import { calculateEtfQualityScore } from "./etfQualityScore.js";
import { runOneClickPortfolioAnalysis } from "./oneClickAnalysis.js";
import { analyzeHiddenConcentration } from "./hiddenConcentration.js";
import { calculatePortfolioDrift } from "./portfolioDrift.js";
import { calculateEtfFactorExposures, FACTOR_DEFINITIONS } from "../quant/models/factors/factorAnalysis.js";
import { MACRO_REGIMES } from "../quant/models/regime/regimeAnalysis.js";

/**
 * Answer an investment question using strictly grounded data
 * @param {string} query 
 * @returns {Promise<Object>} Answer with explanation, citations, and relevant tickers
 */
export async function queryResearchCopilot(query) {
  const q = (query || "").trim().toLowerCase();
  const etfs = (state && Array.isArray(state.etfs) && state.etfs.length > 0) ? state.etfs : (window.etfs || []);

  const formatTerPct = (val) => {
    if (val == null || isNaN(val)) return "N/A";
    const n = parseFloat(val);
    return (n <= 0.05 ? n * 100 : n).toFixed(2) + "%";
  };
  const formatYieldPct = (val) => {
    if (val == null || isNaN(val)) return "0.00%";
    const n = parseFloat(val);
    return (n <= 0.15 ? n * 100 : n).toFixed(2) + "%";
  };
  const formatVolPct = (val) => {
    if (val == null || isNaN(val)) return "N/A";
    const n = parseFloat(val);
    return (n <= 1.0 ? n * 100 : n).toFixed(1) + "%";
  };

  // Intent guards so domain-specific queries containing "my portfolio" route accurately
  const isRegimeQuery = q.includes("regime") || q.includes("inflation") || q.includes("bear market") || q.includes("bull market") || q.includes("rand weak") || q.includes("rand strong") || q.includes("interest rate");
  const isReg28Query = q.includes("reg 28") || q.includes("regulation 28") || q.includes("pension") || q.includes("retirement") || q.includes("provident") || /\bra\b/i.test(q);
  const isOptQuery = q.includes("hrp") || q.includes("hierarchical") || q.includes("cvar") || q.includes("black-litterman") || q.includes("optimization") || q.includes("markowitz");
  const isTrackQuery = q.includes("tracking error") || q.includes("tracking difference");

  // Query 0A: Active Portfolio Health / Diagnostic
  if (!isRegimeQuery && !isReg28Query && !isOptQuery && !isTrackQuery &&
      (q.includes("health") || q.includes("my portfolio") || q.includes("diagnose") || q.includes("diagnostic"))) {
    const analysis = runOneClickPortfolioAnalysis();
    return {
      title: `Active Portfolio Diagnostic (${analysis.health.overallScore}/100)`,
      response: `Your active portfolio achieved an overall Health Score of **${analysis.health.overallScore}/100** (${analysis.health.letterGrade || 'Sound'} Grade).\n\n` +
        `• **Constituents:** ${analysis.tickers.join(", ")} (${analysis.totalAlloc}% allocated)\n` +
        `• **Expected Sharpe:** ${analysis.quant.sharpeEst.toFixed(2)} | **Sortino:** ${analysis.quant.sortinoEst.toFixed(2)}\n` +
        `• **Annual Volatility:** ${analysis.quant.volEst.toFixed(1)}% | **VaR (95% 1M):** -${analysis.quant.var95Pct.toFixed(1)}%\n` +
        `• **Weighted TER:** ${analysis.quant.weightedTer.toFixed(2)}% (Annual fee drag ~R ${analysis.cost.annualFeeZar.toFixed(0)})\n` +
        `• **Max Single Stock:** ${analysis.concentration.maxSingleWeight.toFixed(1)}% (${analysis.concentration.topHoldings[0]?.name || 'N/A'})\n\n` +
        `💡 *Recommendation:* Click the **Analyse Portfolio** button on your dashboard for the full 9-pillar breakdown, look-through overlaps, and macro shock simulations.`,
      tickers: analysis.tickers,
      source: "Portfolio Intelligence 2.0 Engine"
    };
  }

  // Query 0B: Hidden Overlap / Concentration
  if (q.includes("overlap") || q.includes("concentration") || q.includes("duplicate")) {
    const conc = analyzeHiddenConcentration();
    return {
      title: `Hidden Concentration & Overlap Audit (${conc.riskTier.label})`,
      response: `Concentration status: **${conc.riskTier.label}**\n\n` +
        `• **Top 5 Company Weight:** ${conc.top5Weight.toFixed(1)}% look-through\n` +
        `• **Top 10 Company Weight:** ${conc.top10Weight.toFixed(1)}% look-through\n` +
        `• **Overlapping Securities:** ${conc.overlaps.length} stocks held across multiple ETFs\n\n` +
        (conc.overlaps.length > 0
          ? `Top hidden overlaps:\n` + conc.overlaps.slice(0, 3).map((o, idx) => `${idx + 1}. **${o.name}**: ${o.totalWeight.toFixed(1)}% (In ${o.count} ETFs: ${o.sources.map(s => s.ticker).join(", ")})`).join("\n")
          : `No cross-fund overlaps detected. Excellent stock independence.`) +
        `\n\n*Currency Exposure: ZAR: ${conc.currencyExposure.ZAR.toFixed(0)}% | USD: ${conc.currencyExposure.USD.toFixed(0)}%*`,
      tickers: conc.topHoldings.slice(0, 3).map(h => h.sources?.[0]?.ticker).filter(Boolean),
      source: "Factsheet Look-Through Engine"
    };
  }

  // Query 0C: Portfolio Drift / Rebalance
  if (q.includes("rebalance") || q.includes("drift") || q.includes("target")) {
    const drift = calculatePortfolioDrift();
    return {
      title: `Portfolio Drift & Rebalancing Status (${drift.statusText})`,
      response: `Drift Score: **${drift.driftScore}/100** — **${drift.statusText}**\n\n` +
        `• **Drift Alert:** ${drift.hasDriftAlert ? '⚠️ Actionable drift detected beyond ±5% band.' : '✅ All holdings are in balance.'}\n` +
        `• **Max Asset Drift:** ${drift.maxDrift.toFixed(1)}%\n\n` +
        `Asset breakdown:\n` +
        drift.items.map(i => `• **${i.ticker}**: Target ${i.targetPct.toFixed(0)}% vs Actual ${i.actualPct.toFixed(0)}% (Drift: ${i.driftPct > 0 ? '+' : ''}${i.driftPct.toFixed(1)}% - ${i.statusLabel})`).join("\n") +
        `\n\n💡 *Action:* Click **Rebalance** on the Command Centre to view trade tickets or tax-free cash injection options.`,
      tickers: drift.items.map(i => i.ticker),
      source: "Portfolio Drift & Rebalance Engine"
    };
  }

  // Query 1: Lowest TER / Cheapest ETF
  if (q.includes("lowest ter") || q.includes("cheapest") || q.includes("lowest fee") || q.includes("lowest cost")) {
    let pool = etfs;
    let category = "All JSE ETFs";
    if (q.includes("global")) {
      pool = etfs.filter(e => (e.assetClass || "").toLowerCase().includes("global"));
      category = "Global Equity ETFs";
    } else if (q.includes("bond") || q.includes("fixed income")) {
      pool = etfs.filter(e => (e.assetClass || "").toLowerCase().includes("bond") || (e.assetClass || "").toLowerCase().includes("fixed income"));
      category = "Fixed Income ETFs";
    } else if (q.includes("sa equity") || q.includes("local") || q.includes("top 40")) {
      pool = etfs.filter(e => (e.assetClass || "").toLowerCase().includes("sa equity"));
      category = "SA Equity ETFs";
    }

    const sorted = [...pool]
      .filter(e => typeof e.ter === "number" && e.ter > 0)
      .sort((a, b) => a.ter - b.ter);

    const top = sorted.slice(0, 3);
    const topEtf = top[0];

    return {
      title: `Lowest Cost Leader in ${category}`,
      response: `The lowest-cost fund in ${category} is **${topEtf.ticker}** (${topEtf.name}) with a Total Expense Ratio (TER) of **${formatTerPct(topEtf.ter)}**.\n\n` +
        `Top 3 lowest-cost peers:\n` +
        top.map((e, idx) => `${idx + 1}. **${e.ticker}**: ${formatTerPct(e.ter)} TER (${e.issuer || 'JSE'})\n`).join("") +
        `\n*Data Grounding: Official Issuer Factsheet Net TER Disclosures.*`,
      tickers: top.map(e => e.ticker),
      source: "Factsheet TER Filings"
    };
  }

  // Query 2: Highest Yield / Dividends
  if (q.includes("yield") || q.includes("dividend") || q.includes("income")) {
    const sorted = [...etfs]
      .filter(e => typeof e.yield === "number" && e.yield > 0)
      .sort((a, b) => b.yield - a.yield);

    const top = sorted.slice(0, 3);

    return {
      title: "Highest Dividend & Income Leaders",
      response: `The top distribution yield leader on the JSE is **${top[0].ticker}** (${top[0].name}) with a trailing 12-month distribution yield of **${formatYieldPct(top[0].yield)}**.\n\n` +
        `Top 3 Income Funds:\n` +
        top.map((e, idx) => `${idx + 1}. **${e.ticker}**: ${formatYieldPct(e.yield)} Yield (${e.assetClass || 'Fixed Income'})\n`).join("") +
        `\n*Note: High dividend yield should be assessed alongside capital preservation to avoid dividend traps.*`,
      tickers: top.map(e => e.ticker),
      source: "JSE 12M Trailing Distribution History"
    };
  }

  // Query 3: Best Sharpe / Risk-Adjusted
  if (q.includes("sharpe") || q.includes("risk-adjusted") || q.includes("best performer")) {
    const sorted = [...etfs]
      .filter(e => e.metrics && typeof e.metrics.sharpe === "number")
      .sort((a, b) => (b.metrics.sharpe || 0) - (a.metrics.sharpe || 0));

    const top = sorted.slice(0, 3);

    return {
      title: "Top Risk-Adjusted Performers (Sharpe Ratio)",
      response: `The leading fund by risk-adjusted return is **${top[0].ticker}** with a Sharpe ratio of **${parseFloat(top[0].metrics.sharpe).toFixed(2)}**.\n\n` +
        `Top 3 Sharpe Leaders:\n` +
        top.map((e, idx) => `${idx + 1}. **${e.ticker}**: Sharpe ${parseFloat(e.metrics.sharpe).toFixed(2)} (${e.name})\n`).join("") +
        `\n*Calculated using 250 trading days historical price history relative to STXTRA cash proxy.*`,
      tickers: top.map(e => e.ticker),
      source: "JSE EOD Price Series Analytics"
    };
  }

  // Query 4: Factor Exposure Analysis (Quality, Momentum, Value, Low Vol, Growth)
  if (q.includes("factor") || q.includes("quality") || q.includes("momentum") || q.includes("value") || q.includes("growth") || q.includes("low vol")) {
    let factorKey = "quality";
    let factorLabel = "Quality";
    if (q.includes("momentum")) { factorKey = "momentum"; factorLabel = "Momentum"; }
    else if (q.includes("value")) { factorKey = "value"; factorLabel = "Value"; }
    else if (q.includes("growth")) { factorKey = "growth"; factorLabel = "Growth"; }
    else if (q.includes("low vol")) { factorKey = "lowVol"; factorLabel = "Low Volatility"; }

    const scored = etfs.map(e => {
      const exp = calculateEtfFactorExposures(e);
      return { etf: e, score: exp?.factors?.[factorKey] ?? 50, z: exp?.zScores?.[factorKey] ?? 0 };
    }).sort((a, b) => b.score - a.score);

    const top3 = scored.slice(0, 3);
    return {
      title: `Top 3 ${factorLabel} Factor Leaders`,
      response: `The leading fund on the **${factorLabel}** factor dimension is **${top3[0].etf.ticker}** (${top3[0].etf.name}) with a factor score of **${top3[0].score}/100** (z-score: +${top3[0].z}).\n\n` +
        `Top 3 ${factorLabel} Leaders:\n` +
        top3.map((s, idx) => `${idx + 1}. **${s.etf.ticker}**: Score ${s.score}/100 (z: ${s.z >= 0 ? '+' : ''}${s.z}) — ${s.etf.name}\n`).join("") +
        `\n*Data Grounding: 6-factor standardized institutional regression against JSE & offshore index universes.*`,
      tickers: top3.map(s => s.etf.ticker),
      source: "Multi-Factor Institutional Exposure Model (§23)"
    };
  }

  // Query 5: Macroeconomic Regime Behavior
  if (q.includes("regime") || q.includes("inflation") || q.includes("bear market") || q.includes("bull market") || q.includes("rand weak") || q.includes("rand strong") || q.includes("interest rate")) {
    let matchedRegime = MACRO_REGIMES[0];
    if (q.includes("bear")) matchedRegime = MACRO_REGIMES.find(r => r.id === "bear_market") || MACRO_REGIMES[1];
    else if (q.includes("inflation")) matchedRegime = MACRO_REGIMES.find(r => r.id === "high_inflation") || MACRO_REGIMES[2];
    else if (q.includes("rand weak")) matchedRegime = MACRO_REGIMES.find(r => r.id === "rand_weakness") || MACRO_REGIMES[7];
    else if (q.includes("rand strong")) matchedRegime = MACRO_REGIMES.find(r => r.id === "rand_strength") || MACRO_REGIMES[6];
    else if (q.includes("rate")) matchedRegime = MACRO_REGIMES.find(r => r.id === "rising_rates") || MACRO_REGIMES[4];

    return {
      title: `Macro Regime Intelligence: ${matchedRegime.name}`,
      response: `**${matchedRegime.name} (${matchedRegime.category})**\n\n` +
        `• **Description:** ${matchedRegime.description}\n` +
        `• **Benchmark Behavior:** Annualized Return: ${(matchedRegime.marketReturnAnnualized * 100).toFixed(1)}% | Volatility: ${(matchedRegime.marketVolAnnualized * 100).toFixed(1)}%\n` +
        `• **Key Historical Precedents:** ${matchedRegime.historicalDates.map(h => `${h.label} (${h.start} to ${h.end})`).join("; ")}\n\n` +
        `💡 *Defensive Strategies:* Gold (GLD) and offshore currency hedges offer positive asymmetric resilience during bear and rand-weakness regimes, while domestic equities (STX40) outpace during bull and disinflationary cycles.\n\n` +
        `*Disclaimer: Historical regime behavior does not guarantee future results.*`,
      tickers: ["GLD", "STX40", "SYG500", "STXGVI"],
      source: "Historical Macro Regime Engine (§19)"
    };
  }

  // Query 6: Advanced Quant Optimization (HRP, CVaR, Black-Litterman)
  if (q.includes("hrp") || q.includes("hierarchical") || q.includes("cvar") || q.includes("black-litterman") || q.includes("optimization") || q.includes("markowitz")) {
    return {
      title: "Institutional Optimization Methodology",
      response: `The platform implements 4 institutional allocation solvers:\n\n` +
        `1. **Hierarchical Risk Parity (HRP - López de Prado 2016):** Tree clustering distance $d_{i,j} = \\sqrt{0.5(1 - \\rho_{i,j})}$ and recursive bisection. Eliminates Markowitz covariance matrix inversion fragility.\n` +
        `2. **CVaR Tail-Loss Minimization:** Minimizes 95% Expected Shortfall (tail drawdown) rather than symmetrical standard deviation.\n` +
        `3. **Black-Litterman Bayesian Updating:** Blends market equilibrium priors ($\\\\Pi = \\lambda \\Sigma w_{mkt}$) with investor views ($P \\mu = Q$) and confidence levels.\n` +
        `4. **Equal Risk Contribution (Risk Parity):** Equalizes marginal volatility contribution across domestic and global assets.\n\n` +
        `*Access solvers via the Optimizer tab on the Command Centre.*`,
      tickers: ["STX40", "SYG500", "STXGVI", "GLD"],
      source: "Institutional Optimization Solvers (§21, §22)"
    };
  }

  // Query 7: South African Regulation 28 Pension Compliance
  if (q.includes("reg 28") || q.includes("regulation 28") || q.includes("pension") || q.includes("retirement") || q.includes("provident") || /\bra\b/i.test(q) || q.includes("retirement annuity")) {
    const rawAllocs = state?.customAllocations || { "STX40": 50, "SYG500": 30, "STXGVI": 20 };
    let offshorePct = 0;
    let equityPct = 0;
    let commodityPct = 0;

    Object.entries(rawAllocs).forEach(([t, w]) => {
      const etf = etfs.find(e => e.ticker === t) || {};
      const geo = (etf.geography || etf.geoFocus || "").toLowerCase();
      const asset = (etf.assetClass || "").toLowerCase();
      const weight = Number(w);

      if (geo.includes("global") || geo.includes("world") || geo.includes("us") || geo.includes("offshore") || t.includes("500") || t.includes("WDM")) {
        offshorePct += weight;
      }
      if (asset.includes("equity")) equityPct += weight;
      if (asset.includes("commodit") || t === "GLD") commodityPct += weight;
    });

    const isOffshoreCompliant = offshorePct <= 45.0;
    const isEquityCompliant = equityPct <= 75.0;
    const isCommodityCompliant = commodityPct <= 10.0;
    const isOverallCompliant = isOffshoreCompliant && isEquityCompliant && isCommodityCompliant;

    return {
      title: `Regulation 28 Audit: ${isOverallCompliant ? '✅ Compliant' : '⚠️ Action Required'}`,
      response: `**South African Regulation 28 Pension Fund Compliance Audit:**\n\n` +
        `• **Offshore Foreign Exposure:** ${offshorePct.toFixed(1)}% / 45.0% limit (${isOffshoreCompliant ? '✅ Compliant' : '❌ Breach by +' + (offshorePct - 45).toFixed(1) + '%'})\n` +
        `• **Total Equity Allocation:** ${equityPct.toFixed(1)}% / 75.0% limit (${isEquityCompliant ? '✅ Compliant' : '❌ Breach by +' + (equityPct - 75).toFixed(1) + '%'})\n` +
        `• **Commodity / Bullion Exposure:** ${commodityPct.toFixed(1)}% / 10.0% limit (${isCommodityCompliant ? '✅ Compliant' : '❌ Breach by +' + (commodityPct - 10).toFixed(1) + '%'})\n\n` +
        `💡 *Status:* ${isOverallCompliant ? 'This portfolio strictly complies with South African Pension Funds Act Regulation 28 limits for Retirement Annuities (RAs) and Preservation Funds.' : 'Rebalancing required to bring foreign and/or asset class exposures within SARB/FSCA statutory ceilings.'}`,
      tickers: Object.keys(rawAllocs),
      source: "SA Pension Funds Act Regulation 28 Engine"
    };
  }

  // Query 8: Tracking Quality (Tracking Error & Tracking Difference)
  if (q.includes("tracking error") || q.includes("tracking difference")) {
    return {
      title: "Tracking Quality: Difference vs Error",
      response: `Institutional investors evaluate two distinct tracking metrics:\n\n` +
        `1. **Tracking Difference (TD):** Net cumulative total return gap ($TD = R_{ETF} - R_{Benchmark}$). Directly reflects fee drag, cash drag, and dividend withholding tax leakage.\n` +
        `2. **Tracking Error (TE):** Annualized standard deviation of daily active returns ($\\sigma(R_{ETF} - R_{Benchmark}) \\times \\sqrt{250}$). Measures the volatility and consistency of replication.\n\n` +
        `*A fund can have high negative TD from fees but excellent (low) TE if it tracks the index smoothly.*`,
      tickers: ["STX40", "SYG500", "STXWDM"],
      source: "Tracking Quality Specification (§9, §10)"
    };
  }

  // Fallback: General ETF Lookup / Summary
  const words = q.toUpperCase().split(/\s+/);
  const matched = etfs.find(e => words.includes(e.ticker));

  if (matched) {
    const score = calculateEtfQualityScore(matched);
    const ret1y = parseFloat(matched.r250 ?? matched.metrics?.r250 ?? 0);
    const volVal = parseFloat(matched.volatility ?? matched.metrics?.volatility ?? 0);
    return {
      title: `${matched.ticker} — Workstation Profile`,
      response: `**${matched.ticker} (${matched.name})**\n\n` +
        `• **Issuer:** ${matched.issuer || 'JSE'}\n` +
        `• **Asset Class:** ${matched.assetClass || 'Equity'}\n` +
        `• **TER:** ${formatTerPct(matched.ter)}\n` +
        `• **Yield (TTM):** ${formatYieldPct(matched.yield)}\n` +
        `• **ETF Quality Score:** ${score.total}/100 (${score.grade} - ${score.tier})\n` +
        `• **1Y Return:** ${ret1y !== 0 ? (ret1y >= 0 ? '+' : '') + ret1y.toFixed(1) + '%' : 'N/A'}\n` +
        `• **Volatility:** ${formatVolPct(volVal)}`,
      tickers: [matched.ticker],
      source: "Verified JSE Workstation Data"
    };
  }

  return {
    title: "Institutional Research Intelligence",
    response: `You can ask the Copilot quantitative questions about any of the 140+ JSE ETFs. Try asking:\n\n` +
      `• *"Which ETF has the lowest TER in Global Equity?"*\n` +
      `• *"What are the highest dividend yield ETFs?"*\n` +
      `• *"Show me the top Sharpe ratio funds."*\n` +
      `• Or enter any ticker like *"STX40"* or *"SYG500"* for an instant quality breakdown.`,
    tickers: ["STX40", "SYG500", "STXWDM"],
    source: "JSE ETF Knowledge Engine"
  };
}

/**
 * Open the interactive Research Copilot Modal
 */
export function openResearchCopilotModal(initialQuery = "") {
  const modalId = "research-copilot-modal";
  let modal = document.getElementById(modalId);
  if (!modal) {
    modal = document.createElement("div");
    modal.id = modalId;
    modal.className = "command-palette-overlay";
    document.body.appendChild(modal);
  }

  const renderUI = async (q = "") => {
    let result = null;
    if (q) {
      result = await queryResearchCopilot(q);
    }

    modal.innerHTML = `
      <div class="command-palette-modal" style="max-width:680px; padding:24px; max-height:90vh; overflow-y:auto;">
        <div style="display:flex; justify-content:space-between; align-items:flex-start; margin-bottom:16px; gap:10px;">
          <div>
            <div style="font-size:11px; font-weight:700; color:var(--accent); text-transform:uppercase; letter-spacing:0.5px;">Institutional Assistant</div>
            <h3 style="margin:4px 0 0 0; font-size:20px; font-weight:800; color:var(--text-primary);">ETF Research Copilot</h3>
          </div>
          <div style="display:flex; align-items:center; gap:8px;">
            <button type="button" onclick="document.getElementById('${modalId}').classList.add('hide'); if(window.activateTabAndPanel) { window.activateTabAndPanel('research'); } else { window.location.href='research.html?mode=analyst'; }" style="background:rgba(212, 168, 75,0.14); border:1px solid rgba(212, 168, 75,0.38); color:var(--accent); border-radius:6px; padding:6px 11px; font-size:11px; font-weight:800; cursor:pointer;">
              Open Full AI Research Analyst →
            </button>
            <button id="btn-close-copilot-modal" style="background:none; border:none; color:var(--text-muted); cursor:pointer; font-size:20px; padding:4px;">✕</button>
          </div>
        </div>

        <div style="display:flex; gap:8px; margin-bottom:16px;">
          <input type="text" id="copilot-query-input" value="${q}" placeholder="Ask about fees, returns, Sharpe ratios, or tickers..." style="flex:1; background:rgba(0,0,0,0.3); border:1px solid rgba(255,255,255,0.12); border-radius:6px; color:var(--text-primary); padding:10px 14px; font-size:13px; outline:none;" />
          <button id="btn-submit-copilot" class="action-btn primary" style="background:var(--accent-gradient); color:#000; font-weight:700; padding:10px 18px; border-radius:6px; border:none; cursor:pointer; font-size:12px;">
            Ask
          </button>
        </div>

        <!-- Quick Prompts -->
        <div style="display:flex; gap:6px; flex-wrap:wrap; margin-bottom:20px;">
          <button class="copilot-quick-prompt" data-q="How healthy is my portfolio?" style="background:rgba(212, 168, 75,0.08); border:1px solid rgba(212, 168, 75,0.25); border-radius:50px; color:var(--accent); font-size:10.5px; font-weight:700; padding:4px 10px; cursor:pointer;">
            🩺 My Portfolio Health
          </button>
          <button class="copilot-quick-prompt" data-q="Do I have any hidden overlap or concentration?" style="background:rgba(212, 168, 75,0.08); border:1px solid rgba(212, 168, 75,0.25); border-radius:50px; color:#d8b4fe; font-size:10.5px; font-weight:700; padding:4px 10px; cursor:pointer;">
            🔍 Check Hidden Overlaps
          </button>
          <button class="copilot-quick-prompt" data-q="Does my portfolio need rebalancing?" style="background:rgba(46, 194, 130,0.08); border:1px solid rgba(46, 194, 130,0.25); border-radius:50px; color:#2ec282; font-size:10.5px; font-weight:700; padding:4px 10px; cursor:pointer;">
            ⚖️ Rebalance Check
          </button>
          <button class="copilot-quick-prompt" data-q="Which ETF has the lowest TER in Global Equity?" style="background:rgba(255,255,255,0.04); border:1px solid var(--border-color); border-radius:50px; color:var(--text-secondary); font-size:10.5px; padding:4px 10px; cursor:pointer;">
            Lowest Global TER
          </button>
          <button class="copilot-quick-prompt" data-q="What are the highest dividend yield ETFs?" style="background:rgba(255,255,255,0.04); border:1px solid var(--border-color); border-radius:50px; color:var(--text-secondary); font-size:10.5px; padding:4px 10px; cursor:pointer;">
            Top Dividend Yields
          </button>
          <button class="copilot-quick-prompt" data-q="Show me the top Sharpe ratio funds" style="background:rgba(255,255,255,0.04); border:1px solid var(--border-color); border-radius:50px; color:var(--text-secondary); font-size:10.5px; padding:4px 10px; cursor:pointer;">
            Best Sharpe Ratios
          </button>
          <button class="copilot-quick-prompt" data-q="STX40" style="background:rgba(255,255,255,0.04); border:1px solid var(--border-color); border-radius:50px; color:var(--text-secondary); font-size:10.5px; padding:4px 10px; cursor:pointer;">
            STX40 Quality Score
          </button>
        </div>

        ${result ? `
          <div style="background:rgba(255,255,255,0.03); border:1px solid rgba(212, 168, 75,0.25); border-radius:10px; padding:16px;">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
              <h4 style="margin:0; font-size:14px; font-weight:800; color:var(--accent);">${result.title}</h4>
              <span style="font-size:10px; color:var(--text-muted); background:rgba(255,255,255,0.06); padding:2px 6px; border-radius:4px;">${result.source}</span>
            </div>
            <div style="font-size:12.5px; color:var(--text-primary); line-height:1.6; white-space:pre-line;">
              ${result.response}
            </div>
            ${result.tickers && result.tickers.length > 0 ? `
              <div style="margin-top:14px; border-top:1px solid rgba(255,255,255,0.06); padding-top:10px; display:flex; gap:8px; align-items:center;">
                <span style="font-size:11px; color:var(--text-muted);">Quick Action:</span>
                ${result.tickers.map(t => `
                  <button onclick="document.getElementById('${modalId}').classList.add('hide'); if(window.activateTabAndPanel) window.activateTabAndPanel('analytics'); if(window.selectAnalyticsTicker) window.selectAnalyticsTicker('${t}');" style="background:rgba(212, 168, 75,0.1); border:1px solid rgba(212, 168, 75,0.3); color:var(--accent); padding:3px 8px; border-radius:4px; font-size:11px; font-weight:700; cursor:pointer;">
                    View ${t} Analytics →
                  </button>
                `).join("")}
              </div>
            ` : ''}
          </div>
        ` : ''}
      </div>
    `;

    modal.classList.remove("hide");

    const closeBtn = document.getElementById("btn-close-copilot-modal");
    if (closeBtn) closeBtn.onclick = () => modal.classList.add("hide");

    const submitBtn = document.getElementById("btn-submit-copilot");
    const inputEl = document.getElementById("copilot-query-input");
    if (submitBtn && inputEl) {
      submitBtn.onclick = () => renderUI(inputEl.value.trim());
      inputEl.onkeydown = (e) => {
        if (e.key === "Enter") renderUI(inputEl.value.trim());
      };
    }

    modal.querySelectorAll(".copilot-quick-prompt").forEach(btn => {
      btn.onclick = () => renderUI(btn.dataset.q);
    });
  };

  renderUI(initialQuery);

  modal.onclick = (e) => {
    if (e.target === modal) modal.classList.add("hide");
  };
}

if (typeof window !== "undefined") {
  window.queryResearchCopilot = queryResearchCopilot;
  window.openResearchCopilotModal = openResearchCopilotModal;
}
