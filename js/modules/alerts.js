/**
 * js/modules/alerts.js
 * JSE ETF Intelligence Platform — MVP Alerts Engine & Management Modal
 *
 * Implements:
 * 1. Price Alerts: Triggers when JSE ETF price crosses target thresholds (e.g. STX40 < R70.00).
 * 2. Portfolio Drift Alerts: Triggers when portfolio constituent or overall allocation drifts beyond target (e.g. drift > 5%).
 * 3. Alerts Modal: Interactive modal to view active alerts, review triggered notifications, and create new alerts.
 * 4. Alert Badge & Notification Sync with state.js.
 */

import { state, addUserAlert, removeUserAlert, toggleUserAlert, saveUserAlerts } from "../core/state.js";
import { calculatePortfolioDrift } from "./portfolioDrift.js";

/**
 * Evaluates all saved user alerts against current prices and portfolio drift.
 * @param {Array} etfsList - Optional custom ETF array (defaults to state.etfs)
 * @param {Object} allocations - Optional custom allocations (defaults to state.customAllocations)
 * @returns {Object} Evaluation summary: { triggered: Array, all: Array, triggeredCount: number, activeCount: number }
 */
export function checkUserAlerts(etfsList = null, allocations = null, actualAllocations = null) {
    const alerts = Array.isArray(state?.userAlerts) ? state.userAlerts : [];
    const etfs = etfsList || state?.etfs || [];
    const customAllocs = allocations || state?.customAllocations || {};
    const customActuals = actualAllocations || null;

    const triggered = [];
    let activeCount = 0;

    // Pre-calculate drift if there are active drift alerts
    let driftReport = null;
    const hasDriftAlerts = alerts.some(a => a.active && a.type === "drift");
    if (hasDriftAlerts) {
        driftReport = calculatePortfolioDrift(customAllocs, customActuals);
    }

    const updatedAlerts = alerts.map(alert => {
        if (!alert.active) return alert;
        activeCount++;

        let isTriggered = false;
        let currentValue = null;
        let triggerReason = "";

        if (alert.type === "price") {
            const etf = etfs.find(e => e.ticker === alert.ticker);
            if (etf) {
                currentValue = etf.price ?? etf.close ?? etf.nav ?? 0;
                if (alert.condition === "below" && currentValue <= alert.threshold) {
                    isTriggered = true;
                    triggerReason = `${alert.ticker} price (R ${currentValue.toFixed(2)}) is at or below target R ${alert.threshold.toFixed(2)}`;
                } else if (alert.condition === "above" && currentValue >= alert.threshold) {
                    isTriggered = true;
                    triggerReason = `${alert.ticker} price (R ${currentValue.toFixed(2)}) is at or above target R ${alert.threshold.toFixed(2)}`;
                }
            }
        } else if (alert.type === "drift") {
            if (driftReport && !driftReport.isEmpty) {
                if (alert.ticker && alert.ticker !== "PORTFOLIO" && alert.ticker !== "ANY") {
                    const item = driftReport.items.find(i => i.ticker === alert.ticker);
                    if (item) {
                        currentValue = Math.abs(item.driftPct);
                        if (currentValue >= alert.threshold) {
                            isTriggered = true;
                            triggerReason = `${alert.ticker} allocation drift (${item.driftPct > 0 ? '+' : ''}${item.driftPct.toFixed(1)}%) exceeds threshold ±${alert.threshold}%`;
                        }
                    }
                } else {
                    // Check max constituent drift across portfolio
                    currentValue = driftReport.maxDriftPct;
                    if (currentValue >= alert.threshold) {
                        isTriggered = true;
                        triggerReason = `Portfolio maximum drift (${currentValue.toFixed(1)}%) exceeds threshold ±${alert.threshold}%`;
                    }
                }
            }
        } else if (alert.type === "volatility") {
            const etf = etfs.find(e => e.ticker === alert.ticker);
            currentValue = etf ? (etf.volatility || 0) : 0;
            if (currentValue >= alert.threshold) {
                isTriggered = true;
                triggerReason = `${alert.ticker} annualized volatility (${currentValue.toFixed(1)}%) exceeds risk threshold ${alert.threshold}%`;
            }
        } else if (alert.type === "drawdown") {
            const etf = etfs.find(e => e.ticker === alert.ticker);
            currentValue = etf ? Math.abs(etf.drawdown ?? etf.maxDrawdown ?? 0) : 0;
            if (currentValue >= alert.threshold) {
                isTriggered = true;
                triggerReason = `${alert.ticker} drawdown (${currentValue.toFixed(1)}%) exceeds stop threshold ${alert.threshold}%`;
            }
        }

        if (isTriggered) {
            triggered.push({
                ...alert,
                currentValue,
                triggerReason,
                triggeredAt: new Date().toISOString()
            });
            return {
                ...alert,
                lastTriggeredAt: new Date().toISOString(),
                currentValue,
                triggerReason
            };
        }

        return alert;
    });

    // Update notification badges on DOM if present
    updateAlertBadge(triggered.length);

    return {
        triggered,
        all: updatedAlerts,
        triggeredCount: triggered.length,
        activeCount
    };
}

