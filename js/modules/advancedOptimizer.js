/**
 * js/modules/advancedOptimizer.js
 * JSE ETF Intelligence Platform — Advanced Multi-Objective Portfolio Optimizer
 *
 * Implements deterministic Modern Portfolio Theory (MPT) optimization:
 * - Algorithmic Solvers:
 *     1. Maximum Sharpe Ratio (Tangency Portfolio) calibrated to SARB 7.50% Rf
 *     2. Global Minimum Volatility (Minimum Variance Portfolio)
 *     3. Risk Parity / Equal Risk Contribution (ERC)
 *     4. Inverse Volatility Weighting
 *     5. Equal Weight Benchmark (1/N)
 * - Constraints:
 *     - Single-asset weight caps (e.g. max 30% or 35%)
 *     - South African Regulation 28 statutory limits:
 *         * Max 75% Total Equities
 *         * Max 45% Total Foreign / Offshore Exposure
 *         * Max 25% Listed Property
 *     - Minimum Dividend Yield floor
 *     - Maximum Expense Ratio (TER) ceiling
 * - Efficient Frontier Envelope & Monte Carlo Boundary Simulation
 */

import { DEFAULT_SA_RISK_FREE_RATE, JSE_TRADING_DAYS_PER_YEAR, calculateDailyReturns } from "../core/calcEngine.js";

/**
 * Computes annualized sample covariance matrix from daily return series
 * @param {number[][]} returnsMatrix - Array of return arrays [returns_asset0, returns_asset1, ...]
 * @param {number} annualFactor - Trading days per year (default: 250)
 * @returns {number[][]} N x N annualized covariance matrix
 */
export function computeAnnualizedCovariance(returnsMatrix, annualFactor = JSE_TRADING_DAYS_PER_YEAR) {
    const n = returnsMatrix.length;
    if (n === 0) return [];
    const len = returnsMatrix[0].length;
    if (len < 2) {
        return Array.from({ length: n }, () => new Array(n).fill(0));
    }

    // Means
    const means = new Float64Array(n);
    for (let i = 0; i < n; i++) {
        let sum = 0;
        const s = returnsMatrix[i];
        for (let t = 0; t < len; t++) sum += s[t];
        means[i] = sum / len;
    }

    const cov = Array.from({ length: n }, () => new Float64Array(n));
    for (let i = 0; i < n; i++) {
        for (let j = i; j < n; j++) {
            let covSum = 0;
            const rI = returnsMatrix[i];
            const rJ = returnsMatrix[j];
            const mI = means[i];
            const mJ = means[j];
            for (let t = 0; t < len; t++) {
                covSum += (rI[t] - mI) * (rJ[t] - mJ);
            }
            const sampleCov = (covSum / (len - 1)) * annualFactor;
            cov[i][j] = sampleCov;
            cov[j][i] = sampleCov;
        }
    }
    return cov;
}

/**
 * Calculates portfolio annualized return
 */
export function calculatePortfolioReturn(weights, expectedReturns) {
    let ret = 0;
    for (let i = 0; i < weights.length; i++) {
        ret += weights[i] * expectedReturns[i];
    }
    return ret;
}

/**
 * Calculates portfolio annualized volatility from covariance matrix
 */
export function calculatePortfolioVol(weights, covMatrix) {
    let variance = 0;
    const n = weights.length;
    for (let i = 0; i < n; i++) {
        for (let j = 0; j < n; j++) {
            variance += weights[i] * weights[j] * covMatrix[i][j];
        }
    }
    return Math.sqrt(Math.max(0, variance));
}

/**
 * Inverse Volatility Weighting
 * w_i = (1 / sigma_i) / sum(1 / sigma_j)
 */
export function solveInverseVolatility(covMatrix) {
    const n = covMatrix.length;
    if (n === 0) return [];
    const invVols = new Float64Array(n);
    let sumInv = 0;
    for (let i = 0; i < n; i++) {
        const vol = Math.sqrt(Math.max(1e-6, covMatrix[i][i]));
        const inv = 1 / vol;
        invVols[i] = inv;
        sumInv += inv;
    }
    const weights = new Float64Array(n);
    for (let i = 0; i < n; i++) {
        weights[i] = invVols[i] / sumInv;
    }
    return weights;
}

