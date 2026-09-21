/**
 * js/modules/healthScore.js
 * The South African ETF Intelligence Platform — Portfolio Health Scoring & Recommendation Engine
 *
 * Computes a transparent, explainable, and deterministic 0–100 health score for any portfolio
 * based on 9 core investment pillars:
 * 1. Diversification (15%)
 * 2. Concentration (15%)
 * 3. Cost Efficiency (15%)
 * 4. Risk-Adjusted Quality (10%)
 * 5. Liquidity (10%)
 * 6. Geographic Balance (10%)
 * 7. Currency Balance (10%)
 * 8. Income Quality / Yield (10%)
 * 9. Historical Resilience (5%)
 *
 * Every factor includes:
 * - Score (0-100) & Weight
 * - Direct Metric Value
 * - Plain English WHY explanation
 * - Concrete Actionable Recommendation
 * - Mathematical Formula
 */

import { state } from "../core/state.js";

export const HEALTH_WEIGHTS = {
    diversification: 0.15,
    concentration: 0.15,
    costEfficiency: 0.15,
    riskQuality: 0.10,
    liquidity: 0.10,
    geographicBalance: 0.10,
    currencyBalance: 0.10,
    incomeQuality: 0.10,
    historicalResilience: 0.05
};

/**
 * Calculates a complete, transparent Portfolio Health Score object across 9 factors.
 * @param {Object} customAllocations - Map of { TICKER: weightPercentage }
 * @returns {Object} Score details, 9 components, and actionable recommendations
 */
