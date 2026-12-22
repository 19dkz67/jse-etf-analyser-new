/**
 * js/modules/rebalancingEngine.js
 * JSE ETF Intelligence Platform — Rebalancing Planner & Trade Engine
 *
 * Computes actionable buy/sell orders in ZAR and % to restore target allocations.
 * Includes:
 * - Strategy A: Full Rebalance (Buys + Sells)
 * - Strategy B: Cash-Flow / Deposit Rebalance (No-sell optimization to minimize CGT & STT)
 * - Institutional JSE Transaction Cost Model:
 *     - Brokerage: 0.25% (min R50)
 *     - Strate Fee: R11.58
 *     - JSE Clearing/Settlement: R5.45
 *     - Securities Transfer Tax (STT): 0.25% on share/ETF sales
 * - Copyable Broker Trade Order Slip
 * - Modal & widget renderers
 */

import { state } from "../core/state.js";
import { calculatePortfolioDrift } from "./portfolioDrift.js";

export const SA_FEE_SCHEDULE = {
    BROKERAGE_PCT: 0.0025,      // 0.25% standard JSE broker execution
    BROKERAGE_MIN_ZAR: 50.00,   // R50 minimum execution ticket
    STRATE_FEE_ZAR: 11.58,      // Strate settlement levy per transaction
    JSE_CLEARING_ZAR: 5.45,     // JSE settlement & insider trader levy
    STT_PCT_ON_SELLS: 0.0025    // 0.25% Securities Transfer Tax on sales
};

/**
 * Computes a detailed rebalancing plan.
 * @param {Object} targetAllocations - Map of { TICKER: targetWeightPct }
 * @param {Object} actualAllocations - Map of { TICKER: actualWeightPct }
 * @param {number} portfolioValueZar - Total current portfolio capital in ZAR (default: R100,000)
 * @returns {Object} Complete rebalancing order schedule and fee audit
 */
export function generateRebalancingPlan(targetAllocations, actualAllocations = null, portfolioValueZar = 100000) {
    const targets = targetAllocations || state?.customAllocations || {};
    const driftReport = calculatePortfolioDrift(targets, actualAllocations);

    if (driftReport.isEmpty) {
        return {
            isEmpty: true,
            trades: [],
            totalTradeVolumeZar: 0,
            totalEstimatedFeesZar: 0,
            depositRequiredZar: 0
        };
    }

    const value = Math.max(1000, parseFloat(portfolioValueZar) || 100000);
    const trades = [];
    let totalTradeVolumeZar = 0;
    let totalEstimatedFeesZar = 0;

    driftReport.items.forEach(item => {
        const currentVal = (item.actualPct / 100) * value;
        const targetVal = (item.targetPct / 100) * value;
        const diffZar = targetVal - currentVal;
        const absDiffZar = Math.abs(diffZar);

        let action = "HOLD";
        let actionColor = "var(--text-muted)";
        let actionBg = "rgba(255,255,255,0.05)";

        // Only generate trade if drift exceeds 0.5% or R250 to avoid frivolous micro-trades
        if (Math.abs(item.driftPct) > 0.5 && absDiffZar > 250) {
            if (diffZar > 0) {
                action = "BUY";
                actionColor = "#2ec282";
                actionBg = "rgba(46, 194, 130, 0.15)";
            } else {
                action = "SELL";
                actionColor = "#e55661";
                actionBg = "rgba(229, 86, 97, 0.15)";
            }
        }

        // Calculate transaction costs for this trade if active
        let feeEstimate = 0;
        if (action !== "HOLD") {
            const brokerage = Math.max(SA_FEE_SCHEDULE.BROKERAGE_MIN_ZAR, absDiffZar * SA_FEE_SCHEDULE.BROKERAGE_PCT);
            const levies = SA_FEE_SCHEDULE.STRATE_FEE_ZAR + SA_FEE_SCHEDULE.JSE_CLEARING_ZAR;
            const stt = action === "SELL" ? (absDiffZar * SA_FEE_SCHEDULE.STT_PCT_ON_SELLS) : 0;
            feeEstimate = brokerage + levies + stt;

            totalTradeVolumeZar += absDiffZar;
            totalEstimatedFeesZar += feeEstimate;
        }

        trades.push({
            ticker: item.ticker,
            name: item.name,
            currentPct: item.actualPct,
            targetPct: item.targetPct,
            currentValZar: currentVal,
            targetValZar: targetVal,
            action,
            actionColor,
            actionBg,
            diffZar,
            absDiffZar,
            feeEstimateZar: feeEstimate
        });
    });

    // Strategy B: Calculate Deposit-Only / Cash-Flow Rebalancing
    // Find highest ratio of (currentVal / targetPct) to see what portfolio scale would require NO selling
    let maxScaledCapital = value;
    trades.forEach(t => {
        if (t.targetPct > 0) {
            const impliedScale = (t.currentValZar / (t.targetPct / 100));
            if (impliedScale > maxScaledCapital) {
                maxScaledCapital = impliedScale;
            }
        }
    });
    const depositRequiredZar = Math.max(0, maxScaledCapital - value);

    const depositTrades = trades.map(t => {
        const requiredTargetVal = (t.targetPct / 100) * maxScaledCapital;
        const addZar = Math.max(0, requiredTargetVal - t.currentValZar);
        return {
            ticker: t.ticker,
            name: t.name,
            addZar,
            addPctOfDeposit: depositRequiredZar > 0 ? (addZar / depositRequiredZar) * 100 : 0
        };
    }).filter(t => t.addZar > 10);

    return {
        isEmpty: false,
        portfolioValueZar: value,
        trades,
        totalTradeVolumeZar,
        totalEstimatedFeesZar,
        feesPctOfVolume: totalTradeVolumeZar > 0 ? (totalEstimatedFeesZar / totalTradeVolumeZar) * 100 : 0,
        depositRequiredZar,
        depositTrades
    };
}

