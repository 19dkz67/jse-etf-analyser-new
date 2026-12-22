/**
 * js/modules/portfolioVersioning.js
 * JSE ETF Intelligence Platform — Institutional Portfolio Versioning & Diff Engine
 *
 * Implements Master Architecture Phase 4 (§4):
 * - Immutable portfolio snapshot versioning (v1.0, v1.1, v2.0)
 * - Quantitative constituent & risk profile diffing (weight deltas, fee deltas, risk deltas, Reg 28 deltas)
 * - Rollback and branching support
 * - Version tag and commit notes
 */

import { state } from "../core/state.js";

const PORTFOLIO_VERSIONS_KEY_PREFIX = "jse_portfolio_versions_";

/**
 * Gets the localStorage key for a portfolio's version history
 */
function getStorageKey(portfolioId) {
    const pid = portfolioId || state?.activeUserPortfolio?.id || "default_portfolio";
    return `${PORTFOLIO_VERSIONS_KEY_PREFIX}${pid}`;
}

/**
 * Retrieves all historical versions for a given portfolio
 * @param {string} [portfolioId]
 * @returns {Array<Object>} Sorted list of version snapshots (newest first)
 */
export function getPortfolioVersions(portfolioId = null) {
    try {
        const raw = localStorage.getItem(getStorageKey(portfolioId));
        const list = raw ? JSON.parse(raw) : [];
        return Array.isArray(list) ? list.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)) : [];
    } catch (e) {
        console.warn("[portfolioVersioning] Failed to retrieve versions:", e);
        return [];
    }
}

/**
 * Creates an immutable snapshot version of a portfolio
 * @param {Object} params
 * @param {string} [params.portfolioId] - Unique portfolio ID
 * @param {string} params.name - Portfolio name
 * @param {Object} params.allocations - Map of { TICKER: weightPct }
 * @param {string} [params.versionTag] - e.g. "v1.0", "v1.1", "Rebalance Q3"
 * @param {string} [params.commitMessage] - Description of why the changes were made
 * @param {string} [params.author] - User/analyst identifier
 * @param {number} [params.portfolioValue=100000] - Capital value in ZAR
 * @returns {Object} Newly created version snapshot
 */
