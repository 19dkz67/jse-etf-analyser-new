/**
 * js/core/calcEngine.js
 * JSE ETF Intelligence Platform — Centralized Quantitative Calculation Engine
 *
 * Implements deterministic, institutional-grade quantitative finance formulas
 * with zero external dependencies:
 * - Returns: Periodic, Cumulative, CAGR, Rolling (1Y, 3Y, 5Y)
 * - Volatility: Annualized Standard Deviation, Downside Semi-deviation
 * - Risk-Adjusted Metrics: Sharpe Ratio, Sortino Ratio, Information Ratio
 * - Benchmark Analysis: Beta, Alpha (Jensen's), Tracking Error, Tracking Difference, R-squared
 * - Risk & Tail Risk: Value-at-Risk (VaR 95%), Conditional VaR (CVaR / Expected Shortfall 95%)
 * - Drawdown Intelligence: Max Drawdown, Current Drawdown, Average Drawdown, Underwater Duration
 * - Portfolio Operations: Weighted Return, Covariance Matrix, Portfolio Variance, Risk Contribution
 */

export const JSE_TRADING_DAYS_PER_YEAR = 250;
export const DEFAULT_SA_RISK_FREE_RATE = 0.075; // SARB 7.50% Repo / Cash baseline

/**
 * Calculates daily simple returns from an array of prices
 * @param {number[]} prices - Chronological price series [p_0, p_1, ..., p_n]
 * @returns {number[]} Array of daily percentage returns (in decimal: e.g. 0.012 = 1.2%)
 */
export function calculateDailyReturns(prices) {
    if (!Array.isArray(prices) || prices.length < 2) return [];
    const returns = [];
    for (let i = 1; i < prices.length; i++) {
        const prev = prices[i - 1];
        const curr = prices[i];
        if (prev > 0 && curr != null && !isNaN(curr)) {
            returns.push((curr - prev) / prev);
        } else {
            returns.push(0);
        }
    }
    return returns;
}

/**
 * Calculates Compound Annual Growth Rate (CAGR)
 * @param {number} startPrice - Initial price/value
 * @param {number} endPrice - Final price/value
 * @param {number} years - Number of elapsed years
 * @returns {number} CAGR in decimal (e.g. 0.124 = 12.4%)
 */
export function calculateCagr(startPrice, endPrice, years) {
    if (!startPrice || startPrice <= 0 || !endPrice || endPrice <= 0 || !years || years <= 0) {
        return 0;
    }
    return Math.pow(endPrice / startPrice, 1 / years) - 1;
}

/**
 * Calculates Annualized Volatility (Standard Deviation of daily returns)
 * @param {number[]} returns - Daily return series in decimal
 * @param {number} tradingDays - Annualization factor (default: 250)
 * @returns {number} Annualized volatility in decimal (e.g. 0.165 = 16.5%)
 */
export function calculateVolatility(returns, tradingDays = JSE_TRADING_DAYS_PER_YEAR) {
    if (!Array.isArray(returns) || returns.length < 2) return 0;
    const n = returns.length;
    const mean = returns.reduce((sum, r) => sum + r, 0) / n;
    const variance = returns.reduce((sum, r) => sum + Math.pow(r - mean, 2), 0) / (n - 1);
    return Math.sqrt(variance) * Math.sqrt(tradingDays);
}
export const calculateAnnualVolatility = calculateVolatility;

/**
 * Calculates Downside Deviation (semi-deviation below target return or zero)
 * @param {number[]} returns - Daily return series in decimal
 * @param {number} targetReturn - Daily target return threshold (default: 0)
 * @param {number} tradingDays - Annualization factor (default: 250)
 * @returns {number} Annualized downside deviation
 */
export function calculateDownsideDeviation(returns, targetReturn = 0, tradingDays = JSE_TRADING_DAYS_PER_YEAR) {
    if (!Array.isArray(returns) || returns.length < 2) return 0;
    const underperformance = returns.map(r => Math.min(0, r - targetReturn));
    const squaredUnder = underperformance.reduce((sum, diff) => sum + Math.pow(diff, 2), 0);
    const downsideVariance = squaredUnder / (returns.length - 1);
    return Math.sqrt(downsideVariance) * Math.sqrt(tradingDays);
}

/**
 * Calculates Sharpe Ratio
 * @param {number} annualReturn - Annualized portfolio/ETF return (decimal)
 * @param {number} annualVolatility - Annualized volatility (decimal)
 * @param {number} riskFreeRate - Risk-free rate (decimal, default SARB 7.50%)
 * @returns {number} Sharpe ratio
 */
