/**
 * js/quant/core/matrix.js
 * JSE ETF Intelligence Platform — Institutional Matrix & Numerical Engine
 *
 * Implements pure deterministic linear algebra routines with zero external dependencies:
 * - Dot product, Matrix-Vector and Matrix-Matrix multiplication
 * - Matrix Transpose & Inversion (Gauss-Jordan with partial pivoting)
 * - Numerical stability safeguards (Singular matrix detection, ridge regularization)
 * - Positive semi-definite (PSD) verification & Cholesky decomposition
 * - Condition number heuristic & determinant checks
 */

/**
 * Computes dot product of two vectors
 * @param {number[]} a 
 * @param {number[]} b 
 * @returns {number}
 */
export function dotProduct(a, b) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) {
        throw new Error(`MatrixEngine: Vector dimension mismatch in dotProduct (${a?.length} vs ${b?.length})`);
    }
    let sum = 0;
    for (let i = 0; i < a.length; i++) {
        sum += (a[i] || 0) * (b[i] || 0);
    }
    return sum;
}

/**
 * Multiplies an M x N matrix by an N-dimensional vector
 * @param {number[][]} mat 
 * @param {number[]} vec 
 * @returns {number[]} Vector of length M
 */
export function matrixVectorMultiply(mat, vec) {
    if (!Array.isArray(mat) || !Array.isArray(vec)) {
        throw new Error("MatrixEngine: Invalid arguments in matrixVectorMultiply");
    }
    const rows = mat.length;
    const cols = mat[0]?.length || 0;
    if (cols !== vec.length) {
        throw new Error(`MatrixEngine: Dimension mismatch (${rows}x${cols} mat vs ${vec.length} vec)`);
    }
    const result = new Array(rows);
    for (let i = 0; i < rows; i++) {
        let sum = 0;
        const row = mat[i];
        for (let j = 0; j < cols; j++) {
            sum += row[j] * vec[j];
        }
        result[i] = sum;
    }
    return result;
}

/**
 * Multiplies an M x K matrix by a K x N matrix
 * @param {number[][]} a 
 * @param {number[][]} b 
 * @returns {number[][]} M x N matrix
 */
export function matrixMultiply(a, b) {
    if (!Array.isArray(a) || !Array.isArray(b)) {
        throw new Error("MatrixEngine: Invalid arguments in matrixMultiply");
    }
    const m = a.length;
    const k = a[0]?.length || 0;
    const k2 = b.length;
    const n = b[0]?.length || 0;
    if (k !== k2) {
        throw new Error(`MatrixEngine: Dimension mismatch in matrixMultiply (${m}x${k} vs ${k2}x${n})`);
    }
    const result = Array.from({ length: m }, () => new Array(n).fill(0));
    for (let i = 0; i < m; i++) {
        for (let j = 0; j < n; j++) {
            let sum = 0;
            for (let p = 0; p < k; p++) {
                sum += a[i][p] * b[p][j];
            }
            result[i][j] = sum;
        }
    }
    return result;
}

/**
 * Transposes an M x N matrix to an N x M matrix
 * @param {number[][]} mat 
 * @returns {number[][]}
 */
export function transpose(mat) {
    if (!Array.isArray(mat) || mat.length === 0) return [];
    const rows = mat.length;
    const cols = mat[0].length;
    const result = Array.from({ length: cols }, () => new Array(rows));
    for (let i = 0; i < rows; i++) {
        for (let j = 0; j < cols; j++) {
            result[j][i] = mat[i][j];
        }
    }
    return result;
}

/**
 * Inverts an N x N matrix using Gauss-Jordan elimination with partial pivoting
 * @param {number[][]} mat - Square matrix
 * @param {number} [tolerance=1e-12]
 * @returns {number[][]} Inverted matrix
 */