export function createPortfolioVersion({
    portfolioId = null,
    name = "Core Strategy",
    allocations = {},
    versionTag = null,
    commitMessage = "Initial portfolio allocation",
    author = "Lead Analyst",
    portfolioValue = 100000
} = {}) {
    const pid = portfolioId || state?.activeUserPortfolio?.id || "default_portfolio";
    const existing = getPortfolioVersions(pid);

    // Calculate version numbering if not provided
    const nextMajor = existing.length === 0 ? 1 : Math.max(...existing.map(v => parseInt(v.versionNumber || 1))) + 1;
    const resolvedTag = versionTag || `v${nextMajor}.0`;

    // Filter valid allocations
    const sanitizedAllocs = {};
    let totalWeight = 0;
    Object.entries(allocations || {}).forEach(([ticker, w]) => {
        const weight = parseFloat(w);
        if (!isNaN(weight) && weight > 0) {
            sanitizedAllocs[ticker.toUpperCase().trim()] = weight;
            totalWeight += weight;
        }
    });

    const etfs = (state && Array.isArray(state.etfs) && state.etfs.length > 0) ? state.etfs : (globalThis.etfs || []);

    // Compute key metrics at snapshot time
    let weightedTer = 0;
    let weightedYield = 0;
    let offshorePct = 0;
    let equityPct = 0;
    let commodityPct = 0;

    Object.entries(sanitizedAllocs).forEach(([ticker, weight]) => {
        const norm = totalWeight > 0 ? (weight / totalWeight) * 100 : 0;
        const etf = etfs.find(e => (e.ticker || "").toUpperCase() === ticker) || {};
        const rawTer = typeof etf.ter === "number" ? etf.ter : parseFloat(etf.ter || 0.25);
        const ter = (rawTer > 0.05 ? rawTer / 100 : rawTer) * 100;
        const rawYield = typeof etf.yield === "number" ? etf.yield : parseFloat(etf.yield || 0);
        const yld = (rawYield > 0.15 ? rawYield / 100 : rawYield) * 100;

        weightedTer += (norm / 100) * ter;
        weightedYield += (norm / 100) * yld;

        const asset = (etf.assetClass || "").toLowerCase();
        const geo = (etf.geography || etf.geoFocus || "").toLowerCase();
        if (geo.includes("global") || geo.includes("world") || geo.includes("us") || ticker.includes("500") || ticker.includes("WDM")) {
            offshorePct += norm;
        }
        if (asset.includes("equity")) equityPct += norm;
        if (asset.includes("commodit") || ticker === "GLD") commodityPct += norm;
    });

    const snapshot = {
        id: `ver_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
        portfolioId: pid,
        versionNumber: nextMajor,
        versionTag: resolvedTag,
        name,
        commitMessage,
        author,
        portfolioValue: Number(portfolioValue) || 100000,
        createdAt: new Date().toISOString(),
        allocations: sanitizedAllocs,
        holdingCount: Object.keys(sanitizedAllocs).length,
        totalWeight: Number(totalWeight.toFixed(2)),
        metrics: {
            weightedTer: Number(weightedTer.toFixed(3)),
            weightedYield: Number(weightedYield.toFixed(2)),
            offshorePct: Number(offshorePct.toFixed(1)),
            equityPct: Number(equityPct.toFixed(1)),
            commodityPct: Number(commodityPct.toFixed(1)),
            isReg28Compliant: offshorePct <= 45.0 && equityPct <= 75.0 && commodityPct <= 10.0
        }
    };

    existing.unshift(snapshot);
    try {
        localStorage.setItem(getStorageKey(pid), JSON.stringify(existing));
    } catch (e) {
        console.warn("[portfolioVersioning] Failed to save version snapshot:", e);
    }

    return snapshot;
}

/**
 * Compares two historical versions and computes granular deltas
 * @param {Object} vOld - Baseline version
 * @param {Object} vNew - Target/comparison version
 * @returns {Object} Comprehensive delta diff
 */
export function comparePortfolioVersions(vOld, vNew) {
    if (!vOld || !vNew) {
        return { error: "Both baseline and target versions are required for comparison." };
    }

    const allocOld = vOld.allocations || {};
    const allocNew = vNew.allocations || {};
    const allTickers = Array.from(new Set([...Object.keys(allocOld), ...Object.keys(allocNew)])).sort();

    const constituentDeltas = allTickers.map(ticker => {
        const oldW = Number(allocOld[ticker] || 0);
        const newW = Number(allocNew[ticker] || 0);
        const delta = Number((newW - oldW).toFixed(2));
        let status = "UNCHANGED";
        if (oldW === 0 && newW > 0) status = "ADDED";
        else if (oldW > 0 && newW === 0) status = "REMOVED";
        else if (delta > 0) status = "INCREASED";
        else if (delta < 0) status = "DECREASED";

        return {
            ticker,
            oldWeight: oldW,
            newWeight: newW,
            delta,
            status
        };
    });

    const mOld = vOld.metrics || {};
    const mNew = vNew.metrics || {};

    const metricDeltas = {
        terDelta: Number(((mNew.weightedTer ?? 0) - (mOld.weightedTer ?? 0)).toFixed(3)),
        yieldDelta: Number(((mNew.weightedYield ?? 0) - (mOld.weightedYield ?? 0)).toFixed(2)),
        offshoreDelta: Number(((mNew.offshorePct ?? 0) - (mOld.offshorePct ?? 0)).toFixed(1)),
        equityDelta: Number(((mNew.equityPct ?? 0) - (mOld.equityPct ?? 0)).toFixed(1)),
        commodityDelta: Number(((mNew.commodityPct ?? 0) - (mOld.commodityPct ?? 0)).toFixed(1)),
        reg28StatusBefore: mOld.isReg28Compliant ?? true,
        reg28StatusAfter: mNew.isReg28Compliant ?? true
    };

    return {
        baselineVersion: vOld.versionTag,
        targetVersion: vNew.versionTag,
        baselineDate: vOld.createdAt,
        targetDate: vNew.createdAt,
        constituentDeltas,
        metricDeltas,
        summary: `Comparing ${vOld.versionTag} (${new Date(vOld.createdAt).toLocaleDateString()}) → ${vNew.versionTag} (${new Date(vNew.createdAt).toLocaleDateString()})`
    };
}

/**
 * Restores a historical snapshot into the active portfolio
 * @param {string} portfolioId
 * @param {string} versionId
 * @returns {Object} Restored version record
 */
export function restorePortfolioVersion(portfolioId, versionId) {
    const versions = getPortfolioVersions(portfolioId);
    const target = versions.find(v => v.id === versionId || v.versionTag === versionId);
    if (!target) {
        throw new Error(`Version '${versionId}' not found for portfolio '${portfolioId}'.`);
    }

    // Apply allocations to active state
    if (state) {
        state.customAllocations = { ...target.allocations };
        if (state.activeUserPortfolio) {
            state.activeUserPortfolio.name = target.name;
        }
    }

    return {
        success: true,
        restoredVersion: target.versionTag,
        allocations: { ...target.allocations },
        message: `Successfully restored portfolio to ${target.versionTag} (${target.commitMessage})`
    };
}

/**
 * Creates a new branched portfolio from a historical version
 * @param {string} portfolioId
 * @param {string} versionId
 * @param {string} newBranchName
 * @returns {Object} New portfolio descriptor
 */
export function branchPortfolioVersion(portfolioId, versionId, newBranchName) {
    const versions = getPortfolioVersions(portfolioId);
    const target = versions.find(v => v.id === versionId || v.versionTag === versionId);
    if (!target) {
        throw new Error(`Version '${versionId}' not found for portfolio '${portfolioId}'.`);
    }

    const newPid = `branch_${Date.now()}`;
    const branchName = newBranchName || `${target.name} (Fork from ${target.versionTag})`;

    // Create v1.0 in the branched portfolio
    const branchedVersion = createPortfolioVersion({
        portfolioId: newPid,
        name: branchName,
        allocations: target.allocations,
        versionTag: "v1.0-branch",
        commitMessage: `Branched from ${portfolioId} @ ${target.versionTag}`,
        author: "Forking User",
        portfolioValue: target.portfolioValue
    });

    return {
        success: true,
        newPortfolioId: newPid,
        portfolioName: branchName,
        branchedFrom: target.versionTag,
        snapshot: branchedVersion
    };
}

/**
 * Renders the interactive Version History & Comparison Modal
 */
export function openPortfolioVersionHistoryModal(portfolioId = null) {
    const modalId = "portfolio-version-history-modal";
    let modal = document.getElementById(modalId);
    if (modal) modal.remove();

    const pid = portfolioId || state?.activeUserPortfolio?.id || "default_portfolio";
    const versions = getPortfolioVersions(pid);

    modal = document.createElement("div");
    modal.id = modalId;
    modal.className = "platform-modal-backdrop";
    modal.style.cssText = `
        position: fixed; inset: 0; background: rgba(0,0,0,0.85); z-index: 10005;
        display: flex; align-items: center; justify-content: center; padding: 20px;
        backdrop-filter: blur(8px);
    `;

    const versionRows = versions.length > 0 ? versions.map((v, idx) => `
        <div style="display: flex; justify-content: space-between; align-items: center; padding: 12px 14px; background: rgba(255,255,255,0.03); border: 1px solid var(--border-color); border-radius: 8px; margin-bottom: 10px;">
            <div>
                <div style="display: flex; align-items: center; gap: 8px;">
                    <span style="padding: 2px 8px; border-radius: 4px; background: var(--accent); color: #000; font-size: 11px; font-weight: 800;">${v.versionTag}</span>
                    <strong style="font-size: 13px; color: var(--text-primary);">${v.commitMessage}</strong>
                </div>
                <div style="font-size: 11px; color: var(--text-muted); margin-top: 4px;">
                    Author: <strong>${v.author}</strong> • ${new Date(v.createdAt).toLocaleString()} • ${v.holdingCount} Assets • TER: ${v.metrics.weightedTer}% • Reg 28: ${v.metrics.isReg28Compliant ? '✅' : '⚠️'}
                </div>
            </div>
            <div style="display: flex; gap: 8px;">
                <button type="button" class="btn-restore-ver" data-id="${v.id}" style="padding: 5px 12px; font-size: 11px; font-weight: 700; border-radius: 4px; background: rgba(212, 168, 75,0.1); border: 1px solid var(--accent); color: var(--accent); cursor: pointer;">
                    Restore
                </button>
            </div>
        </div>
    `).join("") : `
        <div style="padding: 30px; text-align: center; color: var(--text-muted); font-size: 13px;">
            No historical snapshots recorded yet for this strategy.<br/>
            Click <strong>Commit Snapshot</strong> below to create your baseline v1.0 release.
        </div>
    `;

    modal.innerHTML = `
        <div class="glass-box" style="width: 100%; max-width: 720px; border-radius: 12px; border: 1px solid var(--border-color); background: var(--bg-card); padding: 24px; box-shadow: 0 20px 50px rgba(0,0,0,0.8);">
            <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid var(--border-color); padding-bottom: 12px; margin-bottom: 16px;">
                <div>
                    <span style="font-size: 10px; font-weight: 800; color: var(--accent); text-transform: uppercase; letter-spacing: 0.5px;">Institutional Audit &amp; Lineage</span>
                    <h3 style="margin: 4px 0 0 0; font-size: 18px; font-weight: 800; color: var(--text-primary);">Portfolio Version History</h3>
                </div>
                <button type="button" id="btn-close-ver-history" style="background: none; border: none; color: var(--text-muted); cursor: pointer; font-size: 20px;">✕</button>
            </div>

            <!-- Commit New Snapshot Bar -->
            <div style="padding: 12px 14px; border-radius: 8px; background: rgba(255,255,255,0.02); border: 1px solid var(--border-color); margin-bottom: 16px; display: flex; gap: 10px;">
                <input type="text" id="input-commit-msg" placeholder="Describe this portfolio rebalance / allocation release..." style="flex: 1; background: rgba(0,0,0,0.3); border: 1px solid var(--border-color); border-radius: 6px; padding: 8px 12px; color: var(--text-primary); font-size: 12px; outline: none;" />
                <button type="button" id="btn-commit-ver" style="padding: 8px 16px; border-radius: 6px; background: var(--accent-gradient); color: #000; font-size: 12px; font-weight: 700; border: none; cursor: pointer;">
                    Commit Snapshot
                </button>
            </div>

            <!-- Version Timeline List -->
            <div style="max-height: 380px; overflow-y: auto; padding-right: 4px;">
                ${versionRows}
            </div>
        </div>
    `;

    document.body.appendChild(modal);

    modal.querySelector("#btn-close-ver-history")?.addEventListener("click", () => modal.remove());
    modal.addEventListener("click", (e) => { if (e.target === modal) modal.remove(); });

    modal.querySelector("#btn-commit-ver")?.addEventListener("click", () => {
        const msg = modal.querySelector("#input-commit-msg")?.value?.trim() || "Manual Strategy Rebalance";
        createPortfolioVersion({
            portfolioId: pid,
            name: state?.activeUserPortfolio?.name || "Active Strategy",
            allocations: state?.customAllocations || { "STX40": 50, "SYG500": 30, "STXGVI": 20 },
            commitMessage: msg
        });
        openPortfolioVersionHistoryModal(pid);
    });

    modal.querySelectorAll(".btn-restore-ver").forEach(btn => {
        btn.addEventListener("click", () => {
            const vid = btn.dataset.id;
            try {
                restorePortfolioVersion(pid, vid);
                modal.remove();
                alert(`Portfolio successfully restored to ${vid}`);
                window.location.reload();
            } catch (err) {
                alert(err.message);
            }
        });
    });
}

// Global browser scope binding
if (typeof window !== "undefined") {
    window.createPortfolioVersion = createPortfolioVersion;
    window.getPortfolioVersions = getPortfolioVersions;
    window.comparePortfolioVersions = comparePortfolioVersions;
    window.restorePortfolioVersion = restorePortfolioVersion;
    window.branchPortfolioVersion = branchPortfolioVersion;
    window.openPortfolioVersionHistoryModal = openPortfolioVersionHistoryModal;
}