/**
 * Generates plain text trade order summary for copy-pasting to broker
 */
export function generateCopyableTradeSlip(rebalancePlan) {
    if (!rebalancePlan || rebalancePlan.isEmpty) return "No active rebalancing orders.";

    const dateStr = new Date().toISOString().split("T")[0];
    let slip = `=== JSE ETF REBALANCING ORDER SLIP ===\nDate: ${dateStr}\nPortfolio Capital: R ${rebalancePlan.portfolioValueZar.toLocaleString('en-ZA', { maximumFractionDigits: 0 })}\nEstimated Total Friction: R ${rebalancePlan.totalEstimatedFeesZar.toFixed(2)}\n\n`;

    const activeTrades = rebalancePlan.trades.filter(t => t.action !== "HOLD");
    if (activeTrades.length === 0) {
        slip += "Status: Portfolio is balanced. No trades required.\n";
    } else {
        activeTrades.forEach(t => {
            slip += `[${t.action}] ${t.ticker.padEnd(8)} Amount: R ${t.absDiffZar.toLocaleString('en-ZA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (Target: ${t.targetPct.toFixed(1)}%, Drift: ${t.action === 'BUY' ? '-' : '+'}${(Math.abs(t.currentPct - t.targetPct)).toFixed(1)}%)\n`;
        });
    }

    if (rebalancePlan.depositRequiredZar > 0) {
        slip += `\n--- OPTIONAL NO-SELL CASH-FLOW REBALANCE ---\n`;
        slip += `Inject New Deposit: R ${rebalancePlan.depositRequiredZar.toLocaleString('en-ZA', { maximumFractionDigits: 0 })}\n`;
        rebalancePlan.depositTrades.forEach(d => {
            slip += `Deposit to ${d.ticker.padEnd(8)}: R ${d.addZar.toLocaleString('en-ZA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (${d.addPctOfDeposit.toFixed(1)}% of deposit)\n`;
        });
    }

    slip += `\nGenerated by JSE ETF Intelligence Platform\n`;
    return slip;
}

/**
 * Opens the Interactive Rebalancing Planner Modal
 */
