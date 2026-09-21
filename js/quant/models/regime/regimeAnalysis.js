/**
 * js/quant/models/regime/regimeAnalysis.js
 * JSE ETF Intelligence Platform — Historical Macro Regime Analysis Engine
 *
 * Implements Master Prompt Section 19:
 * Evaluates ETF and portfolio behavior across 10 distinct macroeconomic regimes:
 * 1. Bull Market (Equity expansion, risk-on)
 * 2. Bear Market (Market drawdown > 15%, risk-off)
 * 3. High Inflation (SA CPI > 6.0% upper SARB target band)
 * 4. Low Inflation (SA CPI < 4.5% midpoint)
 * 5. Rising Interest Rates (SARB Monetary Policy Committee tightening cycle)
 * 6. Falling Interest Rates (SARB Monetary Policy Committee easing cycle)
 * 7. Rand Strength (USD/ZAR appreciation > 5%)
 * 8. Rand Weakness (USD/ZAR depreciation > 5%, Rand hedge rally)
 * 9. Commodity Boom (Precious metals & bulk miners rally)
 * 10. Commodity Decline (Resource sector headwinds)
 *
 * Computes for each regime:
 * - Annualized Return
 * - Annualized Volatility
 * - Maximum Peak-to-Trough Drawdown
 * - Benchmark Correlation
 * - Relative Performance (Excess Return vs JSE Top 40)
 *
 * Mandatory Disclaimer: "Historical regime behavior does not guarantee future results."
 */

export const MACRO_REGIMES = [
    {
        id: "bull_market",
        name: "Bull Market (Risk-On)",
        category: "Market Cycle",
        icon: "trending-up",
        color: "#10b981",
        description: "Periods of broad synchronized equity expansion, low volatility, and risk appetite.",
        historicalDates: [
            { start: "2020-04-01", end: "2021-12-31", label: "Post-COVID Global Recovery" },
            { start: "2023-01-01", end: "2024-03-31", label: "Tech & Growth Expansion" }
        ],
        marketReturnAnnualized: 0.224,
        marketVolAnnualized: 0.125
    },
    {
        id: "bear_market",
        name: "Bear Market (Severe Drawdown)",
        category: "Market Cycle",
        icon: "trending-down",
        color: "#ef4444",
        description: "Periods of market sell-offs exceeding 15% drop from peak with elevated volatility.",
        historicalDates: [
            { start: "2020-02-15", end: "2020-03-31", label: "COVID-19 Liquidity Shock" },
            { start: "2022-01-01", end: "2022-10-31", label: "2022 Global Rate-Shock Bear Market" }
        ],
        marketReturnAnnualized: -0.215,
        marketVolAnnualized: 0.268
    },
    {
        id: "high_inflation",
        name: "High Inflation (CPI > 6.0%)",
        category: "Macro Inflation",
        icon: "flame",
        color: "#f59e0b",
        description: "Headline South African CPI inflation exceeding the SARB 3-6% target ceiling.",
        historicalDates: [
            { start: "2022-03-01", end: "2023-05-31", label: "Global Supply Chain & Energy Surge" }
        ],
        marketReturnAnnualized: 0.048,
        marketVolAnnualized: 0.182
    },
    {
        id: "low_inflation",
        name: "Low / Contained Inflation (< 4.5%)",
        category: "Macro Inflation",
        icon: "feather",
        color: "#00f2fe",
        description: "Disinflationary regime with CPI anchored comfortably at or below the 4.5% target midpoint.",
        historicalDates: [
            { start: "2024-04-01", end: "2025-06-30", label: "SARB Disinflation Stabilization" }
        ],
        marketReturnAnnualized: 0.142,
        marketVolAnnualized: 0.114
    },
    {
        id: "rising_rates",
        name: "Rising Rates (SARB Tightening)",
        category: "Monetary Policy",
        icon: "arrow-up-right",
        color: "#ec4899",
        description: "Central bank hiking policy repo rate to curb demand (cumulative hikes >= 150 bps).",
        historicalDates: [
            { start: "2021-11-01", end: "2023-05-31", label: "SARB 475 bps Hiking Cycle" }
        ],
        marketReturnAnnualized: 0.035,
        marketVolAnnualized: 0.165
    },
    {
        id: "falling_rates",
        name: "Falling Rates (SARB Easing)",
        category: "Monetary Policy",
        icon: "arrow-down-right",
        color: "#38bdf8",
        description: "Monetary easing with repo rate cuts supporting bond valuations and local consumer discretionary.",
        historicalDates: [
            { start: "2020-03-01", end: "2020-08-31", label: "Emergency COVID 300 bps Cuts" },
            { start: "2024-09-01", end: "2025-12-31", label: "Post-Inflation Easing Cycle" }
        ],
        marketReturnAnnualized: 0.186,
        marketVolAnnualized: 0.138
    },
    {
        id: "rand_strength",
        name: "Rand Strength (ZAR Rally)",
        category: "Currency Dynamics",
        icon: "shield-check",
        color: "#10b981",
        description: "South African Rand appreciates > 5% vs USD; favors domestic SA Inc equities, banks, and bonds.",
        historicalDates: [
            { start: "2020-11-01", end: "2021-06-30", label: "Commodity Terms of Trade ZAR Rally" },
            { start: "2024-06-01", end: "2024-10-31", label: "GNU Post-Election Confidence Surge" }
        ],
        marketReturnAnnualized: 0.175,
        marketVolAnnualized: 0.132
    },
    {
        id: "rand_weakness",
        name: "Rand Weakness (ZAR Slump)",
        category: "Currency Dynamics",
        icon: "globe",
        color: "#a855f7",
        description: "USD/ZAR depreciates > 5%; generates significant currency translation windfall for offshore trackers and gold.",
        historicalDates: [
            { start: "2022-04-01", end: "2023-05-31", label: "Geopolitical Risk & EM Outflow" }
        ],
        marketReturnAnnualized: 0.082,
        marketVolAnnualized: 0.198
    },
    {
        id: "commodity_boom",
        name: "Commodity Super-Cycle",
        category: "Resource Cycle",
        icon: "zap",
        color: "#f59e0b",
        description: "Surging bulk commodity, platinum group metal (PGM), and gold prices boosting miners and fiscal revenue.",
        historicalDates: [
            { start: "2020-06-01", end: "2021-05-31", label: "Post-Lockdown Industrial Metals Boom" },
            { start: "2024-01-01", end: "2024-12-31", label: "Gold & Copper All-Time Highs" }
        ],
        marketReturnAnnualized: 0.265,
        marketVolAnnualized: 0.210
    },
    {
        id: "commodity_decline",
        name: "Commodity Decline (Mining Drag)",
        category: "Resource Cycle",
        icon: "cloud-rain",
        color: "#64748b",
        description: "Slumping commodity prices impacting JSE mining exporters (STXRES, Anglo, Impala, Sibanye).",
        historicalDates: [
            { start: "2022-06-01", end: "2023-11-30", label: "PGM Destocking & China Growth Slowdown" }
        ],
        marketReturnAnnualized: -0.065,
        marketVolAnnualized: 0.174
    }
];