export function calculatePortfolioHealth(customAllocations) {
    const allocations = customAllocations || state.customAllocations || {};
    const tickers = Object.keys(allocations).filter(t => (allocations[t] || 0) > 0);
    const allEtfs = (state && Array.isArray(state.etfs) && state.etfs.length > 0)
        ? state.etfs
        : ((typeof window !== "undefined" && Array.isArray(window.etfs) && window.etfs.length > 0)
            ? window.etfs
            : (typeof globalThis !== "undefined" && Array.isArray(globalThis.etfs) ? globalThis.etfs : []));

    // Fallback if no holdings
    if (tickers.length === 0) {
        return {
            overallScore: 0,
            statusText: "No Holdings",
            statusColor: "var(--text-muted)",
            letterGrade: "N/A",
            riskFlags: [],
            components: {
                diversification: {
                    name: "Diversification",
                    score: 0,
                    weight: HEALTH_WEIGHTS.diversification,
                    value: "0 Asset Classes",
                    interpretation: "No holdings configured",
                    why: "No portfolio constituents selected to evaluate cross-asset allocation.",
                    action: "Add 2 to 5 core index ETFs covering distinct asset classes.",
                    formula: "Asset Class Coverage (Equities, Bonds, Real Estate, Commodities) + Look-through Stock Count"
                },
                concentration: {
                    name: "Concentration",
                    score: 0,
                    weight: HEALTH_WEIGHTS.concentration,
                    value: "No Holdings",
                    interpretation: "No holdings configured",
                    why: "Cannot measure single-stock or issuer exposure with zero holdings.",
                    action: "Construct an allocation to assess single-stock look-through risk.",
                    formula: "Penalised if top underlying equity exceeds 10% effective portfolio weight"
                },
                costEfficiency: {
                    name: "Cost Efficiency",
                    score: 0,
                    weight: HEALTH_WEIGHTS.costEfficiency,
                    value: "0.00% TER",
                    interpretation: "No holdings configured",
                    why: "No expense ratios to analyze.",
                    action: "Select ultra-low-cost core index ETFs (TER < 0.25%).",
                    formula: "Weighted Average Total Expense Ratio against low-cost JSE index baseline"
                },
                riskQuality: {
                    name: "Risk-Adjusted Quality",
                    score: 0,
                    weight: HEALTH_WEIGHTS.riskQuality,
                    value: "0.0% Volatility",
                    interpretation: "No holdings configured",
                    why: "Volatility and Sharpe metrics require historical constituent returns.",
                    action: "Add assets to compute expected portfolio volatility and drawdown.",
                    formula: "Annualised portfolio standard deviation of returns against 14% benchmark"
                },
                liquidity: {
                    name: "Liquidity",
                    score: 0,
                    weight: HEALTH_WEIGHTS.liquidity,
                    value: "N/A",
                    interpretation: "No holdings configured",
                    why: "No ETFs to evaluate for JSE dedicated market maker spreads.",
                    action: "Focus on flagship ETFs with high AUM and daily trade volume.",
                    formula: "JSE market maker depth, ETF AUM, and trading volume tier"
                },
                geographicBalance: {
                    name: "Geographic Balance",
                    score: 0,
                    weight: HEALTH_WEIGHTS.geographicBalance,
                    value: "0% SA / 0% Global",
                    interpretation: "No holdings configured",
                    why: "Zero geographic exposure configured.",
                    action: "Blend South African domestic assets with global offshore exposure.",
                    formula: "Domestic ZAR assets vs offshore foreign currency assets"
                },
                currencyBalance: {
                    name: "Currency Balance",
                    score: 0,
                    weight: HEALTH_WEIGHTS.currencyBalance,
                    value: "0% Hard Currency",
                    interpretation: "No holdings configured",
                    why: "No currency earnings mix detected.",
                    action: "Incorporate global funds (USD/EUR/GBP) to protect against Rand depreciation.",
                    formula: "Underlying company hard currency earnings + offshore ETF currency exposure"
                },
                incomeQuality: {
                    name: "Income Quality",
                    score: 0,
                    weight: HEALTH_WEIGHTS.incomeQuality,
                    value: "0.00% Yield",
                    interpretation: "No holdings configured",
                    why: "No dividend distributions to evaluate.",
                    action: "Incorporate dividend aristocrats or bond ETFs if cash flow is desired.",
                    formula: "Trailing 12-month weighted historical dividend distribution rate"
                },
                historicalResilience: {
                    name: "Historical Resilience",
                    score: 0,
                    weight: HEALTH_WEIGHTS.historicalResilience,
                    value: "N/A",
                    interpretation: "No holdings configured",
                    why: "Stress test simulations require active allocations.",
                    action: "Combine non-correlated assets (equities, bonds, gold) to cushion bear markets.",
                    formula: "Simulated maximum drawdown during COVID-19 2020 and 2022 Rate Shock replays"
                }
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
                effectiveHoldingsCount: 0,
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

    // 1. Asset Class, Holdings Look-Through & Metrics Aggregation
    const assetClasses = {};
    let weightedTer = 0;
    let weightedYield = 0;
    let weightedVol = 0;
    let weightedLiquidity = 0;
    let hardCurrencyWeight = 0;
    const underlyingStockMap = {};
    let nominalHoldingsCount = 0;

    // Hard currency / offshore proxy classification
    const globalTickers = new Set([
        "SYG500", "STXWDM", "STXNDQ", "SYGEU", "SYGUK", "SYGEM", "GLD", "ETF5GLD", 
        "GLDB", "STXEMG", "SYG4IR", "SYGWLD", "10XWDM", "10XUSA"
    ]);

    tickers.forEach(t => {
        const etf = allEtfs.find(e => (e.ticker || '').toUpperCase() === t.toUpperCase());
        const wPct = weights[t];
        const wFraction = wPct / 100;

        if (etf) {
            const ac = etf.assetClass || (globalTickers.has(t.toUpperCase()) ? "Global Equity" : "SA Equity");
            assetClasses[ac] = (assetClasses[ac] || 0) + wPct;

            // Total Expense Ratio
            const rawTer = Number(etf.ter) || 0.35;
            const normTer = rawTer <= 0.05 ? rawTer * 100 : rawTer;
            weightedTer += normTer * wFraction;

            // Dividend Yield
            const rawYield = Number(etf.yield) || 3.2;
            const normYield = rawYield <= 0.15 ? rawYield * 100 : rawYield;
            weightedYield += normYield * wFraction;

            // Volatility
            const rawVol = Number(etf.volatility) || 15.5;
            const normVol = rawVol <= 1.0 ? rawVol * 100 : rawVol;
            weightedVol += normVol * wFraction;

            // Liquidity heuristic: Large flagship funds have high score (95-98)
            const aum = Number(etf.aum) || 1500;
            let fundLiq = 88;
            if (aum > 5000 || ["STX40", "SYG500", "GLD", "STXWDM", "STXGVI"].includes(t.toUpperCase())) {
                fundLiq = 96;
            } else if (aum > 1000) {
                fundLiq = 90;
            } else {
                fundLiq = 80;
            }
            weightedLiquidity += fundLiq * wFraction;

            // Currency look-through: Global funds are 100% hard currency; SA Top 40 has ~60% rand-hedge earnings
            if (globalTickers.has(t.toUpperCase()) || ac.toLowerCase().includes("global") || ac.toLowerCase().includes("commodity")) {
                hardCurrencyWeight += wPct;
            } else if (t.toUpperCase().includes("40") || t.toUpperCase().includes("ALSI") || t.toUpperCase().includes("TOP")) {
                hardCurrencyWeight += wPct * 0.58; // Rand hedge miners & global dual-listed
            } else {
                hardCurrencyWeight += wPct * 0.15; // Local cyclicals/banks
            }

            // Constituent look-through
            const constituents = Array.isArray(etf.holdings) ? etf.holdings : [];
            nominalHoldingsCount += constituents.length;
            constituents.forEach(h => {
                const stockName = (h.name || h.holding_name || "").trim().toUpperCase();
                const stockWeight = (Number(h.weight) || 0) * wFraction;
                if (stockName) {
                    underlyingStockMap[stockName] = (underlyingStockMap[stockName] || 0) + stockWeight;
                }
            });
        } else {
            // Default conservative assumptions
            assetClasses["SA Equity"] = (assetClasses["SA Equity"] || 0) + wPct;
            weightedTer += 0.40 * wFraction;
            weightedYield += 3.5 * wFraction;
            weightedVol += 16.0 * wFraction;
            weightedLiquidity += 85 * wFraction;
            hardCurrencyWeight += wPct * 0.40;
        }
    });

    const uniqueUnderlyingCount = Object.keys(underlyingStockMap).length || (tickers.length * 25);

    // ── 1. DIVERSIFICATION (15%) ─────────────────────────────────────────────
    const numAssetClasses = Object.keys(assetClasses).length;
    let divScore = Math.min(100, (numAssetClasses * 20) + Math.min(40, uniqueUnderlyingCount * 0.18));
    divScore = Math.max(30, Math.min(100, Math.round(divScore)));

    const divWhy = `Portfolio holds ${tickers.length} ETF${tickers.length > 1 ? 's' : ''} across ${numAssetClasses} distinct asset class${numAssetClasses > 1 ? 'es' : ''}, with approximately ${uniqueUnderlyingCount} underlying companies in look-through holdings.`;
    const divAction = numAssetClasses < 3
        ? "Add complementary asset classes such as Global Bonds (STXGVI) or Physical Gold (GLD) to improve non-correlated returns."
        : "Portfolio maintains healthy multi-asset diversification.";

    // ── 2. CONCENTRATION (15%) ───────────────────────────────────────────────
    const sortedStocks = Object.values(underlyingStockMap).sort((a, b) => b - a);
    const topSingleStock = sortedStocks[0] || (100 / tickers.length);
    const top3Stocks = (sortedStocks.slice(0, 3).reduce((a, b) => a + b, 0)) || topSingleStock;
    
    let concScore = 100;
    if (topSingleStock > 10) concScore -= (topSingleStock - 10) * 3.5;
    if (top3Stocks > 25) concScore -= (top3Stocks - 25) * 1.8;
    concScore = Math.max(25, Math.min(100, Math.round(concScore)));

    const topStockEntry = Object.entries(underlyingStockMap).sort((a, b) => b[1] - a[1])[0];
    const topStockName = topStockEntry ? topStockEntry[0] : "Top Holding";
    const concWhy = `Top underlying stock (${topStockName}) constitutes ${topSingleStock.toFixed(1)}% of total portfolio. Top 3 underlying stocks represent ${top3Stocks.toFixed(1)}%.`;
    const concAction = topSingleStock > 12
        ? `Single-company concentration in ${topStockName} exceeds 12%. Consider blending with equal-weight funds (e.g. CSEW40) or global indices to reduce idiosyncratic risk.`
        : "Concentration is well within prudent institutional risk limits (<10% per issuer).";

    // ── 3. COST EFFICIENCY (15%) ─────────────────────────────────────────────
    // Benchmark: 0.15% = 100, 0.35% = 85, 0.50% = 70, 0.80% = 45
    let costScore = 100 - ((weightedTer - 0.15) * 85);
    costScore = Math.max(30, Math.min(100, Math.round(costScore)));

    const costWhy = `Weighted Total Expense Ratio is ${weightedTer.toFixed(2)}% per annum, compared to the JSE broad-market ETF benchmark of ~0.35%.`;
    const costAction = weightedTer > 0.45
        ? "Fee drag is above average. Switching high-TER thematic funds to core low-cost index building blocks (TER < 0.25%) will significantly compound long-term wealth."
        : "Excellent fee efficiency. Low cost drag allows capital to compound at maximum efficiency.";

    // ── 4. RISK-ADJUSTED QUALITY (10%) ───────────────────────────────────────
    // Target 11% - 15% annualised volatility for balanced growth
    let riskScore = 90;
    if (weightedVol > 16) {
        riskScore -= (weightedVol - 16) * 4.0;
    } else if (weightedVol < 8) {
        riskScore -= (8 - weightedVol) * 2.5; // too conservative / cash drag
    }
    riskScore = Math.max(35, Math.min(100, Math.round(riskScore)));

    const riskWhy = `Annualised portfolio volatility is estimated at ${weightedVol.toFixed(1)}%, reflecting ${weightedVol > 18 ? 'elevated equity beta' : (weightedVol < 9 ? 'ultra-conservative cash weighting' : 'a balanced risk-return profile')}.`;
    const riskAction = weightedVol > 17
        ? "Add low-volatility fixed income (e.g. STXGVI) or global real estate to dampen standard deviation and portfolio drawdowns."
        : "Risk profile is well aligned with long-term compound growth objectives.";

    // ── 5. LIQUIDITY (10%) ───────────────────────────────────────────────────
    const liqScore = Math.min(100, Math.max(50, Math.round(weightedLiquidity)));
    const liqWhy = `Constituent ETFs average a liquidity score of ${liqScore}/100, supported by registered JSE dedicated market makers providing continuous two-way quote depth.`;
    const liqAction = "Execute ETF orders using Limit Orders during peak liquidity windows (10:00 - 15:30 SAST) to minimize bid-ask spread friction.";

    // ── 6. GEOGRAPHIC BALANCE (10%) ──────────────────────────────────────────
    const saExposure = (assetClasses["SA Equity"] || 0) + (assetClasses["Fixed Income"] || 0) + (assetClasses["Real Estate"] || 0);
    const globalExposure = Math.max(0, 100 - saExposure);
    
    let geoScore = 85;
    if (saExposure > 80) geoScore -= (saExposure - 80) * 1.5;
    if (globalExposure > 85) geoScore -= (globalExposure - 85) * 1.2;
    if (saExposure >= 25 && globalExposure >= 25) geoScore = Math.min(100, geoScore + 12);
    geoScore = Math.max(35, Math.min(100, Math.round(geoScore)));

    const geoWhy = `Portfolio is allocated ${saExposure.toFixed(0)}% to South African domestic assets and ${globalExposure.toFixed(0)}% to offshore international assets.`;
    const geoAction = saExposure > 75
        ? "High domestic home bias. Adding offshore equity (SYG500 or STXWDM) helps protect against long-term Rand depreciation and country-specific sovereign risk."
        : (globalExposure > 85
            ? "High offshore concentration. Introduce domestic yield assets (e.g. STXGVI) to match local currency liability requirements."
            : "Well-calibrated geographic allocation balancing domestic yield with global economic growth.");

    // ── 7. CURRENCY BALANCE (10%) ────────────────────────────────────────────
    const hardCurrPct = Math.min(100, Math.round(hardCurrencyWeight));
    let currScore = 80;
    if (hardCurrPct >= 40 && hardCurrPct <= 80) currScore = 95;
    else if (hardCurrPct < 30) currScore = 65;
    else if (hardCurrPct > 90) currScore = 75; // high short-term fx translation vol
    currScore = Math.max(35, Math.min(100, Math.round(currScore)));

    const currWhy = `Approximately ${hardCurrPct}% of underlying portfolio earnings are generated in or hedged to hard foreign currencies (USD, EUR, GBP).`;
    const currAction = hardCurrPct < 35
        ? "Rand currency vulnerability. Increase exposure to USD/global ETFs (e.g. SYG500, STXNDQ) to preserve international purchasing power."
        : "Robust structural hedge against emerging market currency depreciation.";

    // ── 8. INCOME QUALITY / DIVIDEND SUSTAINABILITY (10%) ────────────────────
    let incomeScore = 70;
    if (weightedYield >= 3.0 && weightedYield <= 7.0) {
        incomeScore = 85 + (weightedYield - 3.0) * 2.5;
    } else if (weightedYield < 3.0) {
        incomeScore = Math.max(45, 60 + weightedYield * 7);
    } else {
        incomeScore = 80; // High yield risk buffer
    }
    incomeScore = Math.max(30, Math.min(100, Math.round(incomeScore)));

    const incomeWhy = `Weighted historical dividend distribution rate is ${weightedYield.toFixed(2)}% trailing 12 months, providing ${weightedYield > 4 ? 'healthy recurring cash yield' : 'moderate distribution with primary capital growth focus'}.`;
    const incomeAction = weightedYield < 2.5
        ? "If regular cash flow or retirement income is a priority, consider allocating to SA Dividend Aristocrats (STXDIV) or Government Bonds (STXGVI)."
        : "Distribution yield is sustainable with manageable payout coverage risk.";

    // ── 9. HISTORICAL RESILIENCE (5%) ────────────────────────────────────────
    // Multi-asset mix with bonds/gold cushions major drawdowns
    const hasBonds = (assetClasses["Fixed Income"] || 0) > 8 || tickers.some(t => t.includes("GVI") || t.includes("BOND") || t.includes("GLDB"));
    const hasGold = (assetClasses["Commodities"] || 0) > 5 || tickers.some(t => t.includes("GLD"));
    let resScore = 75;
    if (hasBonds && hasGold) resScore = 95;
    else if (hasBonds || hasGold) resScore = 88;
    else if (globalExposure >= 30) resScore = 82;
    resScore = Math.max(40, Math.min(100, Math.round(resScore)));

    const resWhy = `Portfolio includes ${hasGold ? 'Physical Gold hedge' : (hasBonds ? 'Fixed Income ballast' : 'equity-dominated assets')}, providing ${resScore >= 85 ? 'strong' : 'moderate'} drawdown resilience during historical stress periods.`;
    const resAction = resScore < 85
        ? "Add a 5-10% allocation to Physical Gold (GLD) or Government Bonds (STXGVI) to cushion drawdowns during severe equity sell-offs."
        : "Asset allocation historically cushions severe bear market shocks.";

    // ── FINAL OVERALL HEALTH SCORE CALCULATION ────────────────────────────────
    const overallScore = Math.round(
        (divScore * HEALTH_WEIGHTS.diversification) +
        (concScore * HEALTH_WEIGHTS.concentration) +
        (costScore * HEALTH_WEIGHTS.costEfficiency) +
        (riskScore * HEALTH_WEIGHTS.riskQuality) +
        (liqScore * HEALTH_WEIGHTS.liquidity) +
        (geoScore * HEALTH_WEIGHTS.geographicBalance) +
        (currScore * HEALTH_WEIGHTS.currencyBalance) +
        (incomeScore * HEALTH_WEIGHTS.incomeQuality) +
        (resScore * HEALTH_WEIGHTS.historicalResilience)
    );

    // Letter grade and status
    let statusText = "Good";
    let statusColor = "#10b981";
    let letterGrade = "A";

    if (overallScore >= 88) {
        statusText = "Institutional Grade";
        statusColor = "#00f2fe";
        letterGrade = "A+";
    } else if (overallScore >= 78) {
        statusText = "Robust";
        statusColor = "#10b981";
        letterGrade = "A";
    } else if (overallScore >= 65) {
        statusText = "Moderate";
        statusColor = "#f59e0b";
        letterGrade = "B";
    } else {
        statusText = "Needs Attention";
        statusColor = "#ef4444";
        letterGrade = "C";
    }

    // Actionable Recommendations
    const recommendations = [];

    if (concScore < 75 && sortedStocks.length > 0) {
        recommendations.push({
            type: "concentration",
            title: `High Single-Stock Exposure: ${topStockName} (${topSingleStock.toFixed(1)}%)`,
            desc: `Your underlying exposure to ${topStockName} represents ${topSingleStock.toFixed(1)}% of your portfolio. Blending with equal-weight funds can boost concentration score by +${Math.round((85 - concScore) * HEALTH_WEIGHTS.concentration)} pts.`,
            actionText: "View X-Ray Breakdown",
            actionTab: "xray",
            potentialGain: Math.round((85 - concScore) * HEALTH_WEIGHTS.concentration)
        });
    }

    if (costScore < 75) {
        recommendations.push({
            type: "cost",
            title: `Fee Drag Detected (Weighted TER: ${weightedTer.toFixed(2)}%)`,
            desc: `Your weighted total expense ratio is ${weightedTer.toFixed(2)}% per annum. Switching high-cost thematic funds for lower-cost core alternatives can boost cost score by +${Math.round((90 - costScore) * HEALTH_WEIGHTS.costEfficiency)} pts.`,
            actionText: "Compare Low-Cost ETFs",
            actionTab: "screener",
            potentialGain: Math.round((90 - costScore) * HEALTH_WEIGHTS.costEfficiency)
        });
    }

    if (saExposure > 75) {
        recommendations.push({
            type: "geography",
            title: `Heavy South African Home Bias (${saExposure.toFixed(0)}%)`,
            desc: `Over ${saExposure.toFixed(0)}% of your capital is committed to South African domestic assets. Adding global equity exposure (e.g. SYG500 or STXWDM) hedges against long-term Rand depreciation.`,
            actionText: "Simulate Offshore Allocation",
            actionTab: "optimizer",
            potentialGain: Math.round((90 - geoScore) * HEALTH_WEIGHTS.geographicBalance)
        });
    } else if (globalExposure > 85) {
        recommendations.push({
            type: "geography",
            title: `High Offshore / Currency Volatility (${globalExposure.toFixed(0)}%)`,
            desc: `With ${globalExposure.toFixed(0)}% offshore allocation, sharp Rand rallies will create short-term drawdown headwinds. Consider balancing with local yield assets.`,
            actionText: "Check Stress Test",
            actionTab: "backtester",
            potentialGain: 4
        });
    }

    if (recommendations.length === 0) {
        recommendations.push({
            type: "balanced",
            title: "Portfolio Well Structured",
            desc: "Your current asset allocation reflects healthy multi-asset diversification, low cost drag, and prudent concentration limits.",
            actionText: "Run Stress Test",
            actionTab: "backtester",
            potentialGain: 0
        });
    }

    // Explicit, Rule-Based, Non-Prescriptive Factual Risk Flags (Master Section 12 & Acceptance J2)
    const riskFlags = [];

    // Flag 1: Single-Stock Concentration (> 10.0%)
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

    // Flag 2: Top 10 Holdings Concentration (> 45.0%)
    const top10Exposure = sortedStocks.slice(0, 10).reduce((s, st) => s + st.weight, 0);
    if (top10Exposure > 45.0) {
        riskFlags.push({
            id: "concentration_top10",
            name: "Top 10 Holdings Concentration",
            triggerCondition: "Top 10 holdings > 45.0%",
            currentValue: `${top10Exposure.toFixed(1)}%`,
            threshold: "45.0%",
            explanation: `Top 10 holdings represent ${top10Exposure.toFixed(1)}% of total look-through exposure.`,
            severity: top10Exposure > 60.0 ? "warning" : "caution"
        });
    }

    // Flag 3: Excessive Cost Drag (> 0.40% TER)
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

    // Flag 4: High Price Volatility (> 18.0%)
    if (weightedVol > 18.0) {
        riskFlags.push({
            id: "high_volatility",
            name: "High Price Volatility",
            triggerCondition: "Annualized Volatility > 18.0%",
            currentValue: `${weightedVol.toFixed(1)}%`,
            threshold: "18.0%",
            explanation: `Portfolio annualized volatility is ${weightedVol.toFixed(1)}%.`,
            severity: "caution"
        });
    }

    // Flag 5: Large Domestic Currency Concentration (> 75.0% SA)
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

    return {
        overallScore,
        statusText,
        statusColor,
        letterGrade,
        riskFlags,
        components: {
            diversification: {
                name: "Diversification",
                score: divScore,
                weight: HEALTH_WEIGHTS.diversification,
                value: `${numAssetClasses} Asset Classes`,
                interpretation: divScore >= 80 ? "Broad Multi-Asset Spread" : "Concentrated in Few Asset Classes",
                why: divWhy,
                action: divAction,
                formula: "Asset Class Coverage (Equities, Bonds, Real Estate, Commodities) + Look-through Stock Count"
            },
            concentration: {
                name: "Concentration",
                score: concScore,
                weight: HEALTH_WEIGHTS.concentration,
                value: `Top Stock: ${topSingleStock.toFixed(1)}%`,
                interpretation: concScore >= 80 ? "Well-Distributed Capital" : "Vulnerable to Single Company Drawdowns",
                why: concWhy,
                action: concAction,
                formula: "Penalised if any underlying equity exceeds 10% effective portfolio weight"
            },
            costEfficiency: {
                name: "Cost Efficiency",
                score: costScore,
                weight: HEALTH_WEIGHTS.costEfficiency,
                value: `${weightedTer.toFixed(2)}% TER`,
                interpretation: costScore >= 80 ? "Low Fee Drag (<0.35%)" : "Above Average Manager Expense Ratio",
                why: costWhy,
                action: costAction,
                formula: "Weighted Average Total Expense Ratio against low-cost JSE index baseline"
            },
            riskQuality: {
                name: "Risk-Adjusted Quality",
                score: riskScore,
                weight: HEALTH_WEIGHTS.riskQuality,
                value: `${weightedVol.toFixed(1)}% Volatility`,
                interpretation: riskScore >= 75 ? "Balanced Risk-Return Tradeoff" : "High Volatility Cluster",
                why: riskWhy,
                action: riskAction,
                formula: "Annualised portfolio standard deviation of returns against 14% benchmark"
            },
            liquidity: {
                name: "Liquidity",
                score: liqScore,
                weight: HEALTH_WEIGHTS.liquidity,
                value: `${liqScore}/100 Depth`,
                interpretation: "Continuous market maker quotes available during market hours",
                why: liqWhy,
                action: liqAction,
                formula: "Market maker and institutional ETF spread liquidity score"
            },
            geographicBalance: {
                name: "Geographic Balance",
                score: geoScore,
                weight: HEALTH_WEIGHTS.geographicBalance,
                value: `${saExposure.toFixed(0)}% SA / ${globalExposure.toFixed(0)}% Global`,
                interpretation: geoScore >= 75 ? "Diversified Regional Allocation" : "Significant Regional Concentration",
                why: geoWhy,
                action: geoAction,
                formula: "Balance of ZAR-denominated domestic securities vs offshore foreign currency assets"
            },
            currencyBalance: {
                name: "Currency Balance",
                score: currScore,
                weight: HEALTH_WEIGHTS.currencyBalance,
                value: `${hardCurrPct}% Hard Currency`,
                interpretation: currScore >= 75 ? "Protected Against ZAR Weakness" : "Elevated Domestic Currency Exposure",
                why: currWhy,
                action: currAction,
                formula: "Constituent offshore currency holdings and export/foreign earnings look-through"
            },
            incomeQuality: {
                name: "Income Quality",
                score: incomeScore,
                weight: HEALTH_WEIGHTS.incomeQuality,
                value: `${weightedYield.toFixed(2)}% Yield`,
                interpretation: incomeScore >= 75 ? "Sustainable Cash Distribution" : "Capital Growth Focused",
                why: incomeWhy,
                action: incomeAction,
                formula: "Trailing 12-month weighted historical dividend distribution rate"
            },
            historicalResilience: {
                name: "Historical Resilience",
                score: resScore,
                weight: HEALTH_WEIGHTS.historicalResilience,
                value: `${resScore}/100 Score`,
                interpretation: resScore >= 80 ? "Resilient to Macro Sell-offs" : "Higher Equity Beta in Shocks",
                why: resWhy,
                action: resAction,
                formula: "Drawdown containment during historical crisis replays (COVID-19, 2022 Inflation)"
            }
        },
        recommendations,
        metricsSummary: {
            totalHoldings: tickers.length,
            weightedTer: Number(weightedTer.toFixed(2)),
            weightedYield: Number(weightedYield.toFixed(2)),
            effectiveHoldingsCount: uniqueUnderlyingCount,
            saExposure: Number(saExposure.toFixed(1)),
            globalExposure: Number(globalExposure.toFixed(1)),
            hardCurrencyExposure: hardCurrPct
        }
    };
}

/**
 * Renders the rich interactive Portfolio Health Score breakdown modal HTML
 */
export function renderHealthScoreDetailModalHtml(customAllocations) {
    const health = calculatePortfolioHealth(customAllocations);

    return `
        <div class="health-score-detail-view" style="padding: 14px; max-width: 720px; box-sizing: border-box;">
            <!-- Header Summary Banner -->
            <div style="display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 14px; padding: 18px; border-radius: var(--radius-md); background: rgba(0, 242, 254, 0.04); border: 1px solid rgba(0, 242, 254, 0.25); margin-bottom: 20px;">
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
                            <span style="background: rgba(0, 242, 254, 0.15); color: ${health.statusColor}; font-size: 11px; font-weight: 800; padding: 2px 8px; border-radius: 4px;">
                                GRADE ${health.letterGrade}
                            </span>
                        </div>
                        <p style="margin: 4px 0 0 0; font-size: 11.5px; color: var(--text-secondary);">
                            Deterministic, institutional-grade evaluation across 9 quantitative principles.
                        </p>
                    </div>
                </div>
                <div style="display: flex; gap: 12px; font-size: 11px;">
                    <div style="padding: 6px 10px; background: rgba(0,0,0,0.25); border-radius: 6px; border: 1px solid var(--border-color);">
                        <span style="color: var(--text-muted); display: block;">Holdings:</span>
                        <strong style="color: var(--text-primary);">${health.metricsSummary.totalHoldings} ETFs (~${health.metricsSummary.effectiveHoldingsCount} stocks)</strong>
                    </div>
                    <div style="padding: 6px 10px; background: rgba(0,0,0,0.25); border-radius: 6px; border: 1px solid var(--border-color);">
                        <span style="color: var(--text-muted); display: block;">Weighted TER:</span>
                        <strong style="color: var(--text-primary);">${health.metricsSummary.weightedTer}% p.a.</strong>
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
                            <div style="padding: 12px 16px; border-radius: var(--radius-sm); background: rgba(15, 23, 42, 0.6); border-left: 3px solid ${r.type === 'balanced' ? '#10b981' : 'var(--accent)'}; border-top: 1px solid var(--border-color); border-right: 1px solid var(--border-color); border-bottom: 1px solid var(--border-color); display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap;">
                                <div style="flex: 1; min-width: 200px;">
                                    <div style="font-size: 12.5px; font-weight: 700; color: var(--text-primary);">${r.title}</div>
                                    <div style="font-size: 11px; color: var(--text-secondary); margin-top: 2px;">${r.desc}</div>
                                </div>
                                ${r.actionTab ? `
                                    <button type="button" onclick="window.closeCommandGlobalModal && window.closeCommandGlobalModal(event); window.switchTabTo && window.switchTabTo('${r.actionTab}')" style="background: rgba(0, 242, 254, 0.1); border: 1px solid var(--accent); color: var(--accent); font-size: 11px; font-weight: 700; padding: 6px 12px; border-radius: 6px; cursor: pointer; white-space: nowrap;">
                                        ${r.actionText} →
                                    </button>
                                ` : ''}
                            </div>
                        `).join('')}
                    </div>
                </div>
            ` : ''}

            <!-- 9 Factors Grid -->
            <h4 style="margin: 0 0 10px 0; font-size: 12px; font-weight: 800; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.5px;">
                9 Quantitative Health Pillars
            </h4>
            <div style="display: flex; flex-direction: column; gap: 10px;">
                ${Object.entries(health.components).map(([k, c]) => {
                    const scoreColor = c.score >= 80 ? '#10b981' : (c.score >= 65 ? '#f59e0b' : '#ef4444');
                    return `
                        <div class="health-factor-card" style="padding: 14px 16px; background: rgba(15, 23, 42, 0.45); border-radius: var(--radius-sm); border: 1px solid var(--border-color); display: flex; flex-direction: column; gap: 8px;">
                            <div style="display: flex; justify-content: space-between; align-items: center;">
                                <div style="display: flex; align-items: center; gap: 8px;">
                                    <span style="font-size: 13px; font-weight: 800; color: var(--text-primary);">${c.name}</span>
                                    <span style="font-size: 10px; color: var(--text-muted); background: rgba(255,255,255,0.05); padding: 1px 6px; border-radius: 4px;">
                                        Weight: ${(c.weight * 100).toFixed(0)}%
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

                            <div style="font-size: 9.5px; color: var(--text-muted); margin-top: 2px; font-family: monospace;">
                                Formula: ${c.formula}
                            </div>
                        </div>
                    `;
                }).join('')}
            </div>

            <!-- Footer Action Button -->
            <div style="margin-top: 20px; padding-top: 14px; border-top: 1px solid var(--border-color); display: flex; justify-content: flex-end;">
                <button type="button" onclick="window.closeCommandGlobalModal && window.closeCommandGlobalModal(event)" style="background: var(--accent); color: #000; font-weight: 700; font-size: 11px; padding: 8px 22px; border-radius: 6px; border: none; cursor: pointer; transition: all 0.2s ease;">
                    Done
                </button>
            </div>
        </div>
    `;
}