/**
 * Risk Parity / Equal Risk Contribution (ERC) Solver
 * Solves for weights such that w_i * (Cov * w)_i is equal across all assets
 * via Cyclical Fixed-Point Iteration.
 */
export function solveRiskParity(covMatrix, maxIterations = 200, tolerance = 1e-6) {
    const n = covMatrix.length;
    if (n === 0) return [];
    if (n === 1) return new Float64Array([1.0]);

    // Initial guess: inverse volatility
    let w = new Float64Array(solveInverseVolatility(covMatrix));

    for (let iter = 0; iter < maxIterations; iter++) {
        const wOld = new Float64Array(w);
        const nextW = new Float64Array(n);

        // Compute marginal risk contribution denominator (Cov * w)
        const covW = new Float64Array(n);
        for (let i = 0; i < n; i++) {
            let sum = 0;
            for (let j = 0; j < n; j++) {
                sum += covMatrix[i][j] * w[j];
            }
            covW[i] = Math.max(1e-8, sum);
        }

        // Fixed-point update: w_i = 1 / (Cov * w)_i
        let sumNext = 0;
        for (let i = 0; i < n; i++) {
            const val = 1 / covW[i];
            nextW[i] = val;
            sumNext += val;
        }

        // Normalize
        for (let i = 0; i < n; i++) {
            nextW[i] /= sumNext;
        }

        // Check convergence
        let diff = 0;
        for (let i = 0; i < n; i++) {
            diff += Math.abs(nextW[i] - wOld[i]);
        }
        w = nextW;
        if (diff < tolerance) break;
    }

    return w;
}

/**
 * Checks if a portfolio weight vector satisfies constraints
 */
export function checkConstraints(weights, etfs, {
    maxWeight = 1.0,
    reg28 = false,
    minYield = 0,
    maxTer = 1.0
} = {}) {
    const n = weights.length;
    let totalEquity = 0;
    let totalForeign = 0;
    let totalProperty = 0;
    let weightedYield = 0;
    let weightedTer = 0;

    for (let i = 0; i < n; i++) {
        const w = weights[i];
        if (w > maxWeight + 1e-4) return false;

        const etf = etfs[i] || {};
        const assetClass = (etf.assetClass || "").toLowerCase();
        const geo = (etf.geography || etf.geoFocus || "").toLowerCase();
        const name = (etf.name || "").toLowerCase();

        const isEquity = assetClass.includes("equity") || (!assetClass.includes("bond") && !assetClass.includes("income") && !assetClass.includes("cash") && !assetClass.includes("property"));
        const isProperty = assetClass.includes("property") || assetClass.includes("reit");
        const isForeign = geo.includes("global") || geo.includes("world") || geo.includes("us") || geo.includes("offshore") || name.includes("world") || name.includes("s&p 500");

        if (isEquity) totalEquity += w;
        if (isProperty) totalProperty += w;
        if (isForeign) totalForeign += w;

        weightedYield += w * (etf.dividendYield || etf.yield || 0);
        weightedTer += w * (etf.ter || 0.25);
    }

    if (reg28) {
        if (totalEquity > 0.75 + 1e-4) return false;
        if (totalForeign > 0.45 + 1e-4) return false;
        if (totalProperty > 0.25 + 1e-4) return false;
    }

    if (minYield > 0 && weightedYield < minYield - 1e-4) return false;
    if (weightedTer > maxTer + 1e-4) return false;

    return true;
}

/**
 * Multi-Objective Markowitz Solver
 * Finds optimal weights under box & Reg 28 constraints using sequential projected search.
 * @param {Object} params
 * @param {Object[]} params.etfs - ETF metadata array
 * @param {number[]} params.expectedReturns - Annual expected return per ETF
 * @param {number[][]} params.covMatrix - Annualized covariance matrix
 * @param {'max_sharpe' | 'min_volatility' | 'risk_parity' | 'inverse_vol' | 'equal_weight'} params.objective
 * @param {Object} params.constraints - { maxWeight, reg28, minYield, maxTer }
 * @param {number} params.rf - Risk-free rate (default: SARB 7.50%)
 * @returns {Object} { weights, expectedReturn, volatility, sharpeRatio, allocations }
 */
