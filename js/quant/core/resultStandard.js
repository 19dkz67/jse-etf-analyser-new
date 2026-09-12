/**
 * js/quant/core/resultStandard.js
 * JSE ETF Intelligence Platform — Quant Result Standard (Spec §73)
 *
 * Enforces a rigorous, institutional output contract for every quantitative routine:
 * - Deterministic provenance & versioning
 * - Structured outputs, metrics, and assumptions
 * - Data quality grading & explicit numerical warnings
 * - Methodology description for transparency and FAIS compliance
 */

export const MODEL_STATUS = {
    SUCCESS: "success",
    WARNING: "warning",
    INSUFFICIENT_DATA: "insufficient_data",
    ERROR: "error"
};

export const DATA_CONFIDENCE = {
    HIGH: "HIGH",
    MEDIUM: "MEDIUM",
    LOW: "LOW"
};

/**
 * Factory for creating compliant Quant Result Standard objects
 * @param {Object} params
 * @param {string} params.modelId - Unique identifier (e.g. "risk.cvar", "opt.risk_parity")
 * @param {string} [params.modelVersion="1.0.0"] - Semantic model version
 * @param {string} [params.status=MODEL_STATUS.SUCCESS] - Model execution status
 * @param {Object} [params.inputs={}] - Validated input parameters
 * @param {Object} [params.outputs={}] - Core calculation outputs
 * @param {Object} [params.metrics={}] - Ancillary statistical metrics
 * @param {Object} [params.assumptions={}] - Explicit economic and mathematical assumptions
 * @param {string[]} [params.warnings=[]] - Numerical stability or sample size warnings
 * @param {Object} [params.dataQuality={}] - Coverage, observations, confidence level
 * @param {string} params.methodology - Clear description of calculation methodology
 * @returns {Object} Standardized Quant Result payload
 */
export function createQuantResult({
    modelId,
    modelVersion = "1.0.0",
    status = MODEL_STATUS.SUCCESS,
    inputs = {},
    outputs = {},
    metrics = {},
    assumptions = {},
    warnings = [],
    dataQuality = {},
    methodology = ""
}) {
    if (!modelId) {
        throw new Error("QuantResultStandard: 'modelId' is mandatory");
    }

    const coverage = dataQuality.coveragePct != null ? dataQuality.coveragePct : 100;
    const confidence = dataQuality.confidence || (coverage >= 95 ? DATA_CONFIDENCE.HIGH : coverage >= 70 ? DATA_CONFIDENCE.MEDIUM : DATA_CONFIDENCE.LOW);

    return {
        modelId,
        modelVersion,
        status,
        inputs: sanitizePayload(inputs),
        outputs: sanitizePayload(outputs),
        metrics: sanitizePayload(metrics),
        assumptions: {
            annualizationFactor: 250,
            tradingCalendar: "JSE (Johannesburg Stock Exchange)",
            riskFreeRateBaseline: "SARB 7.50% Cash/Repo",
            currency: "ZAR",
            ...assumptions
        },
        warnings: Array.isArray(warnings) ? [...warnings] : [],
        dataQuality: {
            coveragePct: coverage,
            missingObservations: dataQuality.missingObservations || 0,
            observations: dataQuality.observations || 0,
            confidence,
            dataSource: dataQuality.dataSource || "JSE Official Daily Closes"
        },
        methodology: methodology || "Deterministic quantitative financial calculation.",
        calculatedAt: new Date().toISOString()
    };
}

/**
 * Sanitizes numbers to avoid NaN or Infinity leaking into UI/API layers
 * @param {*} val 
 * @returns {*}
 */
function sanitizePayload(val) {
    if (val === null || val === undefined) return val;
    if (typeof val === "number") {
        if (isNaN(val)) return null;
        if (!isFinite(val)) return val > 0 ? Number.MAX_VALUE : -Number.MAX_VALUE;
        return val;
    }
    if (Array.isArray(val)) {
        return val.map(sanitizePayload);
    }
    if (typeof val === "object") {
        const out = {};
        for (const [k, v] of Object.entries(val)) {
            out[k] = sanitizePayload(v);
        }
        return out;
    }
    return val;
}
