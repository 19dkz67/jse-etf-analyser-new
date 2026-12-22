/**
 * js/modules/portfolioDrift.js
 * JSE ETF Intelligence Platform — Portfolio Drift Engine
 *
 * Monitors real-time and historical drift between target asset allocations
 * and actual portfolio market weights.
 *
 * Features:
 * - Target % vs Actual % vs Drift %
 * - User-configurable drift alert threshold (default: ±5.0%)
 * - Drift status tagging (🔴 Overweight, 🔵 Underweight, 🟢 Balanced)
 * - Portfolio Drift Score (0-100) & risk drift estimation
 * - Rebalance trigger alerts
 */

import { state } from "../core/state.js";

export const DEFAULT_DRIFT_THRESHOLD = 5.0; // 5.0% standard rebalancing band

/**
 * Computes allocation drift between target and actual weights.
 * @param {Object} targetAllocations - Map of { TICKER: targetWeightPct }
 * @param {Object} actualAllocations - Map of { TICKER: actualWeightPct } (optional, defaults to simulated price drifted weights or target)
 * @param {number} threshold - Drift tolerance percentage (default: 5.0%)
 * @returns {Object} Comprehensive drift report
 */
export function calculatePortfolioDrift(targetAllocations, actualAllocations = null, threshold = DEFAULT_DRIFT_THRESHOLD) {
    const targets = targetAllocations || state?.customAllocations || {};
    const tickers = Array.from(new Set([
        ...Object.keys(targets || {}),
        ...Object.keys(actualAllocations || {})
    ])).filter(t => (targets[t] || 0) > 0 || (actualAllocations && actualAllocations[t] > 0));

    if (tickers.length === 0) {
        return {
            isEmpty: true,
            driftScore: 100,
            hasDriftAlert: false,
            items: [],
            threshold,
            maxDrift: 0,
            totalAbsDrift: 0,
            statusText: "No active targets configured",
            statusColor: "var(--text-muted)"
        };
    }

    // If no actual allocations provided, generate realistic market drift based on recent 1Y ETF performance
    const allEtfs = (state && Array.isArray(state.etfs) && state.etfs.length > 0)
        ? state.etfs
        : (typeof window !== "undefined" && Array.isArray(window.etfs) && window.etfs.length > 0 ? window.etfs : (globalThis.etfs || []));

    let actuals = actualAllocations;
    if (!actuals) {
        actuals = simulateCurrentDriftFromPerformance(targets, allEtfs);
    }

    // Normalize target total and actual total
    const totalTarget = Object.values(targets).reduce((sum, w) => sum + (parseFloat(w) || 0), 0) || 100;
    const totalActual = Object.values(actuals).reduce((sum, w) => sum + (parseFloat(w) || 0), 0) || 100;

    let totalAbsDrift = 0;
    let maxDrift = 0;
    let hasDriftAlert = false;

    const items = tickers.map(ticker => {
        const rawTarget = parseFloat(targets[ticker]) || 0;
        const rawActual = parseFloat(actuals[ticker]) || 0;

        const targetPct = (rawTarget / totalTarget) * 100;
        const actualPct = (rawActual / totalActual) * 100;
        const driftPct = actualPct - targetPct;
        const absDrift = Math.abs(driftPct);

        totalAbsDrift += absDrift;
        if (absDrift > maxDrift) maxDrift = absDrift;

        let status = "balanced";
        let statusLabel = "Balanced";
        let statusColor = "#2ec282";
        let statusBg = "rgba(46, 194, 130, 0.1)";

        if (driftPct > threshold) {
            status = "overweight";
            statusLabel = "Overweight";
            statusColor = "#e55661";
            statusBg = "rgba(229, 86, 97, 0.12)";
            hasDriftAlert = true;
        } else if (driftPct < -threshold) {
            status = "underweight";
            statusLabel = "Underweight";
            statusColor = "#d4a84b";
            statusBg = "rgba(212, 168, 75, 0.12)";
            hasDriftAlert = true;
        }

        const etf = allEtfs.find(e => (e.ticker || "").toUpperCase() === ticker.toUpperCase());

        return {
            ticker,
            name: etf?.name || ticker,
            assetClass: etf?.assetClass || "ETF",
            targetPct,
            actualPct,
            driftPct,
            absDrift,
            status,
            statusLabel,
            statusColor,
            statusBg
        };
    }).sort((a, b) => b.absDrift - a.absDrift);

    // Calculate Portfolio Drift Score (0 - 100)
    // 0 drift = 100, each 1% total absolute drift reduces score by 3 points
    const driftScore = Math.max(0, Math.min(100, Math.round(100 - (totalAbsDrift * 2.5))));

    let statusText = "On Target";
    let statusColor = "#2ec282";
    if (driftScore < 60 || maxDrift > threshold * 1.5) {
        statusText = "Actionable Drift";
        statusColor = "#e55661";
    } else if (driftScore < 85 || maxDrift > threshold) {
        statusText = "Moderate Drift";
        statusColor = "#f59e0b";
    }

    return {
        isEmpty: false,
        driftScore,
        hasDriftAlert,
        isDrifted: hasDriftAlert,
        statusText,
        statusColor,
        threshold,
        maxDrift,
        maxDriftPct: maxDrift,
        totalAbsDrift,
        items
    };
}