/**
 * Updates DOM alert badges across the navigation bar and command dock.
 */
export function updateAlertBadge(count = 0) {
    if (typeof document === "undefined") return;
    const badges = document.querySelectorAll(".alert-count-badge, #nav-alert-badge, #sens-alerts-badge, #sidebar-alert-badge");
    badges.forEach(badge => {
        if (count > 0) {
            badge.textContent = count > 9 ? "9+" : count;
            badge.style.display = "inline-flex";
        } else {
            badge.style.display = "none";
        }
    });
}

/**
 * Programmatically adds a price alert with convenient parameters.
 */
export function quickSetPriceAlert(ticker, condition = "below", threshold = 0, note = "") {
    if (!ticker) return null;
    const alert = addUserAlert({
        type: "price",
        ticker: ticker.toUpperCase(),
        condition: condition === "above" ? "above" : "below",
        threshold: parseFloat(threshold) || 0,
        note: note || `Alert when ${ticker} reaches R ${threshold}`
    });
    checkUserAlerts();
    return alert;
}

/**
 * Opens the central Alert Intelligence Modal.
 * @param {string|null} defaultTicker - Optional ticker to pre-select in Create form
 * @param {string} defaultType - 'price' or 'drift'
 */
export function openAlertsModal(defaultTicker = null, defaultType = "price") {
    const existingModal = document.getElementById("modal-user-alerts");
    if (existingModal) existingModal.remove();

    const etfs = state?.etfs || [];
    const checkResult = checkUserAlerts();
    const alerts = Array.isArray(state?.userAlerts) ? state.userAlerts : [];

    const modal = document.createElement("div");
    modal.id = "modal-user-alerts";
    modal.className = "modal-backdrop custom-analysis-modal";
    modal.style.cssText = `
        position: fixed; top: 0; left: 0; width: 100vw; height: 100vh;
        background: rgba(4, 8, 16, 0.85); backdrop-filter: blur(12px);
        display: flex; align-items: center; justify-content: center;
        z-index: 10000; padding: 20px; box-sizing: border-box;
    `;

    // Render alert items
    const renderAlertRows = () => {
        if (alerts.length === 0) {
            return `
                <div style="text-align: center; padding: 40px 20px; color: var(--text-muted);">
                    <div style="font-size: 32px; margin-bottom: 12px; opacity: 0.5;">🔔</div>
                    <div style="font-size: 14px; font-weight: 700; color: var(--text-primary); margin-bottom: 6px;">No Active Alerts</div>
                    <p style="font-size: 12px; max-width: 320px; margin: 0 auto 16px; line-height: 1.4;">
                        Create price target alerts for JSE ETFs or drift threshold warnings for your portfolio.
                    </p>
                    <button type="button" id="btn-switch-create-tab" style="padding: 8px 18px; font-size: 12px; font-weight: 700; border-radius: 6px; background: var(--accent); color: #000; border: none; cursor: pointer;">
                        Create First Alert
                    </button>
                </div>
            `;
        }

        return alerts.map(a => {
            const isTriggered = checkResult.triggered.some(t => t.id === a.id);
            const statusColor = !a.active ? "var(--text-muted)" : (isTriggered ? "#f59e0b" : "#2ec282");
            const statusBg = !a.active ? "rgba(255,255,255,0.05)" : (isTriggered ? "rgba(245, 158, 11, 0.15)" : "rgba(46, 194, 130, 0.12)");
            const statusLabel = !a.active ? "Paused" : (isTriggered ? "Triggered" : "Active");

            const etf = etfs.find(e => e.ticker === a.ticker);
            const currentPrice = etf ? (etf.price ?? etf.close ?? 0) : null;

            return `
                <div style="display: flex; align-items: center; justify-content: space-between; padding: 14px 16px; border-radius: 10px; background: rgba(255,255,255,0.03); border: 1px solid ${isTriggered ? 'rgba(245, 158, 11, 0.3)' : 'var(--border-color)'}; margin-bottom: 10px; flex-wrap: wrap; gap: 10px;">
                    <div style="display: flex; align-items: center; gap: 12px; min-width: 200px;">
                        <div style="width: 36px; height: 36px; border-radius: 8px; background: ${statusBg}; display: flex; align-items: center; justify-content: center; color: ${statusColor}; font-weight: 800; font-size: 13px;">
                            ${a.type === 'price' ? 'ZAR' : '±%'}
                        </div>
                        <div>
                            <div style="display: flex; align-items: center; gap: 8px;">
                                <strong style="font-size: 14px; color: #fff;">${a.ticker}</strong>
                                <span style="font-size: 10px; padding: 2px 7px; border-radius: 4px; background: ${statusBg}; color: ${statusColor}; font-weight: 700;">
                                    ${statusLabel}
                                </span>
                            </div>
                            <div style="font-size: 11.5px; color: var(--text-secondary); margin-top: 3px;">
                                ${a.type === 'price' 
                                    ? `Price ${a.condition === 'below' ? '≤' : '≥'} R ${Number(a.threshold).toFixed(2)}${currentPrice ? ` (Current: R ${currentPrice.toFixed(2)})` : ''}` 
                                    : `Drift exceeds ±${Number(a.threshold).toFixed(1)}%`}
                            </div>
                            ${a.note ? `<div style="font-size: 10.5px; color: var(--text-muted); margin-top: 2px;">Note: ${a.note}</div>` : ''}
                        </div>
                    </div>

                    <div style="display: flex; align-items: center; gap: 8px;">
                        <button type="button" class="btn-toggle-alert" data-id="${a.id}" title="${a.active ? 'Pause Alert' : 'Resume Alert'}" style="padding: 6px 12px; font-size: 11px; font-weight: 600; border-radius: 6px; background: rgba(255,255,255,0.06); border: 1px solid var(--border-color); color: var(--text-primary); cursor: pointer;">
                            ${a.active ? 'Pause' : 'Resume'}
                        </button>
                        <button type="button" class="btn-remove-alert" data-id="${a.id}" title="Delete Alert" style="padding: 6px 10px; font-size: 11px; font-weight: 600; border-radius: 6px; background: rgba(229, 86, 97, 0.12); border: 1px solid rgba(229, 86, 97, 0.3); color: #e55661; cursor: pointer;">
                            ✕
                        </button>
                    </div>
                </div>
            `;
        }).join("");
    };

    // ETF options for select dropdown
    const tickerOptions = etfs.map(e => `
        <option value="${e.ticker}" ${e.ticker === defaultTicker ? 'selected' : ''}>
            ${e.ticker} - ${e.name} (R ${(e.price ?? e.close ?? 0).toFixed(2)})
        </option>
    `).join("");

    modal.innerHTML = `
        <div class="modal-card glass-panel" style="width: 100%; max-width: 680px; max-height: 90vh; overflow-y: auto; background: var(--bg-card, #0e1524); border: 1px solid var(--border-color, rgba(255,255,255,0.1)); border-radius: 14px; padding: 24px; box-shadow: 0 25px 50px -12px rgba(0,0,0,0.7); position: relative;">
            
            <!-- Header -->
            <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 20px; border-bottom: 1px solid var(--border-color); padding-bottom: 14px;">
                <div>
                    <div style="display: flex; align-items: center; gap: 8px;">
                        <span style="font-size: 18px;">🔔</span>
                        <h2 style="font-size: 18px; font-weight: 800; color: #fff; margin: 0; letter-spacing: -0.02em;">
                            Market & Portfolio Alerts
                        </h2>
                    </div>
                    <p style="margin: 4px 0 0; font-size: 11.5px; color: var(--text-muted);">
                        Monitor JSE ETF price breakout thresholds and portfolio rebalancing drift corridors.
                    </p>
                </div>
                <button type="button" id="btn-close-alerts-modal" style="background: none; border: none; font-size: 20px; color: var(--text-muted); cursor: pointer; padding: 4px 8px; border-radius: 6px;">✕</button>
            </div>

            <!-- Tab Toggle -->
            <div style="display: flex; gap: 8px; margin-bottom: 20px; border-bottom: 1px solid var(--border-color); padding-bottom: 10px;">
                <button type="button" id="tab-btn-active-alerts" style="padding: 8px 16px; font-size: 12px; font-weight: 700; border-radius: 6px; background: rgba(212, 168, 75, 0.15); border: 1px solid var(--accent); color: var(--accent); cursor: pointer;">
                    Active Alerts (${alerts.length})
                </button>
                <button type="button" id="tab-btn-new-alert" style="padding: 8px 16px; font-size: 12px; font-weight: 700; border-radius: 6px; background: rgba(255, 255, 255, 0.04); border: 1px solid var(--border-color); color: var(--text-secondary); cursor: pointer;">
                    + Create New Alert
                </button>
            </div>

            <!-- View 1: Active Alerts List -->
            <div id="alerts-view-list" style="display: block;">
                <div id="alerts-rows-container">
                    ${renderAlertRows()}
                </div>
            </div>

            <!-- View 2: Create New Alert Form -->
            <div id="alerts-view-create" style="display: none;">
                <form id="form-create-user-alert" style="display: flex; flex-direction: column; gap: 14px;">
                    <div>
                        <label style="display: block; font-size: 11px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; margin-bottom: 6px;">Alert Type</label>
                        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 8px;">
                            <label style="display: flex; align-items: center; gap: 8px; padding: 10px 12px; border-radius: 8px; background: rgba(255,255,255,0.04); border: 1px solid var(--border-color); cursor: pointer; font-size: 11.5px; font-weight: 600;">
                                <input type="radio" name="alert-type-input" value="price" ${defaultType === 'price' ? 'checked' : ''}>
                                Price (ZAR)
                            </label>
                            <label style="display: flex; align-items: center; gap: 8px; padding: 10px 12px; border-radius: 8px; background: rgba(255,255,255,0.04); border: 1px solid var(--border-color); cursor: pointer; font-size: 11.5px; font-weight: 600;">
                                <input type="radio" name="alert-type-input" value="drift" ${defaultType === 'drift' ? 'checked' : ''}>
                                Drift (±%)
                            </label>
                            <label style="display: flex; align-items: center; gap: 8px; padding: 10px 12px; border-radius: 8px; background: rgba(255,255,255,0.04); border: 1px solid var(--border-color); cursor: pointer; font-size: 11.5px; font-weight: 600;">
                                <input type="radio" name="alert-type-input" value="volatility" ${defaultType === 'volatility' ? 'checked' : ''}>
                                Volatility (>%)
                            </label>
                            <label style="display: flex; align-items: center; gap: 8px; padding: 10px 12px; border-radius: 8px; background: rgba(255,255,255,0.04); border: 1px solid var(--border-color); cursor: pointer; font-size: 11.5px; font-weight: 600;">
                                <input type="radio" name="alert-type-input" value="drawdown" ${defaultType === 'drawdown' ? 'checked' : ''}>
                                Drawdown (>%)
                            </label>
                        </div>
                    </div>

                    <div id="field-ticker-select">
                        <label style="display: block; font-size: 11px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; margin-bottom: 6px;">Select Instrument</label>
                        <select id="input-alert-ticker" style="width: 100%; padding: 10px 12px; border-radius: 8px; background: rgba(0,0,0,0.3); border: 1px solid var(--border-color); color: #fff; font-size: 13px;">
                            ${tickerOptions}
                        </select>
                    </div>

                    <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px;">
                        <div>
                            <label style="display: block; font-size: 11px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; margin-bottom: 6px;">Condition</label>
                            <select id="input-alert-condition" style="width: 100%; padding: 10px 12px; border-radius: 8px; background: rgba(0,0,0,0.3); border: 1px solid var(--border-color); color: #fff; font-size: 13px;">
                                <option value="below">Price Drops Below (≤)</option>
                                <option value="above">Price Rises Above (≥)</option>
                            </select>
                        </div>
                        <div>
                            <label id="label-alert-threshold" style="display: block; font-size: 11px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; margin-bottom: 6px;">Target Threshold (ZAR)</label>
                            <input type="number" id="input-alert-threshold" step="0.01" min="0" placeholder="e.g. 70.00" style="width: 100%; padding: 10px 12px; border-radius: 8px; background: rgba(0,0,0,0.3); border: 1px solid var(--border-color); color: #fff; font-size: 13px; box-sizing: border-box;">
                        </div>
                    </div>

                    <div>
                        <label style="display: block; font-size: 11px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; margin-bottom: 6px;">Optional Note</label>
                        <input type="text" id="input-alert-note" placeholder="e.g. Rebalance opportunity / Dip buy" style="width: 100%; padding: 10px 12px; border-radius: 8px; background: rgba(0,0,0,0.3); border: 1px solid var(--border-color); color: #fff; font-size: 13px; box-sizing: border-box;">
                    </div>

                    <button type="submit" style="margin-top: 10px; padding: 12px; font-size: 13px; font-weight: 800; border-radius: 8px; background: var(--accent); color: #000; border: none; cursor: pointer; transition: opacity 0.2s;">
                        Set Alert Notification
                    </button>
                </form>
            </div>
        </div>
    `;

    document.body.appendChild(modal);

    // Wire modal navigation
    const closeBtn = modal.querySelector("#btn-close-alerts-modal");
    closeBtn?.addEventListener("click", () => modal.remove());
    modal.addEventListener("click", (e) => {
        if (e.target === modal) modal.remove();
    });

    const tabListBtn = modal.querySelector("#tab-btn-active-alerts");
    const tabNewBtn = modal.querySelector("#tab-btn-new-alert");
    const viewList = modal.querySelector("#alerts-view-list");
    const viewCreate = modal.querySelector("#alerts-view-create");

    const switchTab = (tab) => {
        if (tab === "create") {
            tabNewBtn.style.background = "rgba(212, 168, 75, 0.15)";
            tabNewBtn.style.borderColor = "var(--accent)";
            tabNewBtn.style.color = "var(--accent)";
            tabListBtn.style.background = "rgba(255, 255, 255, 0.04)";
            tabListBtn.style.borderColor = "var(--border-color)";
            tabListBtn.style.color = "var(--text-secondary)";
            viewList.style.display = "none";
            viewCreate.style.display = "block";
        } else {
            tabListBtn.style.background = "rgba(212, 168, 75, 0.15)";
            tabListBtn.style.borderColor = "var(--accent)";
            tabListBtn.style.color = "var(--accent)";
            tabNewBtn.style.background = "rgba(255, 255, 255, 0.04)";
            tabNewBtn.style.borderColor = "var(--border-color)";
            tabNewBtn.style.color = "var(--text-secondary)";
            viewList.style.display = "block";
            viewCreate.style.display = "none";
        }
    };

    tabListBtn?.addEventListener("click", () => switchTab("list"));
    tabNewBtn?.addEventListener("click", () => switchTab("create"));
    modal.querySelector("#btn-switch-create-tab")?.addEventListener("click", () => switchTab("create"));

    // Radio button changes (price vs drift)
    const typeRadios = modal.querySelectorAll('input[name="alert-type-input"]');
    const conditionSelect = modal.querySelector("#input-alert-condition");
    const thresholdLabel = modal.querySelector("#label-alert-threshold");
    const thresholdInput = modal.querySelector("#input-alert-threshold");

    typeRadios.forEach(radio => {
        radio.addEventListener("change", (e) => {
            const val = e.target.value;
            if (val === "drift") {
                conditionSelect.innerHTML = `<option value="drift_exceeds">Drift Exceeds Target (±%)</option>`;
                thresholdLabel.textContent = "Drift Threshold (±%)";
                thresholdInput.placeholder = "e.g. 5.0";
                thresholdInput.value = "5.0";
            } else if (val === "volatility") {
                conditionSelect.innerHTML = `<option value="above">Volatility Exceeds Target (≥%)</option>`;
                thresholdLabel.textContent = "Annualized Volatility (% p.a.)";
                thresholdInput.placeholder = "e.g. 18.0";
                thresholdInput.value = "18.0";
            } else if (val === "drawdown") {
                conditionSelect.innerHTML = `<option value="above">Drawdown Exceeds Target (≥%)</option>`;
                thresholdLabel.textContent = "Max Drawdown Breach (% from peak)";
                thresholdInput.placeholder = "e.g. 12.0";
                thresholdInput.value = "12.0";
            } else {
                conditionSelect.innerHTML = `
                    <option value="below">Price Drops Below (≤)</option>
                    <option value="above">Price Rises Above (≥)</option>
                `;
                thresholdLabel.textContent = "Target Threshold (ZAR)";
                thresholdInput.placeholder = "e.g. 70.00";
            }
        });
    });

    // Form submission
    const form = modal.querySelector("#form-create-user-alert");
    form?.addEventListener("submit", (e) => {
        e.preventDefault();
        const selectedType = modal.querySelector('input[name="alert-type-input"]:checked')?.value || "price";
        const ticker = modal.querySelector("#input-alert-ticker")?.value || "";
        const condition = modal.querySelector("#input-alert-condition")?.value || "below";
        const threshold = parseFloat(modal.querySelector("#input-alert-threshold")?.value);
        const note = modal.querySelector("#input-alert-note")?.value || "";

        if (isNaN(threshold) || threshold <= 0) {
            alert("Please enter a valid positive target threshold value.");
            return;
        }

        addUserAlert({
            type: selectedType,
            ticker,
            condition,
            threshold,
            note
        });

        // Re-render and switch to list tab
        modal.querySelector("#alerts-rows-container").innerHTML = renderAlertRows();
        tabListBtn.textContent = `Active Alerts (${state.userAlerts.length})`;
        switchTab("list");
        wireRowButtons();
    });

    const wireRowButtons = () => {
        modal.querySelectorAll(".btn-toggle-alert").forEach(btn => {
            btn.addEventListener("click", () => {
                const id = btn.getAttribute("data-id");
                toggleUserAlert(id);
                modal.querySelector("#alerts-rows-container").innerHTML = renderAlertRows();
                wireRowButtons();
            });
        });

        modal.querySelectorAll(".btn-remove-alert").forEach(btn => {
            btn.addEventListener("click", () => {
                const id = btn.getAttribute("data-id");
                removeUserAlert(id);
                modal.querySelector("#alerts-rows-container").innerHTML = renderAlertRows();
                tabListBtn.textContent = `Active Alerts (${state.userAlerts.length})`;
                wireRowButtons();
            });
        });
    };

    wireRowButtons();
}

// Bind globally for console and HTML event handlers
if (typeof window !== "undefined") {
    window.checkUserAlerts = checkUserAlerts;
    window.openAlertsModal = openAlertsModal;
    window.quickSetPriceAlert = quickSetPriceAlert;
    window.updateAlertBadge = updateAlertBadge;
}
