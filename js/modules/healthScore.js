/**
 * js/modules/healthScore.js
 * The South African ETF Intelligence Platform — Portfolio Health Scoring & Recommendation Engine
 *
 * Computes a transparent, explainable, and deterministic 0–100 Portfolio Health Score
 * based on 7 core executive investment pillars:
 * 1. Diversification (16%)
 * 2. Concentration Risk (16%)
 * 3. Historical Volatility (15%)
 * 4. Underlying Constituent Overlap (14%)
 * 5. Currency Exposure (13%)
 * 6. Fund Costs (13%)
 * 7. Historical Performance Consistency (13%)
 *
 * Every factor includes:
 * - Score (0-100) & Weight
 * - Direct Metric Value & Data Provenance ("HISTORICAL" | "ESTIMATE")
 * - Plain English WHY explanation
 * - Concrete Actionable Recommendation
 * - Mathematical Formula
 */

import { state } from "../core/state.js";
import {
    calculateDailyReturns,
    calculateVolatility,
    calculateCagr,
    calculateSharpeRatio,
    calculateDrawdowns,
    JSE_TRADING_DAYS_PER_YEAR,
    DEFAULT_SA_RISK_FREE_RATE
} from "../core/calcEngine.js";
import { calculatePairwiseOverlap } from "./overlap.js";

export const HEALTH_WEIGHTS = {
    diversification: 0.16,
    concentration: 0.16,
    historicalVolatility: 0.15,
    constituentOverlap: 0.14,
    currencyExposure: 0.13,
    fundCosts: 0.13,
    performanceConsistency: 0.13,
    // Backward-compatible aliases
    costEfficiency: 0.13,
    riskQuality: 0.15,
    currencyBalance: 0.13
};

export const CORE_HEALTH_PILLAR_KEYS = [
    "diversification",
    "concentration",
    "historicalVolatility",
    "constituentOverlap",
    "currencyExposure",
    "fundCosts",
    "performanceConsistency"
];

/**
 * Helper: build weighted historical portfolio wealth series from constituent ETF histories.
 * Returns { wealthSeries, dailyReturns, monthlyReturns, annualVolPct, cagrPct, sharpe, maxDrawdownPct, positiveMonthRatePct, historyDays, isHistorical }
 */
function computePortfolioHistoryDiagnostics(tickers, weights, allEtfs) {
    const etfObjects = tickers
        .map(t => ({
            ticker: t,
            weightFrac: (weights[t] || 0) / 100,
            etf: allEtfs.find(e => (e.ticker || "").toUpperCase() === t.toUpperCase())
        }))
        .filter(item => item.etf && Array.isArray(item.etf.history) && item.etf.history.length >= 25);

    if (etfObjects.length === 0) {
        return { isHistorical: false, historyDays: 0 };
    }

    const totalCoveredW = etfObjects.reduce((s, item) => s + item.weightFrac, 0);
    if (totalCoveredW < 0.25) {
        return { isHistorical: false, historyDays: 0 };
    }

    // Align on minimum common history length (capped at 5Y = 1250 trading days)
    const minLen = Math.min(1250, ...etfObjects.map(item => item.etf.history.length));
    if (minLen < 25) {
        return { isHistorical: false, historyDays: minLen };
    }

    // Build daily weighted portfolio return series & cumulative wealth curve (base 100)
    const dailyReturns = [];
    const wealthSeries = [100];

    for (let i = 1; i < minLen; i++) {
        let dayRet = 0;
        let activeW = 0;
        for (const item of etfObjects) {
            const hist = item.etf.history;
            const offset = hist.length - minLen;
            const pPrev = Number(hist[offset + i - 1]);
            const pCurr = Number(hist[offset + i]);
            if (pPrev > 0 && pCurr > 0 && isFinite(pPrev) && isFinite(pCurr)) {
                dayRet += (item.weightFrac / totalCoveredW) * ((pCurr - pPrev) / pPrev);
                activeW += item.weightFrac / totalCoveredW;
            }
        }
        const safeRet = activeW > 0 ? dayRet / activeW : 0;
        dailyReturns.push(safeRet);
        wealthSeries.push(wealthSeries[wealthSeries.length - 1] * (1 + safeRet));
    }

    const annualVol = calculateVolatility(dailyReturns, JSE_TRADING_DAYS_PER_YEAR);
    const years = Math.max(minLen / JSE_TRADING_DAYS_PER_YEAR, 1 / 12);
    const cagr = calculateCagr(wealthSeries[0], wealthSeries[wealthSeries.length - 1], years);
    const sharpe = calculateSharpeRatio(cagr, annualVol, DEFAULT_SA_RISK_FREE_RATE);
    const dd = calculateDrawdowns(wealthSeries);

    // Monthly (~21 trading days) return buckets for consistency measurement
    const monthlyReturns = [];
    const step = 21;
    for (let i = step; i < wealthSeries.length; i += step) {
        const prev = wealthSeries[i - step];
        const curr = wealthSeries[i];
        if (prev > 0) {
            monthlyReturns.push((curr - prev) / prev);
        }
    }
    const positiveMonths = monthlyReturns.filter(r => r > 0).length;
    const positiveMonthRatePct = monthlyReturns.length > 0
        ? (positiveMonths / monthlyReturns.length) * 100
        : 50;

    return {
        isHistorical: true,
        historyDays: minLen,
        wealthSeries,
        dailyReturns,
        monthlyReturns,
        annualVolPct: annualVol * 100,
        cagrPct: cagr * 100,
        sharpe,
        maxDrawdownPct: Math.abs(dd.maxDrawdown) * 100,
        positiveMonthRatePct
    };
}

/**
 * Calculates a complete, transparent Portfolio Health Score object across 7 executive pillars.
 * @param {Object} customAllocations - Map of { TICKER: weightPercentage }
 * @param {Array} [etfsOverride] - Optional ETF universe array
 * @returns {Object} Score details, 7 executive components (+ compatibility aliases), risk flags & recommendations
 */
