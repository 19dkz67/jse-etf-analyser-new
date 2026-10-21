/**
 * tests/calcEngine.test.js
 * Verification test suite for JSE ETF Quantitative Calculation Engine
 */

import {
    calculateDailyReturns,
    calculateCagr,
    calculateVolatility,
    calculateDownsideDeviation,
    calculateSharpeRatio,
    calculateSortinoRatio,
    calculateBeta,
    calculateAlpha,
    calculateTrackingError,
    calculateTrackingDifference,
    calculateRSquared,
    calculateDrawdowns,
    calculateVaR,
    calculateRollingReturns,
    evaluatePortfolioPerformance,
    calculateCovarianceMatrix,
    calculatePortfolioVariance
} from '../js/core/calcEngine.js';

let passed = 0;
let failed = 0;

function assert(condition, message) {
    if (condition) {
        console.log(`  PASS: ${message}`);
        passed++;
    } else {
        console.error(`  FAIL: ${message}`);
        failed++;
    }
}

function assertClose(actual, expected, tolerance = 0.001, message = '') {
    const diff = Math.abs(actual - expected);
    assert(diff <= tolerance, `${message} (Expected ~${expected}, got ${actual})`);
}

console.log('--- Testing JSE Quantitative Calculation Engine ---');

// 1. Daily Returns & CAGR
const testPrices = [100, 105, 102, 110, 115];
const dReturns = calculateDailyReturns(testPrices);
assertClose(dReturns[0], 0.05, 0.0001, 'Day 1 return 100->105 is 5%');
assertClose(dReturns[1], -0.02857, 0.0001, 'Day 2 return 105->102 is -2.857%');
assertClose(calculateCagr(100, 200, 5), 0.1487, 0.001, 'CAGR: Doubling in 5 years is ~14.87%');

// 2. Volatility & Downside Deviation
const sampleReturns = [0.01, -0.02, 0.015, -0.005, 0.02, -0.01, 0.008];
const annVol = calculateVolatility(sampleReturns, 250);
assert(annVol > 0.15 && annVol < 0.35, 'Annualized volatility is in realistic equity range');

const downDev = calculateDownsideDeviation(sampleReturns, 0, 250);
assert(downDev > 0 && downDev <= annVol, 'Downside deviation is positive and <= total volatility');

// 3. Sharpe & Sortino Ratios
const sharpe = calculateSharpeRatio(0.15, 0.10, 0.075);
assertClose(sharpe, 0.75, 0.001, 'Sharpe ratio (15% ret, 10% vol, 7.5% rf) = 0.75');

const sortino = calculateSortinoRatio(0.15, 0.06, 0.075);
assertClose(sortino, 1.25, 0.001, 'Sortino ratio (15% ret, 6% downDev, 7.5% rf) = 1.25');

// 4. Beta & Alpha
const assetRets = [0.02, -0.01, 0.03, -0.02, 0.015];
const benchRets = [0.01, -0.005, 0.015, -0.01, 0.008];
const beta = calculateBeta(assetRets, benchRets);
assertClose(beta, 2.0, 0.05, 'Asset moving 2x benchmark has Beta ~2.0');

const alpha = calculateAlpha(0.20, 0.12, 1.0, 0.075);
assertClose(alpha, 0.08, 0.001, 'Alpha for 20% ret with beta 1.0 vs 12% bench = 8.0%');

// 5. Tracking Error & R-Squared
const te = calculateTrackingError(assetRets, benchRets, 250);
assert(te >= 0, 'Tracking error is non-negative');

const r2 = calculateRSquared(assetRets, benchRets);
assertClose(r2, 1.0, 0.01, 'Perfect linear scalar returns have R-squared ~1.0');

// 6. Drawdowns & Underwater Series
const ddPrices = [100, 110, 105, 90, 95, 115, 100];
const ddStats = calculateDrawdowns(ddPrices);
assertClose(ddStats.maxDrawdown, (110 - 90) / 110, 0.001, 'Max drawdown from 110 to 90 is 18.18%');
assertClose(ddStats.currentDrawdown, (115 - 100) / 115, 0.001, 'Current drawdown from 115 peak to 100 is 13.04%');
assert(ddStats.underwaterSeries.length === ddPrices.length, 'Underwater series matches price points length');

