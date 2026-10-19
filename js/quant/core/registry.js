/**
 * js/quant/core/registry.js
 * JSE ETF Intelligence Platform — Central Quantitative Model Registry (Spec §3, §79, §111, §113)
 *
 * Implements the single source of truth for all quantitative models:
 * - Tier classification: MVP, PHASE 2, PHASE 3, ADVANCED, RESEARCH, FUTURE
 * - Full metadata contract: assumptions, inputs, outputs, methodology, limitations
 * - Dynamic availability checking & input validation
 * - Directed model dependency graph
 * - Uniform model execution returning QuantResultStandard
 */

import { createQuantResult, MODEL_STATUS } from "./resultStandard.js";

export const MODEL_TIER = {
    MVP: "MVP",
    MVP_OPTIONAL: "MVP OPTIONAL",
    PHASE_2: "PHASE 2",
    PHASE_3: "PHASE 3",
    ADVANCED: "ADVANCED",
    RESEARCH: "RESEARCH",
    FUTURE: "FUTURE"
};

export const MODEL_LIFECYCLE = {
    PROPOSED: "PROPOSED",
    DEVELOPMENT: "DEVELOPMENT",
    VALIDATION: "VALIDATION",
    EXPERIMENTAL: "EXPERIMENTAL",
    PRODUCTION: "PRODUCTION",
    DEPRECATED: "DEPRECATED"
};

class QuantitativeModelRegistry {
    constructor() {
        this.models = new Map();
        this.runners = new Map();
    }

    /**
     * Registers a quantitative model into the central registry
     * @param {Object} metadata
     * @param {string} metadata.modelId - Unique ID (e.g. "risk.cvar")
     * @param {string} metadata.name - Display name
     * @param {string} metadata.category - Performance, Risk, Ratios, Portfolio, Covariance, Optimization, etc.
     * @param {string} [metadata.tier=MODEL_TIER.MVP]
     * @param {string} [metadata.status=MODEL_LIFECYCLE.PRODUCTION]
     * @param {string} metadata.description
     * @param {string[]} [metadata.requiredInputs=[]]
     * @param {string[]} [metadata.optionalInputs=[]]
     * @param {string[]} [metadata.outputMetrics=[]]
     * @param {string[]} [metadata.assumptions=[]]
     * @param {string} [metadata.dataRequirements=""]
     * @param {string} [metadata.methodology=""]
     * @param {string} [metadata.version="1.0.0"]
     * @param {string} [metadata.validationStatus="VERIFIED"]
     * @param {string} [metadata.numericalStabilityRequirements=""]
     * @param {string} [metadata.interpretation=""]
     * @param {string} [metadata.limitations=""]
     * @param {string[]} [metadata.dependencies=[]]
     * @param {Function} [runner=null] - Deterministic calculation function
     */
    registerModel(metadata, runner = null) {
        if (!metadata || !metadata.modelId) {
            throw new Error("ModelRegistry: Model ID is required for registration");
        }

        const modelEntry = {
            modelId: metadata.modelId,
            name: metadata.name || metadata.modelId,
            category: metadata.category || "general",
            tier: metadata.tier || MODEL_TIER.MVP,
            status: metadata.status || MODEL_LIFECYCLE.PRODUCTION,
            description: metadata.description || "",
            requiredInputs: metadata.requiredInputs || [],
            optionalInputs: metadata.optionalInputs || [],
            outputMetrics: metadata.outputMetrics || [],
            assumptions: metadata.assumptions || [],
            dataRequirements: metadata.dataRequirements || "Daily price return series",
            methodology: metadata.methodology || "",
            version: metadata.version || "1.0.0",
            validationStatus: metadata.validationStatus || "VERIFIED",
            numericalStabilityRequirements: metadata.numericalStabilityRequirements || "Non-zero variance, finite numbers",
            interpretation: metadata.interpretation || "",
            limitations: metadata.limitations || "",
            dependencies: metadata.dependencies || [],
            registeredAt: new Date().toISOString()
        };

        this.models.set(metadata.modelId, modelEntry);
        if (typeof runner === "function") {
            this.runners.set(metadata.modelId, runner);
        }
    }

    /**
     * Retrieves model metadata by ID
     * @param {string} modelId 
     * @returns {Object|null}
     */
    getModel(modelId) {
        return this.models.get(modelId) || null;
    }