export function openRebalancingModal(targetAllocations = null, actualAllocations = null, portfolioValueZar = 100000) {
    let existing = document.getElementById("jse-rebalancing-modal");
    if (existing) existing.remove();

    const plan = generateRebalancingPlan(targetAllocations, actualAllocations, portfolioValueZar);

    const modal = document.createElement("div");
    modal.id = "jse-rebalancing-modal";
    modal.className = "platform-modal-backdrop";
    modal.style.cssText = `
        position: fixed; inset: 0; background: rgba(0,0,0,0.8); z-index: 10000;
        display: flex; align-items: center; justify-content: center; padding: 20px;
        backdrop-filter: blur(8px);
    `;

    const rowsHtml = plan.trades.map(t => `
        <tr style="border-bottom: 1px solid rgba(255,255,255,0.05); font-size: 11.5px;">
            <td style="padding: 10px 8px;">
                <span style="display: inline-block; padding: 3px 8px; border-radius: 4px; font-weight: 800; font-size: 10px; background: ${t.actionBg}; color: ${t.actionColor};">
                    ${t.action}
                </span>
            </td>
            <td style="padding: 10px 8px; font-weight: 700; color: var(--text-primary);">
                ${t.ticker}
            </td>
            <td style="padding: 10px 8px; text-align: right; color: var(--text-secondary);">
                ${t.currentPct.toFixed(1)}%
            </td>
            <td style="padding: 10px 8px; text-align: right; color: var(--accent); font-weight: 600;">
                ${t.targetPct.toFixed(1)}%
            </td>
            <td style="padding: 10px 8px; text-align: right; font-weight: 700; color: var(--text-primary);">
                R ${t.currentValZar.toLocaleString('en-ZA', { maximumFractionDigits: 0 })}
            </td>
            <td style="padding: 10px 8px; text-align: right; font-weight: 800; color: ${t.actionColor};">
                ${t.action === 'HOLD' ? '--' : 'R ' + t.absDiffZar.toLocaleString('en-ZA', { maximumFractionDigits: 0 })}
            </td>
            <td style="padding: 10px 8px; text-align: right; color: var(--text-muted); font-size: 10.5px;">
                ${t.feeEstimateZar > 0 ? 'R ' + t.feeEstimateZar.toFixed(2) : '--'}
            </td>
        </tr>
    `).join("");

    const depositRowsHtml = plan.depositTrades.map(d => `
        <div style="display: flex; justify-content: space-between; align-items: center; padding: 8px 10px; background: rgba(0,0,0,0.2); border-radius: 6px; margin-bottom: 6px; font-size: 11.5px;">
            <div>
                <strong style="color: var(--accent);">${d.ticker}</strong>
                <span style="font-size: 10px; color: var(--text-muted); margin-left: 6px;">${d.name}</span>
            </div>
            <div style="text-align: right;">
                <strong style="color: #2ec282;">+ R ${d.addZar.toLocaleString('en-ZA', { maximumFractionDigits: 0 })}</strong>
                <div style="font-size: 9.5px; color: var(--text-muted);">${d.addPctOfDeposit.toFixed(1)}% of deposit</div>
            </div>
        </div>
    `).join("");

    modal.innerHTML = `
        <div class="glass-box" style="width: 100%; max-width: 820px; max-height: 90vh; overflow-y: auto; border-radius: 14px; border: 1px solid var(--border-color); background: var(--bg-card); padding: 24px; box-shadow: 0 20px 50px rgba(0,0,0,0.7); position: relative;">
            <!-- Header -->
            <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 20px; border-bottom: 1px solid var(--border-color); padding-bottom: 14px;">
                <div>
                    <h2 style="margin: 0 0 4px 0; font-size: 18px; font-weight: 800; color: var(--text-primary); display: flex; align-items: center; gap: 8px;">
                        <i data-lucide="sliders" style="width: 20px; height: 20px; color: var(--accent);"></i>
                        Institutional Rebalancing Planner
                    </h2>
                    <p style="margin: 0; font-size: 11.5px; color: var(--text-muted);">
                        Deterministic trade scheduler, fee auditing, and tax-efficient cash-flow optimization
                    </p>
                </div>
                <button type="button" id="btn-close-rebalance-modal" style="background: none; border: none; color: var(--text-muted); cursor: pointer; padding: 4px;">
                    <i data-lucide="x" style="width: 20px; height: 20px;"></i>
                </button>
            </div>

            <!-- Capital Input & Fee Summary Bar -->
            <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 14px; padding: 14px 16px; background: rgba(0,0,0,0.25); border-radius: 10px; border: 1px solid var(--border-color); margin-bottom: 20px;">
                <div style="display: flex; align-items: center; gap: 10px;">
                    <label style="font-size: 11px; font-weight: 700; color: var(--text-secondary); text-transform: uppercase;">Portfolio Value (ZAR):</label>
                    <input type="number" id="reb-modal-cap-input" value="${plan.portfolioValueZar}" step="5000" min="1000" style="padding: 6px 10px; border-radius: 6px; border: 1px solid var(--border-color); background: rgba(255,255,255,0.05); color: #fff; font-weight: 700; font-size: 12px; width: 130px;">
                </div>
                <div style="display: flex; align-items: center; gap: 16px; font-size: 11px;">
                    <div>
                        <span style="color: var(--text-muted);">Trade Turnover:</span>
                        <strong style="color: var(--text-primary); margin-left: 4px;">R ${plan.totalTradeVolumeZar.toLocaleString('en-ZA', { maximumFractionDigits: 0 })}</strong>
                    </div>
                    <div>
                        <span style="color: var(--text-muted);">Est. JSE Fees:</span>
                        <strong style="color: #f59e0b; margin-left: 4px;">R ${plan.totalEstimatedFeesZar.toFixed(2)}</strong>
                    </div>
                </div>
            </div>

            <!-- Tab Switcher: Full Rebalance vs Cash-Flow Rebalance -->
            <div style="display: flex; gap: 8px; margin-bottom: 16px;">
                <button type="button" id="tab-btn-full-rebalance" class="active" style="padding: 8px 16px; border-radius: 8px; font-size: 12px; font-weight: 700; cursor: pointer; background: rgba(212, 168, 75, 0.15); border: 1px solid var(--accent); color: var(--accent);">
                    Mode A: Full Rebalance (Buy/Sell)
                </button>
                <button type="button" id="tab-btn-deposit-rebalance" style="padding: 8px 16px; border-radius: 8px; font-size: 12px; font-weight: 700; cursor: pointer; background: rgba(255, 255, 255, 0.04); border: 1px solid var(--border-color); color: var(--text-secondary);">
                    Mode B: Cash-Flow Deposit (No-Sell)
                </button>
            </div>

            <!-- Content Area A: Full Rebalance Table -->
            <div id="reb-view-full">
                <div style="overflow-x: auto; margin-bottom: 16px;">
                    <table style="width: 100%; border-collapse: collapse; text-align: left;">
                        <thead>
                            <tr style="border-bottom: 1px solid var(--border-color); font-size: 10px; color: var(--text-muted); text-transform: uppercase;">
                                <th style="padding: 8px;">Action</th>
                                <th style="padding: 8px;">Instrument</th>
                                <th style="padding: 8px; text-align: right;">Actual %</th>
                                <th style="padding: 8px; text-align: right;">Target %</th>
                                <th style="padding: 8px; text-align: right;">Current ZAR</th>
                                <th style="padding: 8px; text-align: right;">Trade ZAR</th>
                                <th style="padding: 8px; text-align: right;">Est. Fee</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${rowsHtml}
                        </tbody>
                    </table>
                </div>
            </div>

            <!-- Content Area B: Cash-Flow / Deposit Plan (hidden by default) -->
            <div id="reb-view-deposit" style="display: none; margin-bottom: 16px;">
                <div style="padding: 14px 16px; border-radius: 10px; background: rgba(46, 194, 130, 0.08); border-left: 3px solid #2ec282; margin-bottom: 16px;">
                    <div style="font-size: 13px; font-weight: 800; color: #2ec282; margin-bottom: 4px;">
                        Tax-Efficient Cash Injection Plan
                    </div>
                    <p style="margin: 0; font-size: 11.5px; color: var(--text-secondary); line-height: 1.4;">
                        Instead of selling overweight ETFs (which triggers JSE brokerage, STT, and Capital Gains Tax), you can restore your exact target weights by depositing fresh capital of <strong style="color: #fff;">R ${plan.depositRequiredZar.toLocaleString('en-ZA', { maximumFractionDigits: 0 })}</strong> allocated as follows:
                    </p>
                </div>
                ${depositRowsHtml || '<p style="font-size: 11px; color: var(--text-muted);">No deposits required. Portfolio is already balanced.</p>'}
            </div>

            <!-- Copyable Order Slip Footer -->
            <div style="display: flex; justify-content: space-between; align-items: center; padding-top: 16px; border-top: 1px solid var(--border-color); flex-wrap: wrap; gap: 10px;">
                <button type="button" id="btn-copy-trade-slip" style="padding: 8px 14px; font-size: 11.5px; font-weight: 700; border-radius: 6px; background: rgba(255, 255, 255, 0.05); border: 1px solid var(--border-color); color: var(--text-primary); cursor: pointer; display: flex; align-items: center; gap: 6px;">
                    <i data-lucide="copy" style="width: 14px; height: 14px;"></i> Copy Broker Trade Slip
                </button>
                <div style="font-size: 10px; color: var(--text-muted);">
                    Fees modeled on JSE standard retail rate schedule (0.25% min R50 + Strate/JSE levies).
                </div>
            </div>
        </div>
    `;

    document.body.appendChild(modal);
    if (window.lucide) window.lucide.createIcons();

    // Event listeners
    modal.querySelector("#btn-close-rebalance-modal")?.addEventListener("click", () => modal.remove());
    modal.addEventListener("click", (e) => {
        if (e.target === modal) modal.remove();
    });

    const fullTabBtn = modal.querySelector("#tab-btn-full-rebalance");
    const depTabBtn = modal.querySelector("#tab-btn-deposit-rebalance");
    const viewFull = modal.querySelector("#reb-view-full");
    const viewDep = modal.querySelector("#reb-view-deposit");

    fullTabBtn?.addEventListener("click", () => {
        fullTabBtn.style.background = "rgba(212, 168, 75, 0.15)";
        fullTabBtn.style.borderColor = "var(--accent)";
        fullTabBtn.style.color = "var(--accent)";

        depTabBtn.style.background = "rgba(255, 255, 255, 0.04)";
        depTabBtn.style.borderColor = "var(--border-color)";
        depTabBtn.style.color = "var(--text-secondary)";

        viewFull.style.display = "block";
        viewDep.style.display = "none";
    });

    depTabBtn?.addEventListener("click", () => {
        depTabBtn.style.background = "rgba(46, 194, 130, 0.15)";
        depTabBtn.style.borderColor = "#2ec282";
        depTabBtn.style.color = "#2ec282";

        fullTabBtn.style.background = "rgba(255, 255, 255, 0.04)";
        fullTabBtn.style.borderColor = "var(--border-color)";
        fullTabBtn.style.color = "var(--text-secondary)";

        viewDep.style.display = "block";
        viewFull.style.display = "none";
    });

    modal.querySelector("#reb-modal-cap-input")?.addEventListener("change", (e) => {
        const newVal = parseFloat(e.target.value) || 100000;
        openRebalancingModal(targetAllocations, actualAllocations, newVal);
    });

    modal.querySelector("#btn-copy-trade-slip")?.addEventListener("click", () => {
        const slip = generateCopyableTradeSlip(plan);
        navigator.clipboard.writeText(slip).then(() => {
            const btn = modal.querySelector("#btn-copy-trade-slip");
            if (btn) btn.innerHTML = `<i data-lucide="check" style="width: 14px; height: 14px; color: #2ec282;"></i> Copied!`;
            if (window.lucide) window.lucide.createIcons();
            setTimeout(() => {
                if (btn) btn.innerHTML = `<i data-lucide="copy" style="width: 14px; height: 14px;"></i> Copy Broker Trade Slip`;
                if (window.lucide) window.lucide.createIcons();
            }, 2500);
        });
    });
}

// Global browser scope binding
if (typeof window !== "undefined") {
    window.generateRebalancingPlan = generateRebalancingPlan;
    window.generateCopyableTradeSlip = generateCopyableTradeSlip;
    window.openRebalancingModal = openRebalancingModal;
}
