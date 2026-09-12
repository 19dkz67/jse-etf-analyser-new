/**
 * js/quant/core/orchestrator.js
 * JSE ETF Intelligence Platform — Quant Orchestrator & Calculation Cache (Spec §80, §81)
 *
 * Orchestrates multi-model execution pipelines without redundant recalculations:
 * - Computes daily return series once and reuses across Volatility, VaR, CVaR, Drawdowns
 * - Computes covariance matrix once and caches it for Portfolio Variance, MCR/CTR, and Optimizers
 * - In-memory deterministic cache with parameter hashing
 */

import { quantRegistry } from "./registry.js";

class QuantOrchestrator {
    constructor() {
        this.cache = new Map();
        this.maxCacheEntries = 500;
    }

    /**
     * Generates a deterministic cache key from parameters
     * @private
     */
    _createCacheKey(namespace, params) {
        try {
            const str = typeof params === "string" ? params : JSON.stringify(params, (key, value) => {
                // If it's a long numeric array, hash by length + first + last + sum
                if (Array.isArray(value) && value.length > 50 && typeof value[0] === "number") {
                    const sum = value.reduce((a, b) => a + b, 0);
                    return `arr_${value.length}_${value[0]}_${value[value.length - 1]}_${sum.toFixed(4)}`;
                }
                return value;
            });
            return `${namespace}:${str}`;
        } catch {
            return `${namespace}:${Date.now()}`;
        }
    }

    /**
     * Gets or computes a cached item
     * @param {string} namespace 
     * @param {*} params 
     * @param {Function} computeFn 
     * @returns {*}
     */
    getCachedOrCompute(namespace, params, computeFn) {
        const key = this._createCacheKey(namespace, params);
        if (this.cache.has(key)) {
            return this.cache.get(key);
        }

        const computed = computeFn();
        if (this.cache.size >= this.maxCacheEntries) {
            // Evict oldest entry
            const firstKey = this.cache.keys().next().value;
            this.cache.delete(firstKey);
        }
        this.cache.set(key, computed);
        return computed;
    }

    /**
     * Clears all cached calculation intermediates
     */
    clearCache() {
        this.cache.clear();
    }

    /**
     * Executes a comprehensive portfolio quantitative pipeline reusing intermediates
     * @param {Object} pipelineParams
     * @param {Array<{ ticker: string, weight: number, prices: number[] }>} pipelineParams.holdings
     * @param {number[]} [pipelineParams.benchmarkPrices]
     * @param {number} [pipelineParams.riskFreeRate=0.075]
     * @returns {Object} Structured bundle of all executed model outputs
     */
    runPortfolioPipeline({ holdings = [], benchmarkPrices = null, riskFreeRate = 0.075 }) {
        if (!holdings || holdings.length === 0) {
            return { error: "No holdings provided to portfolio pipeline" };
        }

        const weights = holdings.map(h => h.weight);
        const tickers = holdings.map(h => h.ticker);

        // 1. Calculate and cache return series for each holding
        const holdingReturns = holdings.map(h => {
            return this.getCachedOrCompute("returns", h.prices, () => {
                const res = quantRegistry.executeModel("perf.total_return", { prices: h.prices });
                return res.outputs?.returns || [];
            });
        });

        // 2. Compute Covariance Matrix once
        const covResult = this.getCachedOrCompute("covariance", { tickers, len: holdingReturns[0]?.length }, () => {
            return quantRegistry.executeModel("cov.sample", { returnSeries: holdingReturns, tickers });
        });

        const covMatrix = covResult.outputs?.covMatrix || [];

        // 3. Run Concentration metrics
        const concentration = quantRegistry.executeModel("port.concentration", { weights, tickers });

        // 4. Run Risk Contribution metrics (reusing covMatrix)
        const riskContrib = quantRegistry.executeModel("port.risk_contrib", {
            weights,
            covMatrix,
            tickers
        });

        // 5. Run Sharpe & Sortino ratios (reusing covMatrix / portfolio volatility)
        const portfolioVol = riskContrib.outputs?.portfolioVolatility || 0;
        const portfolioReturn = riskContrib.outputs?.portfolioReturn || 0;

        const sharpe = quantRegistry.executeModel("ratio.sharpe", {
            annualReturn: portfolioReturn,
            annualVolatility: portfolioVol,
            riskFreeRate
        });

        return {
            tickers,
            weights,
            covariance: covResult,
            concentration,
            riskContribution: riskContrib,
            sharpe,
            executedAt: new Date().toISOString()
        };
    }
}

export const quantOrchestrator = new QuantOrchestrator();
