/**
 * tests/quantMatrix.test.js
 * JSE ETF Intelligence Platform — Matrix & Numerical Engine Automated Test Suite
 */

import {
    dotProduct,
    matrixVectorMultiply,
    matrixMultiply,
    transpose,
    invertMatrix,
    cholesky,
    isPositiveSemiDefinite,
    regularizeCovariance,
    calculatePortfolioVariance,
    calculatePortfolioVolatility
} from "../js/quant/core/matrix.js";

function assert(condition, message) {
    if (!condition) {
        console.error(`  FAIL: ${message}`);
        throw new Error(message);
    }
    console.log(`  PASS: ${message}`);
}

function assertApprox(actual, expected, tol = 1e-4, message = "") {
    const diff = Math.abs(actual - expected);
    if (diff > tol) {
        console.error(`  FAIL: ${message} (Expected ~${expected}, got ${actual})`);
        throw new Error(`Expected ~${expected}, got ${actual}`);
    }
    console.log(`  PASS: ${message} (Expected ~${expected}, got ${actual})`);
}

console.log("================================================================================");
console.log("  JSE ETF QUANTITATIVE PLATFORM — MATRIX & NUMERICAL ENGINE TEST SUITE");
console.log("================================================================================\n");

let passed = 0;

try {
    // 1. Dot Product
    const a = [1, 2, 3];
    const b = [4, 5, 6];
    assertApprox(dotProduct(a, b), 32, 1e-6, "Dot product of [1,2,3] and [4,5,6] equals 32");
    passed++;

    // 2. Matrix-Vector Multiplication
    const matA = [
        [1, 2],
        [3, 4]
    ];
    const vecX = [5, 6];
    const mv = matrixVectorMultiply(matA, vecX);
    assertApprox(mv[0], 17, 1e-6, "Matrix-vector multiplication row 0 (1*5 + 2*6 = 17)");
    assertApprox(mv[1], 39, 1e-6, "Matrix-vector multiplication row 1 (3*5 + 4*6 = 39)");
    passed++;

    // 3. Matrix-Matrix Multiplication
    const matB = [
        [2, 0],
        [1, 2]
    ];
    const mm = matrixMultiply(matA, matB);
    // [ [1*2+2*1, 1*0+2*2], [3*2+4*1, 3*0+4*2] ] = [ [4, 4], [10, 8] ]
    assertApprox(mm[0][0], 4, 1e-6, "Matrix multiplication [0,0] equals 4");
    assertApprox(mm[0][1], 4, 1e-6, "Matrix multiplication [0,1] equals 4");
    assertApprox(mm[1][0], 10, 1e-6, "Matrix multiplication [1,0] equals 10");
    assertApprox(mm[1][1], 8, 1e-6, "Matrix multiplication [1,1] equals 8");
    passed++;

    // 4. Matrix Transpose
    const rect = [
        [1, 2, 3],
        [4, 5, 6]
    ];
    const t = transpose(rect);
    assert(t.length === 3 && t[0].length === 2, "Transpose 2x3 matrix produces 3x2 matrix");
    assert(t[2][0] === 3 && t[2][1] === 6, "Transpose entries align correctly");
    passed++;

    // 5. Matrix Inversion (Gauss-Jordan)
    const invA = invertMatrix(matA);
    // det(matA) = 1*4 - 2*3 = -2. inv = [ [-2, 1], [1.5, -0.5] ]
    assertApprox(invA[0][0], -2, 1e-6, "Inversion of [1,2; 3,4] at [0,0] is -2");
    assertApprox(invA[0][1], 1, 1e-6, "Inversion at [0,1] is 1");
    assertApprox(invA[1][0], 1.5, 1e-6, "Inversion at [1,0] is 1.5");
    assertApprox(invA[1][1], -0.5, 1e-6, "Inversion at [1,1] is -0.5");

    // Check identity A * A^-1 = I
    const ident = matrixMultiply(matA, invA);
    assertApprox(ident[0][0], 1, 1e-6, "A * A^-1 diagonal [0,0] is 1");
    assertApprox(ident[0][1], 0, 1e-6, "A * A^-1 off-diagonal [0,1] is 0");
    assertApprox(ident[1][0], 0, 1e-6, "A * A^-1 off-diagonal [1,0] is 0");
    assertApprox(ident[1][1], 1, 1e-6, "A * A^-1 diagonal [1,1] is 1");
    passed++;

    // 6. Cholesky Decomposition on Positive Definite Matrix
    const spd = [
        [4, 2],
        [2, 5]
    ];
    const L = cholesky(spd);
    // L = [ [2, 0], [1, 2] ]
    assertApprox(L[0][0], 2, 1e-6, "Cholesky L[0,0] is 2");
    assertApprox(L[1][0], 1, 1e-6, "Cholesky L[1,0] is 1");
    assertApprox(L[1][1], 2, 1e-6, "Cholesky L[1,1] is 2");
    passed++;

    // 7. Positive Semi-Definite (PSD) Verification
    assert(isPositiveSemiDefinite(spd), "Symmetric positive-definite matrix is confirmed PSD");
    const nonPsd = [
        [1, 5],
        [5, 1]
    ]; // det = 1 - 25 = -24 < 0
    assert(!isPositiveSemiDefinite(nonPsd), "Negative determinant matrix is flagged NOT PSD");
    passed++;

    // 8. Ridge Regularization
    const regularized = regularizeCovariance(spd, 0.05);
    assertApprox(regularized[0][0], 4.05, 1e-6, "Ridge regularizes diagonal entry by +lambda");
    assertApprox(regularized[0][1], 2.0, 1e-6, "Ridge leaves off-diagonal entries unchanged");
    passed++;

    // 9. Portfolio Variance & Volatility
    const cov = [
        [0.04, 0.01],
        [0.01, 0.09]
    ];
    const w = [0.6, 0.4];
    // Var = w1^2*s11 + 2*w1*w2*s12 + w2^2*s22
    // = 0.36*0.04 + 2*0.24*0.01 + 0.16*0.09 = 0.0144 + 0.0048 + 0.0144 = 0.0336
    const variance = calculatePortfolioVariance(w, cov);
    assertApprox(variance, 0.0336, 1e-6, "Portfolio variance calculation matches analytical formula (0.0336)");
    assertApprox(calculatePortfolioVolatility(w, cov), Math.sqrt(0.0336), 1e-6, "Portfolio volatility equals sqrt(variance)");
    passed++;

    console.log("\n================================================================================");
    console.log(`  MATRIX & NUMERICAL ENGINE RESULTS: ${passed} PASSED, 0 FAILED`);
    console.log("================================================================================\n");

} catch (err) {
    console.error(`Test execution halted: ${err.message}`);
    process.exit(1);
}