export function calculateSharpeRatio(annualReturn, annualVolatility, riskFreeRate = DEFAULT_SA_RISK_FREE_RATE) {
    if (!annualVolatility || annualVolatility <= 0) return 0;
    return (annualReturn - riskFreeRate) / annualVolatility;
}

/**
 * Calculates Sortino Ratio (penalizes only downside volatility)
 * @param {number} annualReturn - Annualized return (decimal)
 * @param {number} downsideDeviation - Annualized downside deviation (decimal)
 * @param {number} riskFreeRate - Risk-free rate (decimal, default SARB 7.50%)
 * @returns {number} Sortino ratio
 */
export function calculateSortinoRatio(annualReturn, downsideDeviation, riskFreeRate = DEFAULT_SA_RISK_FREE_RATE) {
    if (!downsideDeviation || downsideDeviation <= 0) return 0;
    return (annualReturn - riskFreeRate) / downsideDeviation;
}

/**
 * Calculates Calmar Ratio (annualized return divided by maximum absolute drawdown)
 * @param {number} annualReturn - Annualized return (decimal, e.g. 0.14)
 * @param {number} maxDrawdown - Maximum drawdown (decimal or absolute, e.g. -0.20 or 0.20)
 * @returns {number} Calmar ratio
 */
export function calculateCalmarRatio(annualReturn, maxDrawdown) {
    const absDd = Math.abs(maxDrawdown || 0);
    if (absDd < 1e-4) return 0;
    return annualReturn / absDd;
}

/**
 * Calculates Beta vs Benchmark
 * @param {number[]} assetReturns - Asset daily returns
 * @param {number[]} benchmarkReturns - Benchmark daily returns (must be aligned)
 * @returns {number} Beta coefficient
 */
export function calculateBeta(assetReturns, benchmarkReturns) {
    if (!Array.isArray(assetReturns) || !Array.isArray(benchmarkReturns) || assetReturns.length !== benchmarkReturns.length || assetReturns.length < 2) {
        return 1.0;
    }
    const n = assetReturns.length;
    const meanA = assetReturns.reduce((s, r) => s + r, 0) / n;
    const meanB = benchmarkReturns.reduce((s, r) => s + r, 0) / n;

    let cov = 0;
    let varB = 0;
    for (let i = 0; i < n; i++) {
        const diffA = assetReturns[i] - meanA;
        const diffB = benchmarkReturns[i] - meanB;
        cov += diffA * diffB;
        varB += diffB * diffB;
    }
    if (varB === 0) return 1.0;
    return cov / varB;
}

/**
 * Calculates Jensen's Alpha (annualized excess return over CAPM expected return)
 * @param {number} assetReturn - Annualized asset return
 * @param {number} benchmarkReturn - Annualized benchmark return
 * @param {number} beta - Asset beta vs benchmark
 * @param {number} riskFreeRate - Annual risk-free rate
 * @returns {number} Annualized alpha in decimal
 */
export function calculateAlpha(assetReturn, benchmarkReturn, beta, riskFreeRate = DEFAULT_SA_RISK_FREE_RATE) {
    const expectedReturn = riskFreeRate + beta * (benchmarkReturn - riskFreeRate);
    return assetReturn - expectedReturn;
}

/**
 * Calculates Tracking Error (Annualized standard deviation of excess returns)
 * @param {number[]} assetReturns - Asset daily returns
 * @param {number[]} benchmarkReturns - Benchmark daily returns
 * @param {number} tradingDays - Annualization factor (default: 250)
 * @returns {number} Annualized tracking error in decimal
 */
export function calculateTrackingError(assetReturns, benchmarkReturns, tradingDays = JSE_TRADING_DAYS_PER_YEAR) {
    if (!Array.isArray(assetReturns) || !Array.isArray(benchmarkReturns) || assetReturns.length !== benchmarkReturns.length || assetReturns.length < 2) {
        return 0;
    }
    const diffs = assetReturns.map((r, i) => r - benchmarkReturns[i]);
    return calculateVolatility(diffs, tradingDays);
}

/**
 * Calculates Tracking Difference (Cumulative asset return minus cumulative benchmark return)
 * @param {number} assetCumulativeReturn - Decimal (e.g. 0.45)
 * @param {number} benchmarkCumulativeReturn - Decimal (e.g. 0.48)
 * @returns {number} Tracking difference in decimal (e.g. -0.03 = -300 bps)
 */