    /**
     * Alias for getModel to retrieve complete model metadata
     * @param {string} modelId
     * @returns {Object|null}
     */
    getModelMetadata(modelId) {
        return this.getModel(modelId);
    }

    /**
     * Lists registered models with optional category, tier, or status filtering
     * @param {Object} [filter={}]
     * @returns {Object[]}
     */
    listModels(filter = {}) {
        let list = Array.from(this.models.values());
        if (filter.category) {
            list = list.filter(m => m.category.toLowerCase() === filter.category.toLowerCase());
        }
        if (filter.tier) {
            list = list.filter(m => m.tier === filter.tier);
        }
        if (filter.status) {
            list = list.filter(m => m.status === filter.status);
        }
        return list;
    }

    /**
     * Validates input payload against declared required inputs
     * @param {string} modelId 
     * @param {Object} inputs 
     * @returns {{ valid: boolean, missing: string[] }}
     */
    validateInputs(modelId, inputs = {}) {
        const model = this.getModel(modelId);
        if (!model) {
            return { valid: false, missing: [`Model ${modelId} not registered`] };
        }
        const missing = [];
        for (const req of model.requiredInputs) {
            if (inputs[req] === undefined || inputs[req] === null) {
                missing.push(req);
            }
        }
        return { valid: missing.length === 0, missing };
    }

    /**
     * Executes a registered model and guarantees a QuantResultStandard response
     * @param {string} modelId 
     * @param {Object} inputs 
     * @param {Object} [options={}] 
     * @returns {Object} QuantResultStandard
     */
    executeModel(modelId, inputs = {}, options = {}) {
        const model = this.getModel(modelId);
        if (!model) {
            return createQuantResult({
                modelId,
                status: MODEL_STATUS.ERROR,
                warnings: [`Model '${modelId}' is not registered in the Quantitative Model Registry`]
            });
        }

        const runner = this.runners.get(modelId);
        if (!runner) {
            return createQuantResult({
                modelId,
                status: MODEL_STATUS.INSUFFICIENT_DATA,
                warnings: [`Model '${modelId}' (${model.tier}) runner is not yet instantiated`]
            });
        }

        // Validate required inputs
        const validation = this.validateInputs(modelId, inputs);
        if (!validation.valid) {
            return createQuantResult({
                modelId,
                modelVersion: model.version,
                status: MODEL_STATUS.INSUFFICIENT_DATA,
                inputs,
                warnings: [`Missing required inputs: ${validation.missing.join(", ")}`],
                methodology: model.methodology
            });
        }

        try {
            const rawResult = runner(inputs, options);
            // If the runner already returned a standardized result, return it directly
            if (rawResult && rawResult.modelId && rawResult.calculatedAt) {
                return rawResult;
            }

            // Wrap raw result into standard envelope
            return createQuantResult({
                modelId,
                modelVersion: model.version,
                status: rawResult?.status || MODEL_STATUS.SUCCESS,
                inputs,
                outputs: rawResult?.outputs || rawResult || {},
                metrics: rawResult?.metrics || {},
                assumptions: rawResult?.assumptions || { declared: model.assumptions },
                warnings: rawResult?.warnings || [],
                dataQuality: rawResult?.dataQuality || {},
                methodology: model.methodology
            });
        } catch (err) {
            return createQuantResult({
                modelId,
                modelVersion: model.version,
                status: MODEL_STATUS.ERROR,
                inputs,
                warnings: [`Execution error: ${err.message}`],
                methodology: model.methodology
            });
        }
    }

    /**
     * Executes a registered quantitative model (ergonomic alias for executeModel)
     * @param {string} modelId 
     * @param {Object} [inputs={}] 
     * @param {Object} [options={}] 
     * @returns {Object} QuantResultStandard
     */
    run(modelId, inputs = {}, options = {}) {
        return this.executeModel(modelId, inputs, options);
    }


    /**
     * Traverses declared dependencies for a given model
     * @param {string} modelId 
     * @returns {string[]}
     */
    getDependencyGraph(modelId) {
        const visited = new Set();
        const traverse = (id) => {
            const m = this.getModel(id);
            if (!m || !Array.isArray(m.dependencies)) return;
            for (const dep of m.dependencies) {
                if (!visited.has(dep)) {
                    visited.add(dep);
                    traverse(dep);
                }
            }
        };
        traverse(modelId);
        return Array.from(visited);
    }
}

export const quantRegistry = new QuantitativeModelRegistry();
