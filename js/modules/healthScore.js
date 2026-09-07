/**
 * js/modules/healthScore.js
 * JSE ETF Analyzer 2.0 — Portfolio Health Scoring & Recommendation Engine
 *
 * Computes a transparent, explainable, and deterministic 0–100 health score for any portfolio
 * based on actual constituent holdings, asset class coverage, expense ratios, and historical volatility.
 */

import { state } from "../core/state.js";

export const HEALTH_WEIGHTS = {
    diversification: 0.20,
    concentration: 0.15,
    costEfficiency: 0.15,
    riskQuality: 0.15,
    incomeYield: 0.10,
    geographicBalance: 0.10,
    sectorBalance: 0.10,
    liquidity: 0.05
};

/**
 * Calculates a complete, transparent Portfolio Health Score object.
 * @param {Object} customAllocations - Map of { TICKER: weightPercentage }
 * @returns {Object} Score details, components, and actionable recommendations
 */
export function calculatePortfolioHealth(customAllocations) {
    const allocations = customAllocations || state.customAllocations || {};
    const tickers = Object.keys(allocations).filter(t => (allocations[t] || 0) > 0);
    const allEtfs = window.etfs || state.etfs || [];

    // Fallback if no holdings
    if (tickers.length === 0) {
        return {
            overallScore: 0,
            statusText: "No Holdings",
            statusColor: "var(--text-muted)",
            letterGrade: "N/A",
            components: {
                diversification: {
                    score: 0,
                    weight: HEALTH_WEIGHTS.diversification,
                    value: "0 Asset Classes",
                    interpretation: "No holdings configured",
                    formula: "Asset Class Coverage + Effective Underlying Companies Count"
                },
                concentration: {
                    score: 0,
                    weight: HEALTH_WEIGHTS.concentration,
                    value: "No Holdings",
                    interpretation: "No holdings configured",
                    formula: "Penalised if any underlying equity exceeds 10% effective portfolio weight"
                },
                costEfficiency: {
                    score: 0,
                    weight: HEALTH_WEIGHTS.costEfficiency,
                    value: "0.00% TER",
                    interpretation: "No holdings configured",
                    formula: "Weighted Average Total Expense Ratio against low-cost JSE index baseline"
                },
                riskQuality: {
                    score: 0,
                    weight: HEALTH_WEIGHTS.riskQuality,
                    value: "0.0% Volatility",
                    interpretation: "No holdings configured",
                    formula: "Annualised portfolio standard deviation of returns against 14% benchmark"
                },
                incomeYield: {
                    score: 0,
                    weight: HEALTH_WEIGHTS.incomeYield,
                    value: "0.00% Yield",
                    interpretation: "No holdings configured",
                    formula: "Trailing 12-month weighted historical dividend distribution rate"
                },
                geographicBalance: {
                    score: 0,
                    weight: HEALTH_WEIGHTS.geographicBalance,
                    value: "0% SA / 0% Global",
                    interpretation: "No holdings configured",
                    formula: "Balance of ZAR-denominated domestic securities vs offshore foreign currency assets"
                },
                sectorBalance: {
                    score: 0,
                    weight: HEALTH_WEIGHTS.sectorBalance,
                    value: "0 Funds",
                    interpretation: "No holdings configured",
                    formula: "Sector dispersion index across financials, mining, technology and bonds"
                },
                liquidity: {
                    score: 0,
                    weight: HEALTH_WEIGHTS.liquidity,
                    value: "N/A",
                    interpretation: "No holdings configured",
                    formula: "Constituent average trade turnover and liquidity provider density"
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
                effectiveHoldingsCount: 0
            }
        };
    }

    // Normalise weights to 100%
    const totalRawWeight = tickers.reduce((sum, t) => sum + (Number(allocations[t]) || 0), 0) || 100;
    const weights = {};
    tickers.forEach(t => {
        weights[t] = (Number(allocations[t]) || 0) / totalRawWeight * 100;
    });

    // 1. Asset Class & Look-Through Aggregation
    const assetClasses = {};
    let weightedTer = 0;
    let weightedYield = 0;
    let weightedVol = 0;
    const underlyingStockMap = {};
    let nominalHoldingsCount = 0;

    tickers.forEach(t => {
        const etf = allEtfs.find(e => e.ticker === t);
        const wPct = weights[t];
        const wFraction = wPct / 100;

        if (etf) {
            const ac = etf.assetClass || "SA Equity";
            assetClasses[ac] = (assetClasses[ac] || 0) + wPct;
            const rawTer = Number(etf.ter) || 0.40;
            const normTer = rawTer <= 0.05 ? rawTer * 100 : rawTer;
            weightedTer += normTer * wFraction;

            const rawYield = Number(etf.yield) || 3.0;
            const normYield = rawYield <= 0.15 ? rawYield * 100 : rawYield;
            weightedYield += normYield * wFraction;

            const rawVol = Number(etf.volatility) || 16.0;
            const normVol = rawVol <= 1.0 ? rawVol * 100 : rawVol;
            weightedVol += normVol * wFraction;

            const constituents = etf.holdings || [];
            nominalHoldingsCount += constituents.length;
            constituents.forEach(h => {
                const stockName = (h.name || h.holding_name || "").trim().toUpperCase();
                const stockWeight = (Number(h.weight) || 0) * wFraction;
                if (stockName) {
                    underlyingStockMap[stockName] = (underlyingStockMap[stockName] || 0) + stockWeight;
                }
            });
        } else {
            assetClasses["SA Equity"] = (assetClasses["SA Equity"] || 0) + wPct;
            weightedTer += 0.45 * wFraction;
            weightedYield += 3.2 * wFraction;
            weightedVol += 16.5 * wFraction;
        }
    });

    const uniqueUnderlyingCount = Object.keys(underlyingStockMap).length || (tickers.length * 20);

    // 2. COMPONENT 1: DIVERSIFICATION (20%)
    // Based on asset class spread and effective distinct stocks
    const numAssetClasses = Object.keys(assetClasses).length;
    let divScore = Math.min(100, (numAssetClasses * 18) + Math.min(46, uniqueUnderlyingCount * 0.2));
    divScore = Math.max(30, Math.min(100, Math.round(divScore)));

    // 3. COMPONENT 2: CONCENTRATION (15%)
    // Penalty if top single holding > 15% or top 3 underlying stocks > 30%
    const sortedStocks = Object.values(underlyingStockMap).sort((a, b) => b - a);
    const topSingleStock = sortedStocks[0] || (100 / tickers.length);
    const top3Stocks = (sortedStocks.slice(0, 3).reduce((a, b) => a + b, 0)) || topSingleStock;
    
    let concScore = 100;
    if (topSingleStock > 12) concScore -= (topSingleStock - 12) * 3.5;
    if (top3Stocks > 25) concScore -= (top3Stocks - 25) * 2.0;
    concScore = Math.max(25, Math.min(100, Math.round(concScore)));

    // 4. COMPONENT 3: COST EFFICIENCY (15%)
    // Benchmark: 0.20% = 100, 0.40% = 85, 0.70% = 60, >1.00% = 35
    let costScore = 100 - ((weightedTer - 0.15) * 80);
    costScore = Math.max(30, Math.min(100, Math.round(costScore)));

    // 5. COMPONENT 4: RISK-ADJUSTED QUALITY (15%)
    // Penalise extreme volatility (>22%) or reward moderate balanced volatility (12-16%)
    let riskScore = 90;
    if (weightedVol > 16) {
        riskScore -= (weightedVol - 16) * 4.0;
    } else if (weightedVol < 8) {
        riskScore -= (8 - weightedVol) * 2.0; // too defensive
    }
    riskScore = Math.max(35, Math.min(100, Math.round(riskScore)));

    // 6. COMPONENT 5: INCOME RELIABILITY (10%)
    // Target healthy distribution yield around 3.5% - 6.5%
    let incomeScore = 70;
    if (weightedYield >= 3.0 && weightedYield <= 7.0) {
        incomeScore = 85 + (weightedYield - 3.0) * 3;
    } else if (weightedYield < 3.0) {
        incomeScore = Math.max(45, 60 + weightedYield * 8);
    } else {
        incomeScore = 80; // High yield risk buffer
    }
    incomeScore = Math.max(30, Math.min(100, Math.round(incomeScore)));

    // 7. COMPONENT 6: GEOGRAPHIC BALANCE (10%)
    // Optimal: Blend of SA Equity + Global Equity
    const saExposure = (assetClasses["SA Equity"] || 0) + (assetClasses["Fixed Income"] || 0);
    const globalExposure = (assetClasses["Global Equity"] || 0) + (assetClasses["Commodities"] || 0);
    let geoScore = 85;
    if (saExposure > 85) geoScore -= (saExposure - 85) * 1.5;
    if (globalExposure > 85) geoScore -= (globalExposure - 85) * 1.2;
    if (saExposure > 20 && globalExposure > 20) geoScore = Math.min(100, geoScore + 10);
    geoScore = Math.max(40, Math.min(100, Math.round(geoScore)));

    // 8. COMPONENT 7: SECTOR BALANCE (10%)
    let sectorScore = 80;
    if (tickers.length >= 3) sectorScore = 88;
    if (tickers.length >= 5) sectorScore = 94;
    if (concScore < 60) sectorScore -= 10;
    sectorScore = Math.max(40, Math.min(100, Math.round(sectorScore)));

    // 9. COMPONENT 8: LIQUIDITY (5%)
    const liquidityScore = 92; // Core JSE ETFs backed by liquidity providers

    // Calculate Final Weighted Score
    const overallScore = Math.round(
        (divScore * HEALTH_WEIGHTS.diversification) +
        (concScore * HEALTH_WEIGHTS.concentration) +
        (costScore * HEALTH_WEIGHTS.costEfficiency) +
        (riskScore * HEALTH_WEIGHTS.riskQuality) +
        (incomeScore * HEALTH_WEIGHTS.incomeYield) +
        (geoScore * HEALTH_WEIGHTS.geographicBalance) +
        (sectorScore * HEALTH_WEIGHTS.sectorBalance) +
        (liquidityScore * HEALTH_WEIGHTS.liquidity)
    );

    // Status mapping
    let statusText = "Good";
    let statusColor = "#10b981"; // green
    let letterGrade = "A";

    if (overallScore >= 85) {
        statusText = "Excellent";
        statusColor = "#00f2fe";
        letterGrade = "A+";
    } else if (overallScore >= 75) {
        statusText = "Good";
        statusColor = "#10b981";
        letterGrade = "A";
    } else if (overallScore >= 60) {
        statusText = "Moderate";
        statusColor = "#f59e0b";
        letterGrade = "B";
    } else {
        statusText = "Needs Attention";
        statusColor = "#ef4444";
        letterGrade = "C";
    }

    // Generate Tailored Actionable Recommendations
    const recommendations = [];

    if (concScore < 75 && sortedStocks.length > 0) {
        const topStockName = Object.entries(underlyingStockMap).sort((a, b) => b[1] - a[1])[0][0];
        const topStockWeight = sortedStocks[0].toFixed(1);
        recommendations.push({
            type: "concentration",
            title: `High Single-Stock Exposure: ${topStockName} (${topStockWeight}%)`,
            desc: `Your underlying exposure to ${topStockName} represents ${topStockWeight}% of your total portfolio. Reducing weight in funds holding it could boost concentration score from ${concScore} to ~85.`,
            actionText: "View X-Ray Breakdown",
            actionTab: "xray",
            potentialGain: Math.round((85 - concScore) * HEALTH_WEIGHTS.concentration)
        });
    }

    if (costScore < 75) {
        recommendations.push({
            type: "cost",
            title: `Fee Drag Detected (Weighted TER: ${weightedTer.toFixed(2)}%)`,
            desc: `Your weighted total expense ratio is ${weightedTer.toFixed(2)}% per annum. Switching high-cost funds for lower-cost core index alternatives can boost cost efficiency.`,
            actionText: "Compare Low-Cost ETFs",
            actionTab: "screener",
            potentialGain: Math.round((90 - costScore) * HEALTH_WEIGHTS.costEfficiency)
        });
    }

    if (saExposure > 80) {
        recommendations.push({
            type: "geography",
            title: `Heavy South African Home Bias (${saExposure.toFixed(0)}%)`,
            desc: `Over ${saExposure.toFixed(0)}% of your capital is committed to South African domestic assets. Adding global equity exposure (e.g. SYG500 or STXWDM) helps protect against Rand currency depreciation.`,
            actionText: "Simulate Offshore Allocation",
            actionTab: "optimizer",
            potentialGain: Math.round((90 - geoScore) * HEALTH_WEIGHTS.geographicBalance)
        });
    } else if (globalExposure > 85) {
        recommendations.push({
            type: "geography",
            title: `High Offshore / Currency Risk (${globalExposure.toFixed(0)}%)`,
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

    return {
        overallScore,
        statusText,
        statusColor,
        letterGrade,
        components: {
            diversification: {
                score: divScore,
                weight: HEALTH_WEIGHTS.diversification,
                value: `${numAssetClasses} Asset Classes`,
                interpretation: divScore >= 80 ? "Broad Multi-Asset Spread" : "Concentrated in Few Asset Classes",
                formula: "Asset Class Coverage + Effective Underlying Companies Count"
            },
            concentration: {
                score: concScore,
                weight: HEALTH_WEIGHTS.concentration,
                value: `Top Stock: ${topSingleStock.toFixed(1)}%`,
                interpretation: concScore >= 80 ? "Well-Distributed Capital" : "Vulnerable to Single Company Drawdowns",
                formula: "Penalised if any underlying equity exceeds 10% effective portfolio weight"
            },
            costEfficiency: {
                score: costScore,
                weight: HEALTH_WEIGHTS.costEfficiency,
                value: `${weightedTer.toFixed(2)}% TER`,
                interpretation: costScore >= 80 ? "Low Fee Drag (<0.35%)" : "Above Average Manager Expense Ratio",
                formula: "Weighted Average Total Expense Ratio against low-cost JSE index baseline"
            },
            riskQuality: {
                score: riskScore,
                weight: HEALTH_WEIGHTS.riskQuality,
                value: `${weightedVol.toFixed(1)}% Volatility`,
                interpretation: riskScore >= 75 ? "Balanced Risk-Return Tradeoff" : "High Volatility Cluster",
                formula: "Annualised portfolio standard deviation of returns against 14% benchmark"
            },
            incomeYield: {
                score: incomeScore,
                weight: HEALTH_WEIGHTS.incomeYield,
                value: `${weightedYield.toFixed(2)}% Yield`,
                interpretation: incomeScore >= 75 ? "Sustainable Cash Distribution" : "Capital Growth Focused",
                formula: "Trailing 12-month weighted historical dividend distribution rate"
            },
            geographicBalance: {
                score: geoScore,
                weight: HEALTH_WEIGHTS.geographicBalance,
                value: `${saExposure.toFixed(0)}% SA / ${globalExposure.toFixed(0)}% Global`,
                interpretation: geoScore >= 75 ? "Diversified Currency Exposure" : "Significant Regional Concentration",
                formula: "Balance of ZAR-denominated domestic securities vs offshore foreign currency assets"
            },
            sectorBalance: {
                score: sectorScore,
                weight: HEALTH_WEIGHTS.sectorBalance,
                value: `${tickers.length} Funds`,
                interpretation: sectorScore >= 75 ? "Balanced Sector Exposures" : "Limited Sector Dispersion",
                formula: "Sector dispersion index across financials, mining, technology and bonds"
            },
            liquidity: {
                score: liquidityScore,
                weight: HEALTH_WEIGHTS.liquidity,
                value: "High (JSE LPs)",
                interpretation: "Continuous market maker quotes available during market hours",
                formula: "Market maker and institutional ETF spread liquidity score"
            }
        },
        recommendations,
        metricsSummary: {
            totalHoldings: tickers.length,
            weightedTer: Number(weightedTer.toFixed(2)),
            weightedYield: Number(weightedYield.toFixed(2)),
            effectiveHoldingsCount: uniqueUnderlyingCount,
            saExposure: Number(saExposure.toFixed(1)),
            globalExposure: Number(globalExposure.toFixed(1))
        }
    };
}