export function calculateTrackingDifference(assetCumulativeReturn, benchmarkCumulativeReturn) {
    return assetCumulativeReturn - benchmarkCumulativeReturn;
}

/**
 * Calculates R-squared (coefficient of determination vs benchmark)
 * @param {number[]} assetReturns - Asset daily returns
 * @param {number[]} benchmarkReturns - Benchmark daily returns
 * @returns {number} R-squared value between 0 and 1
 */
export function calculateRSquared(assetReturns, benchmarkReturns) {
    if (!Array.isArray(assetReturns) || !Array.isArray(benchmarkReturns) || assetReturns.length !== benchmarkReturns.length || assetReturns.length < 2) {
        return 0;
    }
    const n = assetReturns.length;
    const meanA = assetReturns.reduce((s, r) => s + r, 0) / n;
    const meanB = benchmarkReturns.reduce((s, r) => s + r, 0) / n;

    let cov = 0;
    let varA = 0;
    let varB = 0;
    for (let i = 0; i < n; i++) {
        const diffA = assetReturns[i] - meanA;
        const diffB = benchmarkReturns[i] - meanB;
        cov += diffA * diffB;
        varA += diffA * diffA;
        varB += diffB * diffB;
    }
    if (varA === 0 || varB === 0) return 0;
    const correlation = cov / Math.sqrt(varA * varB);
    return Math.pow(correlation, 2);
}

/**
 * Calculates Drawdown Series, Maximum Drawdown, Current Drawdown, and Recovery Stats
 * @param {number[]} prices - Chronological price or portfolio wealth series
 * @returns {Object} Comprehensive drawdown metrics & underwater series
 */
export function calculateDrawdowns(prices) {
    if (!Array.isArray(prices) || prices.length === 0) {
        return {
            maxDrawdown: 0,
            currentDrawdown: 0,
            averageDrawdown: 0,
            longestRecoveryDays: 0,
            underwaterSeries: [],
            drawdownEpisodes: []
        };
    }

    let peak = prices[0];
    let maxDd = 0;
    let peakIndex = 0;
    const underwaterSeries = [];
    const episodes = [];
    let currentEpisode = null;

    let longestRecovery = 0;

    for (let i = 0; i < prices.length; i++) {
        const val = prices[i];
        if (val > peak) {
            if (currentEpisode) {
                currentEpisode.endIndex = i;
                currentEpisode.durationDays = i - currentEpisode.startIndex;
                if (currentEpisode.durationDays > longestRecovery) {
                    longestRecovery = currentEpisode.durationDays;
                }
                episodes.push(currentEpisode);
                currentEpisode = null;
            }
            peak = val;
            peakIndex = i;
        }

        const dd = peak > 0 ? (val - peak) / peak : 0; // negative or 0
        underwaterSeries.push(Number(dd.toFixed(4)));

        if (dd < maxDd) {
            maxDd = dd;
        }

        if (dd < -0.005) {
            if (!currentEpisode) {
                currentEpisode = {
                    peakIndex,
                    peakValue: peak,
                    troughIndex: i,
                    troughValue: val,
                    startIndex: peakIndex,
                    maxDrop: dd
                };
            } else if (dd < currentEpisode.maxDrop) {
                currentEpisode.maxDrop = dd;
                currentEpisode.troughIndex = i;
                currentEpisode.troughValue = val;
            }
        }
    }

    if (currentEpisode) {
        currentEpisode.endIndex = prices.length - 1;
        currentEpisode.durationDays = prices.length - 1 - currentEpisode.startIndex;
        episodes.push(currentEpisode);
    }

    const currentDd = underwaterSeries[underwaterSeries.length - 1] || 0;
    const nonZeroDds = underwaterSeries.filter(d => d < -0.001);
    const avgDd = nonZeroDds.length > 0 ? nonZeroDds.reduce((s, v) => s + v, 0) / nonZeroDds.length : 0;

    return {
        maxDrawdown: Math.abs(maxDd),
        currentDrawdown: Math.abs(currentDd),
        averageDrawdown: Math.abs(avgDd),
        longestRecoveryDays: longestRecovery,
        underwaterSeries,
        drawdownEpisodes: episodes
    };
}

/**
 * Calculates Value at Risk (Parametric and Historical VaR 95%)
 * @param {number[]} returns - Daily returns array
 * @param {number} confidenceLevel - E.g. 0.95 for 95%
 * @returns {Object} Parametric and Historical 1-day VaR
 */
