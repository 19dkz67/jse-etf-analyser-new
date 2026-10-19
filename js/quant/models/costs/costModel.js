/**
 * js/quant/models/costs/costModel.js
 * JSE ETF Intelligence Platform — ETF Cost Analytics & Fee Drag Engine (Spec §57, §58)
 *
 * Evaluates weighted Total Expense Ratio (TER), fee drag in Rands,
 * cumulative multi-year lost returns, and net cost-adjusted performance.
 */

import { createQuantResult, MODEL_STATUS } from "../../core/resultStandard.js";

/**
 * Calculates weighted TER and cumulative fee drag
 * @param {Object} inputs
 * @param {Record<string, number>} inputs.allocations - Map of { ticker: weightPct }
 * @param {Array<{ ticker: string, ter: number }>} inputs.etfs - ETF metadata catalog
 * @param {number} [inputs.investmentAmount=100000] - Capital base in ZAR
 * @param {number} [inputs.horizonYears=10] - Projection horizon in years
 * @param {number} [inputs.grossReturn=0.10] - Expected nominal gross return
 * @returns {Object} QuantResultStandard
 */
export function runCostAnalytics(inputs) {
    const {
        allocations = {},
        etfs = [],
        investmentAmount = 100000,
        horizonYears = 10,
        grossReturn = 0.10
    } = inputs || {};

    // Normalize allocations (support object map or array of { ticker, weight })
    let allocMap = {};
    if (Array.isArray(allocations)) {
        allocations.forEach(item => {
            if (item && item.ticker) {
                allocMap[item.ticker] = item.weight !== undefined ? item.weight : item.allocation;
            }
        });
    } else if (allocations && typeof allocations === "object") {
        allocMap = { ...allocations };
    }

    // Browser context fallback if empty
    if (Object.keys(allocMap).length === 0 && typeof window !== "undefined" && window.allocations) {
        allocMap = { ...window.allocations };
    }

    const tickers = Object.keys(allocMap).filter(t => (Number(allocMap[t]) || 0) > 0);
    if (tickers.length === 0) {
        return createQuantResult({
            modelId: "cost.analytics",
            status: MODEL_STATUS.INSUFFICIENT_DATA,
            warnings: ["Allocations map must contain at least one positive weight"]
        });
    }

    // Resolve ETF metadata catalog (passed directly or via window.etfs)
    const catalog = (Array.isArray(etfs) && etfs.length > 0)
        ? etfs
        : (typeof window !== "undefined" && Array.isArray(window.etfs) ? window.etfs : []);

    const totalWeight = tickers.reduce((s, t) => s + (Number(allocMap[t]) || 0), 0) || 100;
    let weightedTer = 0;
    const constituentCosts = [];

    for (const ticker of tickers) {
        const normWeight = (Number(allocMap[ticker]) || 0) / totalWeight; // 0.0 to 1.0
        const etf = catalog.find(e => (e.ticker || '').toUpperCase() === ticker.toUpperCase()) || {};

        // Parse statutory TER: handles 0.15 (0.15%) or 0.0015 (0.15%)
        let terPct = 0.25; // default fallback 0.25%
        if (typeof etf.ter === "number") {
            terPct = (etf.ter > 0 && etf.ter < 0.01) ? etf.ter * 100 : etf.ter;
        } else if (etf.ter) {
            const parsed = parseFloat(etf.ter);
            if (!isNaN(parsed)) {
                terPct = (parsed > 0 && parsed < 0.01) ? parsed * 100 : parsed;
            }
        }

        weightedTer += normWeight * terPct;
        constituentCosts.push({
            ticker,
            weight: normWeight * 100,
            terPct,
            annualFeeRands: (normWeight * investmentAmount * (terPct / 100))
        });
    }

    const annualFeeDragRands = investmentAmount * (weightedTer / 100);
    const netReturn = grossReturn - (weightedTer / 100);

    // Multi-year compounding: Gross wealth vs Net wealth
    const grossWealth = investmentAmount * Math.pow(1 + grossReturn, horizonYears);
    const netWealth = investmentAmount * Math.pow(1 + netReturn, horizonYears);
    const cumulativeFeeDragRands = Math.max(0, grossWealth - netWealth);

    return createQuantResult({
        modelId: "cost.analytics",
        inputs: { investmentAmount, horizonYears, grossReturn, constituentCount: tickers.length },
        outputs: {
            weightedTerPercentage: weightedTer,
            annualFeeDragRands,
            netEstimatedReturn: netReturn,
            grossTerminalWealth: grossWealth,
            netTerminalWealth: netWealth,
            cumulativeFeeDragRands,
            constituentCosts
        },
        metrics: {
            feeEfficiencyRating: weightedTer <= 0.20 ? "ULTRA_LOW_COST" : weightedTer <= 0.40 ? "LOW_COST" : weightedTer <= 0.60 ? "MODERATE" : "HIGH_FEE_DRAG",
            costDragPercentageOfGrossGain: (grossWealth > investmentAmount) ? (cumulativeFeeDragRands / (grossWealth - investmentAmount)) * 100 : 0
        },
        methodology: "Calculates weighted Total Expense Ratio (TER) and multi-year compounded cost drag: V_gross(T) - V_net(T).",
        assumptions: { compoundingHorizonYears: horizonYears, grossNominalReturn: grossReturn }
    });
}