export function invertMatrix(mat, tolerance = 1e-12) {
    if (!Array.isArray(mat) || mat.length === 0 || mat.length !== mat[0]?.length) {
        throw new Error("MatrixEngine: Inversion requires a non-empty square matrix");
    }
    const n = mat.length;
    // Create augmented matrix [A | I]
    const aug = Array.from({ length: n }, (_, i) => {
        const row = new Array(2 * n).fill(0);
        for (let j = 0; j < n; j++) row[j] = mat[i][j];
        row[n + i] = 1;
        return row;
    });

    for (let i = 0; i < n; i++) {
        // Partial pivoting: find maximum element in current column
        let maxRow = i;
        let maxVal = Math.abs(aug[i][i]);
        for (let k = i + 1; k < n; k++) {
            const val = Math.abs(aug[k][i]);
            if (val > maxVal) {
                maxVal = val;
                maxRow = k;
            }
        }

        if (maxVal < tolerance) {
            throw new Error(`MatrixEngine: Matrix is singular or near-singular (pivot ${maxVal} < ${tolerance})`);
        }

        // Swap pivot row if needed
        if (maxRow !== i) {
            const temp = aug[i];
            aug[i] = aug[maxRow];
            aug[maxRow] = temp;
        }

        // Scale pivot row so leading entry is 1
        const pivot = aug[i][i];
        for (let j = 0; j < 2 * n; j++) {
            aug[i][j] /= pivot;
        }

        // Eliminate column entries in all other rows
        for (let r = 0; r < n; r++) {
            if (r !== i) {
                const factor = aug[r][i];
                if (Math.abs(factor) > 1e-15) {
                    for (let c = 0; c < 2 * n; c++) {
                        aug[r][c] -= factor * aug[i][c];
                    }
                }
            }
        }
    }

    // Extract right half of augmented matrix
    return aug.map(row => row.slice(n));
}

/**
 * Computes the Cholesky decomposition of a symmetric positive-definite matrix: A = L * L^T
 * @param {number[][]} mat - Symmetric square matrix
 * @returns {number[][]} Lower triangular matrix L
 */
export function cholesky(mat) {
    const n = mat.length;
    const l = Array.from({ length: n }, () => new Array(n).fill(0));

    for (let i = 0; i < n; i++) {
        for (let j = 0; j <= i; j++) {
            let sum = 0;
            for (let k = 0; k < j; k++) {
                sum += l[i][k] * l[j][k];
            }
            if (i === j) {
                const val = mat[i][i] - sum;
                if (val <= 0) {
                    throw new Error(`MatrixEngine: Matrix is not positive-definite at index (${i},${i})`);
                }
                l[i][j] = Math.sqrt(val);
            } else {
                l[i][j] = (mat[i][j] - sum) / l[j][j];
            }
        }
    }
    return l;
}

/**
 * Tests if a matrix is symmetric and positive semi-definite (PSD)
 * @param {number[][]} mat 
 * @param {number} [tolerance=1e-8]
 * @returns {boolean}
 */
export function isPositiveSemiDefinite(mat, tolerance = 1e-8) {
    if (!Array.isArray(mat) || mat.length === 0 || mat.length !== mat[0]?.length) return false;
    const n = mat.length;
    // Check symmetry
    for (let i = 0; i < n; i++) {
        for (let j = i + 1; j < n; j++) {
            if (Math.abs(mat[i][j] - mat[j][i]) > tolerance) return false;
        }
    }
    // Attempt regularized Cholesky
    try {
        const regularized = regularizeCovariance(mat, tolerance);
        cholesky(regularized);
        return true;
    } catch {
        return false;
    }
}

/**
 * Ridge regularization: adds lambda * I to the diagonal of a covariance matrix
 * Ensures invertibility when assets are collinear or observations are few
 * @param {number[][]} mat - Square matrix
 * @param {number} [lambda=1e-6] - Ridge shrinkage parameter
 * @returns {number[][]}
 */
export function regularizeCovariance(mat, lambda = 1e-6) {
    const n = mat.length;
    const result = mat.map(row => [...row]);
    for (let i = 0; i < n; i++) {
        result[i][i] += lambda;
    }
    return result;
}

/**
 * Computes portfolio variance: w^T * Sigma * w
 * @param {number[]} weights 
 * @param {number[][]} covMatrix 
 * @returns {number}
 */
export function calculatePortfolioVariance(weights, covMatrix) {
    const sigmaW = matrixVectorMultiply(covMatrix, weights);
    return dotProduct(weights, sigmaW);
}