export function calculateVaR(returns, confidenceLevel = 0.95) {
    if (!Array.isArray(returns) || returns.length < 10) {
        return { parametricVaR: 0, historicalVaR: 0, cVaR: 0 };
    }
    // Historical VaR
    const sorted = [...returns].sort((a, b) => a - b);
    const index = Math.floor((1 - confidenceLevel) * sorted.length);
    const historicalVaR = Math.abs(sorted[index]);

    // Conditional VaR (Expected Shortfall - average loss beyond VaR)
    const tailLosses = sorted.slice(0, index + 1);
    const cVaR = tailLosses.length > 0 ? Math.abs(tailLosses.reduce((s, r) => s + r, 0) / tailLosses.length) : historicalVaR;

    // Parametric VaR (assuming normal distribution, z = 1.645 for 95%)
    const mean = returns.reduce((s, r) => s + r, 0) / returns.length;
    const vol = calculateVolatility(returns, 1); // 1-day vol
    const z = confidenceLevel === 0.99 ? 2.326 : 1.645;
    const parametricVaR = Math.max(0, -(mean - z * vol));

    return {
        parametricVaR: Number(parametricVaR.toFixed(4)),
        historicalVaR: Number(historicalVaR.toFixed(4)),
        cVaR: Number(cVaR.toFixed(4))
    };
}

/**
 * Calculates Rolling Performance Windows (1Y, 3Y, 5Y)
 * @param {number[]} prices - Daily price history
 * @param {number} windowDays - Window length (default: 250 for 1-year)
 * @returns {Object} Best, worst, median, % positive, % negative
 */
export function calculateRollingReturns(prices, windowDays = JSE_TRADING_DAYS_PER_YEAR) {
    if (!Array.isArray(prices) || prices.length <= windowDays) {
        return {
            periodsCount: 0,
            bestPeriod: 0,
            worstPeriod: 0,
            medianPeriod: 0,
            percentPositive: 0,
            percentNegative: 0,
            series: []
        };
    }

    const rollingReturns = [];
    for (let i = windowDays; i < prices.length; i++) {
        const start = prices[i - windowDays];
        const end = prices[i];
        if (start > 0) {
            rollingReturns.push((end - start) / start);
        }
    }

    if (rollingReturns.length === 0) {
        return { periodsCount: 0, bestPeriod: 0, worstPeriod: 0, medianPeriod: 0, percentPositive: 0, percentNegative: 0, series: [] };
    }

    const sorted = [...rollingReturns].sort((a, b) => a - b);
    const bestPeriod = sorted[sorted.length - 1];
    const worstPeriod = sorted[0];
    const medianPeriod = sorted[Math.floor(sorted.length / 2)];
    const positiveCount = rollingReturns.filter(r => r >= 0).length;
    const percentPositive = Number(((positiveCount / rollingReturns.length) * 100).toFixed(1));
    const percentNegative = Number((100 - percentPositive).toFixed(1));

    return {
        periodsCount: rollingReturns.length,
        bestPeriod: Number((bestPeriod * 100).toFixed(2)),
        worstPeriod: Number((worstPeriod * 100).toFixed(2)),
        medianPeriod: Number((medianPeriod * 100).toFixed(2)),
        percentPositive,
        percentNegative,
        series: rollingReturns
    };
}

/**
 * Computes Portfolio Returns and Volatility from Allocations and Historical Matrix
 * @param {Object} allocations - { TICKER: weightPct (e.g. 40) }
 * @param {Object} priceHistoryMap - { TICKER: number[] prices }
 * @returns {Object} Portfolio performance, risk stats, and wealth curve
 */