export function solveOptimalWeights({
    etfs,
    expectedReturns,
    covMatrix,
    objective = "max_sharpe",
    constraints = {},
    rf = DEFAULT_SA_RISK_FREE_RATE
}) {
    const n = etfs.length;
    if (n === 0) return null;

    if (n === 1) {
        const w = [1.0];
        const ret = expectedReturns[0];
        const vol = Math.sqrt(Math.max(1e-6, covMatrix[0][0]));
        return {
            weights: w,
            expectedReturn: ret,
            volatility: vol,
            sharpeRatio: vol > 0 ? (ret - rf) / vol : 0,
            allocations: { [etfs[0].ticker]: 100 }
        };
    }

    // 1. Check direct mathematical algorithms if unconstrained or baseline
    if (objective === "equal_weight") {
        const w = Array(n).fill(1 / n);
        const ret = calculatePortfolioReturn(w, expectedReturns);
        const vol = calculatePortfolioVol(w, covMatrix);
        return formatSolution(w, etfs, ret, vol, rf);
    }

    if (objective === "inverse_vol" && !constraints.reg28) {
        const w = Array.from(solveInverseVolatility(covMatrix));
        const ret = calculatePortfolioReturn(w, expectedReturns);
        const vol = calculatePortfolioVol(w, covMatrix);
        return formatSolution(w, etfs, ret, vol, rf);
    }

    if (objective === "risk_parity" && !constraints.reg28) {
        const w = Array.from(solveRiskParity(covMatrix));
        const ret = calculatePortfolioReturn(w, expectedReturns);
        const vol = calculatePortfolioVol(w, covMatrix);
        return formatSolution(w, etfs, ret, vol, rf);
    }

    // 2. Multi-Start Projected Search for Max Sharpe and Min Volatility
    const maxWeight = constraints.maxWeight || 1.0;
    let bestWeights = Array(n).fill(1 / n);
    let bestScore = -Infinity;
    let bestRet = 0;
    let bestVol = 0;

    // Seeds to evaluate
    const candidateSeeds = [
        Array(n).fill(1 / n),
        Array.from(solveInverseVolatility(covMatrix)),
        Array.from(solveRiskParity(covMatrix))
    ];

    // Single asset extreme corners
    for (let i = 0; i < n; i++) {
        const corner = Array(n).fill(0);
        corner[i] = 1.0;
        candidateSeeds.push(corner);
    }

    // Projected random iterations
    let rngSeed = 42;
    function rand() {
        rngSeed = (rngSeed * 1664525 + 1013904223) % 4294967296;
        return rngSeed / 4294967296;
    }

    const SIMULATION_RUNS = 4000;
    for (let sim = 0; sim < SIMULATION_RUNS + candidateSeeds.length; sim++) {
        let rawW;
        if (sim < candidateSeeds.length) {
            rawW = [...candidateSeeds[sim]];
        } else {
            rawW = new Array(n);
            let sum = 0;
            for (let i = 0; i < n; i++) {
                const val = Math.pow(rand(), 1.8);
                rawW[i] = val;
                sum += val;
            }
            for (let i = 0; i < n; i++) rawW[i] /= sum;
        }

        // Apply box clamp if maxWeight specified
        if (maxWeight < 1.0) {
            let clampedSum = 0;
            for (let i = 0; i < n; i++) {
                rawW[i] = Math.min(rawW[i], maxWeight);
                clampedSum += rawW[i];
            }
            if (clampedSum > 0) {
                for (let i = 0; i < n; i++) rawW[i] /= clampedSum;
            }
        }

        // Evaluate constraints
        if (!checkConstraints(rawW, etfs, constraints)) {
            continue;
        }

        const ret = calculatePortfolioReturn(rawW, expectedReturns);
        const vol = calculatePortfolioVol(rawW, covMatrix);
        if (vol <= 0.0001) continue;

        const sharpe = (ret - rf) / vol;

        let score;
        if (objective === "min_volatility") {
            score = -vol; // Minimize volatility
        } else if (objective === "max_sharpe") {
            score = sharpe; // Maximize Sharpe
        } else {
            score = sharpe;
        }

        if (score > bestScore) {
            bestScore = score;
            bestWeights = rawW;
            bestRet = ret;
            bestVol = vol;
        }
    }

    return formatSolution(bestWeights, etfs, bestRet, bestVol, rf);
}