export function calculatePortfolioHealth(customAllocations, etfsOverride = null) {
    const allocations = customAllocations || state.customAllocations || {};
    const tickers = Object.keys(allocations).filter(t => (Number(allocations[t]) || 0) > 0);
    const allEtfs = Array.isArray(etfsOverride) && etfsOverride.length > 0
        ? etfsOverride
        : ((state && Array.isArray(state.etfs) && state.etfs.length > 0)
            ? state.etfs
            : ((typeof window !== "undefined" && Array.isArray(window.etfs) && window.etfs.length > 0)
                ? window.etfs
                : (typeof globalThis !== "undefined" && Array.isArray(globalThis.etfs) ? globalThis.etfs : [])));

    if (tickers.length === 0) {
        const emptyComponents = {
            diversification: {
                name: "Diversification",
                score: 0,
                weight: HEALTH_WEIGHTS.diversification,
                value: "0 Asset Classes",
                dataBasis: "ESTIMATE",
                interpretation: "No holdings configured",
                why: "No portfolio constituents selected to evaluate cross-asset allocation.",
                action: "Add 2 to 5 core index ETFs covering distinct asset classes.",
                formula: "Asset Class Coverage + Inverse-HHI Effective ETF Bets + Look-Through Stock Count"
            },
            concentration: {
                name: "Concentration Risk",
                score: 0,
                weight: HEALTH_WEIGHTS.concentration,
                value: "No Holdings",
                dataBasis: "ESTIMATE",
                interpretation: "No holdings configured",
                why: "Cannot measure single-stock or single-fund exposure with zero holdings.",
                action: "Construct an allocation to assess single-stock look-through risk.",
                formula: "Penalised if top underlying stock >10%, top 3 stocks >25%, or single ETF >50%"
            },
            historicalVolatility: {
                name: "Historical Volatility",
                score: 0,
                weight: HEALTH_WEIGHTS.historicalVolatility,
                value: "0.0% p.a.",
                dataBasis: "ESTIMATE",
                interpretation: "No holdings configured",
                why: "Annualised volatility requires active holdings with historical returns.",
                action: "Add assets to compute historical portfolio volatility and drawdown.",
                formula: "Annualised portfolio daily return standard deviation (√250 × σ_daily)"
            },
            constituentOverlap: {
                name: "Constituent Overlap",
                score: 0,
                weight: HEALTH_WEIGHTS.constituentOverlap,
                value: "0.0% Avg Overlap",
                dataBasis: "ESTIMATE",
                interpretation: "No holdings configured",
                why: "At least 2 ETFs are required to evaluate underlying constituent duplication.",
                action: "Combine complementary non-overlapping ETFs across regions and asset classes.",
                formula: "Weight-adjusted pairwise underlying holdings overlap across all ETF pairs"
            },
            currencyExposure: {
                name: "Currency Exposure",
                score: 0,
                weight: HEALTH_WEIGHTS.currencyExposure,
                value: "0% Hard Currency",
                dataBasis: "ESTIMATE",
                interpretation: "No holdings configured",
                why: "No currency earnings mix detected.",
                action: "Blend ZAR yield assets with global hard-currency ETFs (USD/EUR/GBP).",
                formula: "Look-through ZAR vs hard foreign currency earnings & offshore ETF exposure"
            },
            fundCosts: {
                name: "Fund Costs",
                score: 0,
                weight: HEALTH_WEIGHTS.fundCosts,
                value: "0.00% TER",
                dataBasis: "ESTIMATE",
                interpretation: "No holdings configured",
                why: "No expense ratios to analyse.",
                action: "Select low-cost core index ETFs (TER < 0.25%).",
                formula: "Weighted Average Total Expense Ratio vs 0.35% JSE broad-market ETF baseline"
            },
            performanceConsistency: {
                name: "Performance Consistency",
                score: 0,
                weight: HEALTH_WEIGHTS.performanceConsistency,
                value: "N/A",
                dataBasis: "ESTIMATE",
                interpretation: "No holdings configured",
                why: "Historical consistency requires price return series across portfolio holdings.",
                action: "Add holdings to evaluate rolling monthly win rate and risk-adjusted stability.",
                formula: "Monthly positive return hit-rate (60%) + Sharpe & Drawdown stability (40%)"
            }
        };
        return {
            overallScore: 0,
            statusText: "No Holdings",
            statusColor: "var(--text-muted)",
            letterGrade: "N/A",
            riskFlags: [],
            corePillarKeys: [...CORE_HEALTH_PILLAR_KEYS],
            components: {
                ...emptyComponents,
                costEfficiency: emptyComponents.fundCosts,
                riskQuality: emptyComponents.historicalVolatility,
                currencyBalance: emptyComponents.currencyExposure
            },
            recommendations: [
                {
                    type: "empty",
                    title: "Add ETFs to Your Portfolio",
                    desc: "Start building a custom allocation or load a predefined strategy to compute your health metrics.",
                    actionText: "Build Portfolio",
                    actionTab: "portfolios",
                    potentialGain: 80
                }
            ],
            metricsSummary: {
                totalHoldings: 0,
                weightedTer: 0,
                weightedYield: 0,
                weightedVolatility: 0,
                weightedOverlapPct: 0,
                positiveMonthRatePct: 0,
                effectiveHoldingsCount: 0,
                effectiveEtfBets: 0,
                saExposure: 0,
                globalExposure: 0,
                hardCurrencyExposure: 0
            }
        };
    }

    // Normalise weights to 100%
    const totalRawWeight = tickers.reduce((sum, t) => sum + (Number(allocations[t]) || 0), 0) || 100;
    const weights = {};
    tickers.forEach(t => {
        weights[t] = (Number(allocations[t]) || 0) / totalRawWeight * 100;
    });

    // Aggregate holdings, asset classes, TER, yield, currency, and look-through stocks
    const assetClasses = {};
    let weightedTer = 0;
    let weightedYield = 0;
    let fallbackWeightedVol = 0;
    let hardCurrencyWeight = 0;
    const underlyingStockMap = {};
    const resolvedEtfs = [];

    const globalTickers = new Set([
        "SYG500", "STX500", "CSP500", "STXWDM", "SYGWD", "SYGW", "STXNDQ",
        "SYGEU", "SYGUK", "SYGEM", "SYGEMF", "GLD", "ETFGLD", "ETF5GLD",
        "GLDB", "STXEMG", "FNBEMG", "SYG4IR", "SYGWLD", "10XWDM", "10XUSA",
        "SYGUS", "SYGUSV", "SYGJP", "STXCHN", "AMETF"
    ]);

    tickers.forEach(t => {
        const tkUp = t.toUpperCase();
        const etf = allEtfs.find(e => (e.ticker || "").toUpperCase() === tkUp);
        const wPct = weights[t];
        const wFraction = wPct / 100;

        if (etf) {
            resolvedEtfs.push({ ticker: tkUp, weightFrac: wFraction, weightPct: wPct, etf });
            const ac = etf.assetClass || (globalTickers.has(tkUp) ? "Global Equity" : "SA Equity");
            assetClasses[ac] = (assetClasses[ac] || 0) + wPct;

            // Total Expense Ratio
            const rawTer = (etf.ter !== undefined && etf.ter !== null && !isNaN(Number(etf.ter))) ? Number(etf.ter) : 0.35;
            const normTer = rawTer > 0 && rawTer <= 0.05 ? rawTer * 100 : rawTer;
            weightedTer += normTer * wFraction;

            // Dividend Yield
            const rawYield = (etf.yield !== undefined && etf.yield !== null && !isNaN(Number(etf.yield)))
                ? Number(etf.yield)
                : (Number(etf.dividendYield) || 0);
            const normYield = rawYield > 0 && rawYield <= 0.15 ? rawYield * 100 : rawYield;
            weightedYield += normYield * wFraction;

            // Fallback metadata volatility
            const rawVol = Number(etf.volatility) || 15.5;
            const normVol = rawVol <= 1.0 ? rawVol * 100 : rawVol;
            fallbackWeightedVol += normVol * wFraction;

            // Currency look-through
            const acLower = ac.toLowerCase();
            const geoLower = String(etf.geography || "").toLowerCase();
            if (
                globalTickers.has(tkUp) ||
                acLower.includes("global") ||
                acLower.includes("offshore") ||
                acLower.includes("commodity") ||
                acLower.includes("commodities") ||
                geoLower.includes("global") ||
                geoLower.includes("us") ||
                geoLower.includes("europe")
            ) {
                hardCurrencyWeight += wPct;
            } else if (tkUp.includes("40") || tkUp.includes("ALSI") || tkUp.includes("TOP") || tkUp.includes("RES")) {
                hardCurrencyWeight += wPct * 0.58; // Rand hedge miners & dual-listed industrials
            } else if (acLower.includes("fixed") || acLower.includes("bond") || acLower.includes("cash") || acLower.includes("income")) {
                hardCurrencyWeight += wPct * 0.02;
            } else {
                hardCurrencyWeight += wPct * 0.15;
            }

            // Constituent look-through
            const constituents = Array.isArray(etf.holdings) ? etf.holdings : [];
            constituents.forEach(h => {
                const stockName = (h.name || h.holding_name || "").trim().toUpperCase();
                const stockWeight = (Number(h.weight) || 0) * wFraction;
                if (stockName && stockWeight > 0) {
                    underlyingStockMap[stockName] = (underlyingStockMap[stockName] || 0) + stockWeight;
                }
            });
        } else {
            assetClasses["SA Equity"] = (assetClasses["SA Equity"] || 0) + wPct;
            weightedTer += 0.40 * wFraction;
            weightedYield += 3.0 * wFraction;
            fallbackWeightedVol += 16.0 * wFraction;
            hardCurrencyWeight += wPct * 0.40;
        }
    });

    // Historical price diagnostics from calcEngine
    const histDiag = computePortfolioHistoryDiagnostics(tickers, weights, allEtfs);
    const effectiveVolPct = histDiag.isHistorical ? histDiag.annualVolPct : fallbackWeightedVol;

    // Inverse-HHI effective ETF count
    const etfHhi = tickers.reduce((sum, t) => {
        const wf = weights[t] / 100;
        return sum + (wf * wf);
    }, 0);
    const effectiveEtfBets = etfHhi > 0 ? Number((1 / etfHhi).toFixed(2)) : 0;
    const uniqueUnderlyingCount = Object.keys(underlyingStockMap).length || (tickers.length * 25);

    // ── 1. DIVERSIFICATION (16%) ──────────────────────────────────────────────
    const numAssetClasses = Object.keys(assetClasses).length;
    const assetClassPts = Math.min(45, numAssetClasses * 16);
    const etfSpreadPts = Math.min(30, effectiveEtfBets * 7.5);
    const lookThroughPts = Math.min(25, uniqueUnderlyingCount * 0.20);
    const divScore = Math.max(25, Math.min(100, Math.round(assetClassPts + etfSpreadPts + lookThroughPts)));

    const divWhy = `Portfolio holds ${tickers.length} ETF${tickers.length > 1 ? "s" : ""} (${effectiveEtfBets.toFixed(1)} effective bets) across ${numAssetClasses} distinct asset class${numAssetClasses > 1 ? "es" : ""}, spanning ~${uniqueUnderlyingCount} underlying look-through constituents.`;
    const divAction = numAssetClasses < 3
        ? "Add complementary asset classes such as SA Government Bonds (STXGVI) or Physical Gold (GLD) to broaden non-correlated return sources."
        : "Portfolio maintains healthy multi-asset diversification.";

    // ── 2. CONCENTRATION RISK (16%) ───────────────────────────────────────────
    const sortedStockEntries = Object.entries(underlyingStockMap).sort((a, b) => b[1] - a[1]);
    const topSingleStock = sortedStockEntries.length > 0 ? sortedStockEntries[0][1] : (100 / Math.max(1, tickers.length));
    const topStockName = sortedStockEntries.length > 0 ? sortedStockEntries[0][0] : (tickers[0] || "Top Holding");
    const top3Stocks = sortedStockEntries.slice(0, 3).reduce((s, [, w]) => s + w, 0) || topSingleStock;
    const top10Exposure = sortedStockEntries.slice(0, 10).reduce((s, [, w]) => s + w, 0);
    const maxSingleEtfWeight = Math.max(...tickers.map(t => weights[t]));
    const maxEtfTicker = tickers.reduce((best, t) => (weights[t] > weights[best] ? t : best), tickers[0]);

    let concScore = 100;
    if (topSingleStock > 10) concScore -= (topSingleStock - 10) * 3.5;
    if (top3Stocks > 25) concScore -= (top3Stocks - 25) * 1.6;
    if (maxSingleEtfWeight > 50) concScore -= (maxSingleEtfWeight - 50) * 0.8;
    concScore = Math.max(20, Math.min(100, Math.round(concScore)));

    const concWhy = `Largest underlying stock (${topStockName}) is ${topSingleStock.toFixed(1)}% of portfolio (top 3: ${top3Stocks.toFixed(1)}%). Largest single ETF (${maxEtfTicker}) is ${maxSingleEtfWeight.toFixed(1)}%.`;
    const concAction = topSingleStock > 10 || maxSingleEtfWeight > 50
        ? `Single-issuer or single-fund concentration is elevated (${topStockName}: ${topSingleStock.toFixed(1)}%, ${maxEtfTicker}: ${maxSingleEtfWeight.toFixed(1)}%). Consider spreading weights or blending equal-weight / global indices.`
        : "Concentration sits within prudent institutional single-issuer risk limits (<10% per stock).";

    // ── 3. HISTORICAL VOLATILITY (15%) ────────────────────────────────────────
    // Balanced growth benchmark zone: 9%–16% annualised volatility
    let volScore = 92;
    if (effectiveVolPct > 16) {
        volScore -= (effectiveVolPct - 16) * 3.8;
    } else if (effectiveVolPct < 7) {
        volScore -= (7 - effectiveVolPct) * 2.0;
    }
    if (histDiag.isHistorical && histDiag.maxDrawdownPct > 20) {
        volScore -= (histDiag.maxDrawdownPct - 20) * 0.9;
    }
    volScore = Math.max(25, Math.min(100, Math.round(volScore)));

    const volBasis = histDiag.isHistorical ? "HISTORICAL" : "ESTIMATE";
    const volWhy = `${histDiag.isHistorical ? "Historical" : "Estimated"} annualised volatility is ${effectiveVolPct.toFixed(1)}% p.a.${histDiag.isHistorical ? ` (across ${histDiag.historyDays} trading days; max drawdown -${histDiag.maxDrawdownPct.toFixed(1)}%)` : ""}, reflecting ${effectiveVolPct > 18 ? "elevated equity risk" : (effectiveVolPct < 9 ? "defensive low-volatility positioning" : "a balanced risk-return profile")}.`;
    const volAction = effectiveVolPct > 17
        ? "Introduce lower-volatility fixed income (STXGVI / STXILB) or gold (GLD) to dampen portfolio volatility and drawdowns."
        : "Historical volatility aligns well with long-term risk-adjusted compounding.";

    // ── 4. UNDERLYING CONSTITUENT OVERLAP (14%) ───────────────────────────────
    let weightedOverlapPct = 0;
    let pairWeightSum = 0;
    let maxPairOverlap = 0;
    let maxOverlapPairLabel = "None";
    const overlapPairs = [];

    if (resolvedEtfs.length >= 2) {
        for (let i = 0; i < resolvedEtfs.length; i++) {
            for (let j = i + 1; j < resolvedEtfs.length; j++) {
                const a = resolvedEtfs[i];
                const b = resolvedEtfs[j];
                const ov = calculatePairwiseOverlap(a.etf, b.etf);
                const pairWeight = a.weightFrac * b.weightFrac;
                weightedOverlapPct += ov * pairWeight;
                pairWeightSum += pairWeight;
                overlapPairs.push({
                    tickerA: a.ticker,
                    tickerB: b.ticker,
                    overlapPct: Number(ov.toFixed(1)),
                    combinedWeightPct: Number((a.weightPct + b.weightPct).toFixed(1))
                });
                if (ov > maxPairOverlap) {
                    maxPairOverlap = ov;
                    maxOverlapPairLabel = `${a.ticker} & ${b.ticker}`;
                }
            }
        }
        if (pairWeightSum > 0) {
            weightedOverlapPct = weightedOverlapPct / pairWeightSum;
        }
    }
    overlapPairs.sort((a, b) => b.overlapPct - a.overlapPct);

    let overlapScore = 100;
    if (tickers.length === 1) {
        overlapScore = 85; // No multi-fund redundancy, though single-fund concentration handled in pillar 2
    } else {
        if (weightedOverlapPct > 15) overlapScore -= (weightedOverlapPct - 15) * 1.1;
        if (maxPairOverlap > 40) overlapScore -= (maxPairOverlap - 40) * 0.65;
    }
    overlapScore = Math.max(20, Math.min(100, Math.round(overlapScore)));

    const overlapWhy = tickers.length < 2
        ? "Single-ETF portfolio has zero inter-fund overlap."
        : `Weight-adjusted pairwise constituent overlap averages ${weightedOverlapPct.toFixed(1)}% (highest pair: ${maxOverlapPairLabel} at ${maxPairOverlap.toFixed(1)}%).`;
    const overlapAction = maxPairOverlap >= 40
        ? `High underlying duplication between ${maxOverlapPairLabel} (${maxPairOverlap.toFixed(1)}%). Inspect the Overlap Engine to check if consolidating into the lower-TER fund improves fee efficiency.`
        : "Underlying ETF constituents are cleanly differentiated with low duplication.";

    // ── 5. CURRENCY EXPOSURE (13%) ────────────────────────────────────────────
    const saExposure = (assetClasses["SA Equity"] || 0) + (assetClasses["Fixed Income"] || 0) + (assetClasses["Real Estate"] || 0) + (assetClasses["SA Bond"] || 0) + (assetClasses["Cash"] || 0);
    const globalExposure = Math.max(0, 100 - saExposure);
    const hardCurrPct = Math.min(100, Math.max(0, Math.round(hardCurrencyWeight)));
    const zarCurrPct = 100 - hardCurrPct;

    let currScore = 82;
    if (hardCurrPct >= 35 && hardCurrPct <= 75) {
        currScore = 95;
    } else if (hardCurrPct < 35) {
        currScore = Math.max(40, Math.round(95 - (35 - hardCurrPct) * 1.5));
    } else {
        currScore = Math.max(55, Math.round(95 - (hardCurrPct - 75) * 1.4));
    }

    const currWhy = `Estimated currency mix is ${zarCurrPct}% ZAR domestic earnings vs ${hardCurrPct}% hard foreign currencies (USD/EUR/GBP & gold rand-hedges).`;
    const currAction = hardCurrPct < 35
        ? "Heavy Rand concentration. Consider adding global ETFs (e.g. SYG500 or STXWDM) to hedge long-term ZAR depreciation."
        : (hardCurrPct > 82
            ? "Very high foreign currency exposure (>82%). Sharp Rand rallies may create short-term ZAR translation drawdowns; consider domestic yield ballast."
            : "Balanced structural currency hedge protecting global purchasing power while matching local ZAR obligations.");

    // ── 6. FUND COSTS (13%) ───────────────────────────────────────────────────
    let costScore = 100 - ((weightedTer - 0.15) * 85);
    costScore = Math.max(25, Math.min(100, Math.round(costScore)));

    const costWhy = `Weighted Total Expense Ratio is ${weightedTer.toFixed(2)}% p.a., compared to the JSE broad-market ETF benchmark of ~0.35%.`;
    const costAction = weightedTer > 0.45
        ? "Fee drag is above average. Replacing high-TER thematic funds with low-cost core index ETFs (TER < 0.25%) boosts long-term compounding."
        : "Strong cost efficiency. Low ongoing fee drag preserves long-term compound returns.";

    // ── 7. HISTORICAL PERFORMANCE CONSISTENCY (13%) ───────────────────────────
    let consistencyScore = 70;
    let positiveMonthRatePct = 55;
    let consistencyBasis = "ESTIMATE";
    let consistencyValue = "Est. Moderate";
    let consistencyWhy = "Insufficient aligned ETF price history (<25 trading days); consistency score estimated from asset mix.";

    if (histDiag.isHistorical && histDiag.monthlyReturns.length >= 2) {
        consistencyBasis = "HISTORICAL";
        positiveMonthRatePct = Number(histDiag.positiveMonthRatePct.toFixed(1));
        const hitRatePts = Math.min(60, Math.max(10, (positiveMonthRatePct / 70) * 58));
        const sharpePts = Math.min(40, Math.max(5, 18 + (histDiag.sharpe * 22)));
        consistencyScore = Math.max(25, Math.min(100, Math.round(hitRatePts + sharpePts)));
        consistencyValue = `${positiveMonthRatePct.toFixed(0)}% Positive Months`;
        consistencyWhy = `Historically delivered positive monthly returns in ${positiveMonthRatePct.toFixed(1)}% of months (${histDiag.monthlyReturns.length} months observed) with a ${histDiag.sharpe.toFixed(2)} Sharpe ratio and ${histDiag.cagrPct >= 0 ? "+" : ""}${histDiag.cagrPct.toFixed(1)}% CAGR.`;
    } else {
        const hasDefensive = (assetClasses["Fixed Income"] || 0) > 10 || (assetClasses["Commodities"] || 0) > 5;
        consistencyScore = hasDefensive ? 78 : 66;
        consistencyValue = hasDefensive ? "Est. Balanced" : "Est. Cyclical";
    }

    const consistencyAction = consistencyScore < 70
        ? "Return consistency has been choppy relative to risk taken. Balancing cyclical equities with defensive income or quality factors can smooth monthly return streams."
        : "Portfolio exhibits consistent historical monthly compounding relative to volatility.";

    // ── OVERALL WEIGHTED HEALTH SCORE (0–100) ─────────────────────────────────
    const overallScore = Math.round(
        (divScore * HEALTH_WEIGHTS.diversification) +
        (concScore * HEALTH_WEIGHTS.concentration) +
        (volScore * HEALTH_WEIGHTS.historicalVolatility) +
        (overlapScore * HEALTH_WEIGHTS.constituentOverlap) +
        (currScore * HEALTH_WEIGHTS.currencyExposure) +
        (costScore * HEALTH_WEIGHTS.fundCosts) +
        (consistencyScore * HEALTH_WEIGHTS.performanceConsistency)
    );

    let statusText = "Good";
    let statusColor = "#2ec282";
    let letterGrade = "A";
    if (overallScore >= 88) {
        statusText = "Institutional Grade";
        statusColor = "#d4a84b";
        letterGrade = "A+";
    } else if (overallScore >= 78) {
        statusText = "Robust";
        statusColor = "#2ec282";
        letterGrade = "A";
    } else if (overallScore >= 65) {
        statusText = "Moderate";
        statusColor = "#f59e0b";
        letterGrade = "B";
    } else {
        statusText = "Needs Attention";
        statusColor = "#e55661";
        letterGrade = "C";
    }

    // Actionable Recommendations
    const recommendations = [];

    if (concScore < 75 && sortedStockEntries.length > 0) {
        recommendations.push({
            type: "concentration",
            title: `High Single-Stock Exposure: ${topStockName} (${topSingleStock.toFixed(1)}%)`,
            desc: `Underlying exposure to ${topStockName} represents ${topSingleStock.toFixed(1)}% of your portfolio. Blending equal-weight or global funds can lift concentration score by +${Math.max(1, Math.round((85 - concScore) * HEALTH_WEIGHTS.concentration))} pts.`,
            actionText: "View X-Ray Breakdown",
            actionTab: "xray",
            potentialGain: Math.max(1, Math.round((85 - concScore) * HEALTH_WEIGHTS.concentration))
        });
    }

    if (maxPairOverlap >= 35 && resolvedEtfs.length >= 2) {
        recommendations.push({
            type: "overlap",
            title: `Underlying Overlap: ${maxOverlapPairLabel} (${maxPairOverlap.toFixed(0)}%)`,
            desc: `${maxOverlapPairLabel} share ${maxPairOverlap.toFixed(1)}% underlying holdings. Reviewing overlap can reduce redundant exposure and fee drag.`,
            actionText: "Inspect Overlap",
            actionTab: "overlap",
            potentialGain: Math.max(1, Math.round((90 - overlapScore) * HEALTH_WEIGHTS.constituentOverlap))
        });
    }

    if (costScore < 75) {
        recommendations.push({
            type: "cost",
            title: `Fee Drag Detected (Weighted TER: ${weightedTer.toFixed(2)}%)`,
            desc: `Weighted total expense ratio is ${weightedTer.toFixed(2)}% p.a. Switching high-cost funds for core index ETFs can boost your score by +${Math.max(1, Math.round((90 - costScore) * HEALTH_WEIGHTS.fundCosts))} pts.`,
            actionText: "Compare Low-Cost ETFs",
            actionTab: "screener",
            potentialGain: Math.max(1, Math.round((90 - costScore) * HEALTH_WEIGHTS.fundCosts))
        });
    }

    if (saExposure > 75) {
        recommendations.push({
            type: "geography",
            title: `Heavy Domestic SA Exposure (${saExposure.toFixed(0)}%)`,
            desc: `Over ${saExposure.toFixed(0)}% of capital is domestic SA. Adding global equity exposure (e.g. SYG500 or STXWDM) improves currency resilience.`,
            actionText: "Simulate Offshore Mix",
            actionTab: "optimizer",
            potentialGain: Math.max(1, Math.round((90 - currScore) * HEALTH_WEIGHTS.currencyExposure))
        });
    } else if (globalExposure > 85) {
        recommendations.push({
            type: "geography",
            title: `High Offshore Currency Exposure (${globalExposure.toFixed(0)}%)`,
            desc: `With ${globalExposure.toFixed(0)}% offshore allocation, sharp Rand rallies create short-term ZAR drawdowns. Consider balancing with domestic income assets.`,
            actionText: "Check Stress Test",
            actionTab: "backtester",
            potentialGain: 4
        });
    }

    if (effectiveVolPct > 18) {
        recommendations.push({
            type: "volatility",
            title: `Elevated Volatility (${effectiveVolPct.toFixed(1)}% p.a.)`,
            desc: `Portfolio annualised volatility exceeds 18%. Adding fixed income or gold ballast can smooth drawdowns and improve consistency.`,
            actionText: "Run Stress Test",
            actionTab: "backtester",
            potentialGain: Math.max(1, Math.round((85 - volScore) * HEALTH_WEIGHTS.historicalVolatility))
        });
    }

    if (recommendations.length === 0) {
        recommendations.push({
            type: "balanced",
            title: "Portfolio Well Structured",
            desc: "Your current allocation reflects healthy multi-asset diversification, low overlap, low cost drag, and balanced currency exposure.",
            actionText: "Run Stress Test",
            actionTab: "backtester",
            potentialGain: 0
        });
    }

    // Explicit, Rule-Based, Non-Prescriptive Factual Risk Flags
    const riskFlags = [];

    if (topSingleStock > 10.0) {
        riskFlags.push({
            id: "concentration_single_stock",
            name: "Single-Stock Concentration",
            triggerCondition: "Top underlying holding > 10.0%",
            currentValue: `${topSingleStock.toFixed(1)}% (${topStockName})`,
            threshold: "10.0%",
            explanation: `Portfolio has ${topSingleStock.toFixed(1)}% look-through exposure to ${topStockName}.`,
            severity: topSingleStock > 15.0 ? "warning" : "caution"
        });
    }

    if (top10Exposure > 45.0) {
        riskFlags.push({
            id: "concentration_top10",
            name: "Top 10 Holdings Concentration",
            triggerCondition: "Top 10 holdings > 45.0%",
            currentValue: `${top10Exposure.toFixed(1)}%`,
            threshold: "45.0%",
            explanation: `Top 10 underlying holdings represent ${top10Exposure.toFixed(1)}% of look-through exposure.`,
            severity: top10Exposure > 60.0 ? "warning" : "caution"
        });
    }

    if (maxPairOverlap >= 35.0) {
        riskFlags.push({
            id: "excessive_overlap",
            name: "Elevated Constituent Overlap",
            triggerCondition: "Pairwise ETF overlap >= 35.0%",
            currentValue: `${maxPairOverlap.toFixed(1)}% (${maxOverlapPairLabel})`,
            threshold: "35.0%",
            explanation: `${maxOverlapPairLabel} share ${maxPairOverlap.toFixed(1)}% underlying constituent overlap.`,
            severity: maxPairOverlap >= 55.0 ? "warning" : "caution"
        });
    }

    if (weightedTer > 0.40) {
        riskFlags.push({
            id: "high_cost",
            name: "Above-Average Fee Drag",
            triggerCondition: "Weighted TER > 0.40%",
            currentValue: `${weightedTer.toFixed(2)}%`,
            threshold: "0.40%",
            explanation: `Portfolio has an estimated weighted TER of ${weightedTer.toFixed(2)}% p.a.`,
            severity: "caution"
        });
    }

    if (effectiveVolPct > 18.0) {
        riskFlags.push({
            id: "high_volatility",
            name: "High Price Volatility",
            triggerCondition: "Annualised Volatility > 18.0%",
            currentValue: `${effectiveVolPct.toFixed(1)}%`,
            threshold: "18.0%",
            explanation: `Portfolio annualised volatility is ${effectiveVolPct.toFixed(1)}% (${volBasis.toLowerCase()}).`,
            severity: effectiveVolPct > 22.0 ? "warning" : "caution"
        });
    }

    if (saExposure > 75.0) {
        riskFlags.push({
            id: "high_sa_exposure",
            name: "High Domestic ZAR Exposure",
            triggerCondition: "South Africa exposure > 75.0%",
            currentValue: `${saExposure.toFixed(1)}%`,
            threshold: "75.0%",
            explanation: `Portfolio has ${saExposure.toFixed(1)}% exposure to domestic South African assets.`,
            severity: "caution"
        });
    } else if (globalExposure > 80.0) {
        riskFlags.push({
            id: "high_offshore_exposure",
            name: "High Offshore Currency Exposure",
            triggerCondition: "Offshore exposure > 80.0%",
            currentValue: `${globalExposure.toFixed(1)}%`,
            threshold: "80.0%",
            explanation: `Portfolio has ${globalExposure.toFixed(1)}% exposure to offshore hard currencies.`,
            severity: "caution"
        });
    }

    const coreComponents = {
        diversification: {
            name: "Diversification",
            score: divScore,
            weight: HEALTH_WEIGHTS.diversification,
            value: `${numAssetClasses} Classes · ${effectiveEtfBets.toFixed(1)} Bets`,
            dataBasis: "HISTORICAL",
            interpretation: divScore >= 80 ? "Broad Multi-Asset Spread" : "Concentrated in Few Asset Classes",
            why: divWhy,
            action: divAction,
            formula: "Asset Class Coverage + Inverse-HHI Effective ETF Bets + Look-Through Stock Count"
        },
        concentration: {
            name: "Concentration Risk",
            score: concScore,
            weight: HEALTH_WEIGHTS.concentration,
            value: `Top Stock: ${topSingleStock.toFixed(1)}%`,
            dataBasis: sortedStockEntries.length > 0 ? "HISTORICAL" : "ESTIMATE",
            interpretation: concScore >= 80 ? "Well-Distributed Capital" : "Vulnerable to Single-Issuer Drawdowns",
            why: concWhy,
            action: concAction,
            formula: "Penalised if top underlying stock >10%, top 3 stocks >25%, or single ETF >50%"
        },
        historicalVolatility: {
            name: "Historical Volatility",
            score: volScore,
            weight: HEALTH_WEIGHTS.historicalVolatility,
            value: `${effectiveVolPct.toFixed(1)}% p.a.`,
            dataBasis: volBasis,
            interpretation: volScore >= 75 ? "Balanced Risk-Return Profile" : "Elevated Return Dispersion",
            why: volWhy,
            action: volAction,
            formula: "Annualised standard deviation of aligned daily portfolio returns (√250 × σ_daily)"
        },
        constituentOverlap: {
            name: "Constituent Overlap",
            score: overlapScore,
            weight: HEALTH_WEIGHTS.constituentOverlap,
            value: tickers.length < 2 ? "Single ETF" : `${weightedOverlapPct.toFixed(1)}% Avg`,
            dataBasis: "HISTORICAL",
            interpretation: overlapScore >= 80 ? "Distinct Underlying Holdings" : "Duplicated Constituent Exposure",
            why: overlapWhy,
            action: overlapAction,
            formula: "Weight-adjusted pairwise look-through holdings overlap across ETF pairs"
        },
        currencyExposure: {
            name: "Currency Exposure",
            score: currScore,
            weight: HEALTH_WEIGHTS.currencyExposure,
            value: `${zarCurrPct}% ZAR / ${hardCurrPct}% FX`,
            dataBasis: "ESTIMATE",
            interpretation: currScore >= 75 ? "Balanced ZAR / Hard-Currency Mix" : "Skewed Currency Sensitivity",
            why: currWhy,
            action: currAction,
            formula: "Estimated domestic ZAR vs offshore hard-currency (USD/EUR/GBP) earnings look-through"
        },
        fundCosts: {
            name: "Fund Costs",
            score: costScore,
            weight: HEALTH_WEIGHTS.fundCosts,
            value: `${weightedTer.toFixed(2)}% TER`,
            dataBasis: "HISTORICAL",
            interpretation: costScore >= 80 ? "Low Fee Drag (<0.35%)" : "Above-Average Expense Ratio",
            why: costWhy,
            action: costAction,
            formula: "Weighted Average Total Expense Ratio vs 0.35% JSE broad-market ETF baseline"
        },
        performanceConsistency: {
            name: "Performance Consistency",
            score: consistencyScore,
            weight: HEALTH_WEIGHTS.performanceConsistency,
            value: consistencyValue,
            dataBasis: consistencyBasis,
            interpretation: consistencyScore >= 75 ? "Steady Historical Compounding" : "Higher Return Cyclicality",
            why: consistencyWhy,
            action: consistencyAction,
            formula: "Historical monthly positive hit-rate (60%) + Sharpe & drawdown stability (40%)"
        }
    };

    return {
        overallScore,
        statusText,
        statusColor,
        letterGrade,
        riskFlags,
        corePillarKeys: [...CORE_HEALTH_PILLAR_KEYS],
        components: {
            ...coreComponents,
            // Backward-compatible aliases for legacy callers
            costEfficiency: coreComponents.fundCosts,
            riskQuality: coreComponents.historicalVolatility,
            currencyBalance: coreComponents.currencyExposure
        },
        overlapPairs,
        recommendations,
        metricsSummary: {
            totalHoldings: tickers.length,
            weightedTer: Number(weightedTer.toFixed(2)),
            weightedYield: Number(weightedYield.toFixed(2)),
            weightedVolatility: Number(effectiveVolPct.toFixed(2)),
            weightedOverlapPct: Number(weightedOverlapPct.toFixed(1)),
            maxPairOverlapPct: Number(maxPairOverlap.toFixed(1)),
            maxOverlapPairLabel,
            positiveMonthRatePct: Number(positiveMonthRatePct.toFixed(1)),
            effectiveHoldingsCount: uniqueUnderlyingCount,
            effectiveEtfBets,
            topSingleStockPct: Number(topSingleStock.toFixed(1)),
            topStockName,
            saExposure: Number(saExposure.toFixed(1)),
            globalExposure: Number(globalExposure.toFixed(1)),
            hardCurrencyExposure: hardCurrPct,
            zarExposure: zarCurrPct
        }
    };
}

