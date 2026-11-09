/**
 * js/modules/backtester.js
 * Portfolio Backtester engine: compiles predefined portfolios, handles custom builder,
 * calculates correlation heatmap, MPT dendrogram, and Sankey flowchart.
 */

import { state, saveCustomAllocations, subscribe } from "../core/state.js";
import { ensureEtfHistoryLoaded, isDbAvailable, getSupabaseClient, resetSupabaseClient, markDbOffline } from "../core/db.js";
import { filterPriceOutliers, calculateYtdReturn, generateTradingDates, hexToRgb } from "../core/utils.js";
import { drawEfficientFrontier, drawComparisonChart, drawDefaultChart, showChartOverlay, updateChartControls } from "./chart.js";
import {
    getSarbCycle,
    getExchangeRateCycle,
    getSaCpi,
    scoreEtfUniverse,
    buildPearsonLookup,
    pearsonLookupToCsv,
    deriveMandateWeightsFromPrompt,
    clearMandateWeightsCache,
    MANDATE_WEIGHTS,
    SARB_RISK_FREE_RATE,
} from "./ml-scorer.js";
import {
    calculateVolatility,
    calculateCagr,
    calculateDrawdowns,
    calculateDailyReturns,
    calculatePortfolioVariance,
    calculateCovarianceMatrix,
    calculateSharpeRatio,
    calculateSortinoRatio,
    calculateCalmarRatio,
    calculateDownsideDeviation,
    calculateVaR,
    calculateBeta,
    calculateAlpha,
    DEFAULT_SA_RISK_FREE_RATE
} from "../core/calcEngine.js";



    // --- DYNAMIC PREDEFINED PORTFOLIOS COMPILER ---
    function computeEtfCompositeRank(etf) {
        const r1y = (etf.r250 !== null && etf.r250 !== undefined && !isNaN(etf.r250)) ? etf.r250 : 0;
        const sharpe = (etf.sharpe !== null && etf.sharpe !== undefined && !isNaN(etf.sharpe)) ? etf.sharpe : 0;
        const ter = etf.ter || 0.5;
        return (r1y * 0.40) + (sharpe * 15.0) - (ter * 5.0);
    }

    function selectEtf(filterFn, sortByField, count, fallbackPool = [], scoreFn = null) {
        let matches = etfs.filter(filterFn);
        if (scoreFn && typeof scoreFn === 'function') {
            matches.sort((a, b) => scoreFn(b) - scoreFn(a));
        } else {
            matches.sort((a, b) => (b[sortByField] || 0) - (a[sortByField] || 0));
        }
        let result = matches.slice(0, count);
        if (result.length < count) {
            let remaining = count - result.length;
            let usedTickers = new Set(result.map(e => e.ticker));
            let pool = fallbackPool.filter(e => !usedTickers.has(e.ticker));
            if (scoreFn && typeof scoreFn === 'function') {
                pool.sort((a, b) => scoreFn(b) - scoreFn(a));
            } else {
                pool.sort((a, b) => (b[sortByField] || 0) - (a[sortByField] || 0));
            }
            result = result.concat(pool.slice(0, remaining));
        }
        return result;
    }

    function compilePredefinedPortfoliosHeuristics() {
        const fallbackPortfolios = [
            {
                id: "aggressive",
                name: "Aggressive Portfolio",
                tagline: "High-Alpha Growth & Disruptors",
                risk: "High",
                description: "Optimised for aggressive wealth compounding. Heavily exposes capital to emerging market equities (SYGEMF, 27FGMF), artificial intelligence innovators (IVYAI), financial sector momentum (STXFIN), and rhodium bullion (ETFRHO).",
                rationale: "Built for aggressive multi-decade wealth compounding. Allocates 45% to high-compounding emerging market growth and multi-factor equities, 20% to AI and next-generation tech, 20% to domestic financial leaders, and 15% to rhodium bullion as an explosive precious metal alpha generator with zero drag from fixed income.",
                allocations: { "SYGEMF": 25, "27FGMF": 20, "IVYAI": 20, "STXFIN": 20, "ETFRHO": 15 }
            },
            {
                id: "growth",
                name: "Growth Portfolio",
                tagline: "Wealth Accumulator",
                risk: "Medium-High",
                description: "A premier balanced growth portfolio combining broad market equity (STXID) and emerging market leaders (FNBEMG) with high-beta resources (STXRES), fundamental RAFI indexing (STXRAF), and physical gold (GLD).",
                rationale: "The Growth blueprint achieves steady capital growth by blending emerging market diversification with domestic corporate earnings and resource momentum. 15% in gold dampens equity corrections while maintaining high growth participation.",
                allocations: { "STXID": 25, "FNBEMG": 25, "STXRES": 20, "STXRAF": 15, "GLD": 15 }
            },
            {
                id: "stable",
                name: "Stable Portfolio",
                tagline: "Capital Preserver",
                risk: "Low-Medium",
                description: "Prioritizes capital preservation, high purchasing-power defense, and low drawdown risk. Heavily weighted in SA inflation-linked sovereign bonds (STXILB, FNBINF), cash money markets (STXTRA), with blue-chip equity (STX40) and gold (GLD).",
                rationale: "Engineered for defensive capital storage and low drawdown risk. High allocation to inflation-linked sovereign notes protects against CPI shocks, while TRACI cash provides liquidity and steady yield.",
                allocations: { "STXILB": 30, "FNBINF": 25, "STXTRA": 25, "GLD": 10, "STX40": 10 }
            },
            {
                id: "income",
                name: "Income Generating",
                tagline: "Dividend Machine",
                risk: "Medium",
                description: "Formulated for high regular cash distributions. Spreads capital across premier SA property REITs (CSPROP, STXPRO, ETFSAP), liquid cash money market yield (STXTRA), and dividend aristocrats (STXDIV).",
                rationale: "Tailored for income-focused investors requiring dependable cash distributions. Maximizes dividend yield across premier listed property REITs with a solid cash reserve buffer.",
                allocations: { "CSPROP": 25, "STXPRO": 25, "ETFSAP": 20, "STXDIV": 15, "STXTRA": 15 }
            }
        ];

        window.portfolios = fallbackPortfolios.map(p => ({
            ...p,
            allocations: { ...p.allocations }
        }));
        window.predefinedPortfoliosSource = "Curated Institutional";
    }

    async function compilePredefinedPortfoliosWithGemini(apiKey) {
        if (!etfs || etfs.length < 4) {
            throw new Error("ETF universe too small");
        }

        // --- STEP 1: Auto-detect SARB interest rate cycle, ZAR/USD trend & CPI inflation ---
        const sarbData = await getSarbCycle();
        const rateCycle = sarbData.cycle ?? -1;
        window.sarbCycleData = sarbData;

        const fxData = await getExchangeRateCycle();
        const fxCycle = fxData.cycle ?? -1;
        window.exchangeRateData = fxData;

        const cpiData = await getSaCpi();
        const cpiCycle = cpiData.cpiCycle ?? -1;
        window.saCpiData = cpiData;

        // --- STEP 2: Build Pearson Correlation Matrix ---
        const allEtfsSorted = etfs
            .filter(e => e.r250 !== null && e.r250 !== undefined && !isNaN(e.r250))
            .sort((a, b) => b.r250 - a.r250);

        const validHistoryEtfs = allEtfsSorted.filter(e => e.history && e.history.length >= 21);
        const nHistory = validHistoryEtfs.length;
        let pearsonLookup = {};
        let corrMatrix2d = [];

        if (nHistory >= 2) {
            const minHistoryLen = Math.min(...validHistoryEtfs.map(e => e.history.length));
            const monthlyReturns = [];
            const meanReturns = [];

            validHistoryEtfs.forEach((etf) => {
                const prices = etf.history.slice(-minHistoryLen);
                const returns = [];
                let sum = 0;
                for (let i = prices.length - 1; i >= 21; i -= 21) {
                    const r = (prices[i] - prices[i - 21]) / prices[i - 21];
                    returns.unshift(r);
                    sum += r;
                }
                monthlyReturns.push(returns);
                meanReturns.push(returns.length > 0 ? sum / returns.length : 0);
            });

            const covMatrix = [];
            const returnLen = monthlyReturns[0].length;
            for (let i = 0; i < nHistory; i++) {
                covMatrix[i] = [];
                for (let j = 0; j < nHistory; j++) {
                    let covSum = 0;
                    const meanI = meanReturns[i];
                    const meanJ = meanReturns[j];
                    for (let t = 0; t < returnLen; t++) {
                        covSum += (monthlyReturns[i][t] - meanI) * (monthlyReturns[j][t] - meanJ);
                    }
                    covMatrix[i][j] = returnLen > 1 ? covSum / (returnLen - 1) : 0;
                }
            }

            const stdDevs = [];
            for (let i = 0; i < nHistory; i++) {
                stdDevs[i] = Math.sqrt(Math.max(0, covMatrix[i][i]));
            }

            for (let i = 0; i < nHistory; i++) {
                corrMatrix2d[i] = [];
                for (let j = 0; j < nHistory; j++) {
                    if (i === j) {
                        corrMatrix2d[i][j] = 1.0;
                    } else {
                        const den = stdDevs[i] * stdDevs[j];
                        corrMatrix2d[i][j] = den > 1e-12
                            ? Math.min(1.0, Math.max(-1.0, covMatrix[i][j] / den))
                            : 0.0;
                    }
                }
            }

            const corrTickers = validHistoryEtfs.map(e => e.ticker);
            pearsonLookup = buildPearsonLookup(corrTickers, corrMatrix2d);
        }

        // --- STEP 3: Run ML scoring for each mandate and get Union shortlist ---
        const keys = [
            "aggressive", "growth", "stable", "income"
        ];

        const unionTickersSet = new Set();
        const candidateDetails = {};

        keys.forEach(mandate => {
            const { shortlist } = scoreEtfUniverse(allEtfsSorted, pearsonLookup, mandate, {
                rateCycle,
                fxCycle,
                shortlistSize: 12, // top 12 per mandate
                corrThreshold: 0.75
            });
            shortlist.forEach(e => {
                unionTickersSet.add(e.ticker);
                if (!candidateDetails[e.ticker]) {
                    candidateDetails[e.ticker] = {
                        ticker: e.ticker,
                        name: e.name,
                        assetClass: e.assetClass,
                        risk: e.risk,
                        r1y: parseFloat((e.r1y || 0).toFixed(2)),
                        r6m: parseFloat((e.r6m || 0).toFixed(2)),
                        r3m: parseFloat((e.r3m || 0).toFixed(2)),
                        sharpe: parseFloat((e.sharpe || 0).toFixed(3)),
                        maxDrawdown: parseFloat((e.maxDrawdown || 0).toFixed(2)),
                        ter: e.ter || 0,
                        yield: e.yield || 0,
                        mlScore: parseFloat(e.compositeScore.toFixed(3)),
                        exchangeRateScore: parseFloat((e.exchangeRateScore || 0.5).toFixed(3))
                    };
                }
            });
        });

        const unionTickers = Array.from(unionTickersSet);
        const candidatesList = unionTickers.map(t => candidateDetails[t]);
        const pearsonCsv = pearsonLookupToCsv(pearsonLookup, unionTickers);

        // --- STEP 4: Build enriched Gemini Prompt ---
        const prompt = `You are a professional wealth advisor. I need you to derive 4 optimized portfolios based on the JSE ETFs available.
A machine learning scoring engine has pre-screened the JSE ETF universe using multi-horizon momentum, Sharpe ratio, max drawdown, TER, dividend yield, macro interest cycle (Current SARB repo rate: ${sarbData.repoRate}%), and ZAR/USD Exchange Rate Trend (Current exch rate: ${fxData.rate} ZAR/USD — Trend: ZAR is ${fxData.cycleName}).

The top candidates across all 4 mandates have been unified into the pool below.

CANDIDATE JSE ETFs POOL (ML-pre-screened, sorted by ticker):
${JSON.stringify(candidatesList, null, 2)}

HISTORICAL PEARSON CORRELATION MATRIX for the candidates (monthly returns):
${pearsonCsv}

You need to optimize 4 portfolios using ONLY tickers from the candidate pool above:
1. "aggressive": High risk. Focus on highest returns/Sharpe. No fixed income/cash.
2. "growth": Medium-High risk. Balanced growth combining global equity with JSE leaders and gold.
3. "stable": Low-Medium risk. Capital preservation. High-yielding SA bonds, cash, inflation protection.
4. "income": Medium risk. Regular dividend payouts/liquid yield. property REITs, dividend equities, sovereign bonds.

Constraints:
1. Choose exactly 4 to 6 ETFs per portfolio from the candidate pool above.
2. The weights for each portfolio allocations MUST sum to exactly 100%.
3. Weights should be integers.
4. Provide a concise, professional description (1-2 sentences) and rationale (2-3 sentences) explaining selection.

Your response MUST be a single raw JSON object matching the schema below. DO NOT wrap it in any formatting (no markdown blocks like \`\`\`json, no leading/trailing text). Just return the raw JSON string.

Schema:
{
  "aggressive": { "allocations": { "TICKER1": weight1, "TICKER2": weight2 }, "description": "...", "rationale": "..." },
  "growth": { "allocations": { ... }, "description": "...", "rationale": "..." },
  "stable": { "allocations": { ... }, "description": "...", "rationale": "..." },
  "income": { "allocations": { ... }, "description": "...", "rationale": "..." }
}`;

        const response = await fetch(`https://generativelanguage.googleapis.com/v1/models/gemini-3.6-flash:generateContent?key=${apiKey}`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] })
        });

        if (!response.ok) {
            const errData = await response.json();
            throw new Error(errData.error?.message || `HTTP error ${response.status}`);
        }

        const data = await response.json();
        let resultText = data.candidates?.[0]?.content?.parts?.[0]?.text;
        if (!resultText) {
            throw new Error("Empty response received from Gemini.");
        }

        resultText = resultText.replace(/^\s*```json/i, "").replace(/^\s*```/i, "").replace(/```\s*$/i, "").trim();
        const portfoliosJson = JSON.parse(resultText);

        const predefinedInfo = {
            aggressive: { name: "Aggressive Portfolio", tagline: "Capital Maximiser", risk: "High" },
            growth: { name: "Growth Portfolio", tagline: "Wealth Accumulator", risk: "Medium-High" },
            stable: { name: "Stable Portfolio", tagline: "Capital Preserver", risk: "Low-Medium" },
            income: { name: "Income Generating", tagline: "Dividend Machine", risk: "Medium" }
        };

        const compiledPortfolios = [];

        for (const key of keys) {
            const pData = portfoliosJson[key];
            if (!pData || !pData.allocations) {
                throw new Error(`Missing allocations for portfolio: ${key}`);
            }

            let totalWeight = 0;
            const cleanAllocations = {};
            for (const [ticker, weight] of Object.entries(pData.allocations)) {
                const etfExists = etfs.some(e => e.ticker === ticker);
                if (!etfExists) {
                    throw new Error(`Invalid ticker returned by Gemini: ${ticker}`);
                }
                const parsedWeight = parseInt(weight, 10);
                if (isNaN(parsedWeight) || parsedWeight <= 0) {
                    throw new Error(`Invalid weight for ticker ${ticker}: ${weight}`);
                }
                cleanAllocations[ticker] = parsedWeight;
                totalWeight += parsedWeight;
            }

            if (totalWeight !== 100) {
                const tickers = Object.keys(cleanAllocations);
                if (tickers.length > 0 && Math.abs(totalWeight - 100) <= 5) {
                    cleanAllocations[tickers[0]] += (100 - totalWeight);
                } else {
                    throw new Error(`Portfolio ${key} weights do not sum to 100% (Sum: ${totalWeight}%)`);
                }
            }

            compiledPortfolios.push({
                id: key,
                name: predefinedInfo[key].name,
                tagline: predefinedInfo[key].tagline,
                risk: predefinedInfo[key].risk,
                description: pData.description || "Predefined strategy.",
                rationale: pData.rationale || "Strategy rationale.",
                allocations: cleanAllocations
            });
        }

        window.portfolios = compiledPortfolios;
        window.predefinedPortfoliosSource = "AI";
        console.log("[ai-predefined] Predefined portfolios successfully derived using Gemini AI & ML Pre-Screening.");
    }

    async function compileDynamicPredefinedPortfolios() {
        const apiKey = localStorage.getItem("gemini_api_key");
        if (apiKey) {
            try {
                await compilePredefinedPortfoliosWithGemini(apiKey);
                return;
            } catch (err) {
                console.warn("[warning] Failed to compile predefined portfolios using Gemini, falling back to heuristics:", err);
            }
        }
        compilePredefinedPortfoliosHeuristics();

        // Proactively preload real price histories for all institutional portfolio constituents
        const constituentTickers = new Set();
        (window.portfolios || []).forEach(p => {
            if (p.allocations) {
                Object.keys(p.allocations).forEach(t => constituentTickers.add(t));
            }
        });
        const pending = Array.from(constituentTickers).filter(t => {
            const e = (window.etfs || etfs || []).find(x => x.ticker === t);
            return e && e.needsDbHistoryFetch;
        });
        if (pending.length > 0) {
            try {
                await Promise.all(pending.map(t => ensureEtfHistoryLoaded(t)));
            } catch (loadErr) {
                console.warn("[backtester] Preload portfolio constituents notice:", loadErr);
            }
        }
    }


    // --- PORTFOLIO DIVERSIFICATION ANALYTICS ENGINE (HEATMAP, DENDROGRAM & SANKEY FLOW) ---
    function renderPortfolioAnalytics(tickers, allocations, heatmapContainer, dendrogramContainer, sankeyContainer) {
        const tickersArr = Array.isArray(tickers) ? tickers : Object.keys(allocations || {});
        const universe = tickersArr.map(t => {
            if (typeof t === 'string') return etfs.find(e => e.ticker === t || e.ticker === t.toUpperCase());
            if (t && t.ticker) return t;
            return undefined;
        }).filter(d => d !== undefined);
        const n = universe.length;

        // Heatmap and Dendrogram require at least 2 assets
        if (n < 2) {
            if (heatmapContainer) heatmapContainer.innerHTML = "";
            if (dendrogramContainer) dendrogramContainer.innerHTML = "";
        } else {
            // Calculate monthly returns & expected returns for all assets in the selected set
            const monthlyReturns = [];
            const meanReturns = [];

        const minLen = Math.max(21, Math.min(...universe.map(e => (e.history && e.history.length) ? e.history.length : 250)));
        universe.forEach((etf) => {
            const prices = etf.history.slice(-minLen);
            const returns = [];
            let sum = 0;
            // Calculate monthly returns using 21-day steps from the end of the price history
            for (let i = prices.length - 1; i >= 21; i -= 21) {
                const r = (prices[i] - prices[i - 21]) / prices[i - 21];
                returns.unshift(r);
                sum += r;
            }
            monthlyReturns.push(returns);
            meanReturns.push(returns.length > 0 ? sum / returns.length : 0);
        });

        // 2. Solve the Covariance Matrix diagonals and off-diagonals (based on monthly returns)
        const covMatrix = [];
        const len = monthlyReturns[0].length;
        for (let i = 0; i < n; i++) {
            covMatrix[i] = [];
            for (let j = 0; j < n; j++) {
                let covSum = 0;
                const meanI = meanReturns[i];
                const meanJ = meanReturns[j];
                for (let t = 0; t < len; t++) {
                    covSum += (monthlyReturns[i][t] - meanI) * (monthlyReturns[j][t] - meanJ);
                }
                covMatrix[i][j] = len > 1 ? covSum / (len - 1) : 0;
            }
        }

        // 3. Extract standard deviations and compute the Pearson correlation matrix (r)
        const stdDevs = [];
        const corrMatrix = [];
        for (let i = 0; i < n; i++) {
            stdDevs[i] = Math.sqrt(Math.max(0, covMatrix[i][i]));
        }

        for (let i = 0; i < n; i++) {
            corrMatrix[i] = [];
            for (let j = 0; j < n; j++) {
                if (i === j) {
                    corrMatrix[i][j] = 1.0;
                } else {
                    const den = stdDevs[i] * stdDevs[j];
                    if (den > 1e-12) {
                        corrMatrix[i][j] = Math.min(1.0, Math.max(-1.0, covMatrix[i][j] / den));
                    } else {
                        corrMatrix[i][j] = 0.0;
                    }
                }
            }
        }

        // 4. Generate the HTML code for the Interactive Pearson Correlation Heatmap Table
        let tableHtml = `<table class="heatmap-table">`;
        tableHtml += `<tr class="heatmap-label-row"><th></th>`;
        universe.forEach((etf) => {
            tableHtml += `<th title="${etf.name}">${etf.ticker}</th>`;
        });
        tableHtml += `</tr>`;

        for (let i = 0; i < n; i++) {
            tableHtml += `<tr>`;
            tableHtml += `<th class="heatmap-label-col" title="${universe[i].name}">${universe[i].ticker}</th>`;
            for (let j = 0; j < n; j++) {
                const r = corrMatrix[i][j];
                const rText = r >= 0 ? (r === 1.0 ? "1.00" : `+${r.toFixed(2)}`) : r.toFixed(2);

                // Theme-aware dynamic style allocation for cells
                const isLight = document.documentElement.getAttribute("data-theme") === "light";
                let cellStyle = "";
                let explanation = "";

                if (isLight) {
                    if (r >= 0.99) {
                        cellStyle = "background: #1e3a8a; border: 1px solid #1e3a8a; color: #ffffff; font-weight: 600;";
                        explanation = "Perfect positive relationship (identical movements or self-correlation).";
                    } else if (r > 0.0) {
                        const bgOpacity = 0.05 + (r * 0.20);
                        const borderOpacity = 0.12 + (r * 0.48);
                        cellStyle = `background: rgba(30, 58, 138, ${bgOpacity}); border: 1px solid rgba(30, 58, 138, ${borderOpacity}); color: #1e3a8a; font-weight: 500;`;
                        if (r >= 0.40) {
                            explanation = `Moderate positive relationship of +${r.toFixed(2)}. Assets generally move in similar directions.`;
                        } else {
                            explanation = `Weak positive relationship of +${r.toFixed(2)}. Provides strong capital diversification benefits.`;
                        }
                    } else if (r < 0.0) {
                        const absR = Math.abs(r);
                        const bgOpacity = 0.3 + (absR * 0.7); // Scale intensity based on correlation strength
                        cellStyle = `background: rgba(254, 243, 199, ${bgOpacity}); border: 1px solid rgba(146, 64, 14, 0.3); color: #92400e; font-weight: 500;`;
                        explanation = `Inverse relationship of ${r.toFixed(2)}. Highly effective hedge to reduce overall portfolio volatility.`;
                    } else {
                        cellStyle = "background: #f1f5f9; border: 1px solid var(--border-color); color: var(--text-secondary);";
                        explanation = "Zero correlation. Complete independence between asset price movements.";
                    }
                } else {
                    if (r >= 0.99) {
                        cellStyle = "background: rgba(0, 242, 254, 0.18); border: 1px solid var(--accent); color: #00f2fe; box-shadow: 0 0 10px rgba(0, 242, 254, 0.2);";
                        explanation = "Perfect positive relationship (identical movements or self-correlation).";
                    } else if (r > 0.0) {
                        const bgOpacity = 0.05 + (r * 0.20);
                        const borderOpacity = 0.12 + (r * 0.48);
                        cellStyle = `background: rgba(59, 130, 246, ${bgOpacity}); border: 1px solid rgba(59, 130, 246, ${borderOpacity}); color: #93c5fd;`;
                        if (r >= 0.40) {
                            explanation = `Moderate positive relationship of +${r.toFixed(2)}. Assets generally move in similar directions.`;
                        } else {
                            explanation = `Weak positive relationship of +${r.toFixed(2)}. Provides strong capital diversification benefits.`;
                        }
                    } else if (r < 0.0) {
                        const absR = Math.abs(r);
                        const bgOpacity = 0.05 + (absR * 0.20);
                        const borderOpacity = 0.12 + (absR * 0.48);
                        cellStyle = `background: rgba(244, 63, 94, ${bgOpacity}); border: 1px solid rgba(244, 63, 94, ${borderOpacity}); color: #fda4af;`;
                        explanation = `Inverse relationship of ${r.toFixed(2)}. Highly effective hedge to reduce overall portfolio volatility.`;
                    } else {
                        cellStyle = "background: rgba(255, 255, 255, 0.02); border: 1px solid var(--border-color); color: var(--text-secondary);";
                        explanation = "Zero correlation. Complete independence between asset price movements.";
                    }
                }

                const tooltipText = `Asset A: ${universe[i].ticker} - ${universe[i].name}\nAsset B: ${universe[j].ticker} - ${universe[j].name}\nCorrelation: ${rText} (r = ${r.toFixed(4)})\n\nAnalysis: ${explanation}`;

                tableHtml += `<td>
                    <div class="heatmap-cell" style="${cellStyle}" title="${tooltipText}">
                        ${rText}
                    </div>
                </td>`;
            }
            tableHtml += `</tr>`;
        }
        tableHtml += `</table>`;
        if (heatmapContainer) heatmapContainer.innerHTML = tableHtml;

        // 5. Build Agglomerative Hierarchical Single-Linkage Clustering Tree
        // Initialize leaf clusters (each starts as a singleton cluster)
        let clusters = universe.map((etf, index) => ({
            id: index,
            ticker: etf.ticker,
            left: null,
            right: null,
            height: 0,
            isLeaf: true
        }));

        function getAllTickers(node) {
            if (node.isLeaf) return [node.ticker];
            return [...getAllTickers(node.left), ...getAllTickers(node.right)];
        }

        let clusterIdCounter = n;
        while (clusters.length > 1) {
            let minDistance = Infinity;
            let indexA = -1;
            let indexB = -1;

            // Find closest pair under single-linkage distance (minimum distance between elements)
            for (let i = 0; i < clusters.length; i++) {
                for (let j = i + 1; j < clusters.length; j++) {
                    const tickersA = getAllTickers(clusters[i]);
                    const tickersB = getAllTickers(clusters[j]);

                    let dMin = Infinity;
                    for (const tA of tickersA) {
                        for (const tB of tickersB) {
                            const idxA = universe.findIndex(e => e.ticker === tA);
                            const idxB = universe.findIndex(e => e.ticker === tB);
                            const r = corrMatrix[idxA][idxB];
                            const dist = 1.0 - r; // Distance d = 1 - r
                            if (dist < dMin) dMin = dist;
                        }
                    }

                    if (dMin < minDistance) {
                        minDistance = dMin;
                        indexA = i;
                        indexB = j;
                    }
                }
            }

            // Create a parent node grouping clusterA and clusterB
            const parent = {
                id: clusterIdCounter++,
                ticker: null,
                left: clusters[indexA],
                right: clusters[indexB],
                height: minDistance,
                isLeaf: false
            };

            // Remove merged clusters and push parent
            clusters.splice(indexB, 1);
            clusters.splice(indexA, 1);
            clusters.push(parent);
        }

        const root = clusters[0];

        // 6. Resolve Layout coordinates for the horizontal SVG tree
        const orderedLeaves = [];
        function traverseLeaves(node) {
            if (node.isLeaf) {
                orderedLeaves.push(node);
                return;
            }
            traverseLeaves(node.left);
            traverseLeaves(node.right);
        }
        traverseLeaves(root);

        const W = 290;
        const H = 220;
        const leafCount = orderedLeaves.length;

        orderedLeaves.forEach((leaf, idx) => {
            leaf.x = 50; // Aligned vertical baseline for leaves
            if (leafCount === 1) {
                leaf.y = H / 2;
            } else {
                leaf.y = 20 + idx * ((H - 40) / (leafCount - 1));
            }
        });

        function resolveYCoordinates(node) {
            if (node.isLeaf) return node.y;
            const yLeft = resolveYCoordinates(node.left);
            const yRight = resolveYCoordinates(node.right);
            node.y = (yLeft + yRight) / 2;
            return node.y;
        }
        resolveYCoordinates(root);

        const maxHeight = root.height;
        const divisor = maxHeight > 1e-5 ? maxHeight : 1.0;

        function resolveXCoordinates(node) {
            if (node.isLeaf) {
                node.x = 50;
            } else {
                resolveXCoordinates(node.left);
                resolveXCoordinates(node.right);
                node.x = 50 + (node.height / divisor) * 200; // Root is placed at x = 250
            }
        }
        resolveXCoordinates(root);

        // 7. Output SVG tags representing branches and glowing nodes
        let svgContent = "";

        function drawBranches(node) {
            if (node.isLeaf) return;
            const leftChild = node.left;
            const rightChild = node.right;

            // Orthogonal linkage path drawing: horizontal to parent X, vertical to child Y, horizontal back to child X
            svgContent += `<path class="dendrogram-line" d="M ${leftChild.x} ${leftChild.y} H ${node.x} V ${rightChild.y} H ${rightChild.x}" title="Linkage distance: ${node.height.toFixed(4)} (r = ${(1 - node.height).toFixed(2)})"></path>`;

            drawBranches(leftChild);
            drawBranches(rightChild);
        }
        drawBranches(root);

        function drawInternalNodes(node) {
            if (node.isLeaf) return;
            svgContent += `<circle class="dendrogram-node-circle" cx="${node.x}" cy="${node.y}" r="3" 
                           title="Linkage distance: ${node.height.toFixed(4)} (r = ${(1 - node.height).toFixed(2)})"></circle>`;
            drawInternalNodes(node.left);
            drawInternalNodes(node.right);
        }
        drawInternalNodes(root);

        orderedLeaves.forEach((leaf) => {
            svgContent += `<circle cx="${leaf.x}" cy="${leaf.y}" r="2" fill="var(--accent)" stroke="rgba(255,255,255,0.2)"></circle>`;
            svgContent += `<text class="dendrogram-label" x="42" y="${leaf.y + 3}">${leaf.ticker}</text>`;
        });

        const svgHtml = `<svg class="dendrogram-svg" viewBox="0 0 290 220" xmlns="http://www.w3.org/2000/svg">
            ${svgContent}
        </svg>`;
        if (dendrogramContainer) dendrogramContainer.innerHTML = svgHtml;
        } // End heatmap & dendrogram (n >= 2) block

        // 2. Render Sankey Flow visualizer (Works for 1 or more selected ETFs!)
        if (sankeyContainer) {
            if (universe.length >= 1) {
                renderSankeyDiagram(universe, allocations, sankeyContainer);
            } else {
                sankeyContainer.innerHTML = "";
            }
        }
    }


    // --- DYNAMIC SVG SANKEY DIAGRAM FLOW VISUALIZER ENGINE ---
    function renderSankeyDiagram(universe, allocations, sankeyContainer) {
        if (!sankeyContainer) return;

        // 1. Normalize allocations input (whether Array of objects or Key-Value map)
        const allocMap = {};
        if (Array.isArray(allocations)) {
            allocations.forEach(item => {
                if (item && item.ticker) {
                    allocMap[item.ticker] = parseFloat(item.weight || item.allocation || 0);
                }
            });
        } else if (allocations && typeof allocations === "object") {
            Object.entries(allocations).forEach(([k, v]) => {
                allocMap[k] = parseFloat(v || 0);
            });
        }

        const links = [];
        const leftNodes = []; // ETFs
        const rightNodesMap = {}; // unique holdings -> total weight

        universe.forEach(etf => {
            let weight = allocMap[etf.ticker];
            if (weight === undefined || isNaN(weight)) {
                weight = allocMap[etf.ticker.toUpperCase()] || etf.weight || etf.allocation || 0;
            }
            if (weight <= 0 && universe.length === 1) {
                weight = 100; // Fallback to 100% if single ETF selected without explicit weight map
            }
            if (weight <= 0) return;

            leftNodes.push({
                ticker: etf.ticker,
                weight: weight
            });

            if (etf.holdings && etf.holdings.length > 0) {
                let holdingSum = 0;
                etf.holdings.forEach(holding => {
                    holdingSum += holding.weight;
                    // Calculated weight of this holding in the overall portfolio
                    const flowVal = weight * (holding.weight / 100);
                    links.push({
                        from: etf.ticker,
                        to: holding.name,
                        value: flowVal
                    });

                    if (!rightNodesMap[holding.name]) {
                        rightNodesMap[holding.name] = 0;
                    }
                    rightNodesMap[holding.name] += flowVal;
                });

                // Perfect Flow Conservation: capture the remaining unlisted holdings weight of this ETF
                const remainingWeight = 100 - holdingSum;
                if (remainingWeight > 0.01) {
                    const flowVal = weight * (remainingWeight / 100);
                    links.push({
                        from: etf.ticker,
                        to: "Other Underlying Assets",
                        value: flowVal
                    });

                    if (!rightNodesMap["Other Underlying Assets"]) {
                        rightNodesMap["Other Underlying Assets"] = 0;
                    }
                    rightNodesMap["Other Underlying Assets"] += flowVal;
                }
            } else {
                // Fallback for ETFs with no explicit holdings data
                const flowVal = weight;
                links.push({
                    from: etf.ticker,
                    to: "Other Underlying Assets",
                    value: flowVal
                });
                if (!rightNodesMap["Other Underlying Assets"]) {
                    rightNodesMap["Other Underlying Assets"] = 0;
                }
                rightNodesMap["Other Underlying Assets"] += flowVal;
            }
        });

        if (links.length === 0) {
            sankeyContainer.innerHTML = "";
            return;
        }

        // 2. Filter & Aggregate Right Nodes
        // Sort unique holdings by total portfolio weight descending
        const sortedUniqueHoldings = Object.entries(rightNodesMap)
            .map(([name, val]) => ({ name, value: val }))
            .sort((a, b) => b.value - a.value);

        // To avoid overlapping, pick the top 10 largest holdings, and group the rest into "Other Underlying Assets"
        const maxRightNodes = 10;
        const rightNodes = [];
        let otherValue = 0;

        sortedUniqueHoldings.forEach((h, idx) => {
            if (idx < maxRightNodes || h.name === "Other Underlying Assets") {
                rightNodes.push(h);
            } else {
                otherValue += h.value;
            }
        });

        if (otherValue > 0) {
            const existingOther = rightNodes.find(r => r.name === "Other Underlying Assets");
            if (existingOther) {
                existingOther.value += otherValue;
            } else {
                rightNodes.push({ name: "Other Underlying Assets", value: otherValue });
            }
        }

        // Re-map links: any link to a holding that is NOT in rightNodes is redirected to "Other Underlying Assets"
        const finalLinks = [];
        const rightNamesSet = new Set(rightNodes.map(r => r.name));

        links.forEach(link => {
            if (rightNamesSet.has(link.to)) {
                finalLinks.push(link);
            } else {
                // Redirect to other
                const existingOtherLink = finalLinks.find(l => l.from === link.from && l.to === "Other Underlying Assets");
                if (existingOtherLink) {
                    existingOtherLink.value += link.value;
                } else {
                    finalLinks.push({
                        from: link.from,
                        to: "Other Underlying Assets",
                        value: link.value
                    });
                }
            }
        });

        // 3. Layout Mathematics
        const W = 1150;

        // Dynamic H based on node count to ensure absolutely no vertical overlap or clipping
        const leftCount = leftNodes.length;
        const rightCount = rightNodes.length;
        const maxNodesCount = Math.max(leftCount, rightCount);
        const H = Math.max(760, maxNodesCount * 65 + 120);

        const nodeWidth = 18;

        // Calculate vertical heights based on portfolio value
        const leftTotalWeight = leftNodes.reduce((a, b) => a + b.weight, 0);
        const rightTotalWeight = rightNodes.reduce((a, b) => a + b.value, 0);

        // Calculate unified scale to ensure perfect flow conservation and ribbon alignment
        const leftSpacing = 28;
        const leftPaddingTop = 50;
        const leftPaddingBottom = 50;
        const leftTotalSpacing = (leftCount - 1) * leftSpacing;
        const leftAvailHeight = H - leftPaddingTop - leftPaddingBottom - leftTotalSpacing;

        const rightSpacing = 22;
        const rightPaddingTop = 50;
        const rightPaddingBottom = 50;
        const rightTotalSpacing = (rightCount - 1) * rightSpacing;
        const rightAvailHeight = H - rightPaddingTop - rightPaddingBottom - rightTotalSpacing;

        const scale = Math.min(leftAvailHeight, rightAvailHeight) / (leftTotalWeight > 0 ? leftTotalWeight : 100);

        // Position Left Nodes
        let currentLeftY = leftPaddingTop;
        leftNodes.forEach(node => {
            node.h = Math.max(14, node.weight * scale);
            node.x = 120; // 120px padding on the left
            node.y = currentLeftY;
            currentLeftY += node.h + leftSpacing;
        });

        // Position Right Nodes
        let currentRightY = rightPaddingTop;
        rightNodes.forEach(node => {
            node.h = Math.max(14, node.value * scale);
            node.x = W - 340 - nodeWidth; // 340px padding on the right for long stock names
            node.y = currentRightY;
            currentRightY += node.h + rightSpacing;
        });

        const leftRequiredHeight = leftNodes.length > 0 ? (currentLeftY - leftSpacing + leftPaddingBottom) : 0;
        const rightRequiredHeight = rightNodes.length > 0 ? (currentRightY - rightSpacing + rightPaddingBottom) : 0;
        const finalH = Math.ceil(Math.max(H, leftRequiredHeight, rightRequiredHeight));

        // Keep track of flowing heights for each node to draw connections perfectly
        const leftOutOffsets = {};
        const rightInOffsets = {};

        leftNodes.forEach(node => { leftOutOffsets[node.ticker] = 0; });
        rightNodes.forEach(node => { rightInOffsets[node.name] = 0; });

        // Map ETF tickers to standard chart colors for branding
        const chartColors = [
            "#00f2fe", // Neon Teal
            "#a855f7", // Purple
            "#10b981", // Emerald
            "#f59e0b", // Gold
            "#ef4444", // Rose
            "#3b82f6"  // Sapphire Blue
        ];

        // 4. Generate dynamic SVG definitions for horizontal gradients
        let defsHtml = `<defs>`;
        finalLinks.forEach(link => {
            const leftNode = leftNodes.find(n => n.ticker === link.from);
            const rightNode = rightNodes.find(n => n.name === link.to);
            const etfIdx = universe.findIndex(e => e.ticker === link.from);
            const flowColor = chartColors[etfIdx % chartColors.length];
            const destColor = (link.to === "Other Underlying Assets") ? "#94a3b8" : "#a855f7";
            const gradId = `grad-${link.from.replace(/[^a-zA-Z0-9]/g, '_')}-${link.to.replace(/[^a-zA-Z0-9]/g, '_')}`;

            const x0 = leftNode ? leftNode.x + nodeWidth : 138;
            const x1 = rightNode ? rightNode.x : 790;

            defsHtml += `
                <linearGradient id="${gradId}" gradientUnits="userSpaceOnUse" x1="${x0}" y1="0" x2="${x1}" y2="0">
                    <stop offset="0%" stop-color="${flowColor}" stop-opacity="0.9"></stop>
                    <stop offset="100%" stop-color="${destColor}" stop-opacity="0.9"></stop>
                </linearGradient>
            `;
        });
        defsHtml += `</defs>`;

        // Render links (Bezier curved ribbons)
        let linksHtml = "";

        finalLinks.forEach(link => {
            const leftNode = leftNodes.find(n => n.ticker === link.from);
            const rightNode = rightNodes.find(n => n.name === link.to);
            if (!leftNode || !rightNode) return;

            const etfIdx = universe.findIndex(e => e.ticker === link.from);
            const flowColor = chartColors[etfIdx % chartColors.length];

            // Calculate absolute thickness (stroke-width)
            const strokeWidth = Math.max(2.5, link.value * scale);

            // Start coordinates
            const x0 = leftNode.x + nodeWidth;
            const y0 = leftNode.y + leftOutOffsets[link.from] + (strokeWidth / 2);
            leftOutOffsets[link.from] += strokeWidth;

            // End coordinates
            const x1 = rightNode.x;
            const y1 = rightNode.y + rightInOffsets[link.to] + (strokeWidth / 2);
            rightInOffsets[link.to] += strokeWidth;

            // Control points for cubic Bezier horizontal S-curve (dynamic based on distance)
            const dx = x1 - x0;
            const cp0x = x0 + dx * 0.4;
            const cp0y = y0;
            const cp1x = x1 - dx * 0.4;
            const cp1y = y1;

            const gradId = `grad-${link.from.replace(/[^a-zA-Z0-9]/g, '_')}-${link.to.replace(/[^a-zA-Z0-9]/g, '_')}`;

            linksHtml += `<path class="sankey-link" d="M ${x0} ${y0} C ${cp0x} ${cp0y}, ${cp1x} ${cp1y}, ${x1} ${y1}" 
                                stroke="${flowColor}" stroke="url(#${gradId})" stroke-width="${strokeWidth}" opacity="0.65" 
                                data-from="${link.from}" data-to="${link.to}" data-value="${link.value.toFixed(2)}"></path>`;
        });

        // Render Nodes & Labels
        let leftNodesHtml = "";
        leftNodes.forEach(node => {
            const etfIdx = universe.findIndex(e => e.ticker === node.ticker);
            const nodeColor = chartColors[etfIdx % chartColors.length];

            leftNodesHtml += `
                <g class="sankey-node-group" data-ticker="${node.ticker}">
                    <rect class="sankey-node sankey-node-left" x="${node.x}" y="${node.y}" width="${nodeWidth}" height="${node.h}" style="fill: ${nodeColor}; stroke: ${nodeColor}; fill-opacity: 0.15; stroke-width: 1.5;"></rect>
                    <text class="sankey-label sankey-label-left" x="${node.x - 12}" y="${node.y + (node.h / 2) + 4}">${node.ticker}</text>
                    <text class="sankey-value-sub sankey-label-left" x="${node.x - 12}" y="${node.y + (node.h / 2) + 15}">${node.weight}%</text>
                </g>
            `;
        });

        let rightNodesHtml = "";
        rightNodes.forEach(node => {
            const isOther = node.name === "Other Underlying Assets";
            const nodeStrokeColor = isOther ? "rgba(255,255,255,0.2)" : "#a855f7";
            const nodeFillColor = isOther ? "rgba(255,255,255,0.03)" : "rgba(168, 85, 247, 0.12)";

            rightNodesHtml += `
                <g class="sankey-node-group" data-name="${node.name}">
                    <rect class="sankey-node sankey-node-right" x="${node.x}" y="${node.y}" width="${nodeWidth}" height="${node.h}" style="fill: ${nodeFillColor}; stroke: ${nodeStrokeColor}; stroke-width: 1.5;"></rect>
                    <text class="sankey-label sankey-label-right" x="${node.x + nodeWidth + 12}" y="${node.y + (node.h / 2) + 4}">${node.name.length > 32 ? node.name.substring(0, 29) + '...' : node.name}</text>
                    <text class="sankey-value-sub sankey-label-right" x="${node.x + nodeWidth + 12}" y="${node.y + (node.h / 2) + 15}">${node.value.toFixed(2)}% of port</text>
                </g>
            `;
        });

        // Assemble entire SVG element
        sankeyContainer.innerHTML = `
            <svg class="sankey-svg" viewBox="0 0 ${W} ${finalH}" style="width: 100%; height: auto; min-width: 0; max-width: 100%; display: block;" xmlns="http://www.w3.org/2000/svg">
                ${defsHtml}
                <!-- Group of background links -->
                <g>${linksHtml}</g>
                <!-- Groups of left and right nodes -->
                <g>${leftNodesHtml}</g>
                <g>${rightNodesHtml}</g>
            </svg>
        `;

        // 5. Initialize/bind dynamic tooltips and connected highlighting logic
        let tooltip = document.getElementById("sankey-tooltip");
        if (!tooltip) {
            tooltip = document.createElement("div");
            tooltip.id = "sankey-tooltip";
            tooltip.className = "sankey-tooltip";
            document.body.appendChild(tooltip);
        }

        const svgElement = sankeyContainer.querySelector(".sankey-svg");
        const allLinks = svgElement.querySelectorAll(".sankey-link");
        const allNodeGroups = svgElement.querySelectorAll(".sankey-node-group");

        function resetHighlight() {
            allLinks.forEach(link => {
                link.classList.remove("active", "dimmed");
            });
            allNodeGroups.forEach(group => {
                const rect = group.querySelector(".sankey-node");
                const label = group.querySelector(".sankey-label");
                if (rect) rect.classList.remove("active", "dimmed");
                if (label) label.classList.remove("active", "dimmed");
            });
        }

        function moveTooltip(e) {
            // Offset positioning slightly to avoid clipping the cursor
            tooltip.style.left = `${e.clientX}px`;
            tooltip.style.top = `${e.clientY}px`;
        }

        // Bind Link Hover Listeners
        allLinks.forEach(link => {
            const from = link.getAttribute("data-from");
            const to = link.getAttribute("data-to");
            const val = link.getAttribute("data-value");

            link.addEventListener("mouseenter", () => {
                allLinks.forEach(l => {
                    if (l === link) {
                        l.classList.add("active");
                    } else {
                        l.classList.add("dimmed");
                    }
                });

                allNodeGroups.forEach(group => {
                    const rect = group.querySelector(".sankey-node");
                    const label = group.querySelector(".sankey-label");
                    const ticker = group.getAttribute("data-ticker");
                    const name = group.getAttribute("data-name");

                    if (ticker === from || name === to) {
                        if (rect) rect.classList.add("active");
                        if (label) label.classList.add("active");
                    } else {
                        if (rect) rect.classList.add("dimmed");
                        if (label) label.classList.add("dimmed");
                    }
                });

                tooltip.innerHTML = `
                    <div class="sankey-tooltip-header">Capital Flow Path</div>
                    <div class="sankey-tooltip-body">
                        <strong>${from}</strong> allocates <span class="sankey-tooltip-metric">${val}%</span> of total portfolio assets to <strong>${to}</strong>.
                    </div>
                `;
                tooltip.classList.add("visible");
            });

            link.addEventListener("mousemove", moveTooltip);

            link.addEventListener("mouseleave", () => {
                resetHighlight();
                tooltip.classList.remove("visible");
            });
        });

        // Bind Node Hover Listeners
        allNodeGroups.forEach(group => {
            const ticker = group.getAttribute("data-ticker");
            const name = group.getAttribute("data-name");

            group.addEventListener("mouseenter", () => {
                const isLeft = !!ticker;
                const nodeKey = isLeft ? ticker : name;
                const rect = group.querySelector(".sankey-node");
                const label = group.querySelector(".sankey-label");

                if (rect) rect.classList.add("active");
                if (label) label.classList.add("active");

                let totalFlowVal = 0;
                const connectedKeys = new Set();

                allLinks.forEach(link => {
                    const from = link.getAttribute("data-from");
                    const to = link.getAttribute("data-to");
                    const val = parseFloat(link.getAttribute("data-value"));

                    if ((isLeft && from === nodeKey) || (!isLeft && to === nodeKey)) {
                        link.classList.add("active");
                        totalFlowVal += val;
                        connectedKeys.add(isLeft ? to : from);
                    } else {
                        link.classList.add("dimmed");
                    }
                });

                allNodeGroups.forEach(g => {
                    if (g === group) return;
                    const gTicker = g.getAttribute("data-ticker");
                    const gName = g.getAttribute("data-name");
                    const gKey = gTicker || gName;
                    const gRect = g.querySelector(".sankey-node");
                    const gLabel = g.querySelector(".sankey-label");

                    if (connectedKeys.has(gKey)) {
                        if (gRect) gRect.classList.add("active");
                        if (gLabel) gLabel.classList.add("active");
                    } else {
                        if (gRect) gRect.classList.add("dimmed");
                        if (gLabel) gLabel.classList.add("dimmed");
                    }
                });

                if (isLeft) {
                    tooltip.innerHTML = `
                        <div class="sankey-tooltip-header">ETF Node Exposure</div>
                        <div class="sankey-tooltip-body">
                            Fund <strong>${nodeKey}</strong> accounts for <span class="sankey-tooltip-metric">${totalFlowVal.toFixed(1)}%</span> of the overall portfolio allocations.
                        </div>
                    `;
                } else {
                    tooltip.innerHTML = `
                        <div class="sankey-tooltip-header">Holding Node Exposure</div>
                        <div class="sankey-tooltip-body">
                            Asset <strong>${nodeKey}</strong> accounts for <span class="sankey-tooltip-metric">${totalFlowVal.toFixed(2)}%</span> of total portfolio assets.
                        </div>
                    `;
                }
                tooltip.classList.add("visible");
            });

            group.addEventListener("mousemove", moveTooltip);

            group.addEventListener("mouseleave", () => {
                resetHighlight();
                tooltip.classList.remove("visible");
            });
        });
    }

    // --- PORTFOLIO ANALYSIS SUITE ---

    // --- PORTFOLIO ANALYSIS SUITE ---

    async function renderPortfolioPanel(pId) {
        const portfolio = portfolios.find(p => p.id === pId);
        if (!portfolio) return;

        // Render Details Text
        if (window.predefinedPortfoliosSource === "AI" && pId !== "ai" && pId !== "custom") {
            pName.innerHTML = `${portfolio.name} <span class="ai-derived-badge" style="font-size: 10px; background: rgba(0, 242, 254, 0.12); color: var(--accent); border: 1px solid rgba(0, 242, 254, 0.25); padding: 2px 8px; border-radius: 50px; margin-left: 8px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px; box-shadow: 0 0 8px rgba(0, 242, 254, 0.15); display: inline-flex; align-items: center; vertical-align: middle;">AI Derived</span>`;
        } else {
            pName.textContent = portfolio.name;
        }
        pTagline.textContent = portfolio.tagline;
        pRiskBadge.className = `portfolio-badge risk-${portfolio.risk.toLowerCase().replace("-", "")}`;
        pRiskBadge.textContent = `${portfolio.risk} Risk`;
        pDesc.textContent = portfolio.description;
        pRationale.textContent = portfolio.rationale;

        // Helper: build one row's return cell text/class from current etf state
        function buildReturnCell(etf) {
            if (etf.needsDbHistoryFetch) {
                return { text: "…", cls: "text-muted" };
            }
            if (etf.r250 !== null && etf.r250 !== undefined && !isNaN(etf.r250)) {
                return {
                    text: `${etf.r250 >= 0 ? '+' : ''}${etf.r250.toFixed(1)}%`,
                    cls: etf.r250 >= 0 ? 'pos-change' : 'neg-change'
                };
            }
            return { text: "-", cls: "" };
        }

        // First pass: render immediately with whatever data is available
        portfolioConstituentsBody.innerHTML = "";
        const rowMap = {};   // ticker → <tr> element
        let totalTer = 0;
        let totalYield = 0;

        Object.entries(portfolio.allocations).forEach(([ticker, weight]) => {
            const etf = etfs.find(e => e.ticker === ticker);
            if (!etf) return;

            const allocWeightDecimal = weight / 100;
            totalTer += etf.ter * allocWeightDecimal;
            totalYield += etf.yield * allocWeightDecimal;

            const { text, cls } = buildReturnCell(etf);

            const row = document.createElement("tr");
            row.dataset.ticker = ticker;
            row.innerHTML = `
                <td><span class="c-ticker-chip">${etf.ticker}</span></td>
                <td><strong>${etf.name}</strong></td>
                <td>${etf.assetClass}</td>
                <td><span class="c-weight-val">${weight}%</span></td>
                <td class="ret-cell ${cls}">${text}</td>
            `;
            portfolioConstituentsBody.appendChild(row);
            rowMap[ticker] = row;
        });

        function refreshAggregateReturn() {
            let total1yRet = 0;
            let currentTer = 0;
            let currentYield = 0;
            Object.entries(portfolio.allocations).forEach(([ticker, weight]) => {
                const etf = etfs.find(e => e.ticker === ticker);
                if (!etf) return;
                const allocWeightDecimal = weight / 100;
                currentTer += (etf.ter || 0) * allocWeightDecimal;
                currentYield += (etf.yield || 0) * allocWeightDecimal;
                const r = (etf.r250 !== null && etf.r250 !== undefined && !isNaN(etf.r250)) ? etf.r250 : 0;
                total1yRet += r * allocWeightDecimal;
            });
            if (pTer) pTer.textContent = `${currentTer.toFixed(2)}%`;
            if (pYield) pYield.textContent = `${currentYield.toFixed(2)}%`;
            const sign = total1yRet >= 0 ? "+" : "";
            if (p1yRet) {
                p1yRet.textContent = `${sign}${total1yRet.toFixed(1)}%`;
                p1yRet.className = `p-metric-val ${total1yRet >= 0 ? 'pos-change' : 'neg-change'}`;
            }
        }
        refreshAggregateReturn();

        // Trigger lazy loads for any constituents whose real history hasn't been fetched yet
        const pendingTickers = Object.keys(portfolio.allocations).filter(ticker => {
            const etf = etfs.find(e => e.ticker === ticker);
            return etf && etf.needsDbHistoryFetch;
        });

        if (pendingTickers.length > 0) {
            // Load all pending tickers in parallel, then patch each row cell as they resolve
            await Promise.all(pendingTickers.map(async (ticker) => {
                await ensureEtfHistoryLoaded(ticker);
                const etf = etfs.find(e => e.ticker === ticker);
                const row = rowMap[ticker];
                if (!etf || !row) return;
                const { text, cls } = buildReturnCell(etf);
                const cell = row.querySelector(".ret-cell");
                if (cell) {
                    cell.className = `ret-cell ${cls}`;
                    cell.textContent = text;
                }
            }));
            // Refresh the aggregate 1Y return with now-correct values
            refreshAggregateReturn();
        }

        // Render Pearson correlation heatmap, hierarchical cluster dendrogram, and Sankey holdings flow
        renderPortfolioAnalytics(Object.keys(portfolio.allocations), portfolio.allocations, portfolioHeatmapContainer, portfolioDendrogramContainer, document.getElementById("portfolio-sankey-container"));

        // Auto-run backtest to calculate and render the Backtest Performance & Returns Grid
        try {
            await backtestPortfolio(pId);
        } catch(bErr) {
            console.warn('[renderPortfolioPanel] Auto backtest notice:', bErr);
        }

        // Render AI Strategic Rationale Portfolio Analysis
        if (typeof window !== 'undefined' && window.generateAiPortfolioRationale) {
            window.generateAiPortfolioRationale();
        }
    }

    // ─── ADVANCED BACKTEST METRICS AND DRAWDOWNS ──────────────────────────────
    let drawdownChartInstance = null;

    function renderDrawdownChart(labels, drawdownData) {
        const canvasEl = document.getElementById("drawdownChart");
        if (!canvasEl) return;
        const ctx = canvasEl.getContext("2d");
        const wrapper = document.getElementById("drawdown-chart-wrapper");
        if (!ctx || !wrapper) return;
        
        wrapper.classList.remove("hide");
        
        if (drawdownChartInstance) {
            drawdownChartInstance.destroy();
        }
        
        drawdownChartInstance = new Chart(ctx, {
            type: "line",
            data: {
                labels: labels,
                datasets: [{
                    label: "Portfolio Drawdown",
                    data: drawdownData,
                    borderColor: "#ef4444",
                    backgroundColor: "rgba(239, 68, 68, 0.08)",
                    borderWidth: 1.5,
                    pointRadius: 0,
                    pointHoverRadius: 4,
                    tension: 0.1,
                    fill: true
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: { display: false },
                    tooltip: {
                        enabled: true,
                        backgroundColor: "rgba(15,22,42,0.95)",
                        titleFont: { family: "Outfit", weight: 700 },
                        bodyFont: { family: "Outfit" },
                        callbacks: {
                            label: function(context) {
                                return `Drawdown: ${context.parsed.y.toFixed(2)}%`;
                            }
                        }
                    }
                },
                scales: {
                    x: {
                        display: false,
                        grid: { display: false }
                    },
                    y: {
                        title: { display: true, text: "Drawdown (%)", color: "#94a3b8", font: { family: "Outfit", size: 9, weight: 600 } },
                        grid: { color: "rgba(255,255,255,0.02)" },
                        ticks: {
                            color: "#64748b",
                            font: { family: "Outfit", size: 8 },
                            callback: (value) => `${value}%`
                        },
                        max: 0
                    }
                }
            }
        });
        
        window.drawdownChartInstance = drawdownChartInstance;
    }

    function calculateAdvancedPerformanceMetrics(portfolioCurve, dateLabels, isCustom = false, allocations = {}, benchmarkCurve = null) {
        if (!portfolioCurve || portfolioCurve.length === 0) return { drawdowns: [], maxDrawdown: 0 };
        
        const startingCapital = 10000;
        const finalValue = portfolioCurve[portfolioCurve.length - 1];
        
        // 1. Cumulative Return
        const cumReturn = ((finalValue - startingCapital) / startingCapital) * 100;
        
        // 2. CAGR (Compound Annual Growth Rate)
        const totalTradingDays = portfolioCurve.length;
        const years = totalTradingDays / 250;
        const safeRatio = Math.max(0.0001, finalValue / startingCapital);
        const cagr = years > 0 ? (Math.pow(safeRatio, (1 / years)) - 1) * 100 : 0;
        
        // 3. Drawdowns & Peak Drawdown
        let peak = startingCapital;
        const drawdowns = [];
        let maxDrawdown = 0;
        
        portfolioCurve.forEach(val => {
            if (val > peak) {
                peak = val;
            }
            const dd = peak !== 0 ? ((val - peak) / peak) * 100 : 0;
            drawdowns.push(parseFloat(dd.toFixed(2)));
            if (dd < maxDrawdown) {
                maxDrawdown = dd;
            }
        });
        
        // 4. Annualised Volatility
        const dailyReturns = [];
        for (let i = 1; i < portfolioCurve.length; i++) {
            const dailyRet = portfolioCurve[i - 1] !== 0 ? (portfolioCurve[i] - portfolioCurve[i - 1]) / portfolioCurve[i - 1] : 0;
            dailyReturns.push(dailyRet);
        }
        
        let avgReturn = 0;
        if (dailyReturns.length > 0) {
            avgReturn = dailyReturns.reduce((sum, val) => sum + val, 0) / dailyReturns.length;
        }
        
        const annVolatility = calculateVolatility(dailyReturns, 250) * 100;
        const dailyVol = annVolatility / (Math.sqrt(250) * 100);
        
        // 5. Best & Worst calendar months
        const monthlyValues = {};
        portfolioCurve.forEach((val, idx) => {
            const dateStr = dateLabels[idx];
            if (dateStr) {
                const monthKey = dateStr.substring(0, 7);
                if (!monthlyValues[monthKey]) {
                    monthlyValues[monthKey] = [];
                }
                monthlyValues[monthKey].push(val);
            }
        });
        
        const monthlyReturns = [];
        let prevEndValue = startingCapital;
        
        const sortedMonths = Object.keys(monthlyValues).sort();
        sortedMonths.forEach(monthKey => {
            const prices = monthlyValues[monthKey];
            const endPrice = prices[prices.length - 1];
            
            const mRet = prevEndValue !== 0 ? ((endPrice - prevEndValue) / prevEndValue) * 100 : 0;
            monthlyReturns.push({ month: monthKey, ret: mRet });
            prevEndValue = endPrice;
        });
        
        let bestMonth = { month: "N/A", ret: -9999 };
        let worstMonth = { month: "N/A", ret: 9999 };
        
        monthlyReturns.forEach(m => {
            if (m.ret > bestMonth.ret) bestMonth = m;
            if (m.ret < worstMonth.ret) worstMonth = m;
        });
        
        if (bestMonth.ret === -9999) bestMonth.ret = 0;
        if (worstMonth.ret === 9999) worstMonth.ret = 0;

        const formatMonthName = (mKey) => {
            if (mKey === "N/A") return "N/A";
            const parts = mKey.split("-");
            if (parts.length !== 2) return mKey;
            const year = parts[0];
            const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
            const monthIdx = parseInt(parts[1], 10) - 1;
            return `${monthNames[monthIdx]} ${year}`;
        };

        const prefix = isCustom ? "builder" : "portfolio";
        
        // Multi-objective institutional ratios via calcEngine
        const downsideDev = calculateDownsideDeviation(dailyReturns, 0, 250);
        const sharpe = annVolatility > 0 ? calculateSharpeRatio(cagr / 100, annVolatility / 100, DEFAULT_SA_RISK_FREE_RATE) : 0;
        const sortino = downsideDev > 0 ? calculateSortinoRatio(cagr / 100, downsideDev, DEFAULT_SA_RISK_FREE_RATE) : 0;
        const calmar = Math.abs(maxDrawdown) > 0 ? calculateCalmarRatio(cagr / 100, Math.abs(maxDrawdown) / 100) : 0;
        const varStats = calculateVaR(dailyReturns, 0.95);
        const var95 = (varStats.historicalVaR * 100).toFixed(2);

        // Benchmark comparison vs STX40
        let alphaVal = 0;
        let betaVal = 1.0;
        if (Array.isArray(benchmarkCurve) && benchmarkCurve.length === portfolioCurve.length && benchmarkCurve.length > 2) {
            const benchDailyReturns = [];
            for (let i = 1; i < benchmarkCurve.length; i++) {
                const bRet = benchmarkCurve[i - 1] !== 0 ? (benchmarkCurve[i] - benchmarkCurve[i - 1]) / benchmarkCurve[i - 1] : 0;
                benchDailyReturns.push(bRet);
            }
            const benchFinal = benchmarkCurve[benchmarkCurve.length - 1];
            const safeBenchRatio = Math.max(0.0001, benchFinal / startingCapital);
            const benchCagr = totalTradingDays > 0 ? (Math.pow(safeBenchRatio, (250 / totalTradingDays)) - 1) : 0;
            betaVal = calculateBeta(dailyReturns, benchDailyReturns);
            alphaVal = calculateAlpha(cagr / 100, benchCagr, betaVal, DEFAULT_SA_RISK_FREE_RATE);
        }

        // Regulation 28 Compliance check
        const allEtfs = (state && Array.isArray(state.etfs) && state.etfs.length > 0) ? state.etfs : (globalThis.etfs || []);
        let totalAllocWeight = 0;
        let totalEquity = 0;
        let totalOffshore = 0;
        let totalProperty = 0;

        const allocKeys = allocations ? Object.keys(allocations).filter(t => (allocations[t] || 0) > 0) : [];
        allocKeys.forEach(t => {
            const w = parseFloat(allocations[t]) || 0;
            totalAllocWeight += w;
            const etf = allEtfs.find(e => (e.ticker || "").toUpperCase() === t.toUpperCase());
            const cls = etf ? (etf.assetClass || "") : "SA Equity";
            const isOffshore = etf ? Boolean(etf.isOffshore || cls.includes("Global") || ["SYG500", "STXWDM", "SYGEU", "STXEMG", "GLD"].includes(t)) : false;

            if (cls.includes("Equity")) totalEquity += w;
            if (isOffshore) totalOffshore += w;
            if (cls.includes("Property") || cls.includes("Real Estate")) totalProperty += w;
        });

        const normEq = totalAllocWeight > 0 ? (totalEquity / totalAllocWeight) * 100 : 0;
        const normOff = totalAllocWeight > 0 ? (totalOffshore / totalAllocWeight) * 100 : 0;
        const normProp = totalAllocWeight > 0 ? (totalProperty / totalAllocWeight) * 100 : 0;
        const isReg28 = normEq <= 75.01 && normOff <= 45.01 && normProp <= 25.01;

        // Populate DOM elements
        const cagrEl = document.getElementById(`${prefix}-cagr-val`);
        const volEl = document.getElementById(`${prefix}-vol-val`);
        const sharpeEl = document.getElementById(`${prefix}-sharpe-val`);
        const sortinoEl = document.getElementById(`${prefix}-sortino-val`);
        const maxDdEl = document.getElementById(`${prefix}-max-dd-val`);
        const calmarEl = document.getElementById(`${prefix}-calmar-val`);
        const varEl = document.getElementById(`${prefix}-var-val`);
        const bestEl = document.getElementById(`${prefix}-best-month-val`);
        const worstEl = document.getElementById(`${prefix}-worst-month-val`);
        const alphaEl = document.getElementById(`${prefix}-alpha-val`);
        const betaEl = document.getElementById(`${prefix}-beta-val`);
        const regBadge = document.getElementById(`${prefix}-reg28-badge`);
        
        if (cagrEl) cagrEl.textContent = `${cagr >= 0 ? "+" : ""}${cagr.toFixed(2)}%`;
        if (volEl) volEl.textContent = `${annVolatility.toFixed(2)}%`;
        if (sharpeEl) sharpeEl.textContent = sharpe.toFixed(2);
        if (sortinoEl) sortinoEl.textContent = sortino.toFixed(2);
        if (maxDdEl) maxDdEl.textContent = `${maxDrawdown.toFixed(2)}%`;
        if (calmarEl) calmarEl.textContent = calmar.toFixed(2);
        if (varEl) varEl.textContent = `-${var95}%`;
        if (bestEl) bestEl.textContent = `${bestMonth.ret >= 0 ? "+" : ""}${bestMonth.ret.toFixed(2)}% (${formatMonthName(bestMonth.month)})`;
        if (worstEl) worstEl.textContent = `${worstMonth.ret >= 0 ? "+" : ""}${worstMonth.ret.toFixed(2)}% (${formatMonthName(worstMonth.month)})`;
        if (alphaEl) alphaEl.textContent = `${alphaVal >= 0 ? "+" : ""}${(alphaVal * 100).toFixed(2)}%`;
        if (betaEl) betaEl.textContent = betaVal.toFixed(2);

        if (regBadge) {
            if (isReg28) {
                regBadge.textContent = "Reg 28 Pass";
                regBadge.style.color = "#10b981";
                regBadge.style.background = "rgba(16,185,129,0.1)";
                regBadge.style.borderColor = "rgba(16,185,129,0.3)";
            } else {
                regBadge.textContent = "Reg 28 Breach";
                regBadge.style.color = "#f59e0b";
                regBadge.style.background = "rgba(245,158,11,0.1)";
                regBadge.style.borderColor = "rgba(245,158,11,0.3)";
            }
        }
        
        renderMonthlyReturnsGrid(monthlyValues, prefix);
        
        return { drawdowns, maxDrawdown, cumReturn, cagr, annVolatility, sharpe, sortino, calmar, var95, alpha: alphaVal, beta: betaVal, isReg28 };
    }

    function renderMonthlyReturnsGrid(monthlyValues, prefix) {
        const gridBody = document.getElementById(`${prefix}-monthly-grid-body`);
        if (!gridBody) return;
        gridBody.innerHTML = "";
        
        const dataByYear = {};
        const sortedMonths = Object.keys(monthlyValues).sort();
        
        const endPrices = {};
        sortedMonths.forEach(mKey => {
            const prices = monthlyValues[mKey];
            endPrices[mKey] = prices[prices.length - 1];
        });
        
        const firstMonthKey = sortedMonths[0];
        const basePrices = {};
        
        let prevPrice = 10000;
        if (firstMonthKey && monthlyValues[firstMonthKey] && monthlyValues[firstMonthKey].length > 0) {
            prevPrice = monthlyValues[firstMonthKey][0];
        }
        
        sortedMonths.forEach(mKey => {
            basePrices[mKey] = prevPrice;
            prevPrice = endPrices[mKey];
        });
        
        sortedMonths.forEach(mKey => {
            const parts = mKey.split("-");
            const year = parts[0];
            const month = parts[1];
            
            const startVal = basePrices[mKey];
            const endVal = endPrices[mKey];
            const ret = startVal !== 0 ? ((endVal - startVal) / startVal) * 100 : 0;
            
            if (!dataByYear[year]) {
                dataByYear[year] = {};
            }
            dataByYear[year][month] = ret;
        });
        
        const years = Object.keys(dataByYear).sort((a, b) => b.localeCompare(a));
        
        years.forEach(year => {
            const monthsData = dataByYear[year];
            let rowHtml = `<tr style="border-bottom:1px solid var(--border-color);"><td style="padding: 8px 6px; text-align: left; font-weight: 700; color: var(--text-primary);">${year}</td>`;
            
            let ytdCompounded = 1.0;
            
            for (let m = 1; m <= 12; m++) {
                const mKey = m < 10 ? `0${m}` : `${m}`;
                const val = monthsData[mKey];
                
                if (val !== undefined) {
                    ytdCompounded *= (1 + (val / 100));
                    const valText = `${val >= 0 ? "+" : ""}${val.toFixed(1)}%`;
                    
                    let bg = "transparent";
                    let color = "var(--text-secondary)";
                    if (val > 0) {
                        const alpha = Math.min(val / 15, 0.45);
                        bg = `rgba(16, 185, 129, ${alpha})`;
                        color = "#34d399";
                    } else if (val < 0) {
                        const alpha = Math.min(Math.abs(val) / 15, 0.45);
                        bg = `rgba(239, 68, 68, ${alpha})`;
                        color = "#f87171";
                    }
                    
                    rowHtml += `<td class="return-cell" style="padding: 8px 6px; background: ${bg}; color: ${color}; font-weight: 600; border-radius: var(--radius-xs);">${valText}</td>`;
                } else {
                    rowHtml += `<td style="padding: 8px 6px; color: var(--text-muted); font-size: 10px;">--</td>`;
                }
            }
            
            const ytdReturn = (ytdCompounded - 1) * 100;
            let ytdBg = "transparent";
            let ytdColor = "var(--text-primary)";
            if (ytdReturn > 0) {
                const alpha = Math.min(ytdReturn / 25, 0.35);
                ytdBg = `rgba(16, 185, 129, ${alpha})`;
                ytdColor = "#10b981";
            } else if (ytdReturn < 0) {
                const alpha = Math.min(Math.abs(ytdReturn) / 25, 0.35);
                ytdBg = `rgba(239, 68, 68, ${alpha})`;
                ytdColor = "#ef4444";
            }
            
            const ytdText = `${ytdReturn >= 0 ? "+" : ""}${ytdReturn.toFixed(1)}%`;
            rowHtml += `<td class="ytd-col" style="padding: 8px 6px; font-weight: 700; background: ${ytdBg}; color: ${ytdColor}; border-left: 1px solid var(--border-color);">${ytdText}</td></tr>`;
            
            gridBody.innerHTML += rowHtml;
        });
    }

    async function backtestPortfolio(pId) {
        isolatedDatasetIndex = null;
        const tfContainer = (typeof timeframeContainer !== 'undefined' && timeframeContainer) || document.querySelector(".timeframe-buttons");
        if (tfContainer && tfContainer.classList) tfContainer.classList.remove("hide");
        window.chartMode = "backtest";
        if (state) state.selectedEtfs = [];
        window.selectedEtfs = [];
        if (typeof updateComparisonChips === 'function') updateComparisonChips();
        if (typeof updateChartControls === 'function') updateChartControls();
        const portfolio = (window.portfolios || portfolios || []).find(p => p.id === pId);
        if (!portfolio) return;

        // Lazy-load real history for any constituents that still have mock data
        const pendingTickers = Object.keys(portfolio.allocations).filter(ticker => {
            const etf = (window.etfs || etfs || []).find(e => e.ticker === ticker);
            return etf && etf.needsDbHistoryFetch;
        });
        if (pendingTickers.length > 0) {
            if (typeof showChartOverlay === 'function') {
                showChartOverlay("Loading Price Data", `Fetching real price history for ${pendingTickers.join(", ")}…`);
            }
            await Promise.all(pendingTickers.map(t => ensureEtfHistoryLoaded(t)));
        }

        const length = (typeof timeframeDays !== 'undefined' && timeframeDays) ? timeframeDays : 250;
        const dateLabels = generateTradingDates(length);
        const startingCapital = 10000;
        const rebalanceEl = (typeof rebalanceCheckbox !== 'undefined' && rebalanceCheckbox) ? rebalanceCheckbox : document.getElementById("rebalance-checkbox");
        const doRebalance = rebalanceEl ? rebalanceEl.checked : true;

        const mainTitleEl = (typeof chartMainTitle !== 'undefined' && chartMainTitle) || document.getElementById("chart-main-title");
        if (mainTitleEl) mainTitleEl.textContent = `Backtesting: ${portfolio.name}`;

        // Calculate weighted daily price curves
        const portfolioCurve = [];
        const benchmarkCurve = [];

        const stx40Benchmark = etfs.find(e => e.ticker === "STX40");
        const benchmarkPrices = stx40Benchmark && stx40Benchmark.history ? stx40Benchmark.history.slice(-length) : [];
        const benchmarkBase = benchmarkPrices.length > 0 ? benchmarkPrices[0] : 1.0;
        const benchmarkL = benchmarkPrices.length;

        const paddedBenchmarkPrices = [];
        for (let i = 0; i < length - benchmarkPrices.length; i++) {
            paddedBenchmarkPrices.push(null);
        }
        benchmarkPrices.forEach(price => {
            paddedBenchmarkPrices.push(price);
        });

        let lastRebalanceDay = 0;
        let currentAssetValues = {};

        // Initialize values on day 0
        Object.entries(portfolio.allocations).forEach(([ticker, weight]) => {
            currentAssetValues[ticker] = startingCapital * (weight / 100);
        });

        // Loop daily intervals
        for (let d = 0; d < length; d++) {
            let dayValue = 0;

            if (doRebalance) {
                // Backtest Portfolio with Monthly Rebalancing (every 21 trading days)
                Object.entries(portfolio.allocations).forEach(([ticker, weight]) => {
                    const etf = etfs.find(e => e.ticker === ticker);
                    if (!etf) return;

                    const assetPrices = etf.history ? etf.history.slice(-length) : [];
                    const L = assetPrices.length;

                    const priceToday = L === 0 ? 1.0 : (d < (length - L) ? (assetPrices[0] || 1.0) : assetPrices[d - (length - L)]);
                    const priceAtRebalance = L === 0 ? 1.0 : (lastRebalanceDay < (length - L) ? (assetPrices[0] || 1.0) : assetPrices[lastRebalanceDay - (length - L)]);

                    const growth = priceAtRebalance !== 0 ? (priceToday / priceAtRebalance) : 1.0;
                    dayValue += currentAssetValues[ticker] * growth;
                });

                portfolioCurve.push(parseFloat(dayValue.toFixed(2)));

                // Trigger rebalancing at the end of the day if it's a rebalance interval (and not the very last day)
                const isRebalanceDay = (d > 0 && d % 21 === 0 && d < length - 1);
                if (isRebalanceDay) {
                    Object.entries(portfolio.allocations).forEach(([ticker, weight]) => {
                        currentAssetValues[ticker] = dayValue * (weight / 100);
                    });
                    lastRebalanceDay = d;
                }
            } else {
                // Standard buy-and-hold (original code)
                Object.entries(portfolio.allocations).forEach(([ticker, weight]) => {
                    const etf = etfs.find(e => e.ticker === ticker);
                    if (!etf) return;

                    const assetPrices = etf.history ? etf.history.slice(-length) : [];
                    const assetBase = assetPrices.length > 0 ? assetPrices[0] : 1.0;
                    const L = assetPrices.length;
                    const assetVal = L === 0 ? 1.0 : (d < (length - L) ? assetBase : assetPrices[d - (length - L)]);

                    const allocationCapital = startingCapital * (weight / 100);
                    const assetGrowth = assetBase !== 0 ? (assetVal / assetBase) : 1.0;
                    dayValue += allocationCapital * assetGrowth;
                });
                portfolioCurve.push(parseFloat(dayValue.toFixed(2)));
            }

            // Backtest Benchmark (STX40 Index)
            const benchmarkVal = benchmarkBase !== 0 ? (startingCapital * ((benchmarkL === 0 || d < (length - benchmarkL)) ? benchmarkBase : benchmarkPrices[d - (length - benchmarkL)]) / benchmarkBase) : startingCapital;
            benchmarkCurve.push(parseFloat(benchmarkVal.toFixed(2)));
        }

        const datasets = [
            {
                label: portfolio.name,
                datasetType: 'portfolio',
                data: portfolioCurve,
                borderColor: "#a855f7", // Premium Purple
                backgroundColor: "rgba(168, 85, 247, 0.04)",
                borderWidth: 3,
                pointRadius: 0,
                pointHoverRadius: 6,
                tension: 0.15,
                fill: true
            },
            {
                label: "STX40 Benchmark",
                datasetType: 'benchmark',
                data: benchmarkCurve,
                rawPrices: paddedBenchmarkPrices,
                borderColor: "rgba(255,255,255,0.22)",
                backgroundColor: "transparent",
                borderWidth: 1.5,
                borderDash: [6, 4],
                pointRadius: 0,
                tension: 0.15,
                fill: false
            }
        ];

        // Calculate cumulative returns over the backtest timeframe
        const finalPortfolioValue = portfolioCurve[portfolioCurve.length - 1];
        const finalBenchmarkValue = benchmarkCurve[benchmarkCurve.length - 1];

        const portfolioReturnPct = ((finalPortfolioValue - startingCapital) / startingCapital) * 100;
        const benchmarkReturnPct = ((finalBenchmarkValue - startingCapital) / startingCapital) * 100;

        const portSign = portfolioReturnPct >= 0 ? "+" : "";
        const benchSign = benchmarkReturnPct >= 0 ? "+" : "";

        const timeframeLabel = length === 21 ? '1 month' : length === 63 ? '3 months' : length === 126 ? '6 months' : length === 250 ? '1 year' : length === 750 ? '3 years' : '5 years';
        const strategyLabel = doRebalance ? "Rebalanced Monthly" : "Buy-and-Hold";
        const subTitleEl = (typeof chartSubTitle !== 'undefined' && chartSubTitle) || document.getElementById("chart-sub-title");
        if (subTitleEl) {
            subTitleEl.textContent = `Growth of R10,000 invested over the last ${timeframeLabel} (${strategyLabel}) - [ Portfolio: ${portSign}${portfolioReturnPct.toFixed(1)}% | Benchmark: ${benchSign}${benchmarkReturnPct.toFixed(1)}% ]`;
        }

        if (typeof renderChart === 'function') {
            try { renderChart(dateLabels, datasets, "ZAR"); } catch(e) {}
        }

        // Calculate advanced metrics and draw drawdowns
        const { drawdowns } = calculateAdvancedPerformanceMetrics(portfolioCurve, dateLabels, false, portfolio.allocations, benchmarkCurve);
        if (typeof renderDrawdownChart === 'function') {
            try { renderDrawdownChart(dateLabels, drawdowns); } catch(e) {}
        }
    }

    // --- CUSTOM PORTFOLIO BUILDER ENGINE ---

    let customAllocations = (typeof window !== 'undefined' && window.customAllocations)
        || (typeof state !== 'undefined' && state.customAllocations)
        || {};
    if (typeof window !== 'undefined' && !window.customAllocations) {
        window.customAllocations = customAllocations;
    }

    let customDonutChartInstance = null;

    function renderCustomDonutChart(allocations) {
        if (typeof document === 'undefined') return;
        const canvas = document.getElementById("custom-donut-chart-canvas");
        const centerTotalEl = document.getElementById("donut-center-total");
        if (!canvas) return;

        const entries = Object.entries(allocations || {}).filter(([_, w]) => w > 0);
        const totalWeight = Object.values(allocations || {}).reduce((a, b) => a + b, 0);

        if (centerTotalEl) {
            centerTotalEl.textContent = `${totalWeight}%`;
            centerTotalEl.style.color = totalWeight === 100 ? "#00f2fe" : (totalWeight > 100 ? "#ef4444" : "#f59e0b");
        }

        const labels = entries.map(([t, w]) => `${t} (${w}%)`);
        const dataValues = entries.map(([_, w]) => w);

        const colors = [
            "#00f2fe", "#7c3aed", "#10b981", "#f59e0b", "#ec4899", 
            "#3b82f6", "#6366f1", "#14b8a6", "#f97316", "#8b5cf6"
        ];
        const bgColors = dataValues.map((_, i) => colors[i % colors.length]);

        if (customDonutChartInstance) {
            customDonutChartInstance.destroy();
            customDonutChartInstance = null;
        }

        if (typeof Chart === 'undefined') return;

        const ctx = canvas.getContext("2d");

        if (entries.length === 0) {
            customDonutChartInstance = new Chart(ctx, {
                type: "doughnut",
                data: {
                    labels: ["Unallocated"],
                    datasets: [{
                        data: [100],
                        backgroundColor: ["rgba(255, 255, 255, 0.05)"],
                        borderWidth: 0
                    }]
                },
                options: {
                    cutout: "75%",
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: {
                        legend: { display: false },
                        tooltip: { enabled: false }
                    }
                }
            });
            return;
        }

        customDonutChartInstance = new Chart(ctx, {
            type: "doughnut",
            data: {
                labels: labels,
                datasets: [{
                    data: dataValues,
                    backgroundColor: bgColors,
                    borderColor: "rgba(10, 15, 28, 0.8)",
                    borderWidth: 2,
                    hoverOffset: 6
                }]
            },
            options: {
                cutout: "72%",
                responsive: true,
                maintainAspectRatio: false,
                animation: {
                    duration: 150
                },
                plugins: {
                    legend: {
                        display: false
                    },
                    tooltip: {
                        callbacks: {
                            label: function(context) {
                                return ` ${context.label}`;
                            }
                        }
                    }
                }
            }
        });
    }

    if (typeof window !== 'undefined') {
        window.renderCustomDonutChart = renderCustomDonutChart;
    }

    function populateBuilderPresetSelect() {
        const select = document.getElementById("builder-preset-select");
        if (!select) return;

        const currentVal = select.value;
        let html = '<option value="">-- Blank Custom Portfolio --</option>';

        // 0. User's Personal / Cloud Saved Portfolios
        const userPortfolios = (state && Array.isArray(state.userPortfolios)) ? state.userPortfolios : [];
        const savedPortfolios = (state && Array.isArray(state.savedPortfolios)) ? state.savedPortfolios : [];
        const combinedUserPortfolios = [...userPortfolios];
        savedPortfolios.forEach(sp => {
            const spId = sp.portfolio_id || sp.id;
            if (spId && !combinedUserPortfolios.some(up => (up.portfolio_id || up.id) === spId)) {
                combinedUserPortfolios.push(sp);
            }
        });

        if (combinedUserPortfolios.length > 0) {
            html += `<optgroup label="💼 My Saved Portfolios">`;
            combinedUserPortfolios.forEach(up => {
                const pid = up.portfolio_id || up.id;
                const pname = up.portfolio_name || up.name || "Saved Portfolio";
                const allocs = up.allocations || {};
                const count = Object.keys(allocs).length;
                const weightsStr = count > 0
                    ? ` — ${Object.entries(allocs).map(([t, w]) => `${t}: ${w}%`).join(', ')}`
                    : ' — Empty / 0% Allocated';
                html += `<option value="${pid}">💼 ${pname} (${count} ETFs)${weightsStr}</option>`;
            });
            html += `</optgroup>`;
        }

        // 1. AI Generated Strategies History
        const aiHistory = window.aiGeneratedPortfoliosHistory || [];
        if (aiHistory.length > 0) {
            html += `<optgroup label="✨ AI Architect Generated Strategies">`;
            aiHistory.forEach((h, idx) => {
                const count = Object.keys(h.allocations || {}).length;
                const weightsStr = Object.entries(h.allocations || {}).map(([t, w]) => `${t}: ${w}%`).join(', ');
                html += `<option value="${h.historyId}">✨ ${h.name} (${count} ETFs) — ${weightsStr}</option>`;
            });
            html += `</optgroup>`;
        }

        // 2. Predefined Strategy Templates
        const portfoliosList = (window.portfolios && window.portfolios.length > 0) ? window.portfolios : [
            { id: "aggressive", name: "Aggressive Portfolio", tagline: "High-Alpha Growth & Disruptors", description: "Optimised for aggressive wealth compounding.", allocations: { "SYGEMF": 25, "27FGMF": 20, "IVYAI": 20, "STXFIN": 20, "ETFRHO": 15 } },
            { id: "growth", name: "Growth Portfolio", tagline: "Wealth Accumulator", description: "A premier balanced growth portfolio combining broad market equity and emerging market leaders.", allocations: { "STXID": 25, "FNBEMG": 25, "STXRES": 20, "STXRAF": 15, "GLD": 15 } },
            { id: "stable", name: "Stable Portfolio", tagline: "Capital Preserver", description: "Prioritizes capital preservation, high purchasing-power defense, and low drawdown risk.", allocations: { "STXILB": 30, "FNBINF": 25, "STXTRA": 25, "GLD": 10, "STX40": 10 } },
            { id: "income", name: "Income Generating", tagline: "Dividend Machine", description: "Formulated for high regular cash distributions across premier SA property REITs, debt notes, and dividend aristocrats.", allocations: { "CSPROP": 25, "STXPRO": 25, "ETFSAP": 20, "STXDIV": 15, "STXTRA": 15 } }
        ];

        html += `<optgroup label="📊 Strategy Templates">`;
        portfoliosList.filter(p => p.id !== 'ai' && p.id !== 'custom').forEach(p => {
            const count = Object.keys(p.allocations || {}).length;
            const weightsStr = Object.entries(p.allocations || {}).map(([t, w]) => `${t}: ${w}%`).join(', ');
            html += `<option value="${p.id}">📊 ${p.name} (${count} ETFs) — ${weightsStr}</option>`;
        });
        html += `</optgroup>`;

        select.innerHTML = html;
        const activePid = (state && (state.activeUserPortfolio?.portfolio_id || state.activeUserPortfolio?.id || state.activePortfolioId)) || currentVal;
        if (activePid && Array.from(select.options).some(o => o.value === activePid)) {
            select.value = activePid;
        } else if (currentVal && Array.from(select.options).some(o => o.value === currentVal)) {
            select.value = currentVal;
        }
    }

    function handlePresetSelection(selId) {
        const titleEl = document.getElementById("custom-builder-title");
        const descEl = document.getElementById("custom-builder-desc");
        const weightsBadgeEl = document.getElementById("builder-weights-summary-badge");

        if (!selId) {
            if (titleEl) titleEl.textContent = "Custom JSE ETF Portfolio Builder";
            if (descEl) descEl.textContent = "Search ETFs, add them to your portfolio, and slide the weights. Target must equal exactly 100%.";
            if (weightsBadgeEl) weightsBadgeEl.style.display = "none";
            return;
        }

        // Look for matching portfolio in userPortfolios, savedPortfolios, AI history, or window.portfolios
        const userPortfolios = (state && Array.isArray(state.userPortfolios)) ? state.userPortfolios : [];
        const savedPortfolios = (state && Array.isArray(state.savedPortfolios)) ? state.savedPortfolios : [];
        let userMatch = userPortfolios.find(p => (p.portfolio_id || p.id) === selId)
            || savedPortfolios.find(p => (p.portfolio_id || p.id) === selId);

        let chosen = null;
        if (userMatch) {
            chosen = {
                id: userMatch.portfolio_id || userMatch.id,
                name: userMatch.portfolio_name || userMatch.name || "Saved Portfolio",
                description: userMatch.description || `${userMatch.risk_profile || 'Balanced'} Risk Personal Portfolio`,
                allocations: { ...(userMatch.allocations || {}) },
                isUserPortfolio: true
            };
            if (typeof window !== "undefined" && typeof window.setActiveUserPortfolio === "function") {
                window.setActiveUserPortfolio(chosen.id);
            }
            if (typeof window !== "undefined" && typeof window.updatePortfolioSwitcherUI === "function") {
                window.updatePortfolioSwitcherUI();
            }
        } else {
            chosen = (window.aiGeneratedPortfoliosHistory || []).find(p => p.historyId === selId);
            if (!chosen) {
                chosen = (window.portfolios || []).find(p => p.id === selId);
            }
        }

        if (chosen) {
            if (titleEl) titleEl.textContent = chosen.name;
            if (descEl) descEl.textContent = chosen.description || chosen.tagline || chosen.rationale || "Loaded portfolio template and custom weights.";
            
            if (weightsBadgeEl && chosen.allocations) {
                const weightsText = Object.entries(chosen.allocations).map(([t, w]) => `<strong style="color:#00f2fe;">${t}</strong>: ${w}%`).join(' · ');
                weightsBadgeEl.innerHTML = `<strong>Constituent Weights:</strong> ${weightsText}`;
                weightsBadgeEl.style.display = "block";
            }

            // Copy allocations to customAllocations
            window.customAllocations = { ...chosen.allocations };
            saveCustomAllocations();

            populateBuilderSelectOptions();
            renderCustomSliders();
            recalculateCustomPortfolio();
            if (parseInt(document.getElementById('custom-allocated-val')?.textContent || '0') === 100) {
                backtestCustomPortfolio();
            }

            // Immediately populate Frontier Risk Sandbox metrics and constituent weights
            const currReturn = parseFloat(document.getElementById('custom-port-return')?.textContent || '0');
            const currVol = parseFloat(document.getElementById('custom-port-vol')?.textContent || '0');
            
            const sbReturnEl = document.getElementById("opt-sb-return");
            const sbVolEl = document.getElementById("opt-sb-vol");
            const sbSharpeEl = document.getElementById("opt-sb-sharpe");
            const sbCard = document.getElementById("opt-sandbox-card");
            const riskSection = document.getElementById("opt-interactive-risk-section");
            const labelEl = document.getElementById("opt-risk-slider-label");
            const sliderEl = document.getElementById("opt-risk-slider");
            const weightsContainer = document.getElementById("opt-sb-weights-container");

            if (riskSection) riskSection.classList.remove("hide");
            if (sbCard) sbCard.style.display = "block";

            if (sbReturnEl) sbReturnEl.textContent = `${currReturn.toFixed(1)}%`;
            if (sbVolEl) sbVolEl.textContent = `${currVol.toFixed(1)}%`;
            if (sbSharpeEl) {
                const sharpeVal = currVol > 0 ? (currReturn - 7.0) / currVol : 0;
                sbSharpeEl.textContent = sharpeVal.toFixed(2);
            }
            if (labelEl) labelEl.textContent = `Target Annual Volatility: ${currVol.toFixed(1)}%`;
            if (sliderEl) {
                sliderEl.min = Math.max(0, Math.round(currVol * 0.5));
                sliderEl.max = Math.round(currVol * 1.5);
                sliderEl.value = Math.round(currVol);
            }

            const universe = Object.keys(chosen.allocations).map(t => etfs.find(e => e.ticker === t)).filter(Boolean);
            if (weightsContainer && universe.length > 0) {
                const weightsArr = universe.map(e => (chosen.allocations[e.ticker] || 0) / 100);
                if (window.formatPortfolioWeights) {
                    weightsContainer.innerHTML = window.formatPortfolioWeights(universe, weightsArr);
                } else {
                    weightsContainer.innerHTML = Object.entries(chosen.allocations).map(([t, w]) => `
                        <div style="display:flex; justify-content:space-between; font-size:10px;">
                            <span>${t}</span>
                            <strong>${w}%</strong>
                        </div>
                    `).join('');
                }
            }

            // Run full MPT background optimization worker to generate simulations & frontier plot
            const numAssets = Object.keys(chosen.allocations || {}).length;
            if (numAssets >= 2 && window.runMptOptimizationCalculation) {
                window.runMptOptimizationCalculation();
            }

            if (typeof window !== 'undefined' && window.generateAiPortfolioRationale) {
                window.generateAiPortfolioRationale();
            }
        }
    }

    if (typeof window !== 'undefined') {
        window.populateBuilderPresetSelect = populateBuilderPresetSelect;
        window.handlePresetSelection = handlePresetSelection;
    }

    // Attach preset select event listener
    if (typeof document !== 'undefined') {
        const presetSelect = document.getElementById("builder-preset-select");
        if (presetSelect) {
            presetSelect.addEventListener("change", (e) => {
                handlePresetSelection(e.target.value);
            });
        }
    }

    function populateBuilderSelectOptions() {
        const issuerFilter = document.getElementById("builder-issuer-filter").value;
        builderAddSelect.innerHTML = "<option value='' disabled selected>Select an ETF to add...</option>";

        // Loop all ETFs and sort them alphabetically
        const sorted = [...etfs].sort((a, b) => a.ticker.localeCompare(b.ticker));

        sorted.forEach(etf => {
            // Only add if not already in custom portfolio and matches issuer filter
            if (!customAllocations.hasOwnProperty(etf.ticker)) {
                if (issuerFilter === "all" || etf.issuer === issuerFilter) {
                    const option = document.createElement("option");
                    option.value = etf.ticker;
                    option.textContent = `${etf.ticker} - ${etf.name} (${etf.issuer} | ${etf.risk} Risk | ${etf.assetClass})`;
                    builderAddSelect.appendChild(option);
                }
            }
        });
    }

    async function addEtfToCustomPortfolio() {
        const ticker = builderAddSelect.value;
        if (!ticker) return;

        await ensureEtfHistoryLoaded(ticker);

        // Add with default 0% allocation
        customAllocations[ticker] = 0;
        saveCustomAllocations();

        // Re-populate select dropdown to filter out added asset
        populateBuilderSelectOptions();

        // Render sliders
        renderCustomSliders();

        // Recalculate weights
        recalculateCustomPortfolio();
    }

    function removeEtfFromCustomPortfolio(ticker) {
        delete customAllocations[ticker];
        saveCustomAllocations();

        populateBuilderSelectOptions();
        renderCustomSliders();
        recalculateCustomPortfolio();
    }

    function renderCustomSliders() {
        slidersContainer.innerHTML = "";

        const tickers = Object.keys(customAllocations);

        if (tickers.length === 0) {
            slidersContainer.innerHTML = `
                <div class="empty-sliders-msg">
                    <i data-lucide="sliders" class="empty-icon"></i>
                    <p>No assets in your portfolio yet. Add an ETF from the dropdown above to start structuring your allocations!</p>
                </div>
            `;
            if (typeof lucide !== 'undefined' && lucide.createIcons) lucide.createIcons();
            const bars = document.getElementById("custom-weight-chart-bars");
            if (bars) bars.innerHTML = "";
            return;
        }

        tickers.forEach(ticker => {
            const etf = etfs.find(e => e.ticker === ticker);
            if (!etf) return;

            const sliderRow = document.createElement("div");
            sliderRow.className = "slider-row";
            sliderRow.dataset.ticker = ticker;

            sliderRow.innerHTML = `
                <div class="slider-row-head">
                    <div>
                        <span class="slider-meta-ticker">${etf.ticker}</span>
                        <span class="slider-meta-name">${etf.name}</span>
                    </div>
                    <span class="slider-val-tag" id="val-tag-${ticker}">${customAllocations[ticker]}%</span>
                </div>
                <div class="slider-row-controls">
                    <button class="adjust-weight-btn minus-btn" data-ticker="${ticker}" title="Decrease by 1%">
                        <i data-lucide="minus" style="width:12px; height:12px;"></i>
                    </button>
                    <input type="range" min="0" max="100" value="${customAllocations[ticker]}" class="builder-slider" data-ticker="${ticker}">
                    <button class="adjust-weight-btn plus-btn" data-ticker="${ticker}" title="Increase by 1%">
                        <i data-lucide="plus" style="width:12px; height:12px;"></i>
                    </button>
                    <button class="slider-remove-btn" data-ticker="${ticker}">
                        <i data-lucide="trash-2" style="width:14px; height:14px;"></i>
                    </button>
                </div>
            `;

            // Attach slider input slide listener
            const slider = sliderRow.querySelector(".builder-slider");
            slider.addEventListener("input", (e) => {
                const newVal = parseInt(e.target.value);
                customAllocations[ticker] = newVal;
                saveCustomAllocations();
                document.getElementById(`val-tag-${ticker}`).textContent = `${newVal}%`;
                recalculateCustomPortfolio();
            });

            // Attach decrement/increment button listeners
            sliderRow.querySelector(".minus-btn").addEventListener("click", () => {
                let newVal = parseInt(slider.value) - 1;
                if (newVal < 0) newVal = 0;
                slider.value = newVal;
                customAllocations[ticker] = newVal;
                saveCustomAllocations();
                document.getElementById(`val-tag-${ticker}`).textContent = `${newVal}%`;
                recalculateCustomPortfolio();
            });

            sliderRow.querySelector(".plus-btn").addEventListener("click", () => {
                let newVal = parseInt(slider.value) + 1;
                if (newVal > 100) newVal = 100;
                slider.value = newVal;
                customAllocations[ticker] = newVal;
                saveCustomAllocations();
                document.getElementById(`val-tag-${ticker}`).textContent = `${newVal}%`;
                recalculateCustomPortfolio();
            });

            // Attach remove button listener
            sliderRow.querySelector(".slider-remove-btn").addEventListener("click", () => {
                removeEtfFromCustomPortfolio(ticker);
            });

            slidersContainer.appendChild(sliderRow);
        });
        lucide.createIcons();
    }

    function isOffshoreEtf(etf) {
        if (!etf) return false;
        const ac = (etf.assetClass || "").toLowerCase();
        const name = (etf.name || "").toLowerCase();
        const ticker = (etf.ticker || "").toUpperCase();
        if (ac.includes("global") || ac.includes("international") || ac.includes("world") || ac.includes("us") || ac.includes("offshore")) return true;
        if (name.includes("world") || name.includes("msci") || name.includes("s&p") || name.includes("500") || name.includes("global") || name.includes("nasdaq") || name.includes("euro") || name.includes("china")) return true;
        if (["STXWDM", "SYG500", "SYG4IR", "GLD", "STXNDQ", "STXEMG", "ETF500", "NFEMOM", "CSP500"].includes(ticker)) return true;
        return false;
    }

    function recalculateCustomPortfolio() {
        // Clear custom builder AI analyst view!
        const builderWrapper = document.getElementById("builder-ai-analyst-wrapper");
        if (builderWrapper) {
            const placeholder = builderWrapper.querySelector(".ai-result-placeholder");
            const content = builderWrapper.querySelector(".ai-result-content");
            const loading = builderWrapper.querySelector(".ai-result-loading");
            const downloadBtn = builderWrapper.querySelector(".ai-download-btn");

            if (typeof placeholder !== 'undefined' && placeholder && typeof customAllocations !== 'undefined') {
                const hasAssets = Object.keys(customAllocations).length > 0;
                if (hasAssets) {
                    if (placeholder) placeholder.classList.add("hide");
                    if (loading) loading.classList.add("hide");
                    if (downloadBtn) downloadBtn.classList.remove("hide");
                } else {
                    if (placeholder) placeholder.classList.remove("hide");
                    if (loading) loading.classList.add("hide");
                    if (downloadBtn) downloadBtn.classList.add("hide");
                }
            }

            if (placeholder && !Object.keys(customAllocations || {}).length) placeholder.classList.remove("hide");
            if (content) {
                content.classList.add("hide");
                content.innerHTML = "";
            }
            if (loading) loading.classList.add("hide");
            if (downloadBtn) downloadBtn.classList.add("hide");
        }

        const tickers = Object.keys(customAllocations);
        let totalAllocated = 0;
        let weightedTer = 0;
        let weightedYield = 0;
        let weighted1yRet = 0;

        let highRiskCount = 0;
        let medRiskCount = 0;

        // Update central interactive donut breakdown chart in real time!
        renderCustomDonutChart(customAllocations);

        // Render weight bar visualisers
        const bars = document.getElementById("custom-weight-chart-bars");
        if (bars) bars.innerHTML = "";

        tickers.forEach(ticker => {
            const etf = etfs.find(e => e.ticker === ticker);
            if (!etf) return;

            const weight = customAllocations[ticker];
            totalAllocated += weight;

            const decimalWeight = weight / 100;
            weightedTer += etf.ter * decimalWeight;
            weightedYield += etf.yield * decimalWeight;
            const r250 = (etf.r250 !== null && etf.r250 !== undefined && !isNaN(etf.r250)) ? etf.r250 : 0;
            weighted1yRet += r250 * decimalWeight;

            if (etf.risk === "High") highRiskCount += weight;
            if (etf.risk === "Medium") medRiskCount += weight;

            // Generate a mini vertical bar for weight comparison
            if (weight > 0 && bars) {
                const barCol = document.createElement("div");
                barCol.className = "weight-bar-col";
                // Scale weight (0-100) to height in pixels (0-160px) to fit beautifully inside the 200px container
                const barHeight = Math.round(weight * 1.6);
                barCol.innerHTML = `
                    <div class="weight-bar-visual" style="height: ${barHeight}px;"></div>
                    <span class="weight-bar-ticker">${ticker}</span>
                `;
                bars.appendChild(barCol);
            }
        });

        // Set visual elements
        const elAlloc = document.getElementById("custom-allocated-val");
        const elTer = document.getElementById("custom-ter");
        const elYield = document.getElementById("custom-yield");
        if (elAlloc) elAlloc.textContent = `${totalAllocated}%`;
        if (elTer) elTer.textContent = `${weightedTer.toFixed(2)}%`;
        if (elYield) elYield.textContent = `${weightedYield.toFixed(2)}%`;

        // Estimate custom risk levels
        let customRisk = "Low";
        if (totalAllocated > 0) {
            const highPct = (highRiskCount / totalAllocated) * 100;
            const medPct = (medRiskCount / totalAllocated) * 100;

            if (highPct >= 40) customRisk = "High";
            else if (highPct + medPct >= 50) customRisk = "Medium";
        }
        customRiskLevel.textContent = tickers.length > 0 ? `${customRisk} Risk` : "--";

        if (tickers.length > 0) {
            const sign = weighted1yRet >= 0 ? "+" : "";
            custom1yRet.textContent = `${sign}${weighted1yRet.toFixed(1)}%`;
            custom1yRet.className = `p-metric-val ${weighted1yRet >= 0 ? 'pos-change' : 'neg-change'}`;
        } else {
            custom1yRet.textContent = "--%";
            custom1yRet.className = "p-metric-val";
        }

        // Calculate Regulation 28 statutory foreign exposure (Offshore limit <= 45%)
        let totalOffshoreWeight = 0;
        tickers.forEach(ticker => {
            const etf = etfs.find(e => e.ticker === ticker);
            if (!etf) return;
            const weight = customAllocations[ticker] || 0;
            if (isOffshoreEtf(etf)) totalOffshoreWeight += weight;
        });

        const elReg28 = document.getElementById("custom-reg28-status");
        if (elReg28) {
            if (tickers.length === 0 || totalAllocated === 0) {
                elReg28.textContent = "--";
            } else if (totalOffshoreWeight <= 45.01) {
                elReg28.innerHTML = `<span style="color:#10b981; font-weight:800; display:inline-flex; align-items:center; gap:4px;"><i data-lucide="shield-check" style="width:12px;height:12px;"></i> Compliant (${totalOffshoreWeight}%)</span>`;
            } else {
                elReg28.innerHTML = `<span style="color:#f59e0b; font-weight:800; display:inline-flex; align-items:center; gap:4px;"><i data-lucide="shield-alert" style="width:12px;height:12px;"></i> Breach (${totalOffshoreWeight}% &gt; 45%)</span>`;
            }
            if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();
        }

        // Check if fully balanced (exactly 100%)
        const saveStrategyBtn = document.getElementById("btn-save-backtest-strategy");
        if (totalAllocated === 100) {
            allocationTrackerBubble.className = "allocation-tracker-bubble balanced";
            backtestCustomBtn.classList.remove("disabled");
            backtestCustomBtn.disabled = false;
            if (saveStrategyBtn) {
                saveStrategyBtn.classList.remove("disabled");
                saveStrategyBtn.disabled = false;
            }
            builderWeightWarning.className = "alert-subtext highlighted";
            builderWeightWarning.innerHTML = `<i data-lucide="check-circle" style="color: var(--success)"></i> Portfolio balanced! Press backtest below.`;
        } else {
            allocationTrackerBubble.className = "allocation-tracker-bubble";
            backtestCustomBtn.classList.add("disabled");
            backtestCustomBtn.disabled = true;
            if (saveStrategyBtn) {
                saveStrategyBtn.classList.add("disabled");
                saveStrategyBtn.disabled = true;
            }
            builderWeightWarning.className = "alert-subtext";

            const builderPerfSection = document.getElementById("builder-perf-section");
            if (builderPerfSection) builderPerfSection.classList.add("hide");
            const drawdownChartWrapper = document.getElementById("drawdown-chart-wrapper");
            if (drawdownChartWrapper) drawdownChartWrapper.classList.add("hide");

            const diff = 100 - totalAllocated;
            if (diff > 0) {
                builderWeightWarning.innerHTML = `<i data-lucide="alert-triangle"></i> Allocate ${diff}% more to run backtest`;
            } else {
                builderWeightWarning.innerHTML = `<i data-lucide="alert-triangle"></i> Total allocation is ${Math.abs(diff)}% over the limit!`;
            }
        }

        // Enable/disable the Optimize Weights button based on asset count (at least 2 required)
        if (tickers.length >= 2) {
            optimizeCustomWeightsBtn.classList.remove("disabled");
            optimizeCustomWeightsBtn.disabled = false;
        } else {
            optimizeCustomWeightsBtn.classList.add("disabled");
            optimizeCustomWeightsBtn.disabled = true;
        }

        // Calculate Expected Returns & Covariance Matrix dynamically to locate the current portfolio dot in real-time
        const numAssets = tickers.length;
        if (numAssets >= 2) {
            const universe = tickers.map(ticker => etfs.find(e => e.ticker === ticker)).filter(d => d !== undefined);

            const dailyReturns = [];
            const meanReturns = [];

            const minLen = Math.max(2, Math.min(...universe.map(e => (e.history && e.history.length) ? e.history.length : 250)));
            universe.forEach((etf) => {
                const prices = etf.history.slice(-minLen);
                const returns = calculateDailyReturns(prices);
                dailyReturns.push(returns);
                const sum = returns.reduce((a, b) => a + b, 0);
                meanReturns.push(returns.length > 0 ? sum / returns.length : 0);
            });

            const covMatrix = calculateCovarianceMatrix(dailyReturns, false);

            // Calculate current allocation weights (normalized to 1)
            let currentWeights = universe.map(etf => (customAllocations[etf.ticker] || 0) / 100);
            let currentWeightSum = currentWeights.reduce((a, b) => a + b, 0);
            if (currentWeightSum > 0) {
                currentWeights = currentWeights.map(w => w / currentWeightSum);
            } else {
                currentWeights = Array(universe.length).fill(1 / universe.length);
            }

            let currentPortDailyReturn = 0;
            for (let i = 0; i < universe.length; i++) {
                currentPortDailyReturn += currentWeights[i] * meanReturns[i];
            }
            const currentPortReturnAnnual = currentPortDailyReturn * 250;

            const currentPortVariance = calculatePortfolioVariance(currentWeights, covMatrix);
            const currentPortVolDaily = Math.sqrt(Math.max(0, currentPortVariance));
            const currentPortVolAnnual = currentPortVolDaily * Math.sqrt(250);

            customCurrentPoint = {
                x: parseFloat((currentPortVolAnnual * 100).toFixed(2)),
                y: parseFloat((currentPortReturnAnnual * 100).toFixed(2)),
                label: "My Current Allocation"
            };

            // If we are currently showing the frontier, redraw it automatically so it updates in real time!
            if (window.chartMode === "frontier" && window.activePortfolioId === "custom") {
                drawEfficientFrontier(customFrontierPoints, customOptimalPoint, customCurrentPoint);
            }

            builderAnalyticsSection.classList.remove("hide");
            const builderSimSection = document.getElementById("builder-similarity-section");
            if (builderSimSection) builderSimSection.classList.remove("hide");
            renderPortfolioAnalytics(tickers, customAllocations, builderHeatmapContainer, builderDendrogramContainer, document.getElementById("builder-sankey-container"));
        } else {
            customCurrentPoint = null;
            builderAnalyticsSection.classList.add("hide");
            const builderSimSection = document.getElementById("builder-similarity-section");
            if (builderSimSection) builderSimSection.classList.add("hide");
            renderPortfolioAnalytics([], {}, builderHeatmapContainer, builderDendrogramContainer, document.getElementById("builder-sankey-container"));
        }

        lucide.createIcons();
    }

    // Inline MPT Monte Carlo Solver (Fallback when Web Workers are blocked or unavailable)
    function runInlineMpt(meanReturns, covMatrix, rfVal = DEFAULT_SA_RISK_FREE_RATE, simCount = 3000, n = 2) {
        let bestSharpe = -Infinity;
        let msWeights = null;
        let msReturn = 0;
        let msVol = 0;
        let minVol = Infinity;
        let mvWeights = null;

        const simulations = [];
        const frontierPoints = [];

        let hash = 999;
        function deterministicRng() {
            let x = Math.sin(hash++) * 10000;
            return x - Math.floor(x);
        }

        const sampleFactor = simCount >= 5000 ? 8 : 4;

        for (let sim = 0; sim < simCount; sim++) {
            let rawWeights = [];
            let sumWeights = 0;
            for (let i = 0; i < n; i++) {
                const w = deterministicRng();
                rawWeights.push(w);
                sumWeights += w;
            }
            const weights = rawWeights.map(w => w / sumWeights);

            let portDailyReturn = 0;
            for (let i = 0; i < n; i++) {
                portDailyReturn += weights[i] * meanReturns[i];
            }
            const portReturnAnnual = portDailyReturn * 250;

            const portVariance = calculatePortfolioVariance(weights, covMatrix);
            const portVolDaily = Math.sqrt(Math.max(0, portVariance));
            const portVolAnnual = portVolDaily * Math.sqrt(250);
            const sharpe = portVolAnnual > 0.0001 ? calculateSharpeRatio(portReturnAnnual, portVolAnnual, rfVal) : -99;

            const xVal = parseFloat((portVolAnnual * 100).toFixed(2));
            const yVal = parseFloat((portReturnAnnual * 100).toFixed(2));

            const point = { x: xVal, y: yVal, weights: weights, sharpe: sharpe };
            simulations.push(point);

            if (sim % sampleFactor === 0 && portVolAnnual > 0) {
                frontierPoints.push({ x: xVal, y: yVal, weights: weights, sharpe: sharpe });
            }

            if (sharpe > bestSharpe) {
                bestSharpe = sharpe;
                msWeights = weights;
                msReturn = portReturnAnnual;
                msVol = portVolAnnual;
            }

            if (portVolAnnual < minVol) {
                minVol = portVolAnnual;
                mvWeights = weights;
            }
        }

        return {
            bestWeights: msWeights,
            frontierPoints: frontierPoints,
            simulations: simulations,
            bestVolAnnual: msVol,
            bestReturnAnnual: msReturn,
            minVol: minVol,
            mvWeights: mvWeights
        };
    }

    // Solve and restructuring the weightings of the custom portfolio constructed via Markowitz MPT
    function optimizeCustomWeights(showOverlay = false) {
        const tickers = Object.keys(customAllocations || {});
        const universe = tickers.map(ticker => etfs.find(e => e.ticker === ticker)).filter(d => d !== undefined);
        const n = universe.length;
        if (n < 2) return;

        // Button action feedback: indicate solving calculation in progress
        const optBtn = document.getElementById("optimize-custom-weights-btn");
        if (optBtn) {
            optBtn.innerHTML = `<span class="pulse-dot" style="display:inline-block; width:8px; height:8px; background:#00f2fe; border-radius:50%; margin-right:6px; box-shadow:0 0 6px #00f2fe;"></span> Solving MPT...`;
        }

        if (showOverlay && optimizerLoadingOverlay) {
            optimizerLoadingOverlay.classList.remove("hide");
            document.body.style.overflow = "hidden";
            if (optimizerProgressFill) optimizerProgressFill.style.width = "0%";
        }

        const hideOverlay = () => {
            document.body.style.overflow = "";
            if (optimizerLoadingOverlay) optimizerLoadingOverlay.classList.add("hide");
        };

        const safetyTimeout = setTimeout(() => {
            hideOverlay();
        }, 1500);

        try {
            // 1. Calculate daily returns and expected returns
            const dailyReturns = [];
            const meanReturns = [];

            const minLen = Math.max(2, Math.min(...universe.map(e => (e && e.history && e.history.length) ? e.history.length : 250)));
            universe.forEach((etf) => {
                const prices = (etf && etf.history) ? etf.history.slice(-minLen) : [];
                const returns = [];
                let sum = 0;
                for (let i = 1; i < prices.length; i++) {
                    const r = prices[i - 1] !== 0 ? (prices[i] - prices[i - 1]) / prices[i - 1] : 0;
                    returns.push(r);
                    sum += r;
                }
                dailyReturns.push(returns);
                meanReturns.push(returns.length ? sum / returns.length : 0);
            });

            if (dailyReturns.length === 0 || !dailyReturns[0] || dailyReturns[0].length === 0) {
                clearTimeout(safetyTimeout);
                hideOverlay();
                return;
            }

            // 2. Calculate Covariance Matrix
            const covMatrix = [];
            const len = dailyReturns[0].length;
            for (let i = 0; i < n; i++) {
                covMatrix[i] = [];
                for (let j = 0; j < n; j++) {
                    let covSum = 0;
                    const meanI = meanReturns[i];
                    const meanJ = meanReturns[j];
                    for (let t = 0; t < len; t++) {
                        covSum += (dailyReturns[i][t] - meanI) * (dailyReturns[j][t] - meanJ);
                    }
                    covMatrix[i][j] = len > 1 ? covSum / (len - 1) : 0;
                }
            }

            let animationDone = false;
            let workerResult = null;

            const checkCompletion = () => {
                if (animationDone && workerResult) {
                    clearTimeout(safetyTimeout);
                    const { bestWeights, frontierPoints, simulations, bestVolAnnual, bestReturnAnnual } = workerResult;

                    customFrontierPoints = frontierPoints;
                    window.customFrontierPoints = frontierPoints;
                    window.optimizerFrontierPoints = frontierPoints;

                    customOptimalPoint = {
                        x: parseFloat((bestVolAnnual * 100).toFixed(2)),
                        y: parseFloat((bestReturnAnnual * 100).toFixed(2)),
                        label: "Max Sharpe Ratio Optimal"
                    };
                    window.customOptimalPoint = customOptimalPoint;
                    window.optimizerOptimalPoint = customOptimalPoint;

                    let minVolPoint = null;
                    let minVolVal = Infinity;
                    frontierPoints.forEach(p => {
                        if (p.x < minVolVal) {
                            minVolVal = p.x;
                            minVolPoint = p;
                        }
                    });
                    window.customMinVolPoint = minVolPoint;
                    window.optimizerMinVolPoint = minVolPoint;

                    // Calculate current portfolio target expected return and volatility from constituent covariance matrix
                    const currentSum = Object.values(customAllocations || {}).reduce((a, b) => a + b, 0);
                    if (currentSum > 0) {
                        let curDailyRet = 0;
                        const curWeights = universe.map(u => (customAllocations[u.ticker] || 0) / currentSum);
                        for (let i = 0; i < n; i++) {
                            curDailyRet += curWeights[i] * meanReturns[i];
                        }
                        const curAnnRet = curDailyRet * 250;

                        let curVar = 0;
                        for (let i = 0; i < n; i++) {
                            for (let j = 0; j < n; j++) {
                                curVar += curWeights[i] * curWeights[j] * covMatrix[i][j];
                            }
                        }
                        const curVolAnn = Math.sqrt(Math.max(0, curVar)) * Math.sqrt(250);

                        customCurrentPoint = {
                            x: parseFloat((curVolAnn * 100).toFixed(2)),
                            y: parseFloat((curAnnRet * 100).toFixed(2)),
                            label: "Selected Portfolio Target"
                        };
                        window.customCurrentPoint = customCurrentPoint;
                    }

                    const vols = frontierPoints.map(p => p.x).filter(v => v !== undefined && !isNaN(v));
                    const minVol = vols.length > 0 ? Math.min(...vols) : 5;
                    const maxVol = vols.length > 0 ? Math.max(...vols) : 25;

                    const sourceSims = (simulations && simulations.length > 0) ? simulations : frontierPoints;
                    const simList = sourceSims.map(p => ({
                        x: p.x,
                        y: p.y,
                        sharpe: p.sharpe !== undefined ? p.sharpe : (p.x > 0 ? (p.y - 7.0) / p.x : 0),
                        weights: (p.weights && p.weights.length === universe.length)
                            ? p.weights
                            : universe.map(() => 1 / universe.length)
                    }));
                    window.optimizerSimulations = simList;
                    window.optimizerResultsTickers = universe.map(u => u.ticker);
                    window.optimizerOptimalWeights = bestWeights;

                    // Automatically apply calculated optimal weights to customAllocations and persist to session!
                    if (bestWeights && bestWeights.length === universe.length) {
                        const optimizedAllocs = {};
                        let totalPct = 0;
                        universe.forEach((etf, idx) => {
                            const raw = (bestWeights[idx] !== undefined && !isNaN(bestWeights[idx])) ? bestWeights[idx] * 100 : (100 / n);
                            const rounded = Math.max(1, Math.round(raw));
                            optimizedAllocs[etf.ticker] = rounded;
                            totalPct += rounded;
                        });

                        // Adjust rounding difference to guarantee exactly 100%
                        if (universe.length > 0 && totalPct !== 100) {
                            const diff = 100 - totalPct;
                            let maxTicker = universe[0].ticker;
                            let maxVal = -1;
                            universe.forEach(u => {
                                if ((optimizedAllocs[u.ticker] || 0) > maxVal) {
                                    maxVal = optimizedAllocs[u.ticker] || 0;
                                    maxTicker = u.ticker;
                                }
                            });
                            optimizedAllocs[maxTicker] = Math.max(0, (optimizedAllocs[maxTicker] || 0) + diff);
                        }

                        // Apply to customAllocations object
                        if (typeof customAllocations !== 'undefined' && customAllocations) {
                            Object.keys(customAllocations).forEach(k => delete customAllocations[k]);
                            Object.assign(customAllocations, optimizedAllocs);
                        }
                        if (typeof window !== 'undefined') {
                            window.customAllocations = { ...optimizedAllocs };
                        }
                        state.customAllocations = { ...optimizedAllocs };

                        // Save changes to session storage and local storage
                        saveCustomAllocations(optimizedAllocs);

                        // Re-render sliders, recalculate portfolio statistics, and run backtest
                        if (typeof renderCustomSliders === "function") renderCustomSliders();
                        if (typeof recalculateCustomPortfolio === "function") recalculateCustomPortfolio();
                        if (typeof backtestCustomPortfolio === "function") backtestCustomPortfolio();

                        // Visual feedback on the Optimize Weights button
                        const optBtn = document.getElementById("optimize-custom-weights-btn");
                        if (optBtn) {
                            optBtn.classList.add("btn-action-success");
                            const originalHtml = `<i data-lucide="cpu"></i> Optimize Weights`;
                            optBtn.innerHTML = `<i data-lucide="check-circle" style="width: 13px; height: 13px; color: #34d399;"></i> Weights Optimized & Applied!`;
                            if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();
                            setTimeout(() => {
                                if (optBtn) {
                                    optBtn.classList.remove("btn-action-success");
                                    optBtn.innerHTML = originalHtml;
                                    if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();
                                }
                            }, 2200);
                        }
                    }

                    if (window.setupRiskSlider) {
                        window.setupRiskSlider(minVol, maxVol, simList, universe.map(u => u.ticker));
                    }

                    // Always draw the Efficient Frontier chart once solver completes!
                    if (window.drawEfficientFrontier) {
                        window.drawEfficientFrontier(frontierPoints, customOptimalPoint, customCurrentPoint, minVolPoint);
                    }

                    hideOverlay();
                }
            };

            let progress = 0;
            const progressInterval = setInterval(() => {
                progress += 25;
                if (progress >= 100) {
                    progress = 100;
                    clearInterval(progressInterval);
                    animationDone = true;
                    checkCompletion();
                }
                if (showOverlay && optimizerProgressFill) {
                    optimizerProgressFill.style.width = `${progress}%`;
                }
            }, 30);

            try {
                const worker = new Worker('js/workers/mpt.worker.js');
                worker.postMessage({
                    meanReturns,
                    covMatrix,
                    rfVal: 0.07,
                    simCount: 3000,
                    n,
                    initialHash: 999
                });

                worker.onmessage = function(e) {
                    workerResult = {
                        bestWeights: e.data.msWeights,
                        frontierPoints: e.data.frontierPoints,
                        simulations: e.data.simulations,
                        bestVolAnnual: e.data.msVol,
                        bestReturnAnnual: e.data.msReturn
                    };
                    checkCompletion();
                    worker.terminate();
                };

                worker.onerror = function(err) {
                    console.warn("Custom Builder MPT Worker Error, using inline solver:", err);
                    workerResult = runInlineMpt(meanReturns, covMatrix, 0.07, 3000, n);
                    checkCompletion();
                    worker.terminate();
                };
            } catch (err) {
                console.warn("Could not spin up MPT Worker, using inline solver fallback:", err);
                workerResult = runInlineMpt(meanReturns, covMatrix, 0.07, 3000, n);
                checkCompletion();
            }
        } catch (e) {
            console.error("Error in MPT Calculation:", e);
            clearTimeout(safetyTimeout);
            hideOverlay();
        }
    }

    // Keep function reference signature intact
    function runMptOptimizationCalculation(showOverlay = false) {
        optimizeCustomWeights(showOverlay);
    }

    async function backtestCustomPortfolio() {
        if (state && state.customAllocations && Object.keys(state.customAllocations).length > 0) {
            customAllocations = state.customAllocations;
        } else if (typeof window !== 'undefined' && window.customAllocations && Object.keys(window.customAllocations).length > 0) {
            customAllocations = window.customAllocations;
        }
        const tickers = Object.keys(customAllocations || {});
        if (tickers.length === 0) return;

        // Ensure historical prices are fully loaded for all portfolio constituents and benchmark
        try {
            await Promise.all(tickers.concat(["STX40"]).map(t => ensureEtfHistoryLoaded(t)));
        } catch (err) {
            console.warn("[backtester] Error preloading ETF history for custom portfolio:", err);
        }

        // Button action feedback: change color and icon then revert
        const btn = document.getElementById("backtest-custom-btn");
        if (btn) {
            btn.classList.add("btn-action-success");
            const originalHtml = btn.innerHTML;
            btn.innerHTML = `<i data-lucide="check-circle" style="width: 13px; height: 13px; color: #34d399;"></i> Backtested & Plotted!`;
            if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();
            setTimeout(() => {
                if (btn) {
                    btn.classList.remove("btn-action-success");
                    btn.innerHTML = originalHtml;
                    if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();
                }
            }, 1600);
        }

        isolatedDatasetIndex = null;
        const tfContainer = (typeof timeframeContainer !== 'undefined' && timeframeContainer) || document.querySelector(".timeframe-buttons");
        if (tfContainer && tfContainer.classList) tfContainer.classList.remove("hide");
        window.chartMode = "backtest";
        if (state) state.selectedEtfs = [];
        window.selectedEtfs = [];
        if (typeof updateComparisonChips === 'function') updateComparisonChips();
        if (typeof updateChartControls === 'function') updateChartControls();
        const length = (typeof timeframeDays !== 'undefined' && timeframeDays) ? timeframeDays : 250;
        const dateLabels = generateTradingDates(length);
        const startingCapital = 10000;
        const rebalanceEl = (typeof rebalanceCheckbox !== 'undefined' && rebalanceCheckbox) ? rebalanceCheckbox : document.getElementById("rebalance-checkbox");
        const doRebalance = rebalanceEl ? rebalanceEl.checked : true;

        const mainTitleEl = (typeof chartMainTitle !== 'undefined' && chartMainTitle) || document.getElementById("chart-main-title");
        if (mainTitleEl) mainTitleEl.textContent = `Backtesting: Custom Portfolio`;
        // Subtitle is dynamically generated below based on actual returns

        // Calculate weighted daily price curves
        const portfolioCurve = [];
        const benchmarkCurve = [];

        const stx40Benchmark = etfs.find(e => e.ticker === "STX40");
        const benchmarkPrices = stx40Benchmark && stx40Benchmark.history ? stx40Benchmark.history.slice(-length) : [];
        const benchmarkBase = benchmarkPrices.length > 0 ? benchmarkPrices[0] : 1.0;
        const benchmarkL = benchmarkPrices.length;

        const paddedBenchmarkPrices = [];
        for (let i = 0; i < length - benchmarkPrices.length; i++) {
            paddedBenchmarkPrices.push(null);
        }
        benchmarkPrices.forEach(price => {
            paddedBenchmarkPrices.push(price);
        });

        let lastRebalanceDay = 0;
        let currentAssetValues = {};

        // Initialize values on day 0
        Object.entries(customAllocations).forEach(([ticker, weight]) => {
            currentAssetValues[ticker] = startingCapital * (weight / 100);
        });

        // Loop daily intervals
        for (let d = 0; d < length; d++) {
            let dayValue = 0;

            if (doRebalance) {
                // Backtest Portfolio with Monthly Rebalancing (every 21 trading days)
                Object.entries(customAllocations).forEach(([ticker, weight]) => {
                    const etf = etfs.find(e => e.ticker === ticker);
                    if (!etf) return;

                    const assetPrices = etf.history ? etf.history.slice(-length) : [];
                    const L = assetPrices.length;

                    const priceToday = L === 0 ? 1.0 : (d < (length - L) ? (assetPrices[0] || 1.0) : assetPrices[d - (length - L)]);
                    const priceAtRebalance = L === 0 ? 1.0 : (lastRebalanceDay < (length - L) ? (assetPrices[0] || 1.0) : assetPrices[lastRebalanceDay - (length - L)]);

                    const growth = priceAtRebalance !== 0 ? (priceToday / priceAtRebalance) : 1.0;
                    dayValue += currentAssetValues[ticker] * growth;
                });

                portfolioCurve.push(parseFloat(dayValue.toFixed(2)));

                // Trigger rebalancing at the end of the day if it's a rebalance interval (and not the very last day)
                const isRebalanceDay = (d > 0 && d % 21 === 0 && d < length - 1);
                if (isRebalanceDay) {
                    Object.entries(customAllocations).forEach(([ticker, weight]) => {
                        currentAssetValues[ticker] = dayValue * (weight / 100);
                    });
                    lastRebalanceDay = d;
                }
            } else {
                // Standard buy-and-hold (original code)
                Object.entries(customAllocations).forEach(([ticker, weight]) => {
                    const etf = etfs.find(e => e.ticker === ticker);
                    if (!etf) return;

                    const assetPrices = etf.history ? etf.history.slice(-length) : [];
                    const assetBase = assetPrices.length > 0 ? assetPrices[0] : 1.0;
                    const L = assetPrices.length;
                    const assetVal = L === 0 ? 1.0 : (d < (length - L) ? assetBase : assetPrices[d - (length - L)]);

                    const allocationCapital = startingCapital * (weight / 100);
                    const assetGrowth = assetBase !== 0 ? (assetVal / assetBase) : 1.0;
                    dayValue += allocationCapital * assetGrowth;
                });
                portfolioCurve.push(parseFloat(dayValue.toFixed(2)));
            }

            // Backtest Benchmark (STX40 Index)
            const benchmarkVal = benchmarkBase !== 0 ? (startingCapital * ((benchmarkL === 0 || d < (length - benchmarkL)) ? benchmarkBase : benchmarkPrices[d - (length - benchmarkL)]) / benchmarkBase) : startingCapital;
            benchmarkCurve.push(parseFloat(benchmarkVal.toFixed(2)));
        }

        const datasets = [
            {
                label: "Custom Portfolio",
                datasetType: 'custom_portfolio',
                data: portfolioCurve,
                borderColor: "#a855f7", // Premium Purple
                backgroundColor: "rgba(168, 85, 247, 0.04)",
                borderWidth: 3,
                pointRadius: 0,
                pointHoverRadius: 6,
                tension: 0.15,
                fill: true
            },
            {
                label: "STX40 Benchmark",
                datasetType: 'benchmark',
                data: benchmarkCurve,
                rawPrices: paddedBenchmarkPrices,
                borderColor: "rgba(255,255,255,0.22)",
                backgroundColor: "transparent",
                borderWidth: 1.5,
                borderDash: [6, 4],
                pointRadius: 0,
                tension: 0.15,
                fill: false
            }
        ];

        const finalPortfolioValue = portfolioCurve[portfolioCurve.length - 1] || startingCapital;
        const finalBenchmarkValue = benchmarkCurve[benchmarkCurve.length - 1] || startingCapital;

        const portfolioReturnPct = ((finalPortfolioValue - startingCapital) / startingCapital) * 100;
        const benchmarkReturnPct = ((finalBenchmarkValue - startingCapital) / startingCapital) * 100;

        const portSign = portfolioReturnPct >= 0 ? "+" : "";
        const benchSign = benchmarkReturnPct >= 0 ? "+" : "";

        const timeframeLabel = length === 21 ? '1 month' : length === 63 ? '3 months' : length === 126 ? '6 months' : length === 250 ? '1 year' : length === 750 ? '3 years' : '5 years';
        const strategyLabel = doRebalance ? "Rebalanced Monthly" : "Buy-and-Hold";
        const subTitleEl = (typeof chartSubTitle !== 'undefined' && chartSubTitle) || document.getElementById("chart-sub-title");
        if (subTitleEl) {
            subTitleEl.textContent = `Growth of R10,000 invested over the last ${timeframeLabel} (${strategyLabel}) - [ Custom Portfolio: ${portSign}${portfolioReturnPct.toFixed(1)}% | Benchmark: ${benchSign}${benchmarkReturnPct.toFixed(1)}% ]`;
        }

        if (typeof renderChart === 'function') {
            try { renderChart(dateLabels, datasets, "ZAR"); } catch(e) {}
        }

        const builderPerfSection = document.getElementById("builder-perf-section");
        if (builderPerfSection) {
            builderPerfSection.classList.remove("hide");
            // Smoothly bring the performance section into view so the user clearly sees the backtest output
            builderPerfSection.scrollIntoView({ behavior: "smooth", block: "nearest" });
        }

        const { drawdowns, annVolatility } = calculateAdvancedPerformanceMetrics(portfolioCurve, dateLabels, true, customAllocations, benchmarkCurve);
        
        // Calculate annualized CAGR return for MPT axis parity (250 trading days/year)
        const lengthYears = (length && length > 0) ? length / 250 : 1;
        const annReturnPct = lengthYears > 0 
            ? (Math.pow(1 + Math.max(-0.99, portfolioReturnPct / 100), 1 / lengthYears) - 1) * 100 
            : portfolioReturnPct;

        window.customCurrentPoint = {
            x: parseFloat((annVolatility || 0).toFixed(1)),
            y: parseFloat((annReturnPct || 0).toFixed(1)),
            label: "Selected Portfolio Target"
        };

        renderDrawdownChart(dateLabels, drawdowns);

        // Dynamically compile & update AI Strategic Investment Rationale for the custom portfolio
        if (typeof window !== 'undefined' && typeof window.generateAiPortfolioRationale === 'function') {
            try {
                window.generateAiPortfolioRationale();
            } catch (rationaleErr) {
                console.warn('[backtestCustomPortfolio] AI rationale generation notice:', rationaleErr);
            }
        }
    }

// ─── AI PORTFOLIO ARCHITECT ENGINE ───

/**
 * runMptOnAllocations(allocations)
 * Runs the Markowitz MPT web worker on the given ticker:weight allocations
 * and returns a Promise resolving to the Max-Sharpe-Ratio optimized integer-weight allocations.
 * Falls back to the original allocations on worker failure.
 */
function runMptOnAllocations(allocations) {
    return new Promise((resolve) => {
        const tickers = Object.keys(allocations);
        const universe = tickers.map(ticker => etfs.find(e => e.ticker === ticker)).filter(Boolean);
        const n = universe.length;

        if (n < 2) {
            resolve(allocations);
            return;
        }

        // 1. Calculate daily returns for MPT
        const minLen = Math.max(2, Math.min(...universe.map(e => (e.history && e.history.length) ? e.history.length : 250)));
        const dailyReturns = [];
        const meanReturns = [];

        universe.forEach((etf) => {
            const prices = etf.history.slice(-minLen);
            const returns = [];
            let sum = 0;
            for (let i = 1; i < prices.length; i++) {
                const r = (prices[i] - prices[i - 1]) / prices[i - 1];
                returns.push(r);
                sum += r;
            }
            dailyReturns.push(returns);
            meanReturns.push(returns.length > 0 ? sum / returns.length : 0);
        });

        // 2. Covariance matrix
        const covMatrix = [];
        const len = dailyReturns[0].length;
        for (let i = 0; i < n; i++) {
            covMatrix[i] = [];
            for (let j = 0; j < n; j++) {
                let covSum = 0;
                const meanI = meanReturns[i];
                const meanJ = meanReturns[j];
                for (let t = 0; t < len; t++) {
                    covSum += (dailyReturns[i][t] - meanI) * (dailyReturns[j][t] - meanJ);
                }
                covMatrix[i][j] = len > 1 ? covSum / (len - 1) : 0;
            }
        }

        // 3. Spin up MPT web worker
        const worker = new Worker('js/workers/mpt.worker.js');
        worker.postMessage({ meanReturns, covMatrix, rfVal: 0.07, simCount: 3000, n, initialHash: 777 });

        worker.onmessage = function(e) {
            const { msWeights } = e.data;
            // Convert optimal weights to integer percentages
            const optimized = {};
            let total = 0;
            universe.forEach((etf, idx) => {
                const pct = Math.round((msWeights[idx] || 0) * 100);
                optimized[etf.ticker] = pct;
                total += pct;
            });
            // Fix rounding drift
            if (total !== 100) {
                const diff = 100 - total;
                optimized[universe[0].ticker] = (optimized[universe[0].ticker] || 0) + diff;
            }
            worker.terminate();
            resolve(optimized);
        };

        worker.onerror = function(err) {
            console.warn('[ai-architect] MPT worker error, using Gemini weights:', err);
            worker.terminate();
            resolve(allocations); // fallback to Gemini-proposed weights
        };
    });
}

/**
 * generateAiDescribedPortfolio(prompt, apiKey, onProgress)
 * Accepts a natural language prompt and Gemini API key.
 * Feeds the full JSE ETF universe + live returns + Pearson correlation matrix to Gemini.
 * Validates the AI response, then runs Markowitz MPT to optimize the weights.
 * Pushes the resulting portfolio as id="ai" into window.portfolios and returns it.
 *
 * @param {string} prompt - Natural language investment goals description
 * @param {string} apiKey - Gemini API key
 * @param {function} onProgress - Optional callback(step: string, pct: number)
 * @returns {Promise<Object>} - The compiled portfolio object
 */
async function generateAiDescribedPortfolio(prompt, apiKey, onProgress) {
    if (!etfs || etfs.length < 4) {
        throw new Error('ETF universe is too small. Please wait for data to fully load.');
    }
    if (!apiKey || apiKey.trim().length < 10) {
        throw new Error('A valid Gemini API key is required.');
    }
    if (!prompt || prompt.trim().length < 10) {
        throw new Error('Please describe your investment goals in more detail (at least a sentence).');
    }

    const reportProgress = (step, pct) => {
        if (typeof onProgress === 'function') onProgress(step, pct);
    };

    // ── STEP 0: Derive mandate weights from user's NL prompt (tailored Gemini pre-call) ──
    reportProgress('Interpreting your investment goals…', 8);
    const mandateWeights = await deriveMandateWeightsFromPrompt(prompt, apiKey);
    console.log('[ai-architect] Derived mandate weights:', mandateWeights);

    // ── STEP 1: Auto-detect SARB interest rate cycle, ZAR/USD trend & CPI inflation ──────────────
    reportProgress('Detecting SA macro cycle, CPI inflation & ZAR/USD trends…', 14);
    const sarbData = await getSarbCycle();
    const rateCycle = sarbData.cycle ?? -1;
    const fxData = await getExchangeRateCycle();
    const fxCycle = fxData.cycle ?? -1;
    const cpiData = await getSaCpi();
    const cpiCycle = cpiData.cpiCycle ?? -1;
    console.log(`[ai-architect] SARB: ${sarbData.cycleName} (${sarbData.repoRate}%), FX: ZAR ${fxData.cycleName} (ZAR/USD: ${fxData.rate}), CPI: ${cpiData.cpiRate}% (${cpiData.cpiCycleName})`);

    // Expose on window so the UI can display the badges
    window.sarbCycleData = sarbData;
    window.exchangeRateData = fxData;
    window.saCpiData = cpiData;

    const sarbBadgeEl = document.getElementById('sarb-cycle-badge');
    if (sarbBadgeEl) {
        const icons = { '-1': '↓', '0': '→', '1': '↑' };
        const colors = { '-1': '#22c55e', '0': '#f59e0b', '1': '#ef4444' };
        sarbBadgeEl.textContent = `${icons[String(rateCycle)]} ${sarbData.cycleName} ${sarbData.repoRate}%`;
        sarbBadgeEl.style.color = colors[String(rateCycle)] || '#94a3b8';
    }
    const fxBadgeEl = document.getElementById('zar-usd-badge');
    if (fxBadgeEl) {
        const icons = { '-1': '↓', '0': '→', '1': '↑' };
        const colors = { '-1': '#22c55e', '0': '#94a3b8', '1': '#ef4444' };
        fxBadgeEl.textContent = `$ ${fxData.rate.toFixed(2)} ZAR ${fxData.cycleName} ${icons[String(fxCycle)] || ''}`;
        fxBadgeEl.style.color = colors[String(fxCycle)] || '#94a3b8';
    }
    const cpiBadgeEl = document.getElementById('sa-cpi-badge');
    if (cpiBadgeEl) {
        const icons = { '-1': '↓', '0': '→', '1': '↑' };
        const colors = { '-1': '#38bdf8', '0': '#f59e0b', '1': '#ef4444' };
        cpiBadgeEl.textContent = `CPI ${cpiData.cpiRate.toFixed(2)}% ${cpiData.cpiCycleName} ${icons[String(cpiCycle)] || ''}`;
        cpiBadgeEl.style.color = colors[String(cpiCycle)] || '#38bdf8';
    }

    // ── STEP 2: Build full feature matrix (all 142 ETFs, all features) ──────────
    reportProgress('Building feature matrix: daily/1m/3m/6m/1y returns, Sharpe, drawdown, CPI sensitivity…', 22);
    await new Promise(r => setTimeout(r, 0));
    const allEtfs = etfs.filter(e => e.r250 !== null && e.r250 !== undefined && !isNaN(e.r250));

    // ── STEP 3: Build Pearson Correlation Matrix (full universe) ─────────────────
    reportProgress('Computing Pearson correlation matrix (full universe)…', 36);
    await new Promise(r => setTimeout(r, 0));
    const validHistoryEtfs = allEtfs.filter(e => e.history && e.history.length >= 21);
    const nHistory = validHistoryEtfs.length;
    let pearsonLookup = {};
    let corrMatrix2d = [];

    if (nHistory >= 2) {
        const minHistoryLen = Math.min(...validHistoryEtfs.map(e => e.history.length));
        const monthlyReturns = [];
        const meanReturns = [];

        validHistoryEtfs.forEach((etf) => {
            const prices = etf.history.slice(-minHistoryLen);
            const returns = [];
            let sum = 0;
            for (let i = prices.length - 1; i >= 21; i -= 21) {
                const r = (prices[i] - prices[i - 21]) / prices[i - 21];
                returns.unshift(r);
                sum += r;
            }
            monthlyReturns.push(returns);
            meanReturns.push(returns.length > 0 ? sum / returns.length : 0);
        });

        const covMatrix = [];
        const returnLen = monthlyReturns[0].length;
        for (let i = 0; i < nHistory; i++) {
            covMatrix[i] = [];
            for (let j = 0; j < nHistory; j++) {
                let covSum = 0;
                const meanI = meanReturns[i];
                const meanJ = meanReturns[j];
                for (let t = 0; t < returnLen; t++) {
                    covSum += (monthlyReturns[i][t] - meanI) * (monthlyReturns[j][t] - meanJ);
                }
                covMatrix[i][j] = returnLen > 1 ? covSum / (returnLen - 1) : 0;
            }
        }

        const stdDevs = [];
        for (let i = 0; i < nHistory; i++) {
            stdDevs[i] = Math.sqrt(Math.max(0, covMatrix[i][i]));
        }

        corrMatrix2d = [];
        for (let i = 0; i < nHistory; i++) {
            corrMatrix2d[i] = [];
            for (let j = 0; j < nHistory; j++) {
                if (i === j) {
                    corrMatrix2d[i][j] = 1.0;
                } else {
                    const den = stdDevs[i] * stdDevs[j];
                    corrMatrix2d[i][j] = den > 1e-12
                        ? Math.min(1.0, Math.max(-1.0, covMatrix[i][j] / den))
                        : 0.0;
                }
            }
        }

        const corrTickers = validHistoryEtfs.map(e => e.ticker);
        pearsonLookup = buildPearsonLookup(corrTickers, corrMatrix2d);
    }

    // ── STEP 4: ML composite scoring with mandate weights ──────────────────────
    reportProgress('Running ML scoring engine with tailored mandate weights & CPI sensitivity…', 50);
    await new Promise(r => setTimeout(r, 0)); // yield to allow overlay repaint
    const { rankedEtfs, shortlist } = scoreEtfUniverse(allEtfs, pearsonLookup, mandateWeights, {
        rateCycle,
        fxCycle,
        cpiCycle,
        shortlistSize: 20,
        corrThreshold: 0.72,
    });

    // Store ranked list for UI transparency table
    window.mlScoredEtfs = rankedEtfs.slice(0, 40);
    window.mlShortlist = shortlist;

    console.log('[ai-architect] ML shortlist:', shortlist.map(e => `${e.ticker}(${e.compositeScore.toFixed(2)})`).join(', '));

    // ── STEP 5: Build enriched Gemini prompt with scored shortlist ────────────
    reportProgress('Sending top-scored ETF shortlist to Gemini AI…', 62);

    // Build shortlist summary for Gemini (richer features than before)
    const shortlistSummary = shortlist.map(e => ({
        ticker: e.ticker,
        name: e.name,
        assetClass: e.assetClass,
        risk: e.risk,
        mlScore: parseFloat(e.compositeScore.toFixed(3)),
        r1y: parseFloat((e.r1y || 0).toFixed(2)),
        r6m: parseFloat((e.r6m || 0).toFixed(2)),
        r3m: parseFloat((e.r3m || 0).toFixed(2)),
        r1m: parseFloat((e.r1m || 0).toFixed(2)),
        sharpe: parseFloat((e.sharpe || 0).toFixed(3)),
        maxDrawdown: parseFloat((e.maxDrawdown || 0).toFixed(2)),
        ter: e.ter || 0,
        yield: e.yield || 0,
        interestCycleScore: parseFloat((e.interestCycleScore || 0.5).toFixed(3)),
        exchangeRateScore: parseFloat((e.exchangeRateScore || 0.5).toFixed(3)),
        cpiScore: parseFloat((e.cpiScore || 0.5).toFixed(3)),
    }));

    // 20×20 Pearson CSV for shortlist only
    const shortlistTickers = shortlist.map(e => e.ticker);
    const pearsonCsv = pearsonLookupToCsv(pearsonLookup, shortlistTickers);

    const geminiPrompt = `You are a professional JSE ETF wealth advisor with deep expertise in Modern Portfolio Theory, Markowitz optimization, and South African capital markets.

A client described their investment goals as:
CLIENT GOAL: "${prompt}"

A machine learning scoring engine has already pre-screened the JSE ETF universe using:
- Multi-horizon returns (daily, 1m, 3m, 6m, 1y)
- Sharpe ratio (risk-adjusted return vs SARB risk-free rate ${SARB_RISK_FREE_RATE}%)
- Maximum drawdown (downside risk)
- TER (cost efficiency)
- Dividend yield (income potential)
- SA interest rate cycle sensitivity [Current SA cycle: ${sarbData.cycleName} — repo ${sarbData.repoRate}%]
- ZAR/USD exchange rate cycle sensitivity [Current trend: ZAR is ${fxData.cycleName} — spot rate ${fxData.rate.toFixed(2)} ZAR/USD]

The ML engine derived MANDATE WEIGHTS tailored to the client's goal:
${JSON.stringify(mandateWeights, null, 2)}

TOP 20 ML-SCORED ETFs (pre-filtered for low correlation, sorted by composite ML score):
${JSON.stringify(shortlistSummary, null, 2)}

PEARSON CORRELATION MATRIX for the shortlist (monthly returns):
- r > +0.72: Already filtered out by ML — remaining ETFs have low mutual overlap
- r near 0: Independent movement → excellent diversification
- r < 0: Inverse correlation → natural hedge
${pearsonCsv}

YOUR TASK:
From the 20 ML-pre-screened ETFs above, select the BEST 4-8 ETFs that match the client's goal.
The ML engine has done the initial filtering — your role is to apply financial judgment to the final selection:
- Consider asset class balance matching the goal
- Use the Pearson matrix to verify diversification
- Respect the mandate weights (higher weight = more important feature)
- Consider the ${sarbData.cycleName} interest rate environment

RULES:
1. Select ONLY from the 20 ETFs listed above. Do NOT use any other tickers.
2. Allocations MUST sum to exactly 100. Use integers only.
3. Provide a professional name, tagline, description, and rationale.

RETURN FORMAT: A single raw JSON object — NO markdown, NO code blocks, NO extra text:
{
  "name": "Portfolio Name",
  "tagline": "Short catchy tagline",
  "risk": "Low|Low-Medium|Medium|Medium-High|High",
  "description": "1-2 sentence portfolio description.",
  "rationale": "2-3 sentences explaining ETF selection, ML scoring insights, and rate cycle context.",
  "allocations": { "TICKER1": weight1, "TICKER2": weight2 }
}`;

    const response = await fetch(
        `https://generativelanguage.googleapis.com/v1/models/gemini-3.6-flash:generateContent?key=${apiKey}`,
        {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ contents: [{ parts: [{ text: geminiPrompt }] }] })
        }
    );

    if (!response.ok) {
        let errMsg = `HTTP ${response.status}`;
        try { const errData = await response.json(); errMsg = errData.error?.message || errMsg; } catch {}
        throw new Error(`Gemini API error: ${errMsg}`);
    }

    const data = await response.json();
    let resultText = data.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!resultText) throw new Error('Gemini returned an empty response. Please try again.');

    // Clean markdown wrappers if present
    resultText = resultText
        .replace(/^\s*```json\s*/i, '')
        .replace(/^\s*```\s*/i, '')
        .replace(/\s*```\s*$/i, '')
        .trim();

    // ── STEP 6: Parse and validate Gemini response ────────────────────────────
    reportProgress('Validating AI portfolio selection…', 72);
    let portfolioJson;
    try {
        portfolioJson = JSON.parse(resultText);
    } catch (parseErr) {
        throw new Error('Gemini returned invalid JSON. Please try again or rephrase your prompt.');
    }

    if (!portfolioJson.allocations || typeof portfolioJson.allocations !== 'object') {
        throw new Error('Gemini did not return valid allocations. Please try again.');
    }

    // Validate tickers against the full ETF universe
    const cleanAllocations = {};
    let totalWeight = 0;
    for (const [ticker, weight] of Object.entries(portfolioJson.allocations)) {
        const etfExists = etfs.some(e => e.ticker === ticker);
        if (!etfExists) {
            throw new Error(`AI selected an invalid ticker: "${ticker}". Please try again.`);
        }
        const parsedWeight = parseInt(weight, 10);
        if (isNaN(parsedWeight) || parsedWeight <= 0) {
            throw new Error(`Invalid weight for ticker ${ticker}: ${weight}`);
        }
        cleanAllocations[ticker] = parsedWeight;
        totalWeight += parsedWeight;
    }

    // Fix rounding drift (within ±5%)
    if (totalWeight !== 100) {
        const tickerKeys = Object.keys(cleanAllocations);
        if (tickerKeys.length > 0 && Math.abs(totalWeight - 100) <= 5) {
            cleanAllocations[tickerKeys[0]] += (100 - totalWeight);
        } else {
            throw new Error(`AI portfolio weights sum to ${totalWeight}%, not 100%. Please try again.`);
        }
    }

    // ── STEP 7: Run Markowitz MPT optimization (Max Sharpe Ratio) ─────────────
    reportProgress('Running Markowitz MPT optimization (3,000 simulations)…', 84);
    let optimizedAllocations = cleanAllocations;
    try {
        optimizedAllocations = await runMptOnAllocations(cleanAllocations);
        console.log('[ai-architect] MPT optimization completed. Optimized weights:', optimizedAllocations);
    } catch (mptErr) {
        console.warn('[ai-architect] MPT optimization failed, using Gemini weights:', mptErr);
    }

    // ── STEP 8: Assemble final portfolio object ────────────────────────────────
    reportProgress('Assembling portfolio and running backtest…', 94);
    const aiPortfolio = {
        id: 'ai',
        name: portfolioJson.name || 'AI Architect Portfolio',
        tagline: portfolioJson.tagline || 'Custom AI Strategy',
        risk: portfolioJson.risk || 'Medium',
        description: portfolioJson.description || 'Dynamically constructed by AI based on your investment goals.',
        rationale: portfolioJson.rationale || 'Portfolio constructed and optimized by Gemini AI with Markowitz MPT.',
        allocations: optimizedAllocations,
        aiGenerated: true,
        aiPrompt: prompt,
        geminiAllocations: cleanAllocations,
        // ML metadata for transparency UI
        mlMeta: {
            sarbCycle: sarbData,
            fxCycle: fxData,
            mandateWeights,
            shortlist: shortlist.map(e => ({
                ticker: e.ticker, name: e.name, assetClass: e.assetClass,
                score: parseFloat(e.compositeScore.toFixed(3)),
                r1y: parseFloat((e.r1y || 0).toFixed(2)),
                sharpe: parseFloat((e.sharpe || 0).toFixed(3)),
                yield: e.yield || 0, ter: e.ter || 0,
                fxSensitivity: parseFloat((e.exchangeRateScore || 0.5).toFixed(2))
            })),
        }
    };

    // Attach timestamp and unique historyId
    aiPortfolio.timestamp = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    aiPortfolio.historyId = 'ai-strat-' + Date.now();

    // Maintain multi-portfolio generation history
    if (!window.aiGeneratedPortfoliosHistory) window.aiGeneratedPortfoliosHistory = [];
    // Avoid exact duplicate insertions if same reference
    if (!window.aiGeneratedPortfoliosHistory.some(p => p.historyId === aiPortfolio.historyId)) {
        window.aiGeneratedPortfoliosHistory.unshift(aiPortfolio);
    }

    // Update portfolios array (replace or insert "ai" portfolio)
    if (!window.portfolios) window.portfolios = [];
    const existingIdx = window.portfolios.findIndex(p => p.id === 'ai');
    if (existingIdx >= 0) {
        window.portfolios[existingIdx] = aiPortfolio;
    } else {
        window.portfolios.push(aiPortfolio);
    }

    // Render ML transparency table if element exists
    renderMlScoringTable(aiPortfolio.mlMeta.shortlist, aiPortfolio.mlMeta.sarbCycle, aiPortfolio.mlMeta.fxCycle);

    // Render the selected ETF allocation summary inside the architect card
    renderAiPortfolioSummary(aiPortfolio);

    reportProgress('Done!', 100);
    console.log('[ai-architect] Portfolio generated successfully:', aiPortfolio);
    return aiPortfolio;
}

/**
 * Renders the ML scoring transparency table in the AI Architect panel.
 * @param {Array} shortlist - Scored ETF shortlist
 * @param {Object} sarbData - SARB cycle data
 * @param {Object} fxData - FX cycle data
 */
function renderMlScoringTable(shortlist, sarbData, fxData) {
    const container = document.getElementById('ml-scoring-table-body');
    if (!container || !shortlist) return;

    container.innerHTML = shortlist.map((e, i) => `
        <tr class="ml-score-row ${i < 3 ? 'ml-score-top' : ''}">
            <td class="ml-score-rank">${i + 1}</td>
            <td class="ml-score-ticker">${e.ticker}</td>
            <td class="ml-score-name">${e.name.length > 30 ? e.name.slice(0, 28) + '…' : e.name}</td>
            <td class="ml-score-class"><span class="ml-asset-badge ml-asset-${(e.assetClass || '').replace(/\s+/g, '-').toLowerCase()}">${e.assetClass || '—'}</span></td>
            <td class="ml-score-val">${e.score.toFixed(2)}</td>
            <td class="ml-score-val ${e.r1y >= 0 ? 'ml-positive' : 'ml-negative'}">${e.r1y >= 0 ? '+' : ''}${e.r1y.toFixed(1)}%</td>
            <td class="ml-score-val">${e.sharpe.toFixed(2)}</td>
            <td class="ml-score-val">${e.yield.toFixed(1)}%</td>
            <td class="ml-score-val">${e.ter.toFixed(2)}%</td>
            <td class="ml-score-val">${e.fxSensitivity !== undefined ? e.fxSensitivity.toFixed(2) : '0.50'}</td>
        </tr>
    `).join('');

    // Show SARB & FX cycle info line
    const sarbInfoEl = document.getElementById('ml-sarb-info');
    if (sarbInfoEl && sarbData) {
        const icons = { '-1': '↓', '0': '→', '1': '↑' };
        const ic = String(sarbData.cycle ?? -1);
        const fxIc = fxData ? String(fxData.cycle ?? -1) : '0';
        sarbInfoEl.textContent = `SARB: ${sarbData.cycleName} ${icons[ic] || ''} (${sarbData.repoRate}%) · ZAR: ${fxData ? fxData.cycleName : 'Stable'} ${icons[fxIc] || ''} (${fxData ? fxData.rate.toFixed(2) : '16.39'})`;
    }

    // Show the disclosure section
    const mlSection = document.getElementById('ml-scoring-disclosure');
    if (mlSection) mlSection.classList.remove('hide');
}

/**
 * Renders the AI-selected portfolio summary with a toggle between:
 * 1. Selected Portfolio & final weighted allocations
 * 2. Pre-screened potential candidate ETFs pool
 * @param {Object} portfolio - The aiPortfolio object from generateAiDescribedPortfolio
 */
function renderAiPortfolioSummary(portfolio) {
    const container = document.getElementById('ai-portfolio-summary');
    if (!container || !portfolio) return;

    const allocs = portfolio.allocations || {};
    const geminiAllocs = portfolio.geminiAllocations || allocs;
    const tickers = Object.keys(allocs);
    const shortlist = portfolio.mlMeta?.shortlist || window.mlScoredEtfs || [];

    // Asset class color map
    const classColors = {
        'SA Equity':     '#3b82f6',
        'Global Equity': '#8b5cf6',
        'Fixed Income':  '#10b981',
        'Real Estate':   '#f59e0b',
        'Commodities':   '#f97316',
    };

    const riskColor = {
        'low': '#10b981', 'lowmedium': '#22c55e', 'medium': '#f59e0b',
        'mediumhigh': '#f97316', 'high': '#ef4444'
    }[portfolio.risk?.toLowerCase().replace('-', '') || 'medium'] || '#f59e0b';

    const historyList = window.aiGeneratedPortfoliosHistory || [portfolio];

    let html = '';

    // Multi-Portfolio Strategy History Bar (shown if multiple strategies exist)
    if (historyList.length > 1) {
        html += `
        <div style="display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:10px; margin-bottom:14px; padding:8px 12px; background:rgba(124,58,237,0.12); border:1px solid rgba(168,85,247,0.3); border-radius:var(--radius-sm);">
            <div style="display:flex; align-items:center; gap:8px;">
                <span style="font-size:10.5px; font-weight:800; color:#a855f7; text-transform:uppercase; letter-spacing:0.5px; display:flex; align-items:center; gap:4px;">
                    📜 AI Strategy History (${historyList.length})
                </span>
            </div>
            <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                <select id="ai-strategy-history-select" style="background:rgba(0,0,0,0.5); border:1px solid rgba(168,85,247,0.5); border-radius:4px; color:#c084fc; font-size:11px; font-weight:700; padding:4px 8px; outline:none; cursor:pointer; font-family:inherit;">
                    ${historyList.map((h, idx) => `
                        <option value="${h.historyId}" ${h.historyId === portfolio.historyId ? 'selected' : ''}>
                            ${idx === 0 ? '✨ Latest: ' : 'Strategy #' + (historyList.length - idx) + ': '} ${h.name} (${Object.keys(h.allocations).length} ETFs) — ${h.timestamp || ''}
                        </option>
                    `).join('')}
                </select>
                <button type="button" id="ai-history-copy-weights-btn" style="background:linear-gradient(135deg, #00f2fe, #7c3aed); color:#fff; border:none; padding:5px 12px; border-radius:4px; font-size:11px; font-weight:800; cursor:pointer; display:flex; align-items:center; gap:5px; white-space:nowrap; transition:all 0.2s;" title="Copy weights of selected AI strategy straight to Custom Builder">
                    📋 Copy Weights to Custom Builder
                </button>
            </div>
        </div>`;
    }

    // Header & Toggle Switch Bar
    html += `
        <div style="display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:12px; margin-bottom:14px; padding-bottom:12px; border-bottom:1px solid rgba(124,58,237,0.2);">
            <div>
                <div style="display:flex; align-items:center; gap:8px; margin-bottom:4px;">
                    <span style="display:inline-flex; align-items:center; gap:4px; font-size:9.5px; font-weight:700; color:#a855f7; text-transform:uppercase; letter-spacing:0.5px;"><svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg> AI Portfolio Architect</span>
                    <span style="font-size:9px; font-weight:700; color:${riskColor}; background:${riskColor}22; border:1px solid ${riskColor}44; padding:2px 8px; border-radius:50px;">${portfolio.risk} Risk</span>
                </div>
                <h4 style="font-size:15px; font-weight:800; color:var(--text-primary); margin:0 0 2px 0;">${portfolio.name}</h4>
                <p style="font-size:11px; color:var(--text-secondary); margin:0; line-height:1.4;">${portfolio.tagline || ''}</p>
            </div>
            
            <!-- View Toggle Switch -->
            <div style="display:inline-flex; background:rgba(0,0,0,0.35); border:1px solid rgba(124,58,237,0.3); border-radius:6px; padding:3px; gap:4px;">
                <button type="button" id="ai-toggle-view-portfolio" style="background:#7c3aed; color:#fff; border:none; padding:6px 13px; border-radius:4px; font-size:11px; font-weight:700; cursor:pointer; transition:all 0.2s; display:flex; align-items:center; gap:6px;">
                    <span>🎯</span> Selected Portfolio (${tickers.length} ETFs)
                </button>
                <button type="button" id="ai-toggle-view-candidates" style="background:transparent; color:var(--text-secondary); border:none; padding:6px 13px; border-radius:4px; font-size:11px; font-weight:700; cursor:pointer; transition:all 0.2s; display:flex; align-items:center; gap:6px;">
                    <span>📊</span> Potential Candidate ETFs (${shortlist.length})
                </button>
            </div>
        </div>`;

    // VIEW 1: Selected Portfolio & Weights Cards
    html += `<div id="ai-summary-portfolio-view">`;
    html += `<div style="display:grid; grid-template-columns:repeat(auto-fill, minmax(210px, 1fr)); gap:8px; margin-bottom:12px;">`;

    tickers.forEach(ticker => {
        const weight = allocs[ticker];
        const geminiWeight = geminiAllocs[ticker] || weight;
        const mptOptimized = weight !== geminiWeight;
        const etf = (window.etfs || []).find(e => e.ticker === ticker);
        const name = etf?.name || ticker;
        const assetClass = etf?.assetClass || 'Unknown';
        const acColor = classColors[assetClass] || '#94a3b8';
        const r1y = etf?.r250;
        const retStr = (r1y !== null && r1y !== undefined && !isNaN(r1y))
            ? `<span style="font-size:10px; font-weight:700; color:${r1y >= 0 ? '#10b981' : '#ef4444'};">${r1y >= 0 ? '+' : ''}${r1y.toFixed(1)}%</span>`
            : '';

        html += `
            <div style="background:rgba(0,0,0,0.25); border:1px solid ${acColor}33; border-left:3px solid ${acColor}; border-radius:var(--radius-sm); padding:10px 12px; display:flex; flex-direction:column; gap:6px; transition:border-color 0.2s;" onMouseOver="this.style.borderColor='${acColor}88'" onMouseOut="this.style.borderColor='${acColor}33'">
                <div style="display:flex; align-items:center; justify-content:space-between;">
                    <span style="font-family:monospace; font-size:12px; font-weight:800; color:var(--text-primary); background:${acColor}18; padding:1px 6px; border-radius:4px;">${ticker}</span>
                    <div style="display:flex; align-items:center; gap:2px;">
                        <input type="number" class="ai-weight-input" data-ticker="${ticker}" value="${weight}" min="0" max="100" style="width:46px; background:rgba(0,0,0,0.5); border:1px solid rgba(168,85,247,0.4); border-radius:4px; color:#c084fc; font-size:12px; font-weight:800; text-align:center; padding:2px 4px; outline:none; font-family:monospace;" />
                        <span style="font-size:11px; font-weight:800; color:#a855f7;">%</span>
                        <button type="button" class="ai-remove-etf-btn" data-ticker="${ticker}" style="background:transparent; border:none; color:#ef4444; font-size:12px; cursor:pointer; padding:0 2px; margin-left:4px;" title="Remove ${ticker}">✕</button>
                    </div>
                </div>
                <div style="font-size:10.5px; color:var(--text-secondary); line-height:1.3; font-weight:500;">${name.length > 36 ? name.slice(0, 34) + '…' : name}</div>
                <div style="display:flex; align-items:center; justify-content:space-between; margin-top:2px;">
                    <span style="font-size:9px; color:${acColor}; font-weight:600;">${assetClass}</span>
                    <div style="display:flex; align-items:center; gap:6px;">
                        ${retStr}
                        ${mptOptimized ? `<span title="Gemini suggested ${geminiWeight}%, MPT optimizer adjusted to ${weight}%" style="font-size:8.5px; color:#00f2fe; font-weight:700; background:rgba(0,242,254,0.08); border:1px solid rgba(0,242,254,0.2); padding:1px 5px; border-radius:4px; cursor:help;">MPT ↑</span>` : `<span style="font-size:8.5px; color:#a855f7; font-weight:600; opacity:0.6;">AI</span>`}
                    </div>
                </div>
            </div>`;
    });

    html += `</div>`;

    // Action & Weight Control Bar
    html += `
        <div style="display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:10px; margin-bottom:12px; padding:10px 14px; background:rgba(0,0,0,0.3); border:1px solid rgba(124,58,237,0.25); border-radius:var(--radius-sm);">
            <div style="display:flex; align-items:center; gap:8px;">
                <span style="font-size:11px; font-weight:700; color:var(--text-secondary);">Total Weight:</span>
                <span id="ai-weight-total-display" style="font-size:13px; font-weight:800; color:#10b981; font-family:monospace;">100%</span>
                <span id="ai-weight-status-msg" style="font-size:10px; color:#10b981; font-weight:600;">(Balanced)</span>
            </div>
            <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                <button type="button" id="ai-apply-weights-btn" style="background:linear-gradient(135deg, #10b981, #059669); color:#fff; border:none; padding:6px 14px; border-radius:5px; font-size:11px; font-weight:700; cursor:pointer; display:flex; align-items:center; gap:5px; transition:all 0.2s;">
                    🚀 Apply Weights &amp; Backtest
                </button>
                <button type="button" id="ai-export-custom-btn" style="background:rgba(0,242,254,0.12); border:1px solid rgba(0,242,254,0.35); color:#00f2fe; padding:6px 14px; border-radius:5px; font-size:11px; font-weight:700; cursor:pointer; display:flex; align-items:center; gap:5px; transition:all 0.2s;" title="Load into Custom Builder for interactive slider & MPT solver tuning">
                    🛠️ Edit in Custom Builder
                </button>
                <button type="button" id="ai-recreate-btn" style="background:rgba(168,85,247,0.15); border:1px solid rgba(168,85,247,0.4); color:#c084fc; padding:6px 14px; border-radius:5px; font-size:11px; font-weight:700; cursor:pointer; display:flex; align-items:center; gap:5px; transition:all 0.2s;" title="Clear cache and re-derive portfolio using Gemini AI">
                    🔄 Re-create Portfolio
                </button>
            </div>
        </div>`;

    if (portfolio.rationale) {
        html += `<div style="padding:10px 12px; background:rgba(124,58,237,0.06); border:1px solid rgba(124,58,237,0.18); border-radius:var(--radius-sm); font-size:11px; color:var(--text-secondary); line-height:1.55;">
            <strong style="color:#a855f7; font-size:10px; text-transform:uppercase; letter-spacing:0.3px; display:block; margin-bottom:4px;">AI Strategy Rationale</strong>
            ${portfolio.rationale}
        </div>`;
    }
    html += `</div>`; // End of portfolio view

    // VIEW 2: Pre-Screened Potential Candidate ETFs Pool Table
    html += `<div id="ai-summary-candidates-view" class="hide">`;
    html += `
        <div style="margin-bottom:8px; font-size:11px; color:var(--text-secondary); display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:6px;">
            <span>Pre-screened JSE ETF candidate pool evaluated by ML engine. Click "+ Include" to add any candidate:</span>
            <span style="font-size:9.5px; color:#a855f7; font-weight:700;">Highlighted = Selected for Final Portfolio</span>
        </div>
        <div style="max-height:280px; overflow-y:auto; border:1px solid rgba(124,58,237,0.2); border-radius:var(--radius-sm);">
            <table style="width:100%; border-collapse:collapse; font-size:10.5px; text-align:left; color:var(--text-secondary);">
                <thead>
                    <tr style="background:rgba(0,0,0,0.35); border-bottom:1px solid rgba(255,255,255,0.08); color:var(--text-muted); font-size:9px; text-transform:uppercase; letter-spacing:0.3px;">
                        <th style="padding:8px 10px;">Status</th>
                        <th style="padding:8px 10px;">Ticker</th>
                        <th style="padding:8px 10px;">ETF Name</th>
                        <th style="padding:8px 10px;">Asset Class</th>
                        <th style="padding:8px 10px; text-align:right;">ML Score</th>
                        <th style="padding:8px 10px; text-align:right;">1Y Return</th>
                        <th style="padding:8px 10px; text-align:right;">Sharpe</th>
                        <th style="padding:8px 10px; text-align:right;">TER</th>
                    </tr>
                </thead>
                <tbody>`;

    shortlist.forEach((e) => {
        const isSelected = tickers.includes(e.ticker);
        const weight = isSelected ? allocs[e.ticker] : null;
        const acColor = classColors[e.assetClass] || '#94a3b8';
        const rowBg = isSelected ? 'background:rgba(168,85,247,0.12);' : '';

        html += `
            <tr style="border-bottom:1px solid rgba(255,255,255,0.04); ${rowBg}">
                <td style="padding:6px 10px;">
                    ${isSelected
                        ? `<span style="font-size:9px; font-weight:800; color:#00f2fe; background:rgba(0,242,254,0.12); border:1px solid rgba(0,242,254,0.3); padding:2px 6px; border-radius:4px;">SELECTED (${weight}%)</span>`
                        : `<button type="button" class="ai-include-candidate-btn" data-ticker="${e.ticker}" style="font-size:9px; font-weight:700; color:#a855f7; background:rgba(168,85,247,0.12); border:1px solid rgba(168,85,247,0.3); padding:2px 8px; border-radius:4px; cursor:pointer;" title="Add ${e.ticker} to AI portfolio allocations">+ Include ETF</button>`
                    }
                </td>
                <td style="padding:6px 10px; font-family:monospace; font-weight:700; color:var(--text-primary);">${e.ticker}</td>
                <td style="padding:6px 10px; color:var(--text-secondary); max-width:180px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${e.name}</td>
                <td style="padding:6px 10px; color:${acColor}; font-weight:600;">${e.assetClass || '—'}</td>
                <td style="padding:6px 10px; text-align:right; font-weight:700; color:#a855f7;">${(e.score || e.mlScore || 0).toFixed(2)}</td>
                <td style="padding:6px 10px; text-align:right; color:${(e.r1y || 0) >= 0 ? '#10b981' : '#ef4444'}; font-weight:700;">${(e.r1y || 0) >= 0 ? '+' : ''}${(e.r1y || 0).toFixed(1)}%</td>
                <td style="padding:6px 10px; text-align:right;">${(e.sharpe || 0).toFixed(2)}</td>
                <td style="padding:6px 10px; text-align:right; color:var(--text-muted);">${(e.ter || 0).toFixed(2)}%</td>
            </tr>`;
    });

    html += `
                </tbody>
            </table>
        </div>
    </div>`; // End of candidates view

    container.innerHTML = html;
    container.classList.remove('hide');

    // Attach event listeners for the view toggle buttons
    const btnPortfolio = document.getElementById('ai-toggle-view-portfolio');
    const btnCandidates = document.getElementById('ai-toggle-view-candidates');
    const viewPortfolio = document.getElementById('ai-summary-portfolio-view');
    const viewCandidates = document.getElementById('ai-summary-candidates-view');

    if (btnPortfolio && btnCandidates && viewPortfolio && viewCandidates) {
        btnPortfolio.addEventListener('click', () => {
            viewPortfolio.classList.remove('hide');
            viewCandidates.classList.add('hide');
            btnPortfolio.style.background = '#7c3aed';
            btnPortfolio.style.color = '#fff';
            btnCandidates.style.background = 'transparent';
            btnCandidates.style.color = 'var(--text-secondary)';
        });

        btnCandidates.addEventListener('click', () => {
            viewCandidates.classList.remove('hide');
            viewPortfolio.classList.add('hide');
            btnCandidates.style.background = '#7c3aed';
            btnCandidates.style.color = '#fff';
            btnPortfolio.style.background = 'transparent';
            btnPortfolio.style.color = 'var(--text-secondary)';
        });
    }

    // Weight Inputs Event Listener & Live Calculation
    const weightInputs = container.querySelectorAll('.ai-weight-input');
    const totalDisplay = document.getElementById('ai-weight-total-display');
    const statusMsg = document.getElementById('ai-weight-status-msg');
    const applyWeightsBtn = document.getElementById('ai-apply-weights-btn');

    function updateWeightSumDisplay() {
        let sum = 0;
        weightInputs.forEach(inp => {
            sum += parseInt(inp.value) || 0;
        });
        if (totalDisplay) totalDisplay.textContent = `${sum}%`;
        if (statusMsg) {
            if (sum === 100) {
                statusMsg.textContent = '(Balanced)';
                statusMsg.style.color = '#10b981';
                if (totalDisplay) totalDisplay.style.color = '#10b981';
                if (applyWeightsBtn) { applyWeightsBtn.disabled = false; applyWeightsBtn.style.opacity = '1'; }
            } else {
                statusMsg.textContent = `(Must equal 100%)`;
                statusMsg.style.color = '#f59e0b';
                if (totalDisplay) totalDisplay.style.color = '#f59e0b';
                if (applyWeightsBtn) { applyWeightsBtn.disabled = true; applyWeightsBtn.style.opacity = '0.6'; }
            }
        }
    }

    weightInputs.forEach(inp => {
        inp.addEventListener('input', updateWeightSumDisplay);
    });

    // Apply New Weights Button
    if (applyWeightsBtn) {
        applyWeightsBtn.addEventListener('click', () => {
            const newAllocations = {};
            weightInputs.forEach(inp => {
                const ticker = inp.dataset.ticker;
                const val = parseInt(inp.value) || 0;
                if (val > 0) newAllocations[ticker] = val;
            });
            portfolio.allocations = newAllocations;

            // Re-render summary and backtest
            renderAiPortfolioSummary(portfolio);
            renderPortfolioPanel('ai');
            backtestPortfolio('ai');
        });
    }

    // Remove ETF Button
    container.querySelectorAll('.ai-remove-etf-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const ticker = btn.dataset.ticker;
            delete portfolio.allocations[ticker];
            
            // Re-normalize remaining allocations to 100
            const remTickers = Object.keys(portfolio.allocations);
            if (remTickers.length > 0) {
                let currentSum = remTickers.reduce((s, t) => s + portfolio.allocations[t], 0);
                remTickers.forEach(t => {
                    portfolio.allocations[t] = Math.round((portfolio.allocations[t] / currentSum) * 100);
                });
            }

            renderAiPortfolioSummary(portfolio);
            renderPortfolioPanel('ai');
            backtestPortfolio('ai');
        });
    });

    // Include Candidate ETF Button
    container.querySelectorAll('.ai-include-candidate-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const ticker = btn.dataset.ticker;
            portfolio.allocations[ticker] = 10; // Default 10%

            // Normalize allocations
            const allTickers = Object.keys(portfolio.allocations);
            let currentSum = allTickers.reduce((s, t) => s + portfolio.allocations[t], 0);
            allTickers.forEach(t => {
                portfolio.allocations[t] = Math.round((portfolio.allocations[t] / currentSum) * 100);
            });

            renderAiPortfolioSummary(portfolio);
            renderPortfolioPanel('ai');
            backtestPortfolio('ai');
        });
    });

    // Export to Custom Builder Button
    const exportCustomBtn = document.getElementById('ai-export-custom-btn');
    if (exportCustomBtn) {
        exportCustomBtn.addEventListener('click', () => {
            window.customAllocations = { ...portfolio.allocations };
            if (window.populateBuilderPresetSelect) window.populateBuilderPresetSelect();
            if (window.handlePresetSelection) window.handlePresetSelection(portfolio.historyId || portfolio.id);
            const customTab = document.querySelector('.portfolio-tab[data-portfolio="custom"]');
            if (customTab) customTab.click();
        });
    }

    // Re-create Portfolio Button
    const recreateBtn = document.getElementById('ai-recreate-btn');
    if (recreateBtn) {
        recreateBtn.addEventListener('click', () => {
            const promptTextarea = document.getElementById('ai-architect-prompt');
            const prompt = promptTextarea ? promptTextarea.value.trim() : '';
            if (prompt && window.clearMandateWeightsCache) {
                window.clearMandateWeightsCache(prompt);
            }
            const rederiveCheckbox = document.getElementById('ai-architect-rederive');
            if (rederiveCheckbox) rederiveCheckbox.checked = true;

            const genBtn = document.getElementById('ai-architect-generate-btn');
            if (genBtn) genBtn.click();
        });
    }

    // Strategy History Selector Listener
    const historySelect = document.getElementById('ai-strategy-history-select');
    if (historySelect) {
        historySelect.addEventListener('change', (e) => {
            const selId = e.target.value;
            const chosen = (window.aiGeneratedPortfoliosHistory || []).find(p => p.historyId === selId);
            if (chosen) {
                if (!window.portfolios) window.portfolios = [];
                const idx = window.portfolios.findIndex(p => p.id === 'ai');
                if (idx >= 0) window.portfolios[idx] = chosen;
                else window.portfolios.push(chosen);

                renderAiPortfolioSummary(chosen);
                renderPortfolioPanel('ai');
                backtestPortfolio('ai');
            }
        });
    }

    // History Copy Weights Button Listener
    const historyCopyBtn = document.getElementById('ai-history-copy-weights-btn');
    if (historyCopyBtn) {
        historyCopyBtn.addEventListener('click', () => {
            window.customAllocations = { ...portfolio.allocations };
            if (window.populateBuilderPresetSelect) window.populateBuilderPresetSelect();
            if (window.handlePresetSelection) window.handlePresetSelection(portfolio.historyId || portfolio.id);
            const customTab = document.querySelector('.portfolio-tab[data-portfolio="custom"]');
            if (customTab) customTab.click();
        });
    }
}

/**
 * Initializes and populates the SARB rate cycle and ZAR/USD badges in the UI on page load.
 */
async function initSarbBadge() {
    try {
        const sarbData = await getSarbCycle();
        const rateCycle = sarbData?.cycle ?? -1;
        const sarbBadgeEl = document.getElementById('sarb-cycle-badge');
        if (sarbBadgeEl) {
            const icons = { '-1': '↓', '0': '→', '1': '↑' };
            const colors = { '-1': '#22c55e', '0': '#f59e0b', '1': '#ef4444' };
            const cycleName = sarbData?.cycleName || (rateCycle === -1 ? 'Easing' : (rateCycle === 1 ? 'Tightening' : 'Neutral'));
            const repoRateNum = typeof sarbData?.repoRate === 'number' ? sarbData.repoRate : (typeof sarbData?.rate === 'number' ? sarbData.rate : 7.50);
            sarbBadgeEl.innerHTML = `<span style="width:5px; height:5px; border-radius:50%; background:${colors[String(rateCycle)] || '#94a3b8'}; display:inline-block; animation:pulse 1.5s infinite; margin-right:4px;"></span> ${cycleName} ${icons[String(rateCycle)] || ''} ${repoRateNum.toFixed(2)}%`;
            sarbBadgeEl.style.color = colors[String(rateCycle)] || '#94a3b8';
        }

        const fxData = await getExchangeRateCycle();
        const fxCycle = fxData?.cycle ?? -1;
        const fxBadgeEl = document.getElementById('zar-usd-badge');
        if (fxBadgeEl) {
            const icons = { '-1': '↓', '0': '→', '1': '↑' };
            const colors = { '-1': '#22c55e', '0': '#94a3b8', '1': '#ef4444' };
            const fxCycleName = fxData?.cycleName || (fxCycle === -1 ? 'Strengthening' : (fxCycle === 1 ? 'Weakening' : 'Stable'));
            const fxRateNum = typeof fxData?.rate === 'number' ? fxData.rate : (parseFloat(fxData?.rate) || 16.49);
            fxBadgeEl.innerHTML = `<span style="width:5px; height:5px; border-radius:50%; background:${colors[String(fxCycle)] || '#94a3b8'}; display:inline-block; animation:pulse 1.5s infinite; margin-right:4px;"></span> $ ${fxRateNum.toFixed(2)} ZAR ${fxCycleName} ${icons[String(fxCycle)] || ''}`;
            fxBadgeEl.style.color = colors[String(fxCycle)] || '#94a3b8';
        }

        const cpiData = await getSaCpi();
        const cpiCycle = cpiData?.cpiCycle ?? -1;
        const cpiBadgeEl = document.getElementById('sa-cpi-badge');
        if (cpiBadgeEl) {
            const icons = { '-1': '↓', '0': '→', '1': '↑' };
            const colors = { '-1': '#38bdf8', '0': '#f59e0b', '1': '#ef4444' };
            const cpiCycleName = cpiData?.cpiCycleName || (cpiCycle === -1 ? 'Moderating' : (cpiCycle === 1 ? 'Elevated' : 'Stable'));
            const cpiRateNum = typeof cpiData?.cpiRate === 'number' ? cpiData.cpiRate : (parseFloat(cpiData?.rate) || 3.08);
            cpiBadgeEl.innerHTML = `<span style="width:5px; height:5px; border-radius:50%; background:${colors[String(cpiCycle)] || '#38bdf8'}; display:inline-block; animation:pulse 1.5s infinite; margin-right:4px;"></span> CPI ${cpiRateNum.toFixed(2)}% ${cpiCycleName} ${icons[String(cpiCycle)] || ''}`;
            cpiBadgeEl.style.color = colors[String(cpiCycle)] || '#38bdf8';
        }
    } catch (e) {
        console.warn('[macro-init] Failed to populate badges:', e);
    }
}
window.initSarbBadge = initSarbBadge;

// ─── State Subscriptions ───
subscribe('customAllocations', () => {
    if (state && state.customAllocations) {
        customAllocations = state.customAllocations;
    } else if (typeof window !== 'undefined' && window.customAllocations) {
        customAllocations = window.customAllocations;
    }
    populateBuilderSelectOptions();
    renderCustomSliders();
    recalculateCustomPortfolio();
    
    let total = 0;
    Object.values(customAllocations || {}).forEach(w => total += w);
    if (total === 100) {
        backtestCustomPortfolio();
    }
});

// ─── Global Bindings ───
window.selectEtf = selectEtf;
window.compileDynamicPredefinedPortfolios = compileDynamicPredefinedPortfolios;
window.renderPortfolioAnalytics = renderPortfolioAnalytics;
window.renderSankeyDiagram = renderSankeyDiagram;
window.renderPortfolioPanel = renderPortfolioPanel;
window.backtestPortfolio = backtestPortfolio;
window.populateBuilderSelectOptions = populateBuilderSelectOptions;
window.addEtfToCustomPortfolio = addEtfToCustomPortfolio;
window.removeEtfFromCustomPortfolio = removeEtfFromCustomPortfolio;
window.renderCustomSliders = renderCustomSliders;
window.recalculateCustomPortfolio = recalculateCustomPortfolio;
window.optimizeCustomWeights = optimizeCustomWeights;
window.runMptOptimizationCalculation = runMptOptimizationCalculation;
window.backtestCustomPortfolio = backtestCustomPortfolio;
window.generateAiDescribedPortfolio = generateAiDescribedPortfolio;
window.runMptOnAllocations = runMptOnAllocations;
window.initSarbBadge = initSarbBadge;
window.clearMandateWeightsCache = clearMandateWeightsCache;
window.renderAiPortfolioSummary = renderAiPortfolioSummary;
window.populateBuilderPresetSelect = populateBuilderPresetSelect;
window.handlePresetSelection = handlePresetSelection;

export {
  selectEtf,
  compileDynamicPredefinedPortfolios,
  renderPortfolioAnalytics,
  renderSankeyDiagram,
  renderPortfolioPanel,
  backtestPortfolio,
  populateBuilderSelectOptions,
  populateBuilderPresetSelect,
  handlePresetSelection,
  addEtfToCustomPortfolio,
  removeEtfFromCustomPortfolio,
  renderCustomSliders,
  recalculateCustomPortfolio,
  optimizeCustomWeights,
  runMptOptimizationCalculation,
  backtestCustomPortfolio,
  generateAiDescribedPortfolio,
  runMptOnAllocations,
  initSarbBadge,
  clearMandateWeightsCache,
};
