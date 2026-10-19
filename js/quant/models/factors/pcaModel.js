/**
 * js/quant/models/factors/pcaModel.js
 * JSE ETF Intelligence Platform — Principal Component Analysis & Effective Dimensionality (Spec §64, §65, §66)
 *
 * Implements:
 * - Principal Component Analysis (PCA) on correlation or covariance matrices
 * - Eigenvalues and Eigenvectors (Factor Loadings)
 * - Explained Variance Ratios and Cumulative Explained Variance
 * - Effective Dimensionality: N_eff = (sum lambda_i)^2 / sum(lambda_i^2)
 * - Dominant Risk Driver diagnostic & Covariance Condition Number
 */

import { createQuantResult, MODEL_STATUS } from "../../core/resultStandard.js";
import { jacobiEigenvalues } from "../../core/matrix.js";

/**
 * Executes Principal Component Analysis and Effective Dimensionality diagnostic
 * @param {Object} inputs
 * @param {number[][]} [inputs.corrMatrix] - Correlation matrix (N x N)
 * @param {number[][]} [inputs.covMatrix] - Covariance matrix (N x N, used if corrMatrix not provided)
 * @param {string[]} [inputs.tickers] - Array of N asset tickers
 * @returns {Object} Standardized Quant Result
 */
export function runPCA(inputs) {
    const matrix = inputs?.corrMatrix || inputs?.covMatrix;
    const tickers = inputs?.tickers || [];

    if (!Array.isArray(matrix) || matrix.length < 2 || !Array.isArray(matrix[0]) || matrix.length !== matrix[0].length) {
        return createQuantResult({
            modelId: "factor.pca",
            status: MODEL_STATUS.INSUFFICIENT_DATA,
            warnings: ["At least 2 assets with a valid square matrix are required for PCA."]
        });
    }

    const n = matrix.length;
    const isCorrelation = !!inputs?.corrMatrix || Math.abs(matrix[0][0] - 1.0) < 1e-4;

    try {
        const { eigenvalues, eigenvectors } = jacobiEigenvalues(matrix);

        const totalVariance = eigenvalues.reduce((sum, val) => sum + val, 0);
        if (totalVariance <= 0) {
            return createQuantResult({
                modelId: "factor.pca",
                status: MODEL_STATUS.ERROR,
                warnings: ["Degenerate matrix: total variance is zero or negative."]
            });
        }

        const sumSquaredEigenvalues = eigenvalues.reduce((sum, val) => sum + val * val, 0);
        const effectiveDimensions = (totalVariance * totalVariance) / Math.max(1e-12, sumSquaredEigenvalues);

        // Compute explained variance ratios
        let cumVar = 0;
        const components = eigenvalues.map((lambda, idx) => {
            const ratio = lambda / totalVariance;
            cumVar += ratio;
            // Loadings for this component across assets (column idx of eigenvectors)
            const loadings = {};
            for (let r = 0; r < n; r++) {
                const ticker = tickers[r] || `Asset_${r + 1}`;
                loadings[ticker] = Number((eigenvectors[r][idx] || 0).toFixed(4));
            }

            return {
                componentIndex: idx + 1,
                eigenvalue: Number(lambda.toFixed(4)),
                explainedVarianceRatio: Number(ratio.toFixed(4)),
                cumulativeVarianceRatio: Number(cumVar.toFixed(4)),
                loadings
            };
        });

        const conditionNumber = eigenvalues[0] / Math.max(1e-12, eigenvalues[n - 1]);
        const dominantRiskShare = components[0].explainedVarianceRatio;

        const warnings = [];
        if (effectiveDimensions < n * 0.4) {
            warnings.push(
                `High factor concentration: ${n} held assets collapse to only ${effectiveDimensions.toFixed(1)} effective risk dimensions.`
            );
        }
        if (conditionNumber > 1000) {
            warnings.push(`Matrix is ill-conditioned (condition number ${conditionNumber.toFixed(0)} > 1000). Collinear assets detected.`);
        }

        return createQuantResult({
            modelId: "factor.pca",
            inputs: {
                assetCount: n,
                inputMatrixType: isCorrelation ? "correlation" : "covariance",
                tickers: tickers.length === n ? tickers : Array.from({ length: n }, (_, i) => `Asset_${i + 1}`)
            },
            outputs: {
                effectiveDimensions: Number(effectiveDimensions.toFixed(2)),
                totalVariance: Number(totalVariance.toFixed(4)),
                conditionNumber: Number(conditionNumber.toFixed(2)),
                dominantRiskShare: Number((dominantRiskShare * 100).toFixed(1)),
                components
            },
            metrics: {
                effectiveDimensions: Number(effectiveDimensions.toFixed(2)),
                dimensionRatio: Number((effectiveDimensions / n).toFixed(2)),
                pc1ExplainedVariance: Number((dominantRiskShare * 100).toFixed(1)),
                pc1To3ExplainedVariance: Number(((components[Math.min(2, n - 1)]?.cumulativeVarianceRatio || 1.0) * 100).toFixed(1)),
                isIllConditioned: conditionNumber > 1000
            },
            assumptions: {
                decompositionMethod: "Jacobi orthogonal transformation",
                dimensionFormula: "N_eff = (sum lambda_i)^2 / sum(lambda_i^2)"
            },
            warnings,
            methodology: "Spectral decomposition of the correlation/covariance matrix into orthogonal principal components and effective dimensionality."
        });
    } catch (err) {
        return createQuantResult({
            modelId: "factor.pca",
            status: MODEL_STATUS.ERROR,
            warnings: [`PCA execution failed: ${err.message}`]
        });
    }
}