/**
 * Renders the rich interactive Portfolio Health Score breakdown modal HTML
 */
export function renderHealthScoreDetailModalHtml(customAllocations) {
    const health = calculatePortfolioHealth(customAllocations);
    const coreEntries = CORE_HEALTH_PILLAR_KEYS
        .map(k => [k, health.components[k]])
        .filter(([, c]) => Boolean(c));

    return `
        <div class="health-score-detail-view" style="padding: 14px; max-width: 740px; box-sizing: border-box;">
            <!-- Header Summary Banner -->
            <div style="display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 14px; padding: 18px; border-radius: var(--radius-md); background: rgba(212, 168, 75, 0.04); border: 1px solid rgba(212, 168, 75, 0.25); margin-bottom: 20px;">
                <div style="display: flex; align-items: center; gap: 16px;">
                    <div style="font-size: 40px; font-weight: 800; color: ${health.statusColor}; font-family: 'Outfit', sans-serif; line-height: 1;">
                        ${health.overallScore}
                        <span style="font-size: 15px; color: var(--text-muted); font-weight: 600;">/100</span>
                    </div>
                    <div>
                        <div style="display: flex; align-items: center; gap: 8px;">
                            <h3 style="margin: 0; font-size: 18px; font-weight: 800; color: var(--text-primary); font-family: 'Outfit', sans-serif;">
                                ${health.statusText}
                            </h3>
                            <span style="background: rgba(212, 168, 75, 0.15); color: ${health.statusColor}; font-size: 11px; font-weight: 800; padding: 2px 8px; border-radius: 4px;">
                                GRADE ${health.letterGrade}
                            </span>
                        </div>
                        <p style="margin: 4px 0 0 0; font-size: 11.5px; color: var(--text-secondary);">
                            Deterministic 0–100 health audit across 7 executive investment intelligence pillars.
                        </p>
                    </div>
                </div>
                <div style="display: flex; gap: 10px; font-size: 11px; flex-wrap: wrap;">
                    <div style="padding: 6px 10px; background: rgba(0,0,0,0.25); border-radius: 6px; border: 1px solid var(--border-color);">
                        <span style="color: var(--text-muted); display: block;">Holdings:</span>
                        <strong style="color: var(--text-primary);">${health.metricsSummary.totalHoldings} ETFs (~${health.metricsSummary.effectiveHoldingsCount} stocks)</strong>
                    </div>
                    <div style="padding: 6px 10px; background: rgba(0,0,0,0.25); border-radius: 6px; border: 1px solid var(--border-color);">
                        <span style="color: var(--text-muted); display: block;">Weighted TER:</span>
                        <strong style="color: var(--text-primary);">${health.metricsSummary.weightedTer}% p.a.</strong>
                    </div>
                    <div style="padding: 6px 10px; background: rgba(0,0,0,0.25); border-radius: 6px; border: 1px solid var(--border-color);">
                        <span style="color: var(--text-muted); display: block;">Avg Overlap:</span>
                        <strong style="color: var(--text-primary);">${health.metricsSummary.weightedOverlapPct}%</strong>
                    </div>
                </div>
            </div>

            <!-- Actionable Recommendations Strip -->
            ${health.recommendations && health.recommendations.length > 0 ? `
                <div style="margin-bottom: 20px;">
                    <h4 style="margin: 0 0 10px 0; font-size: 12px; font-weight: 800; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.5px;">
                        Top Recommendations
                    </h4>
                    <div style="display: flex; flex-direction: column; gap: 8px;">
                        ${health.recommendations.map(r => `
                            <div style="padding: 12px 16px; border-radius: var(--radius-sm); background: rgba(15, 23, 42, 0.6); border-left: 3px solid ${r.type === 'balanced' ? '#2ec282' : 'var(--accent)'}; border-top: 1px solid var(--border-color); border-right: 1px solid var(--border-color); border-bottom: 1px solid var(--border-color); display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap;">
                                <div style="flex: 1; min-width: 200px;">
                                    <div style="font-size: 12.5px; font-weight: 700; color: var(--text-primary);">${r.title}</div>
                                    <div style="font-size: 11px; color: var(--text-secondary); margin-top: 2px;">${r.desc}</div>
                                </div>
                                ${r.actionTab ? `
                                    <button type="button" onclick="window.closeCommandGlobalModal && window.closeCommandGlobalModal(event); window.switchTabTo && window.switchTabTo('${r.actionTab}')" style="background: rgba(212, 168, 75, 0.1); border: 1px solid var(--accent); color: var(--accent); font-size: 11px; font-weight: 700; padding: 6px 12px; border-radius: 6px; cursor: pointer; white-space: nowrap;">
                                        ${r.actionText} →
                                    </button>
                                ` : ''}
                            </div>
                        `).join('')}
                    </div>
                </div>
            ` : ''}

            <!-- 7 Pillars Grid -->
            <h4 style="margin: 0 0 10px 0; font-size: 12px; font-weight: 800; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.5px;">
                7 Quantitative Health Pillars
            </h4>
            <div style="display: flex; flex-direction: column; gap: 10px;">
                ${coreEntries.map(([, c]) => {
                    const scoreColor = c.score >= 80 ? '#2ec282' : (c.score >= 65 ? '#f59e0b' : '#e55661');
                    const basisColor = c.dataBasis === 'HISTORICAL' ? '#2ec282' : '#f59e0b';
                    return `
                        <div class="health-factor-card" style="padding: 14px 16px; background: rgba(15, 23, 42, 0.45); border-radius: var(--radius-sm); border: 1px solid var(--border-color); display: flex; flex-direction: column; gap: 8px;">
                            <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 6px;">
                                <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                                    <span style="font-size: 13px; font-weight: 800; color: var(--text-primary);">${c.name}</span>
                                    <span style="font-size: 10px; color: var(--text-muted); background: rgba(255,255,255,0.05); padding: 1px 6px; border-radius: 4px;">
                                        Weight: ${(c.weight * 100).toFixed(0)}%
                                    </span>
                                    <span style="font-size: 9px; font-weight: 700; color: ${basisColor}; background: rgba(255,255,255,0.04); border: 1px solid ${basisColor}44; padding: 1px 6px; border-radius: 4px;">
                                        ${c.dataBasis === 'HISTORICAL' ? 'HISTORICAL' : 'ESTIMATE'}
                                    </span>
                                </div>
                                <div style="display: flex; align-items: center; gap: 8px;">
                                    <span style="font-size: 11px; font-weight: 700; color: var(--text-secondary);">${c.value}</span>
                                    <span style="font-size: 13px; font-weight: 800; color: ${scoreColor}; font-family: 'Outfit'; min-width: 48px; text-align: right;">
                                        ${c.score} / 100
                                    </span>
                                </div>
                            </div>

                            <!-- Progress Bar -->
                            <div style="width: 100%; height: 5px; background: rgba(255,255,255,0.08); border-radius: 10px; overflow: hidden;">
                                <div style="width: ${c.score}%; height: 100%; background: ${scoreColor}; border-radius: 10px; transition: width 0.3s ease;"></div>
                            </div>

                            <!-- WHY & ACTION Details -->
                            <div style="display: grid; grid-template-columns: 1fr; gap: 6px; margin-top: 4px; font-size: 11px; line-height: 1.45;">
                                <div style="color: var(--text-secondary);">
                                    <strong style="color: var(--text-primary);">Why:</strong> ${c.why}
                                </div>
                                <div style="color: var(--text-muted); background: rgba(0,0,0,0.2); padding: 6px 10px; border-radius: 4px; border-left: 2px solid ${scoreColor};">
                                    <strong style="color: ${scoreColor};">Action:</strong> ${c.action}
                                </div>
                            </div>

                            <div style="font-size: 9.5px; color: var(--text-muted); margin-top: 2px;">
                                <strong>Formula:</strong> ${c.formula}
                            </div>
                        </div>
                    `;
                }).join('')}
            </div>
        </div>
    `;
}

if (typeof window !== "undefined") {
    window.calculatePortfolioHealth = calculatePortfolioHealth;
    window.renderHealthScoreDetailModalHtml = renderHealthScoreDetailModalHtml;
}