export function evaluatePortfolioPerformance(allocations, priceHistoryMap) {
    const tickers = Object.keys(allocations).filter(t => (allocations[t] || 0) > 0);
    if (tickers.length === 0) return null;

    const totalWeight = tickers.reduce((s, t) => s + Number(allocations[t]), 0) || 100;
    const normalizedWeights = {};
    tickers.forEach(t => { normalizedWeights[t] = Number(allocations[t]) / totalWeight; });

    // Determine common history length
    let minLen = Infinity;
    tickers.forEach(t => {
        const series = priceHistoryMap[t];
        if (series && series.length > 0) {
            minLen = Math.min(minLen, series.length);
        }
    });

    if (minLen === Infinity || minLen < 2) return null;

    // Slice all series to the common tail
    const alignedPrices = {};
    const alignedReturns = {};
    tickers.forEach(t => {
        const full = priceHistoryMap[t];
        alignedPrices[t] = full ? full.slice(-minLen) : [];
        alignedReturns[t] = calculateDailyReturns(alignedPrices[t]);
    });

    const numReturnDays = minLen - 1;
    const portfolioDailyReturns = new Float64Array(numReturnDays);

    for (let d = 0; d < numReturnDays; d++) {
        let dayReturn = 0;
        tickers.forEach(t => {
            const r = (alignedReturns[t] && alignedReturns[t][d]) || 0;
            dayReturn += normalizedWeights[t] * r;
        });
        portfolioDailyReturns[d] = dayReturn;
    }

    // Cumulative wealth curve starting from 10,000 baseline
    const wealthCurve = [10000];
    for (let d = 0; d < numReturnDays; d++) {
        const prevWealth = wealthCurve[wealthCurve.length - 1];
        wealthCurve.push(prevWealth * (1 + portfolioDailyReturns[d]));
    }

    const startVal = wealthCurve[0];
    const endVal = wealthCurve[wealthCurve.length - 1];
    const totalReturn = (endVal - startVal) / startVal;
    const elapsedYears = numReturnDays / JSE_TRADING_DAYS_PER_YEAR;
    const cagr = calculateCagr(startVal, endVal, elapsedYears);

    const returnsArray = Array.from(portfolioDailyReturns);
    const annualizedVol = calculateVolatility(returnsArray);
    const downsideDev = calculateDownsideDeviation(returnsArray);
    const sharpe = calculateSharpeRatio(cagr, annualizedVol);
    const sortino = calculateSortinoRatio(cagr, downsideDev);
    const drawdowns = calculateDrawdowns(wealthCurve);
    const varStats = calculateVaR(returnsArray, 0.95);

    return {
        totalReturn: Number((totalReturn * 100).toFixed(2)),
        cagr: Number((cagr * 100).toFixed(2)),
        annualizedVol: Number((annualizedVol * 100).toFixed(2)),
        downsideDev: Number((downsideDev * 100).toFixed(2)),
        sharpe: Number(sharpe.toFixed(2)),
        sortino: Number(sortino.toFixed(2)),
        maxDrawdown: Number((drawdowns.maxDrawdown * 100).toFixed(2)),
        currentDrawdown: Number((drawdowns.currentDrawdown * 100).toFixed(2)),
        var95Daily: Number((varStats.historicalVaR * 100).toFixed(2)),
        cvar95Daily: Number((varStats.cVaR * 100).toFixed(2)),
        wealthCurve,
        underwaterSeries: drawdowns.underwaterSeries
    };
}

/**
 * Ridge / Tikhonov regularization: adds lambda to the diagonal of a covariance matrix.
 * Ensures strict positive definiteness and invertibility when assets are collinear (e.g. STX40 vs CTOP50).
 * @param {number[][]} covMatrix - N x N covariance matrix
 * @param {number} [lambda=1e-4] - Regularization parameter
 * @returns {number[][]} Regularized covariance matrix
 */
export function regularizeCovarianceMatrix(covMatrix, lambda = 1e-4) {
    if (!Array.isArray(covMatrix) || covMatrix.length === 0) return [];
    return covMatrix.map((row, i) => {
        const newRow = [...row];
        newRow[i] = (newRow[i] || 0) + lambda;
        return newRow;
    });
}

/**
 * Ledoit-Wolf constant correlation target shrinkage:
 * Sigma_shrunk = delta * F + (1 - delta) * S
 * where F is the structured constant correlation target.
 * @param {number[][]} covMatrix - N x N sample covariance matrix
 * @param {number} [shrinkageIntensity=0.20] - Shrinkage parameter delta (0.0 to 1.0)
 * @returns {number[][]} Shrunk covariance matrix
 */