/**
 * Helper to structure formatted solution with integer percentage allocations
 */
function formatSolution(weights, etfs, ret, vol, rf) {
    const allocations = {};
    let sumPct = 0;
    const roundedWeights = [];

    for (let i = 0; i < etfs.length; i++) {
        const pct = Math.round(weights[i] * 100);
        allocations[etfs[i].ticker] = pct;
        roundedWeights.push(pct / 100);
        sumPct += pct;
    }

    // Reconcile rounding to 100%
    if (sumPct !== 100 && etfs.length > 0) {
        const diff = 100 - sumPct;
        allocations[etfs[0].ticker] += diff;
        roundedWeights[0] += diff / 100;
    }

    const sharpe = vol > 0 ? (ret - rf) / vol : 0;

    return {
        weights: roundedWeights,
        expectedReturn: Number((ret * 100).toFixed(2)),
        volatility: Number((vol * 100).toFixed(2)),
        sharpeRatio: Number(sharpe.toFixed(2)),
        allocations
    };
}

/**
 * Generates Markowitz Efficient Frontier curve and scatter cloud
 * @param {Object} params - Same as solveOptimalWeights
 * @returns {Object} { frontierPoints, scatterPoints, tangencyPoint, minVolPoint }
 */
export function generateEfficientFrontier({
    etfs,
    expectedReturns,
    covMatrix,
    constraints = {},
    rf = DEFAULT_SA_RISK_FREE_RATE
}) {
    const minVolSol = solveOptimalWeights({ etfs, expectedReturns, covMatrix, objective: "min_volatility", constraints, rf });
    const maxSharpeSol = solveOptimalWeights({ etfs, expectedReturns, covMatrix, objective: "max_sharpe", constraints, rf });

    const scatterPoints = [];
    const n = etfs.length;
    let rng = 123;
    function prng() {
        rng = (rng * 1103515245 + 12345) % 2147483648;
        return rng / 2147483648;
    }

    for (let i = 0; i < 800; i++) {
        const w = new Array(n);
        let s = 0;
        for (let j = 0; j < n; j++) {
            const v = prng();
            w[j] = v;
            s += v;
        }
        for (let j = 0; j < n; j++) w[j] /= s;

        if (checkConstraints(w, etfs, constraints)) {
            const r = calculatePortfolioReturn(w, expectedReturns);
            const v = calculatePortfolioVol(w, covMatrix);
            scatterPoints.push({
                x: parseFloat((v * 100).toFixed(2)),
                y: parseFloat((r * 100).toFixed(2))
            });
        }
    }

    // Build frontier envelope curve connecting min vol to max Sharpe and beyond
    const frontierPoints = [];
    if (minVolSol && maxSharpeSol) {
        frontierPoints.push({ x: minVolSol.volatility, y: minVolSol.expectedReturn, label: "Minimum Volatility" });
        // Intermediate points
        const steps = 6;
        for (let s = 1; s <= steps; s++) {
            const alpha = s / (steps + 1);
            const interWeights = etfs.map(e => {
                const wMin = (minVolSol.allocations[e.ticker] || 0) / 100;
                const wMax = (maxSharpeSol.allocations[e.ticker] || 0) / 100;
                return (1 - alpha) * wMin + alpha * wMax;
            });
            const interRet = calculatePortfolioReturn(interWeights, expectedReturns);
            const interVol = calculatePortfolioVol(interWeights, covMatrix);
            frontierPoints.push({
                x: parseFloat((interVol * 100).toFixed(2)),
                y: parseFloat((interRet * 100).toFixed(2))
            });
        }
        frontierPoints.push({ x: maxSharpeSol.volatility, y: maxSharpeSol.expectedReturn, label: "Tangency (Max Sharpe)" });
        // Sort by risk
        frontierPoints.sort((a, b) => a.x - b.x);
    }

    return {
        frontierPoints,
        scatterPoints,
        tangencyPoint: maxSharpeSol,
        minVolPoint: minVolSol
    };
}