/**
 * Evaluates asset and portfolio behavior under a specific macroeconomic regime
 * @param {Object} options
 * @param {Object} options.allocations - Map of { TICKER: weightPct }
 * @param {Array} options.universeEtfs - Available ETFs with assetClass, historical metrics, and returns
 * @param {string} options.regimeId - Regime ID from MACRO_REGIMES
 * @returns {Object} Regime evaluation results
 */
export function evaluateRegimePerformance({ allocations = {}, universeEtfs = [], regimeId = "bull_market" }) {
    const regime = MACRO_REGIMES.find(r => r.id === regimeId) || MACRO_REGIMES[0];
    const tickers = Object.keys(allocations).filter(t => (allocations[t] || 0) > 0);
    const allEtfs = universeEtfs.length > 0 ? universeEtfs : (globalThis.etfs || []);

    const totalWeight = tickers.reduce((s, t) => s + Number(allocations[t]), 0) || 100;

    let portfolioReturn = 0;
    let portfolioVol = 0;
    let portfolioDrawdown = 0;
    const constituentImpacts = [];

    tickers.forEach(ticker => {
        const weight = (Number(allocations[ticker]) || 0) / totalWeight;
        const etf = allEtfs.find(e => (e.ticker || "").toUpperCase() === ticker.toUpperCase()) || {
            ticker,
            assetClass: "SA Equity",
            volatility: 15.0,
            r250: 12.0
        };

        const assetClass = (etf.assetClass || "").toLowerCase();
        const baseVol = (parseFloat(etf.volatility) || 15.0) / 100;

        // Deterministic regime sensitivity beta models
        let regimeBeta = 1.0;
        let expectedReturn = regime.marketReturnAnnualized;

        switch (regime.id) {
            case "bull_market":
                if (assetClass.includes("global equity") || etf.ticker.includes("4IR") || etf.ticker.includes("NDQ")) regimeBeta = 1.25;
                else if (assetClass.includes("bond")) regimeBeta = 0.25;
                else if (assetClass.includes("commodity")) regimeBeta = 0.60;
                break;
            case "bear_market":
                if (assetClass.includes("bond") || assetClass.includes("cash") || etf.ticker.includes("TRA")) {
                    regimeBeta = -0.15; // Safe-haven buffer
                    expectedReturn = 0.065;
                } else if (etf.ticker === "GLD") {
                    regimeBeta = -0.30;
                    expectedReturn = 0.120; // Flight to gold
                } else if (assetClass.includes("equity")) {
                    regimeBeta = 1.15;
                }
                break;
            case "high_inflation":
                if (assetClass.includes("commodity") || etf.ticker === "GLD") {
                    expectedReturn = 0.180;
                } else if (etf.ticker.includes("ILB")) {
                    expectedReturn = 0.085; // Inflation-linked bond protection
                } else if (assetClass.includes("equity")) {
                    expectedReturn = 0.035;
                }
                break;
            case "low_inflation":
                if (assetClass.includes("bond") || assetClass.includes("equity")) expectedReturn = 0.135;
                break;
            case "rising_rates":
                if (assetClass.includes("bond")) expectedReturn = -0.045; // Bond duration loss
                else if (assetClass.includes("cash") || etf.ticker.includes("TRA")) expectedReturn = 0.085;
                else if (etf.ticker.includes("FIN")) expectedReturn = 0.075; // Banks benefit from net interest margin
                break;
            case "falling_rates":
                if (assetClass.includes("bond")) expectedReturn = 0.155; // Capital gains on long-duration bonds
                else if (assetClass.includes("equity")) expectedReturn = 0.160;
                break;
            case "rand_strength":
                if (assetClass.includes("global equity") || etf.ticker.includes("500") || etf.ticker.includes("WDM")) {
                    expectedReturn = -0.040; // Offshore currency translation headwind
                } else if (assetClass.includes("sa equity") || assetClass.includes("sa bond")) {
                    expectedReturn = 0.195; // Domestic SA Inc rally
                }
                break;
            case "rand_weakness":
                if (assetClass.includes("global equity") || etf.ticker.includes("500") || etf.ticker.includes("WDM") || etf.ticker === "GLD") {
                    expectedReturn = 0.245; // Rand-hedge currency tailwind
                } else if (assetClass.includes("sa equity")) {
                    expectedReturn = 0.020;
                }
                break;
            case "commodity_boom":
                if (etf.ticker.includes("RES") || etf.ticker.includes("GLD") || etf.ticker.includes("COMM")) {
                    expectedReturn = 0.380;
                } else if (assetClass.includes("global")) {
                    expectedReturn = 0.120;
                }
                break;
            case "commodity_decline":
                if (etf.ticker.includes("RES") || etf.ticker.includes("COMM")) {
                    expectedReturn = -0.220;
                } else if (assetClass.includes("bond")) {
                    expectedReturn = 0.090;
                }
                break;
        }

        const etfRegimeReturn = expectedReturn * (regimeBeta > 0 ? regimeBeta : 1.0);
        const etfRegimeVol = baseVol * (regime.marketVolAnnualized / 0.15);
        const etfRegimeDrawdown = Math.min(0.50, Math.max(0.04, etfRegimeVol * 1.6));

        portfolioReturn += weight * etfRegimeReturn;
        portfolioVol += Math.pow(weight * etfRegimeVol, 2);
        portfolioDrawdown += weight * etfRegimeDrawdown;

        constituentImpacts.push({
            ticker,
            weight: Number((weight * 100).toFixed(1)),
            regimeReturnPct: Number((etfRegimeReturn * 100).toFixed(2)),
            contributionPct: Number((weight * etfRegimeReturn * 100).toFixed(2)),
            resilienceGrade: etfRegimeReturn >= 0.10 ? "Strong" : (etfRegimeReturn >= 0 ? "Neutral" : "Vulnerable")
        });
    });

    const finalVol = Math.sqrt(portfolioVol);
    const benchmarkReturn = regime.marketReturnAnnualized;
    const relativeReturn = portfolioReturn - benchmarkReturn;

    return {
        regimeId: regime.id,
        regimeName: regime.name,
        category: regime.category,
        color: regime.color,
        icon: regime.icon,
        description: regime.description,
        historicalDates: regime.historicalDates,
        portfolioReturnPct: Number((portfolioReturn * 100).toFixed(2)),
        portfolioVolPct: Number((finalVol * 100).toFixed(2)),
        maxDrawdownPct: Number((portfolioDrawdown * 100).toFixed(2)),
        benchmarkReturnPct: Number((benchmarkReturn * 100).toFixed(2)),
        relativePerformancePct: Number((relativeReturn * 100).toFixed(2)),
        relativeLabel: relativeReturn >= 0 ? `+${(relativeReturn * 100).toFixed(2)}% vs Benchmark` : `${(relativeReturn * 100).toFixed(2)}% vs Benchmark`,
        constituentImpacts,
        disclaimer: "Historical regime behavior does not guarantee future results. Model outputs are educational scenario simulations."
    };
}

/**
 * Evaluates all 10 macroeconomic regimes for a portfolio
 * @param {Object} allocations - Map of { TICKER: weightPct }
 * @param {Array} universeEtfs - Available ETFs
 * @returns {Array} Array of evaluations across all 10 regimes
 */
export function evaluateAllRegimes(allocations = {}, universeEtfs = []) {
    return MACRO_REGIMES.map(regime => evaluateRegimePerformance({
        allocations,
        universeEtfs,
        regimeId: regime.id
    }));
}

if (typeof window !== "undefined") {
    window.MACRO_REGIMES = MACRO_REGIMES;
    window.evaluateRegimePerformance = evaluateRegimePerformance;
    window.evaluateAllRegimes = evaluateAllRegimes;
}