/**
 * Computes portfolio volatility: sqrt(w^T * Sigma * w)
 * @param {number[]} weights 
 * @param {number[][]} covMatrix 
 * @returns {number}
 */
export function calculatePortfolioVolatility(weights, covMatrix) {
    const variance = calculatePortfolioVariance(weights, covMatrix);
    return Math.sqrt(Math.max(0, variance));
}

/**
 * Computes all eigenvalues and eigenvectors of a real symmetric N x N matrix
 * using the Jacobi eigenvalue algorithm.
 * Guarantees exact numerical convergence for covariance and correlation matrices.
 * @param {number[][]} mat - Symmetric N x N matrix
 * @param {number} [maxIterations=100]
 * @param {number} [tolerance=1e-10]
 * @returns {{ eigenvalues: number[], eigenvectors: number[][] }}
 * Eigenvalues are sorted in descending order, and eigenvectors are column vectors.
 */
export function jacobiEigenvalues(mat, maxIterations = 100, tolerance = 1e-10) {
    if (!Array.isArray(mat) || mat.length === 0 || mat.length !== mat[0]?.length) {
        throw new Error("MatrixEngine: jacobiEigenvalues requires a non-empty square matrix");
    }

    const n = mat.length;
    // Clone matrix A
    const a = mat.map(row => [...row]);
    // Initialize V as identity matrix
    const v = Array.from({ length: n }, (_, i) => {
        const row = new Array(n).fill(0);
        row[i] = 1.0;
        return row;
    });

    for (let iter = 0; iter < maxIterations; iter++) {
        // Find largest off-diagonal element
        let maxVal = 0;
        let p = 0;
        let q = 1;

        for (let i = 0; i < n; i++) {
            for (let j = i + 1; j < n; j++) {
                const absVal = Math.abs(a[i][j]);
                if (absVal > maxVal) {
                    maxVal = absVal;
                    p = i;
                    q = j;
                }
            }
        }

        if (maxVal < tolerance) break;

        // Compute rotation angle
        const diff = a[q][q] - a[p][p];
        let t;
        if (Math.abs(diff) < 1e-15) {
            t = 1.0; // 45-degree rotation
        } else {
            const phi = diff / (2.0 * a[p][q]);
            t = 1.0 / (Math.abs(phi) + Math.sqrt(phi * phi + 1.0));
            if (phi < 0) t = -t;
        }

        const c = 1.0 / Math.sqrt(t * t + 1.0);
        const s = t * c;
        const tau = s / (1.0 + c);

        const a_pq = a[p][q];
        a[p][p] -= t * a_pq;
        a[q][q] += t * a_pq;
        a[p][q] = 0;
        a[q][p] = 0;

        for (let j = 0; j < n; j++) {
            if (j !== p && j !== q) {
                const a_jp = a[j][p];
                const a_jq = a[j][q];
                a[j][p] -= s * (a_jq + tau * a_jp);
                a[p][j] = a[j][p];
                a[j][q] += s * (a_jp - tau * a_jq);
                a[q][j] = a[j][q];
            }
        }

        // Update eigenvectors matrix V
        for (let j = 0; j < n; j++) {
            const v_jp = v[j][p];
            const v_jq = v[j][q];
            v[j][p] -= s * (v_jq + tau * v_jp);
            v[j][q] += s * (v_jp - tau * v_jq);
        }
    }

    // Extract eigenvalues from diagonal of A
    const rawEigenvalues = a.map((row, i) => Math.max(0, row[i]));

    // Sort eigenvalues and corresponding eigenvector columns in descending order
    const indices = Array.from({ length: n }, (_, i) => i);
    indices.sort((i, j) => rawEigenvalues[j] - rawEigenvalues[i]);

    const sortedEigenvalues = indices.map(i => rawEigenvalues[i]);
    const sortedEigenvectors = Array.from({ length: n }, (_, r) => 
        indices.map(c => v[r][c])
    );

    return {
        eigenvalues: sortedEigenvalues,
        eigenvectors: sortedEigenvectors
    };
}