export function shrinkCovarianceMatrix(covMatrix, shrinkageIntensity = 0.20) {
    if (!Array.isArray(covMatrix) || covMatrix.length === 0) return [];
    const n = covMatrix.length;
    const delta = Math.max(0, Math.min(1, shrinkageIntensity));

    const vols = covMatrix.map((row, i) => Math.sqrt(Math.max(1e-10, row[i])));

    let sumCorr = 0;
    let corrCount = 0;
    for (let i = 0; i < n; i++) {
        for (let j = i + 1; j < n; j++) {
            const denom = vols[i] * vols[j];
            if (denom > 0) {
                sumCorr += ((covMatrix[i][j] || 0) / denom);
                corrCount++;
            }
        }
    }
    const avgCorr = corrCount > 0 ? (sumCorr / corrCount) : 1.0;

    const shrunk = Array.from({ length: n }, () => new Array(n).fill(0));
    for (let i = 0; i < n; i++) {
        for (let j = 0; j < n; j++) {
            if (i === j) {
                shrunk[i][j] = covMatrix[i][i];
            } else {
                const targetCov = avgCorr * vols[i] * vols[j];
                shrunk[i][j] = delta * targetCov + (1 - delta) * (covMatrix[i][j] || 0);
            }
        }
    }
    return shrunk;
}

/**
 * Calculates the Covariance Matrix for multiple return series
 * @param {number[][]} returnSeries - Array of N daily return series [returns_1, returns_2, ..., returns_N]
 * @param {boolean} [annualize=false] - Whether to scale by trading days
 * @param {number} [tradingDays=JSE_TRADING_DAYS_PER_YEAR] - Annualization factor (default: 250)
 * @param {Object} [options={}] - Optional shrinkage or regularization settings
 * @param {boolean} [options.shrinkage=false] - Whether to apply Ledoit-Wolf shrinkage
 * @param {number} [options.shrinkageIntensity=0.20] - Shrinkage intensity delta
 * @param {boolean} [options.regularize=false] - Whether to add diagonal ridge lambda
 * @param {number} [options.regularizeLambda=1e-4] - Diagonal ridge lambda
 * @returns {number[][]} N x N covariance matrix
 */
export function calculateCovarianceMatrix(returnSeries, annualize = false, tradingDays = JSE_TRADING_DAYS_PER_YEAR, options = {}) {
    if (!Array.isArray(returnSeries) || returnSeries.length === 0 || !Array.isArray(returnSeries[0])) {
        return [];
    }
    const n = returnSeries.length;
    const len = returnSeries[0].length;
    if (len < 2) return Array.from({ length: n }, () => new Array(n).fill(0));

    const means = new Float64Array(n);
    for (let i = 0; i < n; i++) {
        let sum = 0;
        const series = returnSeries[i];
        for (let t = 0; t < len; t++) {
            sum += series[t] || 0;
        }
        means[i] = sum / len;
    }

    const scale = annualize ? tradingDays / (len - 1) : 1 / (len - 1);
    const cov = Array.from({ length: n }, () => new Float64Array(n));

    for (let i = 0; i < n; i++) {
        const sI = returnSeries[i];
        const mI = means[i];
        for (let j = i; j < n; j++) {
            const sJ = returnSeries[j];
            const mJ = means[j];
            let covSum = 0;
            for (let t = 0; t < len; t++) {
                covSum += ((sI[t] || 0) - mI) * ((sJ[t] || 0) - mJ);
            }
            const val = covSum * scale;
            cov[i][j] = val;
            cov[j][i] = val;
        }
    }

    let result = cov.map(row => Array.from(row));

    if (options && (options.shrinkage || (typeof options.shrinkageIntensity === "number" && options.shrinkageIntensity > 0))) {
        const delta = typeof options.shrinkageIntensity === "number" ? options.shrinkageIntensity : 0.20;
        result = shrinkCovarianceMatrix(result, delta);
    }

    if (options && (options.regularize || (typeof options.regularizeLambda === "number" && options.regularizeLambda > 0))) {
        const lambda = typeof options.regularizeLambda === "number" ? options.regularizeLambda : 1e-4;
        result = regularizeCovarianceMatrix(result, lambda);
    }

    return result;
}

/**
 * Calculates Portfolio Variance from weights vector and covariance matrix
 * @param {number[]} weights - Vector of N asset weights (summing to 1.0)
 * @param {number[][]} covMatrix - N x N covariance matrix
 * @returns {number} Portfolio variance
 */
export function calculatePortfolioVariance(weights, covMatrix) {
    if (!Array.isArray(weights) || !Array.isArray(covMatrix) || weights.length === 0) return 0;
    const n = weights.length;
    let pVar = 0;
    for (let i = 0; i < n; i++) {
        const wI = weights[i] || 0;
        if (wI === 0) continue;
        for (let j = 0; j < n; j++) {
            const wJ = weights[j] || 0;
            if (wJ === 0) continue;
            pVar += wI * wJ * (covMatrix[i][j] || 0);
        }
    }
    return Math.max(0, pVar);
}