/**
 * Simulates drift based on trailing 1-year performance of holdings
 */
function simulateCurrentDriftFromPerformance(targets, allEtfs) {
    const actuals = {};
    let totalSimulated = 0;

    Object.entries(targets).forEach(([ticker, weight]) => {
        const w = parseFloat(weight) || 0;
        if (w <= 0) return;

        const etf = allEtfs.find(e => (e.ticker || "").toUpperCase() === ticker.toUpperCase());
        // Use 1Y return if available to model organic price appreciation drift
        const ret1y = (etf && etf.return1y != null) ? parseFloat(etf.return1y) : 10.0;
        const driftFactor = 1 + (ret1y / 100);
        const driftedVal = w * driftFactor;

        actuals[ticker] = driftedVal;
        totalSimulated += driftedVal;
    });

    // Normalize to 100%
    if (totalSimulated > 0) {
        Object.keys(actuals).forEach(t => {
            actuals[t] = (actuals[t] / totalSimulated) * 100;
        });
    }

    return actuals;
}

/**
 * Renders the interactive Drift Monitor UI Card
 * @param {Object} driftReport - Output from calculatePortfolioDrift()
 * @returns {string} HTML string
 */
export function renderPortfolioDriftCard(driftReport) {
    if (!driftReport || driftReport.isEmpty) {
        return `
            <div class="glass-box" style="padding: 20px; text-align: center; border-radius: 12px;">
                <p style="margin: 0; font-size: 12px; color: var(--text-muted);">No portfolio targets configured to monitor drift.</p>
            </div>
        `;
    }

    const { driftScore, statusText, statusColor, hasDriftAlert, threshold, maxDrift, items } = driftReport;

    const rowsHtml = items.map(item => {
        const driftFormatted = (item.driftPct > 0 ? "+" : "") + item.driftPct.toFixed(1) + "%";
        return `
            <tr style="border-bottom: 1px solid rgba(255, 255, 255, 0.04); font-size: 11.5px;">
                <td style="padding: 10px 8px; font-weight: 700; color: var(--text-primary);">
                    <div style="display: flex; align-items: center; gap: 6px;">
                        <span>${item.ticker}</span>
                        <span style="font-size: 9.5px; color: var(--text-muted); font-weight: 400; max-width: 140px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">
                            ${item.name}
                        </span>
                    </div>
                </td>
                <td style="padding: 10px 8px; text-align: right; color: var(--text-secondary);">
                    ${item.targetPct.toFixed(1)}%
                </td>
                <td style="padding: 10px 8px; text-align: right; font-weight: 600; color: var(--text-primary);">
                    ${item.actualPct.toFixed(1)}%
                </td>
                <td style="padding: 10px 8px; text-align: right; font-weight: 800; color: ${item.statusColor};">
                    ${driftFormatted}
                </td>
                <td style="padding: 10px 8px; text-align: center;">
                    <span style="font-size: 9.5px; font-weight: 700; padding: 2px 8px; border-radius: 4px; background: ${item.statusBg}; color: ${item.statusColor}; text-transform: uppercase;">
                        ${item.statusLabel}
                    </span>
                </td>
            </tr>
        `;
    }).join("");

    return `
        <div class="glass-box" style="padding: 20px; border-radius: 12px; border: 1px solid var(--border-color); background: var(--bg-card);">
            <!-- Header -->
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 16px; flex-wrap: wrap; gap: 10px;">
                <div>
                    <h3 style="margin: 0 0 4px 0; font-size: 15px; font-weight: 800; color: var(--text-primary); display: flex; align-items: center; gap: 8px;">
                        <i data-lucide="git-branch" style="width: 18px; height: 18px; color: var(--accent);"></i>
                        Portfolio Drift Engine
                    </h3>
                    <p style="margin: 0; font-size: 11px; color: var(--text-muted);">
                        Target vs Actual asset weights with ±${threshold.toFixed(0)}% institutional rebalance band
                    </p>
                </div>
                <div style="display: flex; align-items: center; gap: 10px;">
                    <div style="text-align: right;">
                        <div style="font-size: 10px; color: var(--text-muted); text-transform: uppercase;">Drift Score</div>
                        <div style="font-size: 18px; font-weight: 800; color: ${statusColor};">
                            ${driftScore}/100
                        </div>
                    </div>
                    <span style="font-size: 11px; font-weight: 800; padding: 6px 12px; border-radius: 8px; background: rgba(0,0,0,0.25); border: 1px solid ${statusColor}; color: ${statusColor};">
                        ${statusText}
                    </span>
                </div>
            </div>

            <!-- Warning Notice if Drift Triggered -->
            ${hasDriftAlert ? `
                <div style="padding: 10px 14px; border-radius: 8px; margin-bottom: 14px; background: rgba(245, 158, 11, 0.08); border-left: 3px solid #f59e0b; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px;">
                    <div style="font-size: 11.5px; color: var(--text-primary);">
                        ⚠️ <strong>Rebalancing Band Breached:</strong> Maximum asset drift is <strong>${maxDrift.toFixed(1)}%</strong>, exceeding your ±${threshold.toFixed(0)}% tolerance.
                    </div>
                    <button type="button" onclick="if(window.openRebalancingModal) window.openRebalancingModal();" style="padding: 5px 10px; font-size: 11px; font-weight: 700; border-radius: 6px; background: rgba(212, 168, 75, 0.15); border: 1px solid var(--accent); color: var(--accent); cursor: pointer;">
                        Review Rebalancing Plan &rarr;
                    </button>
                </div>
            ` : `
                <div style="padding: 8px 12px; border-radius: 6px; margin-bottom: 14px; background: rgba(46, 194, 130, 0.06); border-left: 3px solid #2ec282; font-size: 11px; color: var(--text-secondary);">
                    ✅ All holdings are currently tracking within your ±${threshold.toFixed(0)}% target corridor. No mandatory rebalance required.
                </div>
            `}

            <!-- Drift Table -->
            <div style="overflow-x: auto;">
                <table style="width: 100%; border-collapse: collapse; text-align: left;">
                    <thead>
                        <tr style="border-bottom: 1px solid var(--border-color); font-size: 10px; color: var(--text-muted); text-transform: uppercase;">
                            <th style="padding: 8px;">ETF Instrument</th>
                            <th style="padding: 8px; text-align: right;">Target %</th>
                            <th style="padding: 8px; text-align: right;">Actual %</th>
                            <th style="padding: 8px; text-align: right;">Drift %</th>
                            <th style="padding: 8px; text-align: center;">Status</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${rowsHtml}
                    </tbody>
                </table>
            </div>
        </div>
    `;
}

// Global browser scope binding
if (typeof window !== "undefined") {
    window.calculatePortfolioDrift = calculatePortfolioDrift;
    window.renderPortfolioDriftCard = renderPortfolioDriftCard;
}