// 7. VaR & CVaR
const longReturns = Array.from({ length: 100 }, (_, i) => (i % 2 === 0 ? 0.01 : -0.015));
const varStats = calculateVaR(longReturns, 0.95);
assert(varStats.historicalVaR > 0, 'Historical VaR 95% is positive');
assert(varStats.cVaR >= varStats.historicalVaR, 'CVaR (Expected Shortfall) is >= VaR');

// 8. Rolling Returns
const longPrices = Array.from({ length: 500 }, (_, i) => 100 * Math.pow(1.0004, i));
const rolling = calculateRollingReturns(longPrices, 250);
assert(rolling.periodsCount === 250, 'Rolling 250-day windows on 500 points produces 250 periods');
assert(rolling.percentPositive === 100, 'Consistently growing asset has 100% positive rolling periods');

// 9. Portfolio Evaluation
const mockHistory = {
    "STX40": [100, 102, 101, 104, 106, 108],
    "SYG500": [50, 51, 52, 53, 54, 55],
    "GLD": [200, 202, 201, 203, 205, 207]
};
const pRes = evaluatePortfolioPerformance({ "STX40": 40, "SYG500": 40, "GLD": 20 }, mockHistory);
assert(pRes !== null, 'Portfolio performance object evaluated successfully');
assert(pRes.totalReturn > 0, 'Portfolio return is positive for ascending assets');
assert(pRes.wealthCurve[0] === 10000, 'Wealth curve starts at R10,000 baseline');

// 10. Covariance Matrix & Portfolio Variance
const s1 = [0.01, -0.01, 0.02, -0.005];
const s2 = [0.015, -0.008, 0.018, -0.003];
const covMat = calculateCovarianceMatrix([s1, s2]);
assert(covMat.length === 2 && covMat[0].length === 2, '2x2 Covariance matrix generated');
assert(covMat[0][0] > 0 && covMat[1][1] > 0, 'Asset variances on diagonal are positive');
assertClose(covMat[0][1], covMat[1][0], 0.00001, 'Covariance matrix is symmetric');

const pVar = calculatePortfolioVariance([0.6, 0.4], covMat);
assert(pVar > 0, 'Portfolio variance with positive weights is positive');

// Test Calmar Ratio
const { calculateCalmarRatio, regularizeCovarianceMatrix, shrinkCovarianceMatrix } = await import('../js/core/calcEngine.js');
const calmar = calculateCalmarRatio(0.15, -0.10);
assertClose(calmar, 1.5, 0.01, 'Calmar ratio (15% return / 10% max DD) is 1.5');

// Test Ridge Regularization
const regCov = regularizeCovarianceMatrix(covMat, 1e-4);
assertClose(regCov[0][0], covMat[0][0] + 1e-4, 1e-6, 'Ridge regularization adds lambda to diagonal');
assertClose(regCov[0][1], covMat[0][1], 1e-6, 'Ridge regularization preserves off-diagonal covariance');

// Test Ledoit-Wolf Shrinkage
const shrunkCov = shrinkCovarianceMatrix(covMat, 0.20);
assert(shrunkCov.length === 2 && shrunkCov[0].length === 2, 'Shrunk covariance matrix has correct dimensions');
assert(shrunkCov[0][0] === covMat[0][0], 'Diagonal variances preserved in constant-correlation shrinkage');

// Test Collinear Pair Covariance with Regularization
const s3Collinear = s1.map(v => v * 1.001); // near identical to s1 (rho > 0.999)
const collinearCov = calculateCovarianceMatrix([s1, s3Collinear], false, 250, { regularize: true, regularizeLambda: 1e-4 });
assert(collinearCov[0][0] > 0 && collinearCov[1][1] > 0, 'Collinear covariance with regularization has positive diagonals');
assert(collinearCov[0][0] !== collinearCov[0][1], 'Diagonal is strictly greater than off-diagonal preventing zero pivot');

console.log(`\nResults: ${passed} passed, ${failed} failed.`);
if (failed > 0) process.exit(1);
