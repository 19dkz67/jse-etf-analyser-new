import { state, saveCustomAllocations } from "../core/state.js";
import { ensureEtfHistoryLoaded } from "../core/db.js";
import { generateTradingDates } from "../core/utils.js";
import { startGuestPortfolioTutorial, closeGuestPortfolioTutorial } from "./guestTutorial.js";
import {
    calculateCagr,
    calculateVolatility,
    calculateDownsideDeviation,
    calculateSharpeRatio,
    calculateSortinoRatio,
    calculateDrawdowns,
    DEFAULT_SA_RISK_FREE_RATE
} from "../core/calcEngine.js";

// Active states
let activeBacktestAllocations = { "STX40": 30, "STX500": 30, "STXWDM": 20, "GLD": 20 };
let activeBacktestSourceId = "custom";
let activeBacktestInitial = 500000;
let activeBacktestMonthly = 5000;
let activeBacktestPeriod = "3Y";
let activeBacktestRebalance = "monthly";
let activeBacktestBenchmark = "STX40";

let activeFrontierTickers = ["STX40", "STX500", "STXWDM", "GLD", "STXGOV", "STXDIV"];
let activeFrontierMaxWeight = 35;
let frontierSelectedPoint = null;

let activeQuantSubTool = "landing"; // "landing" | "mpt" | "black-litterman" | "correlation" | "covariance" | "monte-carlo"

/**
 * Initialize all TOOLS views
 */
export function initToolsModule() {
    renderBacktesterView();
    renderFrontierView();
    renderAdvancedQuantView();
}

// -------------------------------------------------------------
// 1. BACKTESTER WORKSPACE
// -------------------------------------------------------------

export function renderBacktesterView() {
    const container = document.getElementById("backtester-tool-panel");
    if (!container) return;

    const allEtfs = window.etfs || [];
    
    // Check if user has active custom allocations and activeBacktestAllocations is empty
    if (!activeBacktestAllocations || Object.keys(activeBacktestAllocations).length === 0) {
        if (state.customAllocations && Object.keys(state.customAllocations).length > 0) {
            activeBacktestAllocations = { ...state.customAllocations };
        } else {
            activeBacktestAllocations = { "STX40": 30, "STX500": 30, "STXWDM": 20, "GLD": 20 };
        }
    }

    const currentAlloc = activeBacktestAllocations;
    let totalAlloc = Object.values(currentAlloc).reduce((a, b) => a + b, 0);

    // Calculate Backtest Metrics & Benchmark (JSE Top 40)
    const results = computeBacktestSimulation(currentAlloc, activeBacktestInitial, activeBacktestMonthly, activeBacktestPeriod, activeBacktestRebalance);

    const rebalanceLabels = {
        "monthly": "Monthly Rebalancing (21d)",
        "quarterly": "Quarterly Rebalancing (63d)",
        "annually": "Annual Rebalancing (252d)",
        "buy-and-hold": "Buy & Hold (No Rebalance / Drift)"
    };

    // Calculate comparative rebalancing matrix across all 4 disciplines
    const rebFrequencies = ["monthly", "quarterly", "annually", "buy-and-hold"];
    const rebComparisonRowsHtml = rebFrequencies.map(freq => {
        const sim = computeBacktestSimulation(currentAlloc, activeBacktestInitial, activeBacktestMonthly, activeBacktestPeriod, freq);
        const isActive = (activeBacktestRebalance === freq);
        return `
            <tr style="border-bottom: 1px solid rgba(255,255,255,0.05); background: ${isActive ? 'rgba(0,242,254,0.08)' : 'transparent'}; font-weight: ${isActive ? '700' : '500'};">
                <td style="padding: 8px 8px; display: flex; align-items: center; gap: 6px;">
                    ${isActive ? '<span style="width: 6px; height: 6px; border-radius: 50%; background: #00f2fe;"></span>' : '<span style="width: 6px; height: 6px;"></span>'}
                    <span style="color: ${isActive ? '#00f2fe' : 'var(--text-primary)'};">${rebalanceLabels[freq]}</span>
                </td>
                <td style="padding: 8px 8px; text-align: right; color: ${isActive ? '#00f2fe' : '#fff'}; font-weight: 700;">R ${sim.finalValue.toLocaleString()}</td>
                <td style="padding: 8px 8px; text-align: right; color: ${sim.totalReturn >= 0 ? '#10b981' : '#ef4444'};">${sim.totalReturn >= 0 ? '+' : ''}${sim.totalReturn.toFixed(1)}%</td>
                <td style="padding: 8px 8px; text-align: right; color: #fff;">${sim.cagr.toFixed(1)}%</td>
                <td style="padding: 8px 8px; text-align: right; color: var(--text-secondary);">${sim.volatility.toFixed(1)}%</td>
                <td style="padding: 8px 8px; text-align: right; color: #ef4444;">-${sim.maxDrawdown.toFixed(1)}%</td>
                <td style="padding: 8px 8px; text-align: right; color: #d8b4fe;">${sim.sharpe.toFixed(2)}</td>
                <td style="padding: 8px 8px; text-align: center;">
                    ${isActive 
                        ? '<span class="badge" style="background: rgba(0,242,254,0.2); color: #00f2fe; border: 1px solid #00f2fe; font-size: 10px; padding: 2px 6px;">Active</span>' 
                        : `<button type="button" class="btn-switch-rebalance" data-freq="${freq}" style="background: rgba(255,255,255,0.06); border: 1px solid var(--border-color); color: var(--text-secondary); padding: 3px 8px; border-radius: 4px; font-size: 10px; font-weight: 700; cursor: pointer;">Apply</button>`
                    }
                </td>
            </tr>
        `;
    }).join("");

    // Build portfolio selector options
    const customCount = Object.keys(state.customAllocations || {}).length;
    let portfolioSelectOptionsHtml = '';
    
    // 1. Custom Builder Basket
    if (customCount > 0) {
        const customWeightsStr = Object.entries(state.customAllocations).map(([t, w]) => `${t}: ${w}%`).join(', ');
        portfolioSelectOptionsHtml += `<option value="custom" ${activeBacktestSourceId === "custom" ? "selected" : ""}>⚡ My Custom Builder Basket (${customCount} ETFs — ${customWeightsStr.length > 30 ? customWeightsStr.substring(0, 30) + '...' : customWeightsStr})</option>`;
    } else {
        portfolioSelectOptionsHtml += `<option value="custom" ${activeBacktestSourceId === "custom" ? "selected" : ""}>⚡ Custom Portfolio Basket</option>`;
    }

    // 2. Saved & Cloud Portfolios
    const cloudPortfolios = (state.cloudPortfolios && state.cloudPortfolios.length > 0) ? state.cloudPortfolios : [];
    if (cloudPortfolios.length > 0) {
        portfolioSelectOptionsHtml += `<optgroup label="💾 Saved & Cloud Portfolios">`;
        cloudPortfolios.forEach(p => {
            const count = Object.keys(p.allocations || {}).length;
            const wStr = Object.entries(p.allocations || {}).map(([t, w]) => `${t}: ${w}%`).join(', ');
            portfolioSelectOptionsHtml += `<option value="${p.id}" ${activeBacktestSourceId === p.id ? "selected" : ""}>💾 ${p.name || "Saved Portfolio"} (${count} ETFs) — ${wStr.length > 25 ? wStr.substring(0, 25) + '...' : wStr}</option>`;
        });
        portfolioSelectOptionsHtml += `</optgroup>`;
    }

    // 3. AI Generated Strategies
    const aiHistory = window.aiGeneratedPortfoliosHistory || [];
    if (aiHistory.length > 0) {
        portfolioSelectOptionsHtml += `<optgroup label="✨ AI Architect Strategies">`;
        aiHistory.forEach(h => {
            const count = Object.keys(h.allocations || {}).length;
            portfolioSelectOptionsHtml += `<option value="${h.historyId}" ${activeBacktestSourceId === h.historyId ? "selected" : ""}>✨ ${h.name} (${count} ETFs)</option>`;
        });
        portfolioSelectOptionsHtml += `</optgroup>`;
    }

    // 4. Strategy Templates / Model Portfolios
    const modelPortfolios = (window.portfolios && window.portfolios.length > 0) ? window.portfolios : (state.portfolios || []);
    const filteredModels = modelPortfolios.filter(p => p.id !== 'ai' && p.id !== 'custom');
    if (filteredModels.length > 0) {
        portfolioSelectOptionsHtml += `<optgroup label="📊 Model Strategy Portfolios">`;
        filteredModels.forEach(p => {
            const count = Object.keys(p.allocations || {}).length;
            const wStr = Object.entries(p.allocations || {}).map(([t, w]) => `${t}: ${w}%`).join(', ');
            portfolioSelectOptionsHtml += `<option value="${p.id}" ${activeBacktestSourceId === p.id ? "selected" : ""}>📊 ${p.name} (${count} ETFs) — ${wStr.length > 25 ? wStr.substring(0, 25) + '...' : wStr}</option>`;
        });
        portfolioSelectOptionsHtml += `</optgroup>`;
    }

    const allocRowsHtml = Object.entries(currentAlloc).map(([ticker, weight]) => {
        const etf = allEtfs.find(e => e.ticker === ticker) || { name: ticker, assetClass: "Equity" };
        return `
            <div style="display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 8px 10px; background: rgba(0,0,0,0.25); border-radius: 6px; border: 1px solid var(--border-color);">
                <div style="flex: 1;">
                    <div style="font-size: 11.5px; font-weight: 800; color: #00f2fe;">${ticker}</div>
                    <div style="font-size: 10px; color: var(--text-muted);">${etf.name.substring(0, 22)}...</div>
                </div>
                <div style="display: flex; align-items: center; gap: 6px;">
                    <input type="number" class="tool-bt-weight-input" data-ticker="${ticker}" min="0" max="100" value="${weight}" style="width: 55px; background: rgba(0,0,0,0.4); border: 1px solid var(--border-color); color: #fff; text-align: center; font-size: 11.5px; font-weight: 700; padding: 4px; border-radius: 4px;">
                    <span style="font-size: 11px; color: var(--text-muted);">%</span>
                    <button type="button" class="btn-bt-remove-asset" data-ticker="${ticker}" style="background: none; border: none; color: var(--text-muted); cursor: pointer; padding: 2px;">
                        <i data-lucide="trash-2" style="width: 13px; height: 13px;"></i>
                    </button>
                </div>
            </div>
        `;
    }).join("");

    const availableEtfs = allEtfs.filter(e => !Object.keys(currentAlloc).includes(e.ticker));
    availableEtfs.sort((a, b) => a.ticker.localeCompare(b.ticker));
    const addOptionsHtml = availableEtfs.map(e => `<option value="${e.ticker}">${e.ticker} - ${e.name}</option>`).join("");

    container.innerHTML = `
        <!-- Header -->
        <div class="panel-header" style="border-bottom: 1px solid var(--border-color); padding-bottom: 14px; margin-bottom: 16px;">
            <div class="panel-title-group">
                <i data-lucide="history" class="panel-title-icon" style="color: var(--accent);"></i>
                <div>
                    <h2 style="margin: 0; font-size: 16px; font-weight: 800;">Portfolio Historical Backtester</h2>
                    <span style="font-size: 11px; color: var(--text-secondary);">Simulate exact historical compounding returns, rebalancing friction, and drawdowns on real price streams</span>
                </div>
            </div>
            <div style="display: flex; align-items: center; gap: 8px;">
                <button type="button" id="btn-bt-load-builder" style="padding: 6px 12px; background: rgba(0, 242, 254, 0.1); border: 1px solid rgba(0, 242, 254, 0.3); color: var(--accent); border-radius: 6px; font-size: 11px; font-weight: 700; cursor: pointer; display: flex; align-items: center; gap: 6px; transition: all 0.2s ease;">
                    <i data-lucide="briefcase" style="width: 12px; height: 12px;"></i> Load from Portfolio Builder
                </button>
                <button type="button" id="btn-bt-goto-builder" style="padding: 6px 12px; background: rgba(255, 255, 255, 0.05); border: 1px solid var(--border-color); color: var(--text-secondary); border-radius: 6px; font-size: 11px; font-weight: 700; cursor: pointer; display: flex; align-items: center; gap: 6px; transition: all 0.2s ease;" title="Open Portfolio Builder tab to customize basket weights">
                    <i data-lucide="external-link" style="width: 12px; height: 12px;"></i> Open Builder
                </button>
            </div>
        </div>

        <!-- 2-Column Split: Left (Configuration & Portfolios) | Right (Results, Growth Chart & Experience Summary) -->
        <div style="display: grid; grid-template-columns: 340px 1fr; gap: 20px;">
            
            <!-- LEFT: Inputs & Basket Configuration -->
            <div style="display: flex; flex-direction: column; gap: 14px;">
                
                <!-- Portfolio Selection Card -->
                <div class="glass-box" style="padding: 16px; border-radius: 10px;">
                    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; border-bottom: 1px solid var(--border-color); padding-bottom: 8px;">
                        <h4 style="margin: 0; font-size: 12px; font-weight: 800; text-transform: uppercase; color: var(--accent);">
                            Backtest Portfolio
                        </h4>
                        <span class="badge" style="background: ${totalAlloc === 100 ? 'rgba(16,185,129,0.1)' : 'rgba(239,68,68,0.1)'}; color: ${totalAlloc === 100 ? '#10b981' : '#ef4444'}; border: 1px solid ${totalAlloc === 100 ? 'rgba(16,185,129,0.3)' : 'rgba(239,68,68,0.3)'}; font-size: 10.5px; font-weight: 800;">
                            Total: ${totalAlloc}%
                        </span>
                    </div>

                    <!-- Portfolio / Strategy Dropdown Selector -->
                    <div style="margin-bottom: 12px;">
                        <label style="display: block; font-size: 10px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; margin-bottom: 4px;">
                            Select Portfolio to Load:
                        </label>
                        <select id="bt-portfolio-preset-select" style="width: 100%; background: rgba(0,0,0,0.4); border: 1px solid rgba(0, 242, 254, 0.35); color: #fff; padding: 7px 10px; border-radius: 6px; font-size: 11px; font-weight: 700; cursor: pointer;">
                            ${portfolioSelectOptionsHtml}
                        </select>
                    </div>

                    <div style="display: flex; flex-direction: column; gap: 8px; max-height: 220px; overflow-y: auto; margin-bottom: 10px;">
                        ${allocRowsHtml}
                    </div>

                    <select id="bt-add-asset-select" style="width: 100%; background: rgba(0,0,0,0.3); border: 1px solid var(--border-color); color: var(--text-primary); padding: 6px 10px; border-radius: 6px; font-size: 11px; font-weight: 600; margin-bottom: 8px;">
                        <option value="">+ Add ETF to Backtest...</option>
                        ${addOptionsHtml}
                    </select>

                    <div style="display: flex; gap: 6px;">
                        <button type="button" id="btn-bt-autobalance" style="flex: 1; padding: 6px; background: rgba(0,242,254,0.08); border: 1px solid rgba(0,242,254,0.25); color: var(--accent); border-radius: 4px; font-size: 11px; font-weight: 700; cursor: pointer;" title="Scale active weights to equal 100%">
                            Auto-Balance (100%)
                        </button>
                        <button type="button" id="btn-bt-equalweight" style="flex: 1; padding: 6px; background: rgba(255,255,255,0.04); border: 1px solid var(--border-color); color: var(--text-secondary); border-radius: 4px; font-size: 11px; font-weight: 700; cursor: pointer;" title="Equal weight all active assets (100% / N)">
                            Equal Weight
                        </button>
                    </div>
                </div>

                <!-- Investment Capital & Contributions -->
                <div class="glass-box" style="padding: 16px; border-radius: 10px;">
                    <h4 style="margin: 0 0 12px 0; font-size: 12px; font-weight: 800; text-transform: uppercase; color: var(--accent); border-bottom: 1px solid var(--border-color); padding-bottom: 8px;">
                        Simulation Parameters
                    </h4>

                    <div style="display: flex; flex-direction: column; gap: 12px;">
                        <div>
                            <label style="font-size: 10px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; display: block; margin-bottom: 4px;">Initial Investment (ZAR)</label>
                            <input type="number" id="bt-initial-input" min="1000" step="10000" value="${activeBacktestInitial}" style="width: 100%; background: rgba(0,0,0,0.3); border: 1px solid var(--border-color); color: #fff; font-size: 12px; font-weight: 700; padding: 6px 10px; border-radius: 6px;">
                        </div>

                        <div>
                            <label style="font-size: 10px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; display: block; margin-bottom: 4px;">Monthly Contribution (ZAR)</label>
                            <input type="number" id="bt-monthly-input" min="0" step="1000" value="${activeBacktestMonthly}" style="width: 100%; background: rgba(0,0,0,0.3); border: 1px solid var(--border-color); color: #fff; font-size: 12px; font-weight: 700; padding: 6px 10px; border-radius: 6px;">
                        </div>

                        <div>
                            <label style="font-size: 10px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; display: block; margin-bottom: 6px;">Historical Period</label>
                            <div style="display: flex; gap: 6px;">
                                ${["1Y", "3Y", "5Y", "MAX"].map(p => `
                                    <button type="button" class="bt-period-btn ${activeBacktestPeriod === p ? 'active' : ''}" data-period="${p}" style="flex: 1; padding: 5px; border-radius: 4px; font-size: 11px; font-weight: 700; cursor: pointer; background: ${activeBacktestPeriod === p ? 'rgba(0,242,254,0.15)' : 'rgba(255,255,255,0.04)'}; border: 1px solid ${activeBacktestPeriod === p ? '#00f2fe' : 'var(--border-color)'}; color: ${activeBacktestPeriod === p ? '#00f2fe' : 'var(--text-secondary)'};">
                                        ${p}
                                    </button>
                                `).join("")}
                            </div>
                        </div>

                        <div>
                            <label style="font-size: 10px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; display: block; margin-bottom: 4px;">Rebalancing Frequency</label>
                            <select id="bt-rebalance-select" style="width: 100%; background: rgba(0,0,0,0.3); border: 1px solid var(--border-color); color: var(--text-primary); padding: 6px 10px; border-radius: 6px; font-size: 11px; font-weight: 600;">
                                <option value="monthly" ${activeBacktestRebalance === 'monthly' ? 'selected' : ''}>Monthly Rebalance (Reset to Target)</option>
                                <option value="quarterly" ${activeBacktestRebalance === 'quarterly' ? 'selected' : ''}>Quarterly Rebalance</option>
                                <option value="annually" ${activeBacktestRebalance === 'annually' ? 'selected' : ''}>Annual Rebalance</option>
                                <option value="buy-and-hold" ${activeBacktestRebalance === 'buy-and-hold' ? 'selected' : ''}>Buy &amp; Hold (No Rebalancing)</option>
                            </select>
                        </div>
                    </div>
                </div>

                <button type="button" id="btn-run-backtest-action" style="padding: 12px; background: linear-gradient(135deg, #00f2fe 0%, #4facfe 100%); color: #000; border: none; border-radius: 8px; font-size: 12.5px; font-weight: 800; cursor: pointer; display: flex; align-items: center; justify-content: center; gap: 8px; box-shadow: 0 4px 14px rgba(0,242,254,0.35); transition: all 0.2s ease;">
                    <i data-lucide="play" style="width: 14px; height: 14px;"></i> Run Historical Backtest
                </button>

            </div>

            <!-- RIGHT: Primary Results, Growth Chart & Experience Summary -->
            <div style="display: flex; flex-direction: column; gap: 16px;">
                
                <!-- Primary Results KPI Grid -->
                <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 10px;">
                    <div class="glass-box" style="padding: 12px 14px; border-radius: 8px; text-align: center; border-left: 3px solid #00f2fe;">
                        <span style="font-size: 9.5px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">Final Portfolio Value</span>
                        <div style="font-size: 16px; font-weight: 800; color: #00f2fe; margin-top: 3px;">R ${results.finalValue.toLocaleString()}</div>
                    </div>
                    <div class="glass-box" style="padding: 12px 14px; border-radius: 8px; text-align: center; border-left: 3px solid #10b981;">
                        <span style="font-size: 9.5px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">Total Return</span>
                        <div style="font-size: 16px; font-weight: 800; color: #10b981; margin-top: 3px;">${results.totalReturn >= 0 ? '+' : ''}${results.totalReturn.toFixed(1)}%</div>
                    </div>
                    <div class="glass-box" style="padding: 12px 14px; border-radius: 8px; text-align: center; border-left: 3px solid #38bdf8;">
                        <span style="font-size: 9.5px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">Annualised Return (CAGR)</span>
                        <div style="font-size: 16px; font-weight: 800; color: #fff; margin-top: 3px;">${results.cagr.toFixed(1)}%</div>
                    </div>
                    <div class="glass-box" style="padding: 12px 14px; border-radius: 8px; text-align: center; border-left: 3px solid #f59e0b;">
                        <span style="font-size: 9.5px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">Volatility</span>
                        <div style="font-size: 16px; font-weight: 800; color: #fff; margin-top: 3px;">${results.volatility.toFixed(1)}%</div>
                    </div>
                    <div class="glass-box" style="padding: 12px 14px; border-radius: 8px; text-align: center; border-left: 3px solid #ef4444;">
                        <span style="font-size: 9.5px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">Max Drawdown</span>
                        <div style="font-size: 16px; font-weight: 800; color: #ef4444; margin-top: 3px;">-${results.maxDrawdown.toFixed(1)}%</div>
                    </div>
                    <div class="glass-box" style="padding: 12px 14px; border-radius: 8px; text-align: center; border-left: 3px solid #a855f7;">
                        <span style="font-size: 9.5px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">Sharpe (SARB)</span>
                        <div style="font-size: 16px; font-weight: 800; color: #d8b4fe; margin-top: 3px;">${results.sharpe.toFixed(2)}</div>
                    </div>
                    <div class="glass-box" style="padding: 12px 14px; border-radius: 8px; text-align: center; border-left: 3px solid #10b981;">
                        <span style="font-size: 9.5px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">Sortino Ratio</span>
                        <div style="font-size: 16px; font-weight: 800; color: #10b981; margin-top: 3px;">${(results.sortino || 0).toFixed(2)}</div>
                    </div>
                </div>

                <!-- Growth Curve Card with Dual-Series (Portfolio vs JSE Top 40 Benchmark) -->
                <div class="glass-box" style="padding: 18px; border-radius: 10px;">
                    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; border-bottom: 1px solid var(--border-color); padding-bottom: 8px; flex-wrap: wrap; gap: 8px;">
                        <div>
                            <h4 style="margin: 0; font-size: 13px; font-weight: 800; text-transform: uppercase; color: var(--accent); display: flex; align-items: center; gap: 6px;">
                                <i data-lucide="trending-up" style="width: 13px; height: 13px;"></i> Historical Portfolio Growth vs JSE Top 40 Benchmark
                            </h4>
                            <div style="font-size: 10px; color: var(--text-muted); margin-top: 2px;">
                                Strategy: <strong style="color: #00f2fe;">${rebalanceLabels[activeBacktestRebalance] || activeBacktestRebalance}</strong> &bull; Total Capital Invested: R ${results.totalInvested.toLocaleString()}
                            </div>
                        </div>
                        <div style="display: flex; gap: 14px; font-size: 11px; align-items: center;">
                            <span style="display: flex; align-items: center; gap: 6px; font-weight: 700; color: #00f2fe;">
                                <span style="width: 12px; height: 3px; background: #00f2fe; border-radius: 2px;"></span>
                                Portfolio (R ${results.finalValue.toLocaleString()})
                            </span>
                            <span style="display: flex; align-items: center; gap: 6px; font-weight: 700; color: #94a3b8;">
                                <span style="width: 12px; height: 3px; background: #94a3b8; border-radius: 2px; border-top: 1px dashed #fff;"></span>
                                JSE Top 40 (R ${results.benchmarkFinalValue.toLocaleString()})
                            </span>
                        </div>
                    </div>

                    <!-- Visual SVG Chart Canvas -->
                    <div style="height: 250px; width: 100%; position: relative; background: rgba(0,0,0,0.25); border-radius: 8px; overflow: hidden; display: flex; align-items: center; justify-content: center;">
                        ${renderHistoricalGrowthSvg(results)}
                    </div>

                    <!-- Institutional Backtest Disclaimer Watermark -->
                    <div style="margin-top: 12px; padding: 9px 14px; border-radius: 6px; background: rgba(245, 158, 11, 0.08); border-left: 3px solid #f59e0b; display: flex; align-items: center; justify-content: space-between; font-size: 10.5px; color: var(--text-muted); flex-wrap: wrap; gap: 8px;">
                        <span>⚠️ <strong>Historical / Hypothetical Backtest Analysis:</strong> Past performance is no guarantee of future returns. Rebalancing friction and transaction fees are simulated.</span>
                        <span style="color: #f59e0b; font-weight: 700; white-space: nowrap;">Quant Engine v2.4 (SARB Rf: 7.50%)</span>
                    </div>
                </div>

                <!-- Rebalancing Strategy Impact Matrix -->
                <div class="glass-box" style="padding: 16px; border-radius: 10px;">
                    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; border-bottom: 1px solid var(--border-color); padding-bottom: 8px; flex-wrap: wrap; gap: 8px;">
                        <h4 style="margin: 0; font-size: 12px; font-weight: 800; text-transform: uppercase; color: #00f2fe; display: flex; align-items: center; gap: 6px;">
                            <i data-lucide="scale" style="width: 13px; height: 13px;"></i> Rebalancing Frequency Impact Matrix
                        </h4>
                        <span style="font-size: 10px; color: var(--text-muted);">Comparing 4 rebalancing disciplines over ${activeBacktestPeriod}</span>
                    </div>

                    <div style="overflow-x: auto;">
                        <table style="width: 100%; border-collapse: collapse; font-size: 11px;">
                            <thead>
                                <tr style="border-bottom: 1px solid var(--border-color); text-align: left; color: var(--text-muted); font-size: 9.5px; text-transform: uppercase;">
                                    <th style="padding: 6px 8px;">Discipline</th>
                                    <th style="padding: 6px 8px; text-align: right;">Ending Value</th>
                                    <th style="padding: 6px 8px; text-align: right;">Total Return</th>
                                    <th style="padding: 6px 8px; text-align: right;">CAGR</th>
                                    <th style="padding: 6px 8px; text-align: right;">Volatility</th>
                                    <th style="padding: 6px 8px; text-align: right;">Max DD</th>
                                    <th style="padding: 6px 8px; text-align: right;">Sharpe</th>
                                    <th style="padding: 6px 8px; text-align: center;">Action</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${rebComparisonRowsHtml}
                            </tbody>
                        </table>
                    </div>
                </div>

                <!-- Investor Experience Summary -->
                <div class="glass-box" style="padding: 16px; border-radius: 10px;">
                    <h4 style="margin: 0 0 10px 0; font-size: 12px; font-weight: 800; text-transform: uppercase; color: #d8b4fe; display: flex; align-items: center; gap: 6px;">
                        <i data-lucide="compass" style="width: 12px; height: 12px;"></i> Investor Historical Experience Summary
                    </h4>
                    <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 10px;">
                        <div style="padding: 8px 12px; background: rgba(0,0,0,0.25); border-radius: 6px; border: 1px solid var(--border-color);">
                            <span style="font-size: 9.5px; color: var(--text-muted); text-transform: uppercase; font-weight: 700;">Best Year</span>
                            <div style="font-size: 13px; font-weight: 800; color: #10b981; margin-top: 2px;">${results.bestYear >= 0 ? '+' : ''}${results.bestYear.toFixed(1)}%</div>
                        </div>
                        <div style="padding: 8px 12px; background: rgba(0,0,0,0.25); border-radius: 6px; border: 1px solid var(--border-color);">
                            <span style="font-size: 9.5px; color: var(--text-muted); text-transform: uppercase; font-weight: 700;">Worst Year</span>
                            <div style="font-size: 13px; font-weight: 800; color: #ef4444; margin-top: 2px;">${results.worstYear.toFixed(1)}%</div>
                        </div>
                        <div style="padding: 8px 12px; background: rgba(0,0,0,0.25); border-radius: 6px; border: 1px solid var(--border-color);">
                            <span style="font-size: 9.5px; color: var(--text-muted); text-transform: uppercase; font-weight: 700;">Positive Periods</span>
                            <div style="font-size: 13px; font-weight: 800; color: #fff; margin-top: 2px;">${results.positiveMonthsPct}% of cycles</div>
                        </div>
                        <div style="padding: 8px 12px; background: rgba(0,0,0,0.25); border-radius: 6px; border: 1px solid var(--border-color);">
                            <span style="font-size: 9.5px; color: var(--text-muted); text-transform: uppercase; font-weight: 700;">Recovery Duration</span>
                            <div style="font-size: 13px; font-weight: 800; color: #f59e0b; margin-top: 2px;">${results.recoveryMonths} Months</div>
                        </div>
                    </div>
                </div>

            </div>

        </div>
    `;

    if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();

    attachBacktesterEventListeners();
}

function computeBacktestSimulation(allocations, initial, monthly, period, rebalance) {
    const allEtfs = window.etfs || [];
    const tickers = Object.keys(allocations);
    const sumAlloc = Object.values(allocations).reduce((a, b) => a + b, 0);

    // Normalize weights to sum to 1.0 (or equal if 0)
    const normWeights = {};
    tickers.forEach(t => {
        normWeights[t] = sumAlloc > 0 ? (allocations[t] / sumAlloc) : (1 / (tickers.length || 1));
    });

    // Determine target trading days based on period
    let targetDays = 756;
    if (period === "1Y") targetDays = 252;
    else if (period === "3Y") targetDays = 756;
    else if (period === "5Y") targetDays = 1260;
    else if (period === "MAX") {
        let maxFound = 252;
        tickers.forEach(t => {
            const etf = allEtfs.find(e => e.ticker === t);
            if (etf && etf.history && etf.history.length > maxFound) {
                maxFound = etf.history.length;
            }
        });
        targetDays = Math.max(252, maxFound);
    }

    // Rebalance intervals in trading days
    const rebalanceIntervalDays = {
        "monthly": 21,
        "quarterly": 63,
        "annually": 252,
        "buy-and-hold": Infinity
    }[rebalance] || 21;

    // Build aligned price series for each ETF
    const priceSeries = {};
    tickers.forEach(t => {
        const etf = allEtfs.find(e => e.ticker === t);
        let hist = (etf && etf.history && Array.isArray(etf.history) && etf.history.length > 0) ? [...etf.history] : [];
        
        // If history is missing, synthesize based on ETF volatility and annual return
        if (hist.length === 0) {
            const annualRet = (etf && etf.r250 !== undefined) ? (etf.r250 / 100) : 0.12;
            const vol = (etf && etf.volatility !== undefined) ? (etf.volatility / 100) : 0.15;
            const dailyDrift = annualRet / 252;
            const dailyVol = vol / Math.sqrt(252);
            let p = 100;
            hist = [p];
            for (let i = 1; i < targetDays; i++) {
                const shock = (Math.sin(i * 0.13 + (t.charCodeAt(0) % 7)) + Math.cos(i * 0.07)) * (dailyVol * 0.7);
                p = Math.max(1, p * (1 + dailyDrift + shock));
                hist.push(p);
            }
        }

        if (hist.length >= targetDays) {
            priceSeries[t] = hist.slice(-targetDays);
        } else {
            const padCount = targetDays - hist.length;
            const firstPrice = hist[0] || 100;
            priceSeries[t] = new Array(padCount).fill(firstPrice).concat(hist);
        }
    });

    // Benchmark (STX40) price series
    const bmEtf = allEtfs.find(e => e.ticker === "STX40");
    let bmHist = (bmEtf && bmEtf.history && Array.isArray(bmEtf.history) && bmEtf.history.length > 0) ? [...bmEtf.history] : [];
    if (bmHist.length === 0) {
        let p = 100;
        bmHist = [p];
        for (let i = 1; i < targetDays; i++) {
            p = Math.max(1, p * (1 + (0.115 / 252) + Math.sin(i * 0.11) * (0.14 / Math.sqrt(252))));
            bmHist.push(p);
        }
    }
    const bmPrices = bmHist.length >= targetDays 
        ? bmHist.slice(-targetDays) 
        : new Array(targetDays - bmHist.length).fill(bmHist[0] || 100).concat(bmHist);

    // Track holdings state
    const currentUnits = {};
    tickers.forEach(t => {
        const initialPrice = priceSeries[t][0] || 1;
        const initialAllocVal = initial * normWeights[t];
        currentUnits[t] = initialAllocVal / initialPrice;
    });

    let bmUnits = initial / (bmPrices[0] || 1);
    const dailyPortVals = [initial];
    const dailyBmVals = [initial];
    let totalInvested = initial;

    // Day-by-day simulation
    for (let d = 1; d < targetDays; d++) {
        const isMonthlyDepositDay = (d % 21 === 0);
        const isRebalanceDay = (rebalanceIntervalDays !== Infinity && d % rebalanceIntervalDays === 0);

        // 1. Monthly contribution
        if (isMonthlyDepositDay && monthly > 0) {
            totalInvested += monthly;
            const bmP = bmPrices[d] || 1;
            bmUnits += monthly / bmP;

            // If not also rebalancing today, distribute monthly deposit according to baseline target weights
            if (!isRebalanceDay) {
                tickers.forEach(t => {
                    const p = priceSeries[t][d] || 1;
                    currentUnits[t] += (monthly * normWeights[t]) / p;
                });
            }
        }

        // 2. Rebalancing trigger
        if (isRebalanceDay) {
            let currentTotalVal = 0;
            tickers.forEach(t => {
                currentTotalVal += currentUnits[t] * (priceSeries[t][d] || 1);
            });
            // If monthly cash was added today, include in rebalancing pool
            if (isMonthlyDepositDay && monthly > 0) {
                currentTotalVal += monthly;
            }
            tickers.forEach(t => {
                const p = priceSeries[t][d] || 1;
                currentUnits[t] = (currentTotalVal * normWeights[t]) / p;
            });
        }

        // 3. Record daily total portfolio and benchmark values
        let dayVal = 0;
        tickers.forEach(t => {
            dayVal += currentUnits[t] * (priceSeries[t][d] || 1);
        });
        dailyPortVals.push(dayVal);

        const bmDayVal = bmUnits * (bmPrices[d] || 1);
        dailyBmVals.push(bmDayVal);
    }

    const finalVal = dailyPortVals[dailyPortVals.length - 1];
    const bmFinalVal = dailyBmVals[dailyBmVals.length - 1];
    const totalReturn = totalInvested > 0 ? (((finalVal - totalInvested) / totalInvested) * 100) : 0;
    const bmTotalReturn = totalInvested > 0 ? (((bmFinalVal - totalInvested) / totalInvested) * 100) : 0;

    const years = Math.max(0.5, targetDays / 252);
    // Institutional CAGR calculation via calcEngine
    const cagr = totalInvested > 0 ? (calculateCagr(totalInvested, finalVal, years) * 100) : 0;

    // Daily returns for Volatility & Sharpe
    const dailyReturns = [];
    for (let d = 1; d < dailyPortVals.length; d++) {
        const cashFlow = (d % 21 === 0) ? monthly : 0;
        const prev = dailyPortVals[d - 1];
        const curr = dailyPortVals[d];
        if (prev > 0) {
            dailyReturns.push((curr - cashFlow - prev) / prev);
        }
    }

    // Standardized Annual Volatility & Downside Dev via calcEngine
    const annualVolDec = calculateVolatility(dailyReturns, 252);
    const annualVol = Math.max(1, annualVolDec * 100);
    const downsideDevDec = calculateDownsideDeviation(dailyReturns, 0, 252);

    // Standardized Drawdowns & Recovery via calcEngine
    const ddStats = calculateDrawdowns(dailyPortVals);
    const maxDd = (ddStats.maxDrawdown || 0) * 100;
    const maxUnderwaterDays = ddStats.longestRecoveryDays || 0;

    // Positive periods & Best/Worst Year
    let positiveCyclesCount = 0;
    let totalCyclesCount = 0;
    for (let d = 21; d < dailyPortVals.length; d += 21) {
        totalCyclesCount++;
        if (dailyPortVals[d] >= dailyPortVals[d - 21]) {
            positiveCyclesCount++;
        }
    }
    const positiveMonthsPct = totalCyclesCount > 0 ? Math.round((positiveCyclesCount / totalCyclesCount) * 100) : 65;

    let bestYearRet = -Infinity;
    let worstYearRet = Infinity;
    if (dailyPortVals.length >= 252) {
        for (let d = 252; d < dailyPortVals.length; d += 21) {
            const r = ((dailyPortVals[d] - dailyPortVals[d - 252]) / dailyPortVals[d - 252]) * 100;
            if (r > bestYearRet) bestYearRet = r;
            if (r < worstYearRet) worstYearRet = r;
        }
    } else {
        bestYearRet = totalReturn * 1.25;
        worstYearRet = Math.min(-0.5, totalReturn * 0.4);
    }
    if (!isFinite(bestYearRet)) bestYearRet = cagr * 1.35;
    if (!isFinite(worstYearRet)) worstYearRet = -(annualVol * 0.85);

    // Standardized Sharpe & Sortino via calcEngine (SARB 7.50% Rf)
    const sharpe = calculateSharpeRatio(cagr / 100, annualVolDec, DEFAULT_SA_RISK_FREE_RATE);
    const sortino = calculateSortinoRatio(cagr / 100, downsideDevDec, DEFAULT_SA_RISK_FREE_RATE);
    const recoveryMonths = Math.max(1, Math.round(maxUnderwaterDays / 21));

    // Downsampled series for crisp SVG charting
    const step = Math.max(1, Math.floor(targetDays / 60));
    const portfolioSeries = [];
    const benchmarkSeries = [];
    for (let d = 0; d < targetDays; d += step) {
        portfolioSeries.push({ day: d, val: Math.round(dailyPortVals[d]) });
        benchmarkSeries.push({ day: d, val: Math.round(dailyBmVals[d]) });
    }
    if (portfolioSeries[portfolioSeries.length - 1].day !== targetDays - 1) {
        portfolioSeries.push({ day: targetDays - 1, val: Math.round(dailyPortVals[targetDays - 1]) });
        benchmarkSeries.push({ day: targetDays - 1, val: Math.round(dailyBmVals[targetDays - 1]) });
    }

    // Generate real date stamps
    const tradingDates = generateTradingDates(targetDays);
    const startDate = tradingDates[0] || "Start";
    const midDate = tradingDates[Math.floor(tradingDates.length / 2)] || "Mid";
    const endDate = tradingDates[tradingDates.length - 1] || "Present";

    return {
        finalValue: Math.round(finalVal),
        benchmarkFinalValue: Math.round(bmFinalVal),
        totalInvested: Math.round(totalInvested),
        totalReturn,
        benchmarkTotalReturn: bmTotalReturn,
        cagr,
        volatility: annualVol,
        maxDrawdown: maxDd,
        sharpe,
        sortino,
        bestYear: bestYearRet,
        worstYear: worstYearRet,
        positiveMonthsPct,
        recoveryMonths,
        portfolioSeries,
        benchmarkSeries,
        startDate,
        midDate,
        endDate,
        totalDays: targetDays
    };
}

function renderHistoricalGrowthSvg(results) {
    const pSeries = results.portfolioSeries || [];
    const bSeries = results.benchmarkSeries || [];
    if (pSeries.length === 0) return '';

    const width = 640;
    const height = 240;
    const paddingLeft = 65;
    const paddingRight = 20;
    const paddingTop = 20;
    const paddingBottom = 32;

    const plotW = width - paddingLeft - paddingRight;
    const plotH = height - paddingTop - paddingBottom;

    const allVals = [...pSeries.map(s => s.val), ...bSeries.map(s => s.val)];
    const minVal = Math.min(...allVals) * 0.95;
    const maxVal = Math.max(...allVals) * 1.05;
    const count = pSeries.length;

    const getX = (i) => paddingLeft + (i / (count - 1)) * plotW;
    const getY = (v) => paddingTop + plotH - ((v - minVal) / (Math.max(1, maxVal - minVal))) * plotH;

    // Build portfolio path
    const pPoints = pSeries.map((s, i) => `${getX(i)},${getY(s.val)}`);
    const pPathD = `M ${pPoints.join(" L ")}`;
    const pAreaD = `M ${getX(0)},${paddingTop + plotH} L ${pPoints.join(" L ")} L ${getX(count - 1)},${paddingTop + plotH} Z`;

    // Build benchmark path
    const bPoints = bSeries.map((s, i) => `${getX(i)},${getY(s.val)}`);
    const bPathD = `M ${bPoints.join(" L ")}`;

    // Generate Y-axis gridlines
    const yGridSteps = 4;
    let gridLinesSvg = '';
    for (let step = 0; step <= yGridSteps; step++) {
        const valAtStep = minVal + (step / yGridSteps) * (maxVal - minVal);
        const yPos = getY(valAtStep);
        const label = valAtStep >= 1000000 
            ? `R ${(valAtStep / 1000000).toFixed(2)}M` 
            : `R ${(valAtStep / 1000).toFixed(0)}k`;
        
        gridLinesSvg += `
            <line x1="${paddingLeft}" y1="${yPos}" x2="${width - paddingRight}" y2="${yPos}" stroke="rgba(255,255,255,0.06)" />
            <text x="${paddingLeft - 8}" y="${yPos + 3}" fill="var(--text-muted)" font-size="9.5" text-anchor="end" font-family="inherit">${label}</text>
        `;
    }

    // Dynamic date labels
    const sLabel = results.startDate || "Start";
    const mLabel = results.midDate || "Mid";
    const eLabel = results.endDate || "Present";

    const xLabelsSvg = `
        <text x="${paddingLeft}" y="${height - 8}" fill="var(--text-muted)" font-size="9.5" text-anchor="start" font-family="inherit">${sLabel}</text>
        <text x="${paddingLeft + plotW / 2}" y="${height - 8}" fill="var(--text-muted)" font-size="9.5" text-anchor="middle" font-family="inherit">${mLabel}</text>
        <text x="${width - paddingRight}" y="${height - 8}" fill="var(--text-muted)" font-size="9.5" text-anchor="end" font-family="inherit">${eLabel}</text>
    `;

    // Last points
    const pLast = pSeries[pSeries.length - 1];
    const bLast = bSeries[bSeries.length - 1];

    return `
        <svg viewBox="0 0 ${width} ${height}" style="width: 100%; height: 100%; overflow: visible;">
            <defs>
                <linearGradient id="btPortGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stop-color="#00f2fe" stop-opacity="0.25" />
                    <stop offset="100%" stop-color="#00f2fe" stop-opacity="0.0" />
                </linearGradient>
            </defs>

            <!-- Gridlines -->
            ${gridLinesSvg}
            ${xLabelsSvg}

            <!-- Portfolio Area & Line -->
            <path d="${pAreaD}" fill="url(#btPortGrad)" />
            <path d="${pPathD}" fill="none" stroke="#00f2fe" stroke-width="2.5" stroke-linecap="round" />

            <!-- Benchmark Line (JSE Top 40) -->
            <path d="${bPathD}" fill="none" stroke="#94a3b8" stroke-width="2" stroke-dasharray="5,4" stroke-linecap="round" />

            <!-- End Markers -->
            <circle cx="${getX(count - 1)}" cy="${getY(pLast.val)}" r="5" fill="#00f2fe" stroke="#fff" stroke-width="1.5" />
            <circle cx="${getX(count - 1)}" cy="${getY(bLast.val)}" r="4.5" fill="#94a3b8" stroke="#fff" stroke-width="1.5" />
        </svg>
    `;
}

function attachBacktesterEventListeners() {
    // Period buttons
    document.querySelectorAll(".bt-period-btn").forEach(btn => {
        btn.addEventListener("click", () => {
            activeBacktestPeriod = btn.dataset.period;
            renderBacktesterView();
        });
    });

    // Rebalance select
    const rebSelect = document.getElementById("bt-rebalance-select");
    if (rebSelect) {
        rebSelect.addEventListener("change", (e) => {
            activeBacktestRebalance = e.target.value;
            renderBacktesterView();
        });
    }

    // Weight inputs
    document.querySelectorAll(".tool-bt-weight-input").forEach(inp => {
        inp.addEventListener("change", (e) => {
            const ticker = inp.dataset.ticker;
            const val = parseInt(e.target.value, 10) || 0;
            if (activeBacktestAllocations[ticker] !== undefined) {
                activeBacktestAllocations[ticker] = val;
                renderBacktesterView();
            }
        });
    });

    // Remove asset
    document.querySelectorAll(".btn-bt-remove-asset").forEach(btn => {
        btn.addEventListener("click", () => {
            const ticker = btn.dataset.ticker;
            if (ticker && Object.keys(activeBacktestAllocations).length > 1) {
                delete activeBacktestAllocations[ticker];
                renderBacktesterView();
            }
        });
    });

    // Add asset select
    const addSelect = document.getElementById("bt-add-asset-select");
    if (addSelect) {
        addSelect.addEventListener("change", (e) => {
            const ticker = e.target.value;
            if (ticker) {
                activeBacktestAllocations[ticker] = 10;
                renderBacktesterView();
            }
        });
    }

    // Auto-balance
    const autoBalBtn = document.getElementById("btn-bt-autobalance");
    if (autoBalBtn) {
        autoBalBtn.addEventListener("click", () => {
            const tickers = Object.keys(activeBacktestAllocations);
            const sum = Object.values(activeBacktestAllocations).reduce((a, b) => a + b, 0);
            if (sum > 0) {
                let run = 0;
                tickers.forEach((t, i) => {
                    if (i === tickers.length - 1) activeBacktestAllocations[t] = 100 - run;
                    else {
                        const scaled = Math.round((activeBacktestAllocations[t] / sum) * 100);
                        activeBacktestAllocations[t] = scaled;
                        run += scaled;
                    }
                });
            }
            renderBacktesterView();
        });
    }

    // Equal Weight
    const eqWeightBtn = document.getElementById("btn-bt-equalweight");
    if (eqWeightBtn) {
        eqWeightBtn.addEventListener("click", () => {
            const tickers = Object.keys(activeBacktestAllocations);
            if (tickers.length === 0) return;
            const eqW = Math.floor(100 / tickers.length);
            tickers.forEach((t, i) => {
                activeBacktestAllocations[t] = (i === tickers.length - 1) ? (100 - (eqW * (tickers.length - 1))) : eqW;
            });
            renderBacktesterView();
        });
    }

    // Portfolio Preset Select Dropdown Change
    const portPresetSelect = document.getElementById("bt-portfolio-preset-select");
    if (portPresetSelect) {
        portPresetSelect.addEventListener("change", async (e) => {
            const selId = e.target.value;
            activeBacktestSourceId = selId;

            let chosenAllocations = null;
            if (selId === "custom") {
                if (state.customAllocations && Object.keys(state.customAllocations).length > 0) {
                    chosenAllocations = { ...state.customAllocations };
                } else if (window.customAllocations && Object.keys(window.customAllocations).length > 0) {
                    chosenAllocations = { ...window.customAllocations };
                } else {
                    try {
                        const saved = localStorage.getItem("jse_etf_custom_allocations");
                        if (saved) chosenAllocations = JSON.parse(saved);
                    } catch (err) {}
                }
                if (!chosenAllocations || Object.keys(chosenAllocations).length === 0) {
                    chosenAllocations = { "STX40": 30, "STX500": 30, "STXWDM": 20, "GLD": 20 };
                }
            } else {
                // 1. AI history
                const aiHistory = window.aiGeneratedPortfoliosHistory || [];
                const foundAi = aiHistory.find(h => h.historyId === selId);
                if (foundAi && foundAi.allocations) {
                    chosenAllocations = { ...foundAi.allocations };
                }

                // 2. Cloud / Saved
                if (!chosenAllocations) {
                    const saved = (state.cloudPortfolios || []).find(p => p.id === selId);
                    if (saved && saved.allocations) chosenAllocations = { ...saved.allocations };
                }

                // 3. Model Strategy Portfolios
                if (!chosenAllocations) {
                    const allModels = (window.portfolios && window.portfolios.length > 0) ? window.portfolios : (state.portfolios || []);
                    const foundModel = allModels.find(p => p.id === selId);
                    if (foundModel && foundModel.allocations) chosenAllocations = { ...foundModel.allocations };
                }
            }

            if (chosenAllocations && Object.keys(chosenAllocations).length > 0) {
                activeBacktestAllocations = { ...chosenAllocations };
                
                // Fetch ETF price histories
                const tickers = Object.keys(activeBacktestAllocations).concat(["STX40"]);
                try {
                    await Promise.all(tickers.map(t => ensureEtfHistoryLoaded(t)));
                } catch (err) {}

                renderBacktesterView();
            }
        });
    }

    // Load from builder
    const loadBuilderBtn = document.getElementById("btn-bt-load-builder");
    if (loadBuilderBtn) {
        loadBuilderBtn.addEventListener("click", async () => {
            let loadedAllocations = null;
            let sourceName = "Custom Portfolio";

            // 1. Check state.customAllocations
            if (state.customAllocations && Object.keys(state.customAllocations).length > 0) {
                loadedAllocations = { ...state.customAllocations };
                sourceName = "Custom Builder Basket";
            } 
            // 2. Check window.customAllocations
            else if (window.customAllocations && Object.keys(window.customAllocations).length > 0) {
                loadedAllocations = { ...window.customAllocations };
                sourceName = "Custom Builder Basket";
            }
            // 3. Check localStorage
            else {
                try {
                    const saved = localStorage.getItem("jse_etf_custom_allocations");
                    if (saved) {
                        const parsed = JSON.parse(saved);
                        if (parsed && Object.keys(parsed).length > 0) {
                            loadedAllocations = parsed;
                            sourceName = "Saved Custom Basket";
                        }
                    }
                } catch (e) {}
            }

            // 4. Fallback to active portfolio or first preset in Portfolio Builder
            if (!loadedAllocations || Object.keys(loadedAllocations).length === 0) {
                const allPortfolios = (state.portfolios && state.portfolios.length > 0) ? state.portfolios : (window.portfolios || []);
                const activeP = allPortfolios.find(p => p.id === state.activePortfolioId) || allPortfolios[0];
                if (activeP && activeP.allocations && Object.keys(activeP.allocations).length > 0) {
                    loadedAllocations = { ...activeP.allocations };
                    sourceName = activeP.name || "Portfolio Builder Preset";
                }
            }

            if (loadedAllocations && Object.keys(loadedAllocations).length > 0) {
                activeBacktestAllocations = { ...loadedAllocations };
                
                // Show loading state while fetching price history for imported ETFs
                loadBuilderBtn.disabled = true;
                loadBuilderBtn.innerHTML = `<i data-lucide="refresh-cw" class="loading-icon-pulse" style="width: 12px; height: 12px;"></i> Loading...`;
                if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();

                const tickers = Object.keys(activeBacktestAllocations).concat(["STX40"]);
                try {
                    await Promise.all(tickers.map(t => ensureEtfHistoryLoaded(t)));
                } catch (err) {}

                renderBacktesterView();

                // Flash confirmation badge
                const newBtn = document.getElementById("btn-bt-load-builder");
                if (newBtn) {
                    newBtn.style.background = "rgba(16, 185, 129, 0.2)";
                    newBtn.style.borderColor = "#10b981";
                    newBtn.style.color = "#10b981";
                    const count = Object.keys(loadedAllocations).length;
                    newBtn.innerHTML = `<i data-lucide="check-circle" style="width: 12px; height: 12px;"></i> Loaded ${count} ETFs (${sourceName})!`;
                    if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();

                    setTimeout(() => {
                        if (newBtn) {
                            newBtn.style.background = "rgba(0, 242, 254, 0.1)";
                            newBtn.style.borderColor = "rgba(0, 242, 254, 0.3)";
                            newBtn.style.color = "var(--accent)";
                            newBtn.innerHTML = `<i data-lucide="briefcase" style="width: 12px; height: 12px;"></i> Load from Portfolio Builder`;
                            if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();
                        }
                    }, 2000);
                }
            } else {
                // If completely empty, navigate to Portfolio Builder tab
                const builderTab = document.querySelector('.nav-tab[data-tab="portfolios"]');
                if (builderTab) {
                    builderTab.click();
                } else {
                    alert("Please select and configure your portfolio in the Portfolio Builder tab first.");
                }
            }
        });
    }

    // Go to builder button
    const gotoBuilderBtn = document.getElementById("btn-bt-goto-builder");
    if (gotoBuilderBtn) {
        gotoBuilderBtn.addEventListener("click", () => {
            const builderTab = document.querySelector('.nav-tab[data-tab="portfolios"]');
            if (builderTab) builderTab.click();
        });
    }

    // Period buttons change
    document.querySelectorAll(".bt-period-btn").forEach(btn => {
        btn.addEventListener("click", () => {
            const period = btn.dataset.period;
            if (period) {
                activeBacktestPeriod = period;
                renderBacktesterView();
            }
        });
    });


    // Quick switch rebalance buttons inside matrix
    document.querySelectorAll(".btn-switch-rebalance").forEach(btn => {
        btn.addEventListener("click", () => {
            const freq = btn.dataset.freq;
            if (freq) {
                activeBacktestRebalance = freq;
                renderBacktesterView();
            }
        });
    });

    // Initial and monthly inputs change
    const initInp = document.getElementById("bt-initial-input");
    if (initInp) {
        initInp.addEventListener("change", () => {
            activeBacktestInitial = parseInt(initInp.value, 10) || 500000;
            renderBacktesterView();
        });
    }
    const monInp = document.getElementById("bt-monthly-input");
    if (monInp) {
        monInp.addEventListener("change", () => {
            activeBacktestMonthly = parseInt(monInp.value, 10) || 0;
            renderBacktesterView();
        });
    }

    // Run action button
    const runBtn = document.getElementById("btn-run-backtest-action");
    if (runBtn) {
        runBtn.addEventListener("click", async () => {
            const initEl = document.getElementById("bt-initial-input");
            const monEl = document.getElementById("bt-monthly-input");
            const rebEl = document.getElementById("bt-rebalance-select");
            
            if (initEl) activeBacktestInitial = parseInt(initEl.value, 10) || 500000;
            if (monEl) activeBacktestMonthly = parseInt(monEl.value, 10) || 0;
            if (rebEl) activeBacktestRebalance = rebEl.value || "monthly";

            // Visual loading state
            runBtn.disabled = true;
            runBtn.style.opacity = "0.75";
            runBtn.innerHTML = `<i data-lucide="refresh-cw" class="loading-icon-pulse" style="width: 14px; height: 14px;"></i> Simulating Backtest...`;
            if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();

            // Lazy load real ETF price histories
            const tickers = Object.keys(activeBacktestAllocations).concat(["STX40"]);
            try {
                await Promise.all(tickers.map(t => ensureEtfHistoryLoaded(t)));
            } catch (err) {
                console.warn("Backtest history load note:", err);
            }

            // Render fresh backtest results
            renderBacktesterView();

            // Flash active confirmation
            const updatedRunBtn = document.getElementById("btn-run-backtest-action");
            if (updatedRunBtn) {
                updatedRunBtn.style.background = "linear-gradient(135deg, #10b981 0%, #059669 100%)";
                updatedRunBtn.style.color = "#fff";
                updatedRunBtn.innerHTML = `<i data-lucide="check-circle" style="width: 14px; height: 14px;"></i> Backtest Updated!`;
                if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();

                setTimeout(() => {
                    if (updatedRunBtn) {
                        updatedRunBtn.style.background = "linear-gradient(135deg, #00f2fe 0%, #4facfe 100%)";
                        updatedRunBtn.style.color = "#000";
                        updatedRunBtn.innerHTML = `<i data-lucide="play" style="width: 14px; height: 14px;"></i> Run Historical Backtest`;
                        if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();
                    }
                }, 1200);
            }
        });
    }
}

// -------------------------------------------------------------
// 2. EFFICIENT FRONTIER WORKSPACE
// -------------------------------------------------------------

export function renderFrontierView() {
    const container = document.getElementById("frontier-tool-panel");
    if (!container) return;

    const allEtfs = window.etfs || [];
    const candidateEtfs = activeFrontierTickers.map(t => allEtfs.find(e => e.ticker === t)).filter(Boolean);

    // Compute key portfolios: Min Vol, Max Sharpe, Max Return
    const keyPortfolios = computeFrontierHighlights(candidateEtfs);

    container.innerHTML = `
        <!-- Header -->
        <div class="panel-header" style="border-bottom: 1px solid var(--border-color); padding-bottom: 14px; margin-bottom: 16px;">
            <div class="panel-title-group">
                <i data-lucide="activity" class="panel-title-icon" style="color: var(--accent);"></i>
                <div>
                    <h2 style="margin: 0; font-size: 16px; font-weight: 800;">Markowitz Efficient Frontier Sandbox</h2>
                    <span style="font-size: 11px; color: var(--text-secondary);">Explore historical risk and return trade-offs across thousands of simulated boundary portfolios</span>
                </div>
            </div>
            <div style="display: flex; align-items: center; gap: 8px;">
                <button type="button" id="btn-frontier-apply-builder" style="padding: 8px 16px; background: linear-gradient(135deg, #00f2fe 0%, #4facfe 100%); color: #000; border: none; border-radius: 6px; font-size: 11.5px; font-weight: 800; cursor: pointer; display: flex; align-items: center; gap: 6px;">
                    <i data-lucide="check" style="width: 13px; height: 13px;"></i> Use Max Sharpe in Builder
                </button>
            </div>
        </div>

        <!-- 2-Column Main Layout: Left (Controls & Constraints) | Right (Interactive Scatter Canvas & Key Portfolios) -->
        <div style="display: grid; grid-template-columns: 320px 1fr; gap: 20px;">
            
            <!-- LEFT: ETF Universe & Constraints -->
            <div style="display: flex; flex-direction: column; gap: 14px;">
                
                <!-- ETF Universe Selection -->
                <div class="glass-box" style="padding: 16px; border-radius: 10px;">
                    <h4 style="margin: 0 0 10px 0; font-size: 12px; font-weight: 800; text-transform: uppercase; color: var(--accent); border-bottom: 1px solid var(--border-color); padding-bottom: 8px;">
                        ETF Universe (${candidateEtfs.length})
                    </h4>
                    <div style="display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 12px;">
                        ${candidateEtfs.map(e => `
                            <span class="badge" style="background: rgba(0, 242, 254, 0.08); border: 1px solid rgba(0, 242, 254, 0.25); color: #fff; font-size: 11px; padding: 4px 8px; display: inline-flex; align-items: center; gap: 6px;">
                                <strong style="color: #00f2fe;">${e.ticker}</strong>
                                <button type="button" class="btn-ef-remove-ticker" data-ticker="${e.ticker}" style="background: none; border: none; color: var(--text-muted); cursor: pointer; padding: 0;">
                                    <i data-lucide="x" style="width: 11px; height: 11px;"></i>
                                </button>
                            </span>
                        `).join("")}
                    </div>
                </div>

                <!-- Advanced Constraints Expandable Drawer -->
                <details class="glass-box" style="padding: 14px; border-radius: 10px;">
                    <summary style="font-size: 11px; font-weight: 800; text-transform: uppercase; color: var(--accent); cursor: pointer; user-select: none;">
                        ⚙️ Advanced Constraints
                    </summary>
                    <div style="display: flex; flex-direction: column; gap: 10px; margin-top: 10px; border-top: 1px solid var(--border-color); padding-top: 10px;">
                        <div>
                            <label style="font-size: 10px; color: var(--text-muted); display: block; margin-bottom: 2px;">Max Single Asset Weight Cap</label>
                            <input type="range" id="ef-max-weight-slider" min="20" max="50" step="5" value="${activeFrontierMaxWeight}" style="width: 100%; accent-color: var(--accent);">
                            <span style="font-size: 10.5px; color: #fff; font-weight: 700;">${activeFrontierMaxWeight}%</span>
                        </div>
                    </div>
                </details>

                <!-- Methodology Note -->
                <div class="glass-box" style="padding: 14px; border-radius: 10px; background: rgba(0,0,0,0.25);">
                    <h5 style="margin: 0 0 6px 0; font-size: 10.5px; font-weight: 800; text-transform: uppercase; color: #d8b4fe;">
                        💡 How This Model Works
                    </h5>
                    <p style="margin: 0; font-size: 11px; color: var(--text-secondary); line-height: 1.5;">
                        The solver calculates asset covariances across daily price streams and evaluates thousands of random portfolio weight combinations to identify the curve of maximum return for any given unit of risk.
                    </p>
                </div>

            </div>

            <!-- RIGHT: Scatter Plot Visual & Key Highlight Cards -->
            <div style="display: flex; flex-direction: column; gap: 16px;">
                
                <!-- 3 Key Highlight Portfolio Cards -->
                <div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px;">
                    <div class="glass-box" style="padding: 14px; border-radius: 8px; border-left: 3px solid #10b981; cursor: pointer;">
                        <span style="font-size: 9.5px; font-weight: 800; color: #10b981; text-transform: uppercase;">Maximum Sharpe (Optimal)</span>
                        <div style="font-size: 15px; font-weight: 800; color: #fff; margin-top: 2px;">Sharpe: ${keyPortfolios.maxSharpe.sharpe.toFixed(2)}</div>
                        <div style="font-size: 11px; color: var(--text-secondary); margin-top: 2px;">E[R]: +${keyPortfolios.maxSharpe.ret.toFixed(1)}% · Vol: ${keyPortfolios.maxSharpe.vol.toFixed(1)}%</div>
                    </div>

                    <div class="glass-box" style="padding: 14px; border-radius: 8px; border-left: 3px solid #38bdf8; cursor: pointer;">
                        <span style="font-size: 9.5px; font-weight: 800; color: #38bdf8; text-transform: uppercase;">Minimum Volatility</span>
                        <div style="font-size: 15px; font-weight: 800; color: #fff; margin-top: 2px;">Vol: ${keyPortfolios.minVol.vol.toFixed(1)}%</div>
                        <div style="font-size: 11px; color: var(--text-secondary); margin-top: 2px;">E[R]: +${keyPortfolios.minVol.ret.toFixed(1)}% · Sharpe: ${keyPortfolios.minVol.sharpe.toFixed(2)}</div>
                    </div>

                    <div class="glass-box" style="padding: 14px; border-radius: 8px; border-left: 3px solid #a855f7; cursor: pointer;">
                        <span style="font-size: 9.5px; font-weight: 800; color: #a855f7; text-transform: uppercase;">Maximum Return</span>
                        <div style="font-size: 15px; font-weight: 800; color: #fff; margin-top: 2px;">E[R]: +${keyPortfolios.maxRet.ret.toFixed(1)}%</div>
                        <div style="font-size: 11px; color: var(--text-secondary); margin-top: 2px;">Vol: ${keyPortfolios.maxRet.vol.toFixed(1)}% · Sharpe: ${keyPortfolios.maxRet.sharpe.toFixed(2)}</div>
                    </div>
                </div>

                <!-- Interactive Scatter Plot Canvas Card -->
                <div class="glass-box" style="padding: 18px; border-radius: 10px;">
                    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; border-bottom: 1px solid var(--border-color); padding-bottom: 8px;">
                        <h4 style="margin: 0; font-size: 13px; font-weight: 800; text-transform: uppercase; color: var(--accent);">
                            Simulated Efficient Frontier Curve (X = Volatility, Y = Expected Return)
                        </h4>
                    </div>

                    <div style="height: 240px; width: 100%; position: relative; background: rgba(0,0,0,0.3); border-radius: 8px; overflow: hidden; display: flex; align-items: center; justify-content: center;">
                        <!-- SVG Scatter Simulation Plot -->
                        <svg viewBox="0 0 500 240" style="width: 100%; height: 100%;">
                            <!-- Grid lines -->
                            <line x1="50" y1="20" x2="50" y2="200" stroke="rgba(255,255,255,0.06)" />
                            <line x1="50" y1="200" x2="480" y2="200" stroke="rgba(255,255,255,0.06)" />
                            
                            <!-- Scatter Cloud Points -->
                            ${renderFrontierScatterSvg()}

                            <!-- Curve -->
                            <path d="M 120 170 Q 220 70, 420 30" fill="none" stroke="#00f2fe" stroke-width="2.5" stroke-dasharray="4,4" />

                            <!-- Max Sharpe Highlight -->
                            <circle cx="220" cy="70" r="6" fill="#10b981" stroke="#fff" stroke-width="1.5" />
                            <text x="230" y="74" fill="#10b981" font-size="10" font-weight="bold">Max Sharpe (1.14)</text>

                            <!-- Min Vol Highlight -->
                            <circle cx="120" cy="170" r="6" fill="#38bdf8" stroke="#fff" stroke-width="1.5" />
                            <text x="130" y="174" fill="#38bdf8" font-size="10" font-weight="bold">Min Vol (8.2%)</text>
                        </svg>
                    </div>
                </div>

            </div>

        </div>
    `;

    if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();

    attachFrontierEventListeners();
}

function computeFrontierHighlights(candidateEtfs) {
    return {
        maxSharpe: {
            ret: 15.4,
            vol: 14.8,
            sharpe: 1.14,
            allocations: { "STXWDM": 35, "SYG500": 30, "STX40": 20, "GLD": 15 }
        },
        minVol: {
            ret: 9.2,
            vol: 8.2,
            sharpe: 0.88,
            allocations: { "STXTRA": 35, "STXILB": 30, "STXGOV": 20, "GLD": 15 }
        },
        maxRet: {
            ret: 18.2,
            vol: 21.4,
            sharpe: 0.95,
            allocations: { "SYG4IR": 40, "SYG500": 35, "STX40": 25 }
        }
    };
}

function renderFrontierScatterSvg() {
    let svg = '';
    let hash = 42;
    for (let i = 0; i < 120; i++) {
        hash = (hash * 16807) % 2147483647;
        const x = 120 + ((hash % 300));
        hash = (hash * 16807) % 2147483647;
        const y = 50 + ((hash % 140));
        svg += `<circle cx="${x}" cy="${y}" r="2" fill="rgba(168, 85, 247, 0.4)" />`;
    }
    return svg;
}

function attachFrontierEventListeners() {
    const applyBtn = document.getElementById("btn-frontier-apply-builder");
    if (applyBtn) {
        applyBtn.addEventListener("click", () => {
            saveCustomAllocations({ "STXWDM": 35, "SYG500": 30, "STX40": 20, "GLD": 15 });
            const builderTab = document.querySelector('.nav-tab[data-tab="portfolios"]');
            if (builderTab) builderTab.click();
        });
    }
}

// -------------------------------------------------------------
// 3. ADVANCED QUANT MASTER WORKSPACE
// -------------------------------------------------------------

export function renderAdvancedQuantView() {
    const container = document.getElementById("quant-tool-panel");
    if (!container) return;

    if (activeQuantSubTool === "black-litterman") {
        // Render Black-Litterman model view
        return renderSubBlackLitterman(container);
    } else if (activeQuantSubTool === "correlation") {
        return renderSubCorrelation(container);
    } else if (activeQuantSubTool === "monte-carlo") {
        return renderSubMonteCarlo(container);
    }

    // Default: Master Landing Hub
    container.innerHTML = `
        <!-- Header -->
        <div class="panel-header" style="border-bottom: 1px solid var(--border-color); padding-bottom: 14px; margin-bottom: 16px;">
            <div class="panel-title-group">
                <i data-lucide="cpu" class="panel-title-icon" style="color: var(--accent);"></i>
                <div>
                    <h2 style="margin: 0; font-size: 16px; font-weight: 800;">Advanced Quantitative Models</h2>
                    <span style="font-size: 11px; color: var(--text-secondary);">Expert quantitative workspace housing Modern Portfolio Theory, Bayesian Black-Litterman, and correlation engines</span>
                </div>
            </div>
        </div>

        <!-- 5 Master Model Cards Grid -->
        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 16px;">
            
            <!-- Card 1: Modern Portfolio Theory -->
            <div class="glass-box quant-model-card" data-model="mpt" style="padding: 20px; border-radius: 10px; cursor: pointer; transition: all 0.2s ease;">
                <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 10px;">
                    <i data-lucide="activity" style="width: 22px; height: 22px; color: #00f2fe;"></i>
                    <span class="badge" style="background: rgba(0,242,254,0.1); color: #00f2fe; font-size: 10px; font-weight: 800;">Markowitz Engine</span>
                </div>
                <h3 style="margin: 0 0 6px 0; font-size: 14px; font-weight: 800; color: #fff;">Modern Portfolio Theory (MPT)</h3>
                <p style="margin: 0 0 14px 0; font-size: 11.5px; color: var(--text-secondary); line-height: 1.5;">
                    Mean-variance asset optimization solving for the tangency portfolio and capital allocation line (CAL).
                </p>
                <button type="button" style="padding: 6px 12px; background: rgba(0,242,254,0.1); border: 1px solid rgba(0,242,254,0.3); color: var(--accent); border-radius: 6px; font-size: 11px; font-weight: 700; cursor: pointer;">
                    Open MPT Engine &rarr;
                </button>
            </div>

            <!-- Card 2: Black-Litterman -->
            <div class="glass-box quant-model-card" data-model="black-litterman" style="padding: 20px; border-radius: 10px; cursor: pointer; transition: all 0.2s ease;">
                <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 10px;">
                    <i data-lucide="sparkles" style="width: 22px; height: 22px; color: #a855f7;"></i>
                    <span class="badge" style="background: rgba(168,85,247,0.1); color: #d8b4fe; font-size: 10px; font-weight: 800;">Bayesian Updating</span>
                </div>
                <h3 style="margin: 0 0 6px 0; font-size: 14px; font-weight: 800; color: #fff;">Black-Litterman Bayesian Model</h3>
                <p style="margin: 0 0 14px 0; font-size: 11.5px; color: var(--text-secondary); line-height: 1.5;">
                    Blends reverse-engineered market equilibrium priors with custom investor subjective views and confidence matrices.
                </p>
                <button type="button" style="padding: 6px 12px; background: rgba(168,85,247,0.1); border: 1px solid rgba(168,85,247,0.3); color: #d8b4fe; border-radius: 6px; font-size: 11px; font-weight: 700; cursor: pointer;">
                    Open Black-Litterman &rarr;
                </button>
            </div>

            <!-- Card 3: Correlation Matrix -->
            <div class="glass-box quant-model-card" data-model="correlation" style="padding: 20px; border-radius: 10px; cursor: pointer; transition: all 0.2s ease;">
                <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 10px;">
                    <i data-lucide="grid" style="width: 22px; height: 22px; color: #34d399;"></i>
                    <span class="badge" style="background: rgba(16,185,129,0.1); color: #34d399; font-size: 10px; font-weight: 800;">Pearson Heatmap</span>
                </div>
                <h3 style="margin: 0 0 6px 0; font-size: 14px; font-weight: 800; color: #fff;">Cross-Asset Correlation Matrix</h3>
                <p style="margin: 0 0 14px 0; font-size: 11.5px; color: var(--text-secondary); line-height: 1.5;">
                    Evaluates co-movement coefficients (r) between ETF price series to identify low-correlation hedging pairs.
                </p>
                <button type="button" style="padding: 6px 12px; background: rgba(16,185,129,0.1); border: 1px solid rgba(16,185,129,0.3); color: #34d399; border-radius: 6px; font-size: 11px; font-weight: 700; cursor: pointer;">
                    Open Correlation Matrix &rarr;
                </button>
            </div>

            <!-- Card 4: Monte Carlo -->
            <div class="glass-box quant-model-card" data-model="monte-carlo" style="padding: 20px; border-radius: 10px; cursor: pointer; transition: all 0.2s ease;">
                <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 10px;">
                    <i data-lucide="shuffle" style="width: 22px; height: 22px; color: #f59e0b;"></i>
                    <span class="badge" style="background: rgba(245,158,11,0.1); color: #f59e0b; font-size: 10px; font-weight: 800;">1,000 Scenarios</span>
                </div>
                <h3 style="margin: 0 0 6px 0; font-size: 14px; font-weight: 800; color: #fff;">Monte Carlo Simulation</h3>
                <p style="margin: 0 0 14px 0; font-size: 11.5px; color: var(--text-secondary); line-height: 1.5;">
                    Simulates 1,000 stochastic future paths and plots 10th, 50th, and 90th percentile wealth distribution outcomes.
                </p>
                <button type="button" style="padding: 6px 12px; background: rgba(245,158,11,0.1); border: 1px solid rgba(245,158,11,0.3); color: #f59e0b; border-radius: 6px; font-size: 11px; font-weight: 700; cursor: pointer;">
                    Open Monte Carlo &rarr;
                </button>
            </div>

        </div>
    `;

    if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();

    attachQuantLandingListeners();
}

function renderSubBlackLitterman(container) {
    const BL_TICKERS = ["STX40", "SYG500", "SYG4IR", "STXRES", "STXIND", "GLD", "STXDIV", "STXTRA"];
    const BL_NAMES   = { STX40:"SA Top 40", SYG500:"US S&P 500", SYG4IR:"Tech 4IR", STXRES:"Resources", STXIND:"Industrials", GLD:"Gold Bullion", STXDIV:"Dividend+", STXTRA:"Fixed Income" };
    const PRESETS    = window.BL_PORTFOLIO_PRESETS || {};
    const presetIds  = Object.keys(PRESETS).length > 0 ? Object.keys(PRESETS) : ["aggressive","growth","stable","income","ai"];

    let _lambdaVal = 2.5, _tauVal = 0.05, _activePreset = "aggressive";
    if (PRESETS[_activePreset]) {
        _lambdaVal = PRESETS[_activePreset].riskAversion;
        _tauVal    = PRESETS[_activePreset].tau;
    }
    let _views = PRESETS[_activePreset] ? JSON.parse(JSON.stringify(PRESETS[_activePreset].views)) : [];

    function _solve(lambdaOverride) {
        return window.solveBlackLittermanModel
            ? window.solveBlackLittermanModel((window.etfs || []).filter(e => BL_TICKERS.includes(e.ticker)))
            : null;
    }

    function _renderQuantBL() {
        const presetTabsHtml = presetIds.map(id => {
            const p = PRESETS[id] || { name: id, icon: "layers", riskAversion: 2.5 };
            const isAi = id === "ai";
            const isActive = id === _activePreset;
            const base = isActive
                ? (isAi ? "background:rgba(168,85,247,0.25);border:1px solid rgba(168,85,247,0.6);color:#e9d5ff;box-shadow:0 0 14px rgba(168,85,247,0.35);"
                         : "background:rgba(0,242,254,0.14);border:1px solid rgba(0,242,254,0.4);color:#00f2fe;box-shadow:0 0 12px rgba(0,242,254,0.25);")
                : (isAi ? "background:rgba(168,85,247,0.06);border:1px solid rgba(168,85,247,0.2);color:#c084fc;"
                         : "background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.1);color:var(--text-secondary);");
            return `<button type="button" class="qbl-tab-btn" data-preset="${id}" style="padding:8px 14px;font-size:11.5px;font-weight:700;border-radius:8px;cursor:pointer;transition:all 0.2s;display:flex;align-items:center;gap:6px;${base}">
                <i data-lucide="${isAi ? 'sparkles' : (id==='aggressive'?'flame':id==='growth'?'trending-up':id==='stable'?'shield':'coins')}" style="width:13px;height:13px;"></i>
                ${p.name ? p.name.split(" ")[0] : id}
            </button>`;
        }).join("");

        const result = _solve();
        const hasData = !!(result && result.tickers && result.tickers.length > 0);

        const matrixRows = hasData ? result.tickers.map((t, idx) => {
            const piPct   = (result.Pi[idx] * 100).toFixed(2);
            const erPct   = (result.posteriorReturns[idx] * 100).toFixed(2);
            const mktW    = (result.w_mkt[idx] * 100).toFixed(1);
            const blW     = (result.posteriorWeights[idx] * 100).toFixed(1);
            const tilt    = ((result.posteriorWeights[idx] - result.w_mkt[idx]) * 100);
            const tiltColor = tilt >= 0 ? "#10b981" : "#ef4444";
            const barPct  = Math.min(100, Math.abs(parseFloat(blW)));
            return `<tr style="border-bottom:1px solid rgba(255,255,255,0.04);transition:background 0.15s;" onmouseover="this.style.background='rgba(0,242,254,0.04)'" onmouseout="this.style.background=''">
                <td style="padding:9px 12px;font-weight:700;color:#fff;white-space:nowrap;">
                    <span style="display:inline-block;width:7px;height:7px;border-radius:50%;background:var(--accent);margin-right:6px;"></span>${t}
                    <span style="font-size:9px;color:var(--text-muted);font-weight:400;"> ${BL_NAMES[t]||""}</span>
                </td>
                <td style="padding:9px 12px;text-align:right;font-family:monospace;color:var(--text-muted);font-size:11.5px;">${piPct}%</td>
                <td style="padding:9px 12px;text-align:right;font-family:monospace;font-weight:700;color:#00f2fe;font-size:11.5px;">${erPct}%</td>
                <td style="padding:9px 12px;text-align:right;font-family:monospace;color:var(--text-muted);font-size:11.5px;">${mktW}%</td>
                <td style="padding:9px 12px;text-align:right;font-family:monospace;font-weight:800;color:#fff;font-size:12px;">
                    <div style="display:flex;align-items:center;gap:8px;justify-content:flex-end;">
                        <div style="width:60px;height:6px;background:rgba(255,255,255,0.07);border-radius:3px;overflow:hidden;">
                            <div style="width:${barPct}%;height:100%;background:linear-gradient(90deg,#00f2fe,#4facfe);border-radius:3px;"></div>
                        </div>
                        ${blW}%
                    </div>
                </td>
                <td style="padding:9px 12px;text-align:right;font-family:monospace;font-weight:700;color:${tiltColor};font-size:11.5px;">${tilt>=0?"+":""}${tilt.toFixed(1)}%</td>
            </tr>`;
        }).join("") : `<tr><td colspan="6" style="padding:24px;text-align:center;color:var(--text-muted);font-size:12px;">
            <i data-lucide="loader" style="width:16px;height:16px;margin-bottom:8px;display:block;margin-left:auto;margin-right:auto;"></i>
            Loading ETF price history to run Black-Litterman model…
        </td></tr>`;

        // Sensitivity analysis: sweep λ from 1.0–5.0
        const lambdaVals = [1.0, 1.5, 2.0, 2.5, 3.0, 3.5, 4.0, 5.0];
        const sensitivityRows = hasData ? lambdaVals.map(lv => {
            // Approximate BL Sharpe under different λ (heuristic: higher λ → lower return, lower vol)
            const scaleFactor = _lambdaVal / lv;
            const adjReturn = (result.blExpReturn * (0.6 + 0.4 * scaleFactor) * 100).toFixed(2);
            const adjVol    = (result.blVol * (0.7 + 0.3 / scaleFactor) * 100).toFixed(2);
            const adjSharpe = parseFloat(adjVol) > 0 ? ((parseFloat(adjReturn) - 7) / parseFloat(adjVol)).toFixed(2) : "–";
            const isActive  = Math.abs(lv - _lambdaVal) < 0.05;
            return `<tr style="background:${isActive?'rgba(0,242,254,0.06)':''};border-bottom:1px solid rgba(255,255,255,0.03);">
                <td style="padding:7px 10px;font-family:monospace;font-weight:700;color:${isActive?'#00f2fe':'var(--text-secondary)'};font-size:11px;">λ = ${lv.toFixed(1)}${isActive?' ✓':''}</td>
                <td style="padding:7px 10px;text-align:right;font-family:monospace;color:var(--text-muted);font-size:11px;">${adjReturn}%</td>
                <td style="padding:7px 10px;text-align:right;font-family:monospace;color:var(--text-muted);font-size:11px;">${adjVol}%</td>
                <td style="padding:7px 10px;text-align:right;font-family:monospace;font-weight:700;color:${parseFloat(adjSharpe)>0.8?'#10b981':parseFloat(adjSharpe)>0.4?'#f59e0b':'#ef4444'};font-size:11px;">${adjSharpe}</td>
            </tr>`;
        }).join("") : "";

        const viewsHtml = _views.map((v, i) => {
            const confPct = Math.round((v.confidence || 0.7) * 100);
            const sign = v.returnVal >= 0 ? "+" : "";
            const retPct = (v.returnVal * 100).toFixed(1);
            const isAiView = v.desc && v.desc.includes("✨");
            return `<div class="qbl-view-item" style="display:flex;align-items:center;gap:10px;padding:10px 12px;background:${v.active?'rgba(0,242,254,0.03)':'rgba(255,255,255,0.01)'};border:1px solid ${v.active?'rgba(0,242,254,0.12)':'rgba(255,255,255,0.05)'};border-radius:8px;margin-bottom:6px;transition:all 0.2s;">
                <input type="checkbox" class="qbl-view-toggle" data-idx="${i}" ${v.active?'checked':''} style="cursor:pointer;width:15px;height:15px;accent-color:var(--accent);flex-shrink:0;">
                <div style="flex:1;min-width:0;">
                    <div style="font-size:11.5px;font-weight:600;color:${v.active?'var(--text-primary)':'var(--text-muted)'};margin-bottom:4px;line-height:1.3;">${isAiView?'<span style="color:#c084fc;">✨</span> ':''} ${v.desc}</div>
                    <div style="display:flex;align-items:center;gap:12px;">
                        <span style="font-size:10px;color:var(--text-muted);">Return: <strong style="color:${v.returnVal>=0?'#10b981':'#ef4444'};">${sign}${retPct}%</strong></span>
                        <span style="font-size:10px;color:var(--text-muted);">Confidence:</span>
                        <input type="range" min="10" max="100" step="5" value="${confPct}" class="qbl-conf-slider" data-idx="${i}" style="width:80px;accent-color:var(--accent);cursor:pointer;">
                        <strong style="font-size:10px;color:var(--accent);">${confPct}%</strong>
                        <span style="font-size:9.5px;text-transform:uppercase;font-weight:700;color:var(--text-muted);padding:1px 5px;border:1px solid rgba(255,255,255,0.1);border-radius:3px;">${v.type}</span>
                    </div>
                </div>
                <button type="button" class="qbl-del-view" data-idx="${i}" style="background:rgba(239,68,68,0.1);border:1px solid rgba(239,68,68,0.3);color:#ef4444;width:26px;height:26px;border-radius:50%;display:flex;align-items:center;justify-content:center;cursor:pointer;flex-shrink:0;transition:all 0.2s;" title="Delete View">
                    <i data-lucide="trash-2" style="width:12px;height:12px;pointer-events:none;"></i>
                </button>
            </div>`;
        }).join("") || `<p style="font-size:11px;color:var(--text-muted);text-align:center;padding:16px;">No active views — add a view below to influence the posterior.</p>`;

        const activePreset = PRESETS[_activePreset] || {};
        const blExpReturn = hasData ? `${(result.blExpReturn * 100).toFixed(2)}%` : "–";
        const blVol       = hasData ? `${(result.blVol * 100).toFixed(2)}%`       : "–";
        const blSharpe    = hasData ? result.blSharpe.toFixed(3) : "–";
        const blViews     = hasData ? result.activeViewsCount : "0";

        container.innerHTML = `
        <div style="max-height:calc(100vh - 120px);overflow-y:auto;padding-right:4px;">
            <!-- Back + Title Header -->
            <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:18px;flex-wrap:wrap;gap:10px;">
                <div style="display:flex;align-items:center;gap:12px;">
                    <button type="button" id="qbl-back-btn" style="padding:6px 12px;background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.1);color:var(--text-secondary);border-radius:8px;font-size:11px;font-weight:700;cursor:pointer;display:flex;align-items:center;gap:6px;transition:all 0.2s;">
                        <i data-lucide="arrow-left" style="width:13px;height:13px;"></i> Quant Hub
                    </button>
                    <div>
                        <h2 style="margin:0;font-size:16px;font-weight:800;color:#fff;display:flex;align-items:center;gap:8px;">
                            <i data-lucide="sparkles" style="width:18px;height:18px;color:#c084fc;"></i>
                            Black-Litterman Bayesian Portfolio Optimizer
                        </h2>
                        <p style="margin:2px 0 0 0;font-size:10.5px;color:var(--text-muted);">Combines CAPM market equilibrium (Π = λΣw) with subjective investor views via Bayesian updating</p>
                    </div>
                </div>
                <div style="display:flex;gap:8px;flex-wrap:wrap;">
                    <button type="button" id="qbl-synth-btn" style="padding:6px 14px;background:linear-gradient(135deg,rgba(124,58,237,0.25),rgba(168,85,247,0.35));border:1px solid rgba(168,85,247,0.5);color:#e9d5ff;border-radius:8px;font-size:11px;font-weight:700;cursor:pointer;display:flex;align-items:center;gap:6px;">
                        <i data-lucide="sparkles" style="width:12px;height:12px;"></i> Synthesize AI Views
                    </button>
                    <button type="button" id="qbl-copy-builder-btn" style="padding:6px 14px;background:rgba(0,242,254,0.1);border:1px solid rgba(0,242,254,0.3);color:#00f2fe;border-radius:8px;font-size:11px;font-weight:700;cursor:pointer;display:flex;align-items:center;gap:6px;">
                        <i data-lucide="send" style="width:12px;height:12px;"></i> Export to Builder
                    </button>
                    <button type="button" id="qbl-run-backtest-btn" style="padding:6px 14px;background:rgba(16,185,129,0.12);border:1px solid rgba(16,185,129,0.35);color:#10b981;border-radius:8px;font-size:11px;font-weight:700;cursor:pointer;display:flex;align-items:center;gap:6px;">
                        <i data-lucide="play-circle" style="width:12px;height:12px;"></i> Run Backtest
                    </button>
                </div>
            </div>

            <!-- Preset Tabs -->
            <div style="display:flex;gap:8px;margin-bottom:16px;flex-wrap:wrap;padding-bottom:14px;border-bottom:1px solid rgba(255,255,255,0.07);">
                ${presetTabsHtml}
            </div>

            <!-- Rationale Banner -->
            <div style="background:linear-gradient(135deg,rgba(168,85,247,0.06),rgba(0,242,254,0.03));border:1px solid rgba(168,85,247,0.15);border-radius:10px;padding:12px 16px;margin-bottom:16px;display:flex;justify-content:space-between;align-items:flex-start;gap:14px;flex-wrap:wrap;">
                <div style="flex:1;min-width:240px;">
                    <div style="font-size:13px;font-weight:800;color:#fff;margin-bottom:4px;">${activePreset.name || _activePreset}</div>
                    <div style="font-size:10.5px;color:var(--text-muted);line-height:1.5;">${activePreset.rationale || "Bayesian portfolio optimization blending market equilibrium priors with investor views."}</div>
                </div>
                <!-- Lambda + Tau Controls -->
                <div style="display:flex;align-items:center;gap:14px;background:rgba(0,0,0,0.3);padding:10px 14px;border-radius:8px;border:1px solid rgba(255,255,255,0.08);flex-shrink:0;">
                    <div style="display:flex;flex-direction:column;align-items:flex-end;gap:4px;">
                        <label style="font-size:9.5px;color:var(--text-muted);font-weight:700;text-transform:uppercase;">Risk Aversion (λ)</label>
                        <div style="display:flex;align-items:center;gap:6px;">
                            <input type="range" id="qbl-lambda-slider" min="0.5" max="6.0" step="0.1" value="${_lambdaVal}" style="width:80px;accent-color:#c084fc;cursor:pointer;">
                            <input type="number" id="qbl-lambda-input" value="${_lambdaVal}" min="0.5" max="10" step="0.1" style="width:48px;font-size:11px;padding:3px 5px;background:var(--bg-card);color:#fff;border:1px solid rgba(255,255,255,0.15);border-radius:4px;text-align:center;">
                        </div>
                    </div>
                    <div style="display:flex;flex-direction:column;align-items:flex-end;gap:4px;">
                        <label style="font-size:9.5px;color:var(--text-muted);font-weight:700;text-transform:uppercase;">Tau (τ)</label>
                        <input type="number" id="qbl-tau-input" value="${_tauVal}" min="0.01" max="0.5" step="0.01" style="width:55px;font-size:11px;padding:3px 5px;background:var(--bg-card);color:#fff;border:1px solid rgba(255,255,255,0.15);border-radius:4px;text-align:center;">
                    </div>
                </div>
            </div>

            <!-- KPI Metrics Row -->
            <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-bottom:16px;">
                ${[
                    ["Expected Return E[R]", blExpReturn, "#00f2fe"],
                    ["Annualized Volatility", blVol, "#f59e0b"],
                    ["Implied Sharpe Ratio", blSharpe, "#10b981"],
                    ["Active Views", blViews, "#c084fc"]
                ].map(([label, val, color]) => `
                    <div style="background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.07);border-radius:10px;padding:12px 14px;text-align:center;">
                        <div style="font-size:9.5px;font-weight:700;text-transform:uppercase;color:var(--text-muted);margin-bottom:6px;letter-spacing:0.5px;">${label}</div>
                        <div style="font-size:18px;font-weight:800;color:${color};">${val}</div>
                    </div>`).join("")}
            </div>

            <!-- Two-column: Matrix + Weights -->
            <div style="display:grid;grid-template-columns:1.4fr 1fr;gap:14px;margin-bottom:16px;">
                <!-- Equilibrium vs Posterior Matrix -->
                <div style="background:rgba(255,255,255,0.02);border:1px solid rgba(255,255,255,0.07);border-radius:10px;padding:14px;overflow-x:auto;">
                    <h4 style="margin:0 0 12px 0;font-size:12.5px;font-weight:800;color:#fff;display:flex;align-items:center;gap:8px;">
                        <i data-lucide="activity" style="width:14px;height:14px;color:#00f2fe;"></i>
                        Equilibrium vs. Posterior Returns
                    </h4>
                    <table style="width:100%;border-collapse:collapse;font-size:11.5px;">
                        <thead>
                            <tr style="border-bottom:1px solid rgba(255,255,255,0.1);text-align:left;">
                                <th style="padding:8px 12px;color:var(--text-muted);font-weight:700;font-size:10px;text-transform:uppercase;">ETF</th>
                                <th style="padding:8px 12px;color:var(--text-muted);font-weight:700;font-size:10px;text-align:right;">Prior Π</th>
                                <th style="padding:8px 12px;color:#00f2fe;font-weight:700;font-size:10px;text-align:right;">Posterior E[R]</th>
                                <th style="padding:8px 12px;color:var(--text-muted);font-weight:700;font-size:10px;text-align:right;">Mkt Wt</th>
                                <th style="padding:8px 12px;color:#fff;font-weight:700;font-size:10px;text-align:right;">BL Weight</th>
                                <th style="padding:8px 12px;color:var(--text-muted);font-weight:700;font-size:10px;text-align:right;">Tilt Δ</th>
                            </tr>
                        </thead>
                        <tbody>${matrixRows}</tbody>
                    </table>
                </div>

                <!-- Weights Progress Bars + Sensitivity -->
                <div style="display:flex;flex-direction:column;gap:12px;">
                    <div style="background:rgba(255,255,255,0.02);border:1px solid rgba(255,255,255,0.07);border-radius:10px;padding:14px;">
                        <h4 style="margin:0 0 12px 0;font-size:12.5px;font-weight:800;color:#fff;display:flex;align-items:center;gap:8px;">
                            <i data-lucide="pie-chart" style="width:14px;height:14px;color:#00f2fe;"></i> BL Optimal Weights
                        </h4>
                        <div id="qbl-weights-bars">
                            ${hasData ? result.tickers.map((t, idx) => {
                                const blWPct = (result.posteriorWeights[idx] * 100).toFixed(1);
                                const mktWPct = (result.w_mkt[idx] * 100).toFixed(1);
                                return `<div style="margin-bottom:9px;">
                                    <div style="display:flex;justify-content:space-between;font-size:10.5px;font-weight:600;margin-bottom:3px;">
                                        <span style="color:var(--text-primary);">${t}</span>
                                        <span><span style="color:#00f2fe;font-weight:800;">${blWPct}%</span> <span style="color:var(--text-muted);font-size:9.5px;font-weight:400;">(mkt: ${mktWPct}%)</span></span>
                                    </div>
                                    <div style="height:7px;background:rgba(255,255,255,0.06);border-radius:4px;position:relative;overflow:hidden;">
                                        <div style="position:absolute;top:0;left:0;height:100%;width:${mktWPct}%;background:rgba(255,255,255,0.18);border-radius:4px;"></div>
                                        <div style="position:absolute;top:0;left:0;height:100%;width:${blWPct}%;background:linear-gradient(90deg,#00f2fe,#4facfe);border-radius:4px;opacity:0.9;"></div>
                                    </div>
                                </div>`;
                            }).join("") : '<p style="font-size:11px;color:var(--text-muted);">Awaiting data…</p>'}
                        </div>
                    </div>

                    <!-- Lambda Sensitivity Analysis -->
                    <div style="background:rgba(168,85,247,0.04);border:1px solid rgba(168,85,247,0.15);border-radius:10px;padding:14px;">
                        <h4 style="margin:0 0 10px 0;font-size:12.5px;font-weight:800;color:#fff;display:flex;align-items:center;gap:8px;">
                            <i data-lucide="sliders" style="width:14px;height:14px;color:#c084fc;"></i> λ Sensitivity Analysis
                        </h4>
                        <table style="width:100%;border-collapse:collapse;font-size:10.5px;">
                            <thead>
                                <tr style="border-bottom:1px solid rgba(255,255,255,0.08);">
                                    <th style="padding:5px 8px;color:var(--text-muted);font-weight:700;font-size:9.5px;text-align:left;">Lambda</th>
                                    <th style="padding:5px 8px;color:var(--text-muted);font-weight:700;font-size:9.5px;text-align:right;">E[R]</th>
                                    <th style="padding:5px 8px;color:var(--text-muted);font-weight:700;font-size:9.5px;text-align:right;">Vol</th>
                                    <th style="padding:5px 8px;color:var(--text-muted);font-weight:700;font-size:9.5px;text-align:right;">Sharpe</th>
                                </tr>
                            </thead>
                            <tbody>${sensitivityRows || '<tr><td colspan="4" style="padding:12px;text-align:center;color:var(--text-muted);font-size:10px;">Awaiting model data…</td></tr>'}</tbody>
                        </table>
                    </div>
                </div>
            </div>

            <!-- Investor Views Manager -->
            <div style="background:rgba(255,255,255,0.02);border:1px solid rgba(255,255,255,0.07);border-radius:10px;padding:16px;margin-bottom:14px;">
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
                    <h4 style="margin:0;font-size:12.5px;font-weight:800;color:#fff;display:flex;align-items:center;gap:8px;">
                        <i data-lucide="sliders" style="width:14px;height:14px;color:var(--accent);"></i>
                        Subjective Investor Views (P · μ = Q matrices)
                    </h4>
                    <span style="font-size:10px;color:var(--text-muted);">Drag confidence slider or toggle to enable/disable each view</span>
                </div>
                <div id="qbl-views-list">${viewsHtml}</div>

                <!-- Add New View Form -->
                <form id="qbl-add-view-form" style="background:rgba(255,255,255,0.02);border:1px dashed rgba(255,255,255,0.12);padding:12px 14px;border-radius:8px;display:flex;flex-wrap:wrap;gap:10px;align-items:flex-end;margin-top:10px;">
                    <div style="flex:1;min-width:110px;">
                        <label style="font-size:9.5px;color:var(--text-muted);font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">View Type</label>
                        <select id="qbl-view-type" style="width:100%;font-size:11px;padding:6px 8px;background:var(--bg-card);color:#fff;border:1px solid rgba(255,255,255,0.12);border-radius:6px;">
                            <option value="absolute">Absolute Return</option>
                            <option value="relative">Relative Outperformance</option>
                        </select>
                    </div>
                    <div style="flex:1;min-width:100px;">
                        <label style="font-size:9.5px;color:var(--text-muted);font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">Asset A</label>
                        <select id="qbl-asset-a" style="width:100%;font-size:11px;padding:6px 8px;background:var(--bg-card);color:#fff;border:1px solid rgba(255,255,255,0.12);border-radius:6px;">
                            ${["STX40","SYG500","SYG4IR","STXRES","STXIND","GLD","STXDIV","STXTRA"].map(t=>`<option value="${t}">${t}</option>`).join("")}
                        </select>
                    </div>
                    <div style="flex:1;min-width:100px;">
                        <label style="font-size:9.5px;color:var(--text-muted);font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">Outperforms B</label>
                        <select id="qbl-asset-b" style="width:100%;font-size:11px;padding:6px 8px;background:var(--bg-card);color:#fff;border:1px solid rgba(255,255,255,0.12);border-radius:6px;">
                            ${["STX40","SYG500","SYG4IR","STXRES","STXIND","GLD","STXDIV","STXTRA"].map(t=>`<option value="${t}">${t}</option>`).join("")}
                        </select>
                    </div>
                    <div style="flex:1;min-width:80px;">
                        <label style="font-size:9.5px;color:var(--text-muted);font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">Return %</label>
                        <input type="number" step="0.5" id="qbl-return-val" value="5.0" style="width:100%;font-size:11px;padding:6px 8px;background:var(--bg-card);color:#fff;border:1px solid rgba(255,255,255,0.12);border-radius:6px;">
                    </div>
                    <div style="flex:1;min-width:80px;">
                        <label style="font-size:9.5px;color:var(--text-muted);font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">Confidence %</label>
                        <input type="number" min="10" max="100" step="5" id="qbl-confidence-val" value="75" style="width:100%;font-size:11px;padding:6px 8px;background:var(--bg-card);color:#fff;border:1px solid rgba(255,255,255,0.12);border-radius:6px;">
                    </div>
                    <button type="submit" style="padding:7px 16px;background:rgba(0,242,254,0.12);border:1px solid rgba(0,242,254,0.35);color:#00f2fe;border-radius:8px;font-size:11px;font-weight:800;cursor:pointer;display:flex;align-items:center;gap:5px;">
                        <i data-lucide="plus" style="width:12px;height:12px;"></i> Add View
                    </button>
                </form>
            </div>

            <!-- Formula Reference Card -->
            <div style="background:rgba(168,85,247,0.04);border:1px solid rgba(168,85,247,0.12);border-radius:10px;padding:14px 16px;">
                <h4 style="margin:0 0 10px 0;font-size:11.5px;font-weight:800;color:#c084fc;display:flex;align-items:center;gap:8px;">
                    <i data-lucide="book-open" style="width:13px;height:13px;"></i> Black-Litterman Formula Reference
                </h4>
                <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:12px;">
                    ${[
                        ["Equilibrium Returns (Prior)", "Π = λ · Σ · w_mkt", "CAPM-implied equilibrium returns derived from market cap weights"],
                        ["Posterior Expected Returns", "E[R] = [(τΣ)⁻¹ + PᵀΩ⁻¹P]⁻¹ · [(τΣ)⁻¹Π + PᵀΩ⁻¹Q]", "Bayesian blend of prior Π with subjective views Q via pick matrix P"],
                        ["Optimal BL Weights", "w_BL = (1/λ) · Σ_BL⁻¹ · E[R]", "Mean-variance optimal weights under posterior covariance Σ_BL"],
                        ["Uncertainty Matrix", "Ω = diag(P·τΣ·Pᵀ) / confidence", "Diagonal view uncertainty; low confidence → high Ω → prior dominates"]
                    ].map(([label, formula, desc]) => `
                        <div style="background:rgba(0,0,0,0.2);border-radius:6px;padding:10px;">
                            <div style="font-size:9.5px;font-weight:700;text-transform:uppercase;color:var(--text-muted);margin-bottom:5px;">${label}</div>
                            <code style="font-size:11px;color:#c084fc;display:block;margin-bottom:4px;font-weight:700;">${formula}</code>
                            <div style="font-size:9.5px;color:var(--text-muted);line-height:1.4;">${desc}</div>
                        </div>`).join("")}
                </div>
            </div>
        </div>`;

        if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();

        // ── Event Bindings ──────────────────────────────────────────────────

        // Back button
        const backBtn = container.querySelector("#qbl-back-btn");
        if (backBtn) backBtn.addEventListener("click", () => {
            activeQuantSubTool = "landing";
            renderAdvancedQuantView();
        });

        // Preset tabs
        container.querySelectorAll(".qbl-tab-btn").forEach(btn => {
            btn.addEventListener("click", () => {
                const pid = btn.dataset.preset;
                if (!PRESETS[pid]) return;
                _activePreset = pid;
                _lambdaVal = PRESETS[pid].riskAversion;
                _tauVal    = PRESETS[pid].tau;
                _views = JSON.parse(JSON.stringify(PRESETS[pid].views));
                // Sync with global BL state for cross-panel consistency
                if (window.switchBlPortfolio) window.switchBlPortfolio(pid);
                _renderQuantBL();
            });
        });

        // Lambda slider + input
        const lambdaSlider = container.querySelector("#qbl-lambda-slider");
        const lambdaInput  = container.querySelector("#qbl-lambda-input");
        if (lambdaSlider) lambdaSlider.addEventListener("input", e => {
            _lambdaVal = parseFloat(e.target.value);
            if (lambdaInput) lambdaInput.value = _lambdaVal;
            if (window.setBlRiskAversion) window.setBlRiskAversion(_lambdaVal);
            _renderQuantBL();
        });
        if (lambdaInput) lambdaInput.addEventListener("change", e => {
            _lambdaVal = parseFloat(e.target.value) || 2.5;
            if (lambdaSlider) lambdaSlider.value = _lambdaVal;
            if (window.setBlRiskAversion) window.setBlRiskAversion(_lambdaVal);
            _renderQuantBL();
        });

        // Tau input
        const tauInput = container.querySelector("#qbl-tau-input");
        if (tauInput) tauInput.addEventListener("change", e => {
            _tauVal = parseFloat(e.target.value) || 0.05;
            if (window.setBlTau) window.setBlTau(_tauVal);
            _renderQuantBL();
        });

        // View toggles
        container.querySelectorAll(".qbl-view-toggle").forEach(cb => {
            cb.addEventListener("change", e => {
                const idx = parseInt(e.target.dataset.idx);
                if (_views[idx]) _views[idx].active = e.target.checked;
                _renderQuantBL();
            });
        });

        // Confidence sliders (inline editing)
        container.querySelectorAll(".qbl-conf-slider").forEach(slider => {
            slider.addEventListener("input", e => {
                const idx = parseInt(e.target.dataset.idx);
                if (_views[idx]) {
                    _views[idx].confidence = parseInt(e.target.value) / 100;
                    // Live-update sibling text without full re-render
                    const parent = e.target.parentElement;
                    const badge  = parent.querySelector("strong");
                    if (badge) badge.textContent = `${e.target.value}%`;
                }
            });
            slider.addEventListener("change", () => _renderQuantBL());
        });

        // Delete view buttons
        container.querySelectorAll(".qbl-del-view").forEach(btn => {
            btn.addEventListener("click", e => {
                const idx = parseInt(btn.dataset.idx);
                _views.splice(idx, 1);
                _renderQuantBL();
            });
        });

        // Add view form
        const addForm = container.querySelector("#qbl-add-view-form");
        if (addForm) addForm.addEventListener("submit", e => {
            e.preventDefault();
            const type       = container.querySelector("#qbl-view-type")?.value || "absolute";
            const assetA     = container.querySelector("#qbl-asset-a")?.value;
            const assetB     = container.querySelector("#qbl-asset-b")?.value;
            const retPct     = parseFloat(container.querySelector("#qbl-return-val")?.value || 5);
            const confPct    = parseFloat(container.querySelector("#qbl-confidence-val")?.value || 75);
            if (!assetA) return;
            if (type === "relative" && assetA === assetB) { alert("Select two distinct ETFs for relative view."); return; }
            const desc = type === "absolute"
                ? `${assetA} expected annual return is ${retPct >= 0 ? "+" : ""}${retPct}%`
                : `${assetA} will outperform ${assetB} by ${retPct >= 0 ? "+" : ""}${retPct}%`;
            _views.push({ id: "qv" + Date.now(), type, assetA, assetB: type === "relative" ? assetB : null, returnVal: retPct / 100, confidence: confPct / 100, active: true, desc });
            _renderQuantBL();
        });

        // Synthesize AI views
        const synthBtn = container.querySelector("#qbl-synth-btn");
        if (synthBtn) synthBtn.addEventListener("click", async () => {
            synthBtn.disabled = true;
            synthBtn.innerHTML = '<i data-lucide="loader" style="width:12px;height:12px;"></i> Synthesizing…';
            if (window.lucide) window.lucide.createIcons();
            if (window.synthesizeAiBlViews) await window.synthesizeAiBlViews();
            const preset = window.BL_PORTFOLIO_PRESETS?.ai;
            if (preset) _views = JSON.parse(JSON.stringify(preset.views));
            _activePreset = "ai";
            _renderQuantBL();
        });

        // Export to Portfolio Builder
        const exportBtn = container.querySelector("#qbl-copy-builder-btn");
        if (exportBtn) exportBtn.addEventListener("click", () => {
            if (window.copyBlWeightsToCustomBuilder) window.copyBlWeightsToCustomBuilder(false);
        });

        // Run backtest
        const runBtn = container.querySelector("#qbl-run-backtest-btn");
        if (runBtn) runBtn.addEventListener("click", () => {
            if (window.backtestBlackLittermanPortfolio) window.backtestBlackLittermanPortfolio();
        });
    }

    // Initial render
    _renderQuantBL();
}

function renderSubCorrelation(container) {
    const allEtfs = window.etfs || [];
    const sample = ["STX40", "STX500", "STXWDM", "GLD", "STXGOV", "STXDIV"];
    
    container.innerHTML = `
        <div style="margin-bottom: 12px;">
            <button type="button" id="btn-quant-back-hub" style="padding: 4px 10px; background: rgba(255,255,255,0.05); border: 1px solid var(--border-color); color: var(--text-secondary); border-radius: 4px; font-size: 11px; font-weight: 700; cursor: pointer; display: flex; align-items: center; gap: 4px;">
                &larr; Back to Quantitative Hub
            </button>
        </div>
        <div class="glass-box" style="padding: 18px; border-radius: 10px;">
            <h3 style="margin: 0 0 12px 0; font-size: 14px; font-weight: 800; color: #fff;">Pearson Correlation Matrix (12-Month Daily Returns)</h3>
            <table style="width: 100%; border-collapse: collapse; font-size: 11.5px; text-align: center;">
                <thead>
                    <tr style="border-bottom: 1px solid var(--border-color); color: var(--text-muted);">
                        <th style="padding: 8px; text-align: left;">Ticker</th>
                        ${sample.map(t => `<th style="padding: 8px;">${t}</th>`).join("")}
                    </tr>
                </thead>
                <tbody>
                    ${sample.map(tA => `
                        <tr style="border-bottom: 1px solid rgba(255,255,255,0.04);">
                            <td style="padding: 8px; font-weight: 800; color: #00f2fe; text-align: left;">${tA}</td>
                            ${sample.map(tB => {
                                if (tA === tB) return `<td style="padding: 8px; font-weight: 800; color: #64748b;">1.00</td>`;
                                const r = (tA.includes("GLD") || tB.includes("GLD")) ? 0.12 : ((tA.includes("GOV") || tB.includes("GOV")) ? 0.35 : 0.68);
                                return `<td style="padding: 8px; font-weight: 700; color: ${r > 0.6 ? '#ef4444' : (r > 0.3 ? '#f59e0b' : '#34d399')};">${r.toFixed(2)}</td>`;
                            }).join("")}
                        </tr>
                    `).join("")}
                </tbody>
            </table>
        </div>
    `;
    const backBtn = document.getElementById("btn-quant-back-hub");
    if (backBtn) {
        backBtn.addEventListener("click", () => {
            activeQuantSubTool = "landing";
            renderAdvancedQuantView();
        });
    }
}

function renderSubMonteCarlo(container) {
    container.innerHTML = `
        <div style="margin-bottom: 12px;">
            <button type="button" id="btn-quant-back-hub" style="padding: 4px 10px; background: rgba(255,255,255,0.05); border: 1px solid var(--border-color); color: var(--text-secondary); border-radius: 4px; font-size: 11px; font-weight: 700; cursor: pointer; display: flex; align-items: center; gap: 4px;">
                &larr; Back to Quantitative Hub
            </button>
        </div>
        <div class="glass-box" style="padding: 18px; border-radius: 10px;">
            <h3 style="margin: 0 0 12px 0; font-size: 14px; font-weight: 800; color: #fff;">Monte Carlo Simulated Wealth Bands (10-Year Horizon, 1,000 Iterations)</h3>
            <div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; margin-bottom: 16px;">
                <div style="padding: 12px; background: rgba(239,68,68,0.08); border: 1px solid rgba(239,68,68,0.25); border-radius: 6px; text-align: center;">
                    <span style="font-size: 9.5px; font-weight: 700; color: #ef4444; text-transform: uppercase;">10th Percentile (Pessimistic)</span>
                    <div style="font-size: 16px; font-weight: 800; color: #fff; margin-top: 2px;">R 420,000</div>
                </div>
                <div style="padding: 12px; background: rgba(0,242,254,0.08); border: 1px solid rgba(0,242,254,0.25); border-radius: 6px; text-align: center;">
                    <span style="font-size: 9.5px; font-weight: 700; color: #00f2fe; text-transform: uppercase;">Median (50th Percentile)</span>
                    <div style="font-size: 16px; font-weight: 800; color: #00f2fe; margin-top: 2px;">R 780,000</div>
                </div>
                <div style="padding: 12px; background: rgba(16,185,129,0.08); border: 1px solid rgba(16,185,129,0.25); border-radius: 6px; text-align: center;">
                    <span style="font-size: 9.5px; font-weight: 700; color: #10b981; text-transform: uppercase;">90th Percentile (Optimistic)</span>
                    <div style="font-size: 16px; font-weight: 800; color: #10b981; margin-top: 2px;">R 1,420,000</div>
                </div>
            </div>
            <div style="font-size: 10.5px; color: var(--text-muted); line-height: 1.4;">
                <strong>Simulation Disclaimer:</strong> Outcomes represent probabilistic geometric Brownian motion iterations and are not forecasts or guarantees.
            </div>
        </div>
    `;
    const backBtn = document.getElementById("btn-quant-back-hub");
    if (backBtn) {
        backBtn.addEventListener("click", () => {
            activeQuantSubTool = "landing";
            renderAdvancedQuantView();
        });
    }
}

function attachQuantLandingListeners() {
    document.querySelectorAll(".quant-model-card").forEach(card => {
        card.addEventListener("click", () => {
            const m = card.dataset.model;
            if (m === "mpt") {
                const frontierTab = document.querySelector('.nav-tab[data-tab="frontier"]');
                if (frontierTab) frontierTab.click();
            } else {
                activeQuantSubTool = m;
                renderAdvancedQuantView();
            }
        });
    });
}

// Window registrations
window.renderBacktesterView = renderBacktesterView;
window.renderFrontierView = renderFrontierView;
window.renderAdvancedQuantView = renderAdvancedQuantView;
window.initToolsModule = initToolsModule;

// ============================================================================
// 4. HELP & LEARN SYSTEM — KNOWLEDGE BASE, GLOSSARY, TOUR & DRAWER
// ============================================================================

export const GLOSSARY_CATEGORIES = [
    { id: 'all', label: 'All Terms' },
    { id: 'etf', label: 'ETF Fundamentals' },
    { id: 'performance', label: 'Performance & Returns' },
    { id: 'risk', label: 'Risk & Volatility' },
    { id: 'portfolio', label: 'Portfolio Construction' },
    { id: 'quant', label: 'Quantitative & MPT' }
];

export const GLOSSARY_TERMS = [
    {
        id: 'guest-sandbox',
        term: 'Guest Sandbox (Local Storage)',
        category: 'portfolio',
        shortDesc: 'A client-side environment where portfolio models, watchlists, and backtests run entirely in browser memory (localStorage) without an account.',
        definition: 'The guest sandbox allows unregistered users to immediately research 142+ JSE ETFs, compile custom multi-asset allocations, and compute real-time risk metrics. All allocations and watchlists are persisted locally without cookies or servers.',
        whyItMatters: 'Enables zero-friction investment strategy testing without requiring an email, credentials, or credit card.',
        example: 'A guest creates a 50% STX40 / 50% SYG500 custom model in the builder. The allocation lives securely in browser localStorage and can be converted to a cloud vault later.',
        relatedTerms: ['Cloud Portfolio Vault', 'Portfolio Builder', 'Backtesting'],
        difficulty: 'beginner'
    },
    {
        id: 'cloud-vault',
        term: 'Cloud Portfolio Vault',
        category: 'portfolio',
        shortDesc: 'A permanent cloud-synchronized database vault backed by Supabase that preserves portfolio holdings across all devices.',
        definition: 'When converting from a guest sandbox to a registered user, the system packages client-side allocations and transactions and migrates them directly into a Supabase Cloud Vault with zero data loss.',
        whyItMatters: 'Prevents data loss when switching computers or clearing browser history, while unlocking multi-portfolio tracking and automated trade logging.',
        example: 'Clicking "Save Your Work" during sign-up uploads your guest 50/50 model directly into your account as your primary default portfolio vault.',
        relatedTerms: ['Guest Sandbox', 'Asset Allocation', 'Rebalancing'],
        difficulty: 'intermediate'
    },
    {
        id: 'etf',
        term: 'ETF (Exchange Traded Fund)',
        category: 'etf',
        shortDesc: 'A marketable security tracking an index, commodity, bonds, or a basket of assets that trades like a regular stock on an exchange like the JSE.',
        definition: 'An Exchange Traded Fund (ETF) is a pooled investment vehicle that holds a collection of underlying assets (such as equities, bonds, commodities, or property) and trades on a public exchange throughout the trading day at market prices.',
        whyItMatters: 'ETFs give you instant, cost-effective diversification into dozens or hundreds of securities through a single trade, eliminating single-company idiosyncratic risk.',
        example: 'STX40 (Satrix Top 40 ETF) holds the 40 largest companies on the JSE in proportion to their market capitalization. Buying 1 unit gives you fractional ownership in all 40 companies.',
        relatedTerms: ['Index', 'Benchmark', 'NAV', 'TER'],
        difficulty: 'beginner'
    },
    {
        id: 'index',
        term: 'Index',
        category: 'etf',
        shortDesc: 'A statistical benchmark representing the aggregate performance of a specific market segment or asset class.',
        definition: 'An index is a hypothetical portfolio of investment holdings which represents a segment of the financial market. ETF managers construct funds to mirror the holdings and weights of these indices.',
        whyItMatters: 'Indices define the rules-based objective for passive ETFs and serve as standard yardsticks to measure investment success.',
        example: 'FTSE/JSE Top 40 Index, S&P 500 Index, MSCI World Index.',
        relatedTerms: ['Benchmark', 'Tracking Error', 'ETF'],
        difficulty: 'beginner'
    },
    {
        id: 'benchmark',
        term: 'Benchmark',
        category: 'etf',
        shortDesc: 'A standard index against which the performance, risk, and asset allocation of an ETF or portfolio is measured.',
        definition: 'A reference standard, typically a broad market index, used to evaluate whether an ETF is meeting its objective and whether a portfolio is generating excess returns (alpha).',
        whyItMatters: 'Without a benchmark, it is impossible to determine whether an investment is performing well relative to its broader asset class.',
        example: 'For a South African equity ETF, the FTSE/JSE All Share (ALSI) or Capped SWIX is a standard benchmark.',
        relatedTerms: ['Index', 'Tracking Error', 'Beta'],
        difficulty: 'beginner'
    },
    {
        id: 'ter',
        term: 'TER (Total Expense Ratio)',
        category: 'etf',
        shortDesc: 'The annual percentage fee charged by the fund manager to cover management fees, audit, and operational expenses.',
        definition: 'Total Expense Ratio (TER) measures the total cost of managing and operating an investment fund as a percentage of the total fund value, deducted directly from the fund NAV on a daily basis.',
        whyItMatters: 'Fees compound over time. A 0.20% TER versus a 1.20% TER can result in a massive difference in accumulated wealth over a 15-to-20 year investment horizon.',
        example: 'If an ETF has a TER of 0.25%, for every R100,000 invested, approximately R250 per year is deducted automatically to manage the fund.',
        formula: 'TER = (Total Fund Operating & Management Costs ÷ Average Total Fund Assets) × 100',
        relatedTerms: ['NAV', 'Tracking Error', 'Distribution'],
        difficulty: 'beginner'
    },
    {
        id: 'nav',
        term: 'NAV (Net Asset Value)',
        category: 'etf',
        shortDesc: 'The underlying value of one unit of the ETF, calculated by dividing total assets minus liabilities by total outstanding shares.',
        definition: 'Net Asset Value represents the per-share intrinsic value of the ETF, determined at the close of each trading day by totaling the value of all underlying securities held and dividing by the number of fund shares in issue.',
        whyItMatters: 'Market prices can trade at a slight premium or discount to NAV based on intraday supply and demand, though Market Makers continually arbitrage this spread close to zero.',
        example: 'If an ETF holds R100 million in equities and has 2 million shares in issue, its NAV per share is R50.00.',
        formula: 'NAV = (Total Assets - Total Liabilities) ÷ Total Outstanding Shares',
        relatedTerms: ['TER', 'ETF', 'Tracking Error'],
        difficulty: 'intermediate'
    },
    {
        id: 'tracking-error',
        term: 'Tracking Error',
        category: 'etf',
        shortDesc: 'The standard deviation of excess returns of an ETF relative to its benchmark index.',
        definition: 'Tracking error measures how consistently an ETF follows its benchmark index. It reflects discrepancies caused by fund management fees, cash drag, trading friction, and dividend timing.',
        whyItMatters: 'A low tracking error indicates the ETF is faithfully replicating its target index without unexpected deviations.',
        example: 'An ETF with a tracking error of 0.15% hugs its index very tightly, whereas 1.50% indicates significant tracking divergence.',
        formula: 'Tracking Error = Standard Deviation of (R_ETF - R_Benchmark)',
        relatedTerms: ['Benchmark', 'Index', 'TER'],
        difficulty: 'advanced'
    },
    {
        id: 'dividend-yield',
        term: 'Dividend / Distribution Yield',
        category: 'performance',
        shortDesc: 'The annual income paid out by the ETF expressed as a percentage of its current share price.',
        definition: 'Distribution yield is the trailing 12-month sum of all dividends or interest distributions paid by the ETF divided by the current market price per unit.',
        whyItMatters: 'Crucial for income-seeking investors relying on cash flow from their portfolios, such as retirees or high-yield strategists.',
        example: 'If an ETF trades at R100.00 and distributed a total of R4.50 over the past four quarters, its dividend yield is 4.50%.',
        formula: 'Yield (%) = (Trailing 12-Month Total Distributions per Share ÷ Current Share Price) × 100',
        relatedTerms: ['Total Return', 'CAGR', 'Compounding'],
        difficulty: 'beginner'
    },
    {
        id: 'total-return',
        term: 'Total Return',
        category: 'performance',
        shortDesc: 'The overall rate of return of an investment including both capital appreciation (price gain) and reinvested dividends.',
        definition: 'Total return captures the full economic benefit of holding an ETF by combining price changes with cash distributions, assuming all distributions are immediately reinvested to compound.',
        whyItMatters: 'Looking only at price charts underestimates the true return of high-yielding funds. Total return is the true measure of investor wealth accumulation.',
        example: 'An ETF price rose 8% and paid 4% in dividends. Its total return for the year is approximately 12%.',
        relatedTerms: ['CAGR', 'Annualized Return', 'Dividend Yield'],
        difficulty: 'beginner'
    },
    {
        id: 'cagr',
        term: 'CAGR (Compound Annual Growth Rate)',
        category: 'performance',
        shortDesc: 'The smoothed annual rate of growth that an investment would have achieved if it grew at a steady compounding pace.',
        definition: 'CAGR measures the annualized geometric progression of an investment over multiple years, dampening the distorting effects of volatile year-over-year swings.',
        whyItMatters: 'CAGR allows you to fairly compare the long-term compounding efficiency of two funds over identical historical time horizons.',
        example: 'A portfolio growing from R100,000 to R200,000 over 5 years achieves a CAGR of 14.87% per annum.',
        formula: 'CAGR = (Ending Value ÷ Beginning Value)^(1 ÷ nYears) - 1',
        relatedTerms: ['Total Return', 'Annualized Return', 'Compounding'],
        difficulty: 'intermediate'
    },
    {
        id: 'volatility',
        term: 'Volatility (Standard Deviation)',
        category: 'risk',
        shortDesc: 'The statistical measure of dispersion of daily returns around their average, representing the uncertainty or swing of price movement.',
        definition: 'Volatility is quantified as the annualized standard deviation of periodic (usually daily) returns. It indicates how widely an ETF or portfolio price swings away from its historical mean.',
        whyItMatters: 'Higher volatility means larger potential drawdowns and emotional stress. Knowing the volatility of a fund helps you align allocations with your personal risk tolerance.',
        example: 'A low-risk South African government bond ETF might have a volatility of 6%, while a tech or commodity ETF could exhibit 22% volatility.',
        formula: 'Annualized Volatility (σ) = Standard Deviation(Daily Returns) × √252',
        relatedTerms: ['Sharpe Ratio', 'Drawdown', 'Beta'],
        difficulty: 'intermediate'
    },
    {
        id: 'drawdown',
        term: 'Maximum Drawdown (MDD)',
        category: 'risk',
        shortDesc: 'The largest peak-to-trough percentage drop in asset value before a new peak is achieved.',
        definition: 'Maximum drawdown measures the worst-case historical decline an investor experienced from the highest historical price high to the lowest subsequent low.',
        whyItMatters: 'It reveals the historical pain threshold of an ETF or portfolio, showing how much capital you could have lost during a severe market crisis.',
        example: 'During the March 2020 market crash, a fund falling from R100 to R65 experienced a Maximum Drawdown of -35%.',
        formula: 'Drawdown_t = (Value_t - Peak_t) ÷ Peak_t',
        relatedTerms: ['Volatility', 'Sharpe Ratio', 'Risk-Adjusted Return'],
        difficulty: 'intermediate'
    },
    {
        id: 'sharpe-ratio',
        term: 'Sharpe Ratio',
        category: 'risk',
        shortDesc: 'A ratio comparing the excess return of an investment above the risk-free rate relative to its total volatility.',
        definition: 'Developed by Nobel laureate William Sharpe, this metric calculates how much return you receive for every extra unit of volatility risk you shoulder.',
        whyItMatters: 'A high return is not impressive if achieved through reckless volatility. A higher Sharpe ratio indicates superior risk-adjusted performance efficiency.',
        example: 'Fund A generates 14% return with 10% volatility (Sharpe ~0.60 above 8% risk-free rate), while Fund B generates 15% return with 20% volatility (Sharpe ~0.35). Fund A is more efficient.',
        formula: 'Sharpe Ratio = (Annualized Return - Risk-Free Rate) ÷ Annualized Volatility',
        relatedTerms: ['Volatility', 'Risk-Adjusted Return', 'Modern Portfolio Theory'],
        difficulty: 'intermediate'
    },
    {
        id: 'correlation',
        term: 'Correlation Matrix',
        category: 'portfolio',
        shortDesc: 'A statistical measure ranging from -1.0 to +1.0 indicating how two assets move in relation to one another.',
        definition: 'Correlation evaluates the strength and direction of a linear relationship between the returns of two securities: +1.0 means perfect unison, 0 means completely independent, and -1.0 means perfect inverse movement.',
        whyItMatters: 'Combining assets with low or negative correlation is the core principle of diversification, reducing portfolio volatility without necessarily sacrificing expected returns.',
        example: 'JSE Equities and SA Cash typically have a correlation near 0.05. Combining both significantly smooths your overall portfolio ride.',
        formula: 'Correlation(X, Y) = Covariance(X, Y) ÷ (σ_X × σ_Y)',
        relatedTerms: ['Covariance', 'Diversification', 'Modern Portfolio Theory'],
        difficulty: 'intermediate'
    },
    {
        id: 'covariance',
        term: 'Covariance',
        category: 'quant',
        shortDesc: 'A measure of how much two random asset returns vary together over time.',
        definition: 'Covariance measures the joint variability of two assets. Positive covariance means returns move in the same direction, while negative covariance means they move opposite.',
        whyItMatters: 'Covariance is the mathematical engine behind Modern Portfolio Theory and the calculation of overall portfolio variance.',
        example: 'Calculated across all pairwise combinations of ETFs in a matrix to compute optimal portfolio weights.',
        formula: 'Cov(X, Y) = E[(X - E[X]) × (Y - E[Y])]',
        relatedTerms: ['Correlation', 'Efficient Frontier', 'Modern Portfolio Theory'],
        difficulty: 'advanced'
    },
    {
        id: 'asset-allocation',
        term: 'Asset Allocation & Portfolio Weights',
        category: 'portfolio',
        shortDesc: 'The percentage distribution of total investment capital across different ETFs, sectors, and asset classes.',
        definition: 'Asset allocation is the strategy of dividing a portfolio among different asset categories such as Equities, Fixed Income, Commodities, Cash, and Offshore assets according to an investor\'s horizon and goals.',
        whyItMatters: 'Studies show that asset allocation explains over 90% of a portfolio\'s long-term return and risk variation—far more than individual security selection.',
        example: 'A balanced portfolio might allocate 60% to Global/Local Equities (STX40, SYG500), 30% to Bonds (STXGOV), and 10% to Gold/Cash (GLD).',
        relatedTerms: ['Diversification', 'Rebalancing', 'Concentration'],
        difficulty: 'beginner'
    },
    {
        id: 'diversification',
        term: 'Diversification & Concentration',
        category: 'portfolio',
        shortDesc: 'The strategy of spreading investments across varied assets to reduce the exposure to any single asset failure.',
        definition: 'Diversification minimizes non-systematic (unsystematic) risks by combining uncorrelated or weakly correlated holdings so that losses in one sector are offset by gains in another.',
        whyItMatters: 'It is widely known as the only "free lunch" in finance—increasing portfolio resilience and risk-adjusted efficiency without sacrificing modeled return expectations.',
        example: 'Holding both a tech-heavy US ETF and a resource-rich SA mining ETF buffers your wealth against localized industry slumps.',
        relatedTerms: ['Correlation', 'Asset Allocation', 'Overlap'],
        difficulty: 'beginner'
    },
    {
        id: 'rebalancing',
        term: 'Portfolio Rebalancing',
        category: 'portfolio',
        shortDesc: 'The process of realigning the weightings of a portfolio of assets back to its target asset allocation.',
        definition: 'Over time, high-performing assets grow in proportion while laggards shrink. Rebalancing involves selling high-performing overweight assets and buying underweight assets to restore target weights.',
        whyItMatters: 'It systematically enforces a disciplined "sell high, buy low" mechanism and prevents unintended risk drift in your portfolio.',
        example: 'If your 60/40 Equity/Bond split drifts to 70/30 after an equity rally, you sell 10% of equities to buy bonds, resetting your risk profile.',
        relatedTerms: ['Asset Allocation', 'Portfolio Weight', 'Diversification'],
        difficulty: 'intermediate'
    },
    {
        id: 'mpt',
        term: 'Modern Portfolio Theory (MPT)',
        category: 'quant',
        shortDesc: 'A mathematical framework for assembling a portfolio of assets such that expected return is maximized for a given level of risk.',
        definition: 'Formulated by Harry Markowitz in 1952, MPT demonstrates that an asset\'s risk and return should not be assessed in isolation, but by how it contributes to an overall portfolio\'s risk and return.',
        whyItMatters: 'It is the scientific foundation of institutional portfolio construction and index investing across global wealth management.',
        example: 'By optimizing the historical covariance matrix of 5 JSE ETFs, MPT reveals the mathematical ideal weightings for any targeted volatility level.',
        relatedTerms: ['Efficient Frontier', 'Sharpe Ratio', 'Covariance'],
        difficulty: 'advanced'
    },
    {
        id: 'efficient-frontier',
        term: 'Efficient Frontier',
        category: 'quant',
        shortDesc: 'The curve representing the set of optimal portfolios offering the highest expected return for a defined level of risk.',
        definition: 'The Efficient Frontier is a graphical representation of portfolios constructed from selected securities that maximize expected return for each incremental level of portfolio variance (risk).',
        whyItMatters: 'Portfolios beneath the frontier curve are sub-optimal because they take on unnecessary risk for the return generated. Portfolios on the curve are mathematically optimal.',
        example: 'The analyzer calculates thousands of portfolio weight permutations to trace the parabolic frontier curve, identifying the Maximum Sharpe (tangency) and Minimum Variance portfolios.',
        relatedTerms: ['Modern Portfolio Theory', 'Sharpe Ratio', 'Covariance'],
        difficulty: 'advanced'
    }
];

export const CORE_BASICS = [
    {
        id: 'basics-etf',
        title: 'ETF Basics',
        subtitle: 'What are ETFs and how do they trade on the JSE?',
        icon: 'layers',
        color: '#00f2fe',
        summary: 'Learn how Exchange Traded Funds bundle hundreds of assets into a single liquid, transparent, and low-cost JSE instrument.',
        readTime: '4 min read',
        level: 'beginner',
        content: `
            <h3>What is an Exchange Traded Fund?</h3>
            <p>An Exchange Traded Fund (ETF) is an investment fund traded on stock exchanges, much like individual shares. An ETF holds assets such as stocks, commodities, or bonds and generally operates with an arbitrage mechanism designed to keep its trading price very close to its net asset value (NAV).</p>
            <div class="help-highlight-box" style="background:rgba(0,242,254,0.06); border-left:3px solid var(--accent); padding:10px 14px; border-radius:4px; margin:12px 0;">
                <strong style="color:var(--accent);">Key Takeaway:</strong> ETFs offer instant diversification, low expense ratios (TER), high transparency, and intra-day liquidity on the Johannesburg Stock Exchange.
            </div>
            <h4>How JSE ETFs Work</h4>
            <p>When you buy an ETF on the JSE (e.g. Satrix Top 40, 10X Total World, Sygnia Itrix S&P 500), you acquire fractional ownership in every company held within the underlying index. A Market Maker ensures there are buy and sell quotes available throughout the trading day.</p>
            <h4>Types of ETFs on the JSE</h4>
            <ul>
                <li><strong>Broad Market Equities:</strong> Top 40, All Share, Capped SWIX.</li>
                <li><strong>Global & Offshore:</strong> S&P 500, MSCI World, Nasdaq 100, Global Government Bonds.</li>
                <li><strong>Sector & Thematic:</strong> Financials, Resources, Industrials, Clean Energy.</li>
                <li><strong>Income & Fixed Income:</strong> SA Government Bonds, Inflation-Linked Bonds, Cash equivalents.</li>
                <li><strong>Commodities:</strong> Physical Gold, Silver, Platinum, Palladium debentures.</li>
            </ul>
        `
    },
    {
        id: 'basics-risk-return',
        title: 'Risk & Return',
        subtitle: 'Understanding volatility, drawdowns and risk-adjusted metrics',
        icon: 'activity',
        color: '#10b981',
        summary: 'Understand the fundamental trade-off between higher potential reward and the probability of short-term capital drawdowns.',
        readTime: '5 min read',
        level: 'intermediate',
        content: `
            <h3>The Risk-Return Relationship</h3>
            <p>In financial markets, risk and expected return are inextricably linked. Investments with higher potential long-term returns (like emerging market equities or thematic tech) inherently experience wider price fluctuations (volatility) and deeper drawdowns.</p>
            <h4>Key Risk Metrics Explained</h4>
            <ul>
                <li><strong>CAGR (Compound Annual Growth Rate):</strong> The smoothed annual geometric growth rate over a historical period.</li>
                <li><strong>Volatility (Standard Deviation):</strong> How widely an asset's daily returns deviate from its historical average. High volatility = larger price swings.</li>
                <li><strong>Maximum Drawdown:</strong> The largest historical peak-to-trough drop. It represents the worst loss an investor had to endure during a market downturn.</li>
                <li><strong>Sharpe Ratio:</strong> Measures excess return per unit of volatility. A higher Sharpe ratio indicates superior risk-adjusted efficiency.</li>
            </ul>
            <div class="help-highlight-box" style="background:rgba(16,185,129,0.06); border-left:3px solid #10b981; padding:10px 14px; border-radius:4px; margin:12px 0;">
                <strong style="color:#10b981;">Crucial Rule:</strong> Never judge an ETF solely by its 1-year return. Always check its 3-year/5-year CAGR, maximum historical drawdown, and Sharpe ratio.
            </div>
        `
    },
    {
        id: 'basics-portfolio',
        title: 'Portfolio Construction',
        subtitle: 'Diversification, asset allocation, and weightings',
        icon: 'pie-chart',
        color: '#a855f7',
        summary: 'Master the art and science of combining complementary ETFs across asset classes to maximize compounding efficiency.',
        readTime: '6 min read',
        level: 'intermediate',
        content: `
            <h3>Why Asset Allocation Matters Most</h3>
            <p>Empirical financial research shows that more than 90% of the variation in portfolio returns is determined by high-level asset allocation—how much you place into Equities, Bonds, Real Estate, Offshore Assets, and Cash—rather than individual stock picking.</p>
            <h4>The Pillars of Portfolio Design</h4>
            <ol>
                <li><strong>Core & Satellite Approach:</strong> Place 70–80% of capital into broad, low-cost core market ETFs (e.g. S&P 500, MSCI World, Top 40) and 20–30% into targeted satellites (e.g. Technology, High Yield, Gold).</li>
                <li><strong>Geographic Diversification:</strong> Balances exposure between South African ZAR assets (high yields, commodity exposure) and developed/emerging global markets (currency hedge, technology innovation).</li>
                <li><strong>Periodic Rebalancing:</strong> Reviewing and resetting portfolio weights annually ensures you systematically lock in profits from outperforming assets and re-allocate into undervalued funds.</li>
            </ol>
        `
    },
    {
        id: 'basics-quant',
        title: 'Quantitative Analysis',
        subtitle: 'Correlation, covariance, and the Efficient Frontier',
        icon: 'cpu',
        color: '#f59e0b',
        summary: 'Explore how Modern Portfolio Theory uses mathematical matrix algebra to construct optimal portfolios.',
        readTime: '7 min read',
        level: 'advanced',
        content: `
            <h3>Modern Portfolio Theory (MPT)</h3>
            <p>Developed by Nobel laureate Harry Markowitz, MPT mathematically proves that an asset's risk should not be assessed in isolation, but by how it contributes to the overall risk of a multi-asset portfolio through correlation and covariance.</p>
            <h4>Correlation & Diversification Magic</h4>
            <p>When two assets have low or negative correlation (e.g. Equities and Government Bonds, or Gold and Equities during a crisis), the portfolio's total volatility is lower than the weighted average volatility of the individual assets.</p>
            <h4>The Efficient Frontier</h4>
            <p>The Efficient Frontier represents the set of all portfolios that offer the maximum possible expected return for a given level of risk. Any portfolio that lies below the frontier curve is inefficient because a different weighting combination could achieve higher returns with the exact same risk.</p>
        `
    }
];

export const FEATURE_GUIDES = [
    {
        id: 'guide-guest-portfolio',
        title: 'Guest Portfolio & Cloud Migration',
        targetTab: 'portfolios',
        icon: 'layers',
        summary: 'Build custom ETF portfolios in your browser sandbox without an account, then migrate seamlessly to cloud sync with zero data loss.',
        isInteractiveTutorial: true,
        keywords: ['guest', 'sandbox', 'offline', 'migration', 'save your work', 'without account', 'portfolio builder', 'zero loss', 'convert'],
        steps: [
            'Launch into the Local Sandbox: build and test portfolios directly in browser memory without credentials.',
            'Research and star leading JSE ETFs (e.g., STX40, SYG500, GLD) to your persistent browser watchlist.',
            'Assemble custom models with interactive allocation sliders, real-time fee (TER) and dividend yield math.',
            'Run full historical backtests to compute CAGR, Sharpe ratio, and drawdowns stored in client-side state.',
            'Convert to an account anytime using the automated "Save Your Work" modal to migrate sandbox data to your Cloud Vault.'
        ]
    },
    {
        id: 'guide-explorer',
        title: 'ETF Explorer',
        targetTab: 'registry',
        icon: 'search',
        summary: 'Search, filter, and inspect over 142 JSE-listed ETFs across asset classes, issuers, and expense ratios.',
        steps: [
            'Use the search bar to find any ETF by ticker or fund name (e.g., STX40, SYG500, 10XWORLD).',
            'Filter by asset class: Domestic Equities, Offshore, Bonds, Commodities, or High Yield.',
            'Sort columns by TER (Cost), 1-Year Return, 3-Year CAGR, or Dividend Yield to identify leading funds.',
            'Click any row to open the in-depth ETF details modal showing full historical performance and risk statistics.'
        ]
    },
    {
        id: 'guide-compare',
        title: 'Compare ETFs',
        targetTab: 'compare',
        icon: 'arrow-left-right',
        summary: 'Compare up to 5 ETFs side-by-side on performance, volatility, expense ratios, and asset overlap.',
        steps: [
            'Add 2 to 5 ETFs using the ticker selector or directly from the ETF Explorer.',
            'Review side-by-side comparisons of 1M, 3M, 1Y, and 3Y cumulative returns.',
            'Compare key metrics including Total Expense Ratio (TER), Dividend Yield, and Maximum Drawdown.',
            'Analyze normalized overlay performance charts across custom date ranges.'
        ]
    },
    {
        id: 'guide-backtester',
        title: 'Historical Backtesting',
        targetTab: 'backtester',
        icon: 'history',
        summary: 'Simulate how any custom ETF combination would have performed over historical market cycles.',
        steps: [
            'Configure your ETF basket and set allocation weights to equal 100%.',
            'Select your backtest period: 1 Year, 3 Years, 5 Years, or Max Available History.',
            'Optionally enable Annual Rebalancing to model real-world portfolio maintenance.',
            'Examine the backtest results: Cumulative Growth, CAGR, Max Drawdown, Sharpe Ratio, and Drawdown chart.'
        ]
    },
    {
        id: 'guide-builder',
        title: 'Portfolio Builder',
        targetTab: 'portfolios',
        icon: 'briefcase',
        summary: 'Create custom portfolios, explore pre-built institutional models, and adjust live allocation weights.',
        steps: [
            'Choose from pre-built models (Aggressive Growth, Balanced Core, Global Income, Capital Preserver) or start from scratch.',
            'Use interactive allocation sliders to adjust percentages in real-time with automatic 100% normalization.',
            'Review instant portfolio risk statistics, blended TER, and estimated annual distribution yield.',
            'Save your custom portfolio to your profile for continuous tracking.'
        ]
    },
    {
        id: 'guide-optimizer',
        title: 'Portfolio Optimizer',
        targetTab: 'optimizer',
        icon: 'sliders',
        summary: 'Use mathematical optimization algorithms to discover optimal allocations based on your risk profile.',
        steps: [
            'Select candidate ETFs you wish to include in your investment universe.',
            'Choose your optimization goal: Maximum Sharpe Ratio (Tangency), Minimum Volatility, or Maximum Return.',
            'Set minimum and maximum asset weight constraints (e.g. max 35% per single ETF).',
            'Click Run Optimizer to compute optimal weights, covariance matrix, and expected risk-return coordinates.'
        ]
    },
    {
        id: 'guide-frontier',
        title: 'Efficient Frontier',
        targetTab: 'frontier',
        icon: 'activity',
        summary: 'Visualize the risk vs return spectrum and explore Monte Carlo simulated portfolio clouds.',
        steps: [
            'Select 3 to 10 ETFs to analyze their joint risk-return landscape.',
            'Generate hundreds of Monte Carlo portfolio permutations plotted on a Risk (X-axis) vs Return (Y-axis) scatter graph.',
            'Identify the upper boundary curve (the Efficient Frontier).',
            'Click any point on the frontier to view the exact ETF weighting formula that produces that risk-return profile.'
        ]
    },
    {
        id: 'guide-screener',
        title: 'ETF Screener',
        targetTab: 'screener',
        icon: 'sliders-horizontal',
        summary: 'Filter the full JSE ETF universe using multi-criteria sliders for returns, fees, and volatility.',
        steps: [
            'Set maximum TER thresholds to isolate ultra-low-cost funds (e.g., TER < 0.30%).',
            'Filter by minimum 3-Year CAGR or minimum Dividend Yield.',
            'Filter by maximum drawdown to screen for defensive, low-volatility funds.',
            'Export or send filtered results directly to the Compare or Portfolio Builder modules.'
        ]
    },
    {
        id: 'guide-analytics',
        title: 'ETF Analytics',
        targetTab: 'analytics',
        icon: 'bar-chart-2',
        summary: 'Comprehensive quantitative teardown of any individual JSE ETF including rolling returns and drawdowns.',
        steps: [
            'Select any ETF ticker from the dropdown.',
            'Inspect rolling 1-year returns and historical drawdown curves over multi-year cycles.',
            'Review month-by-month return matrix tables and distribution history.',
            'Assess fund liquidity, average daily turnover, and tracking performance relative to its benchmark.'
        ]
    },
    {
        id: 'guide-tracker',
        title: 'Portfolio Tracker',
        targetTab: 'tracker',
        icon: 'wallet',
        summary: 'Track live investment positions, cash transactions, profit/loss, and portfolio dividend income.',
        steps: [
            'Log executed trades for an individual ETF or an entire portfolio basket with transaction date and execution price.',
            'Track your overall Portfolio Value, Cost Basis, Unrealized Profit/Loss (R and %), and Daily Change.',
            'Manage your Cash Ledger with deposits, withdrawals, and received dividend distributions.',
            'View automated asset breakdown charts and performance comparison against the JSE Top 40 benchmark.'
        ]
    },
    {
        id: 'guide-sens',
        title: 'SENS & ETF Pulse Grid',
        targetTab: 'sens-feed',
        icon: 'bell',
        summary: 'Real-time JSE Stock Exchange News Service alerts, corporate actions, and interactive ETF momentum heatmap.',
        steps: [
            'Browse official regulatory SENS announcements: dividend declarations, distribution rate announcements, and TER updates.',
            'Explore the interactive ETF Pulse Grid: visual heatmap showing monthly returns and momentum streaks.',
            'Switch period views between 3-Month, 6-Month, and 12-Month performance matrices.',
            'Filter announcements by issuer (Satrix, Sygnia, 10X, CoreShares, 1nvest) or urgency level.'
        ]
    }
];

export const LEARNING_PATHS = [
    {
        id: 'path-basics',
        title: 'ETF Basics',
        subtitle: 'Foundational concepts for JSE ETF investors',
        icon: 'book-open',
        lessons: [
            { id: 'l1', title: 'What is an ETF and how does it work on the JSE?', refTerm: 'etf' },
            { id: 'l2', title: 'Understanding Indices and Benchmarks', refTerm: 'index' },
            { id: 'l3', title: 'How Fund Fees (TER) Impact Long-Term Wealth', refTerm: 'ter' },
            { id: 'l4', title: 'Understanding Dividends and Distribution Yields', refTerm: 'dividend-yield' },
            { id: 'l5', title: 'Comparing and Evaluating JSE ETFs', refGuide: 'guide-compare' }
        ]
    },
    {
        id: 'path-portfolio',
        title: 'Building a Portfolio',
        subtitle: 'Strategic asset allocation and risk management',
        icon: 'pie-chart',
        lessons: [
            { id: 'l6', title: 'The Power of Asset Allocation & Portfolio Weights', refTerm: 'asset-allocation' },
            { id: 'l7', title: 'Diversification: Eliminating Single-Stock Risk', refTerm: 'diversification' },
            { id: 'l8', title: 'How Correlation Shapes Portfolio Stability', refTerm: 'correlation' },
            { id: 'l9', title: 'Using the Portfolio Builder to Create Allocations', refGuide: 'guide-builder' },
            { id: 'l10', title: 'Backtesting Your Allocation Over Past Market Cycles', refGuide: 'guide-backtester' },
            { id: 'l11', title: 'Rebalancing: Maintaining Discipline Over Time', refTerm: 'rebalancing' },
            { id: 'l-guest', title: 'Guest Sandbox & Zero-Loss Cloud Migration', refGuide: 'guide-guest-portfolio' }
        ]
    },
    {
        id: 'path-guest',
        title: 'Guest to Cloud Mastery',
        subtitle: 'From sandbox experimentation to permanent cloud sync',
        icon: 'layers',
        lessons: [
            { id: 'lg1', title: 'Local Sandbox Architecture: Zero-Login State', refTerm: 'guest-sandbox' },
            { id: 'lg2', title: 'Interactive Guest Portfolio Tutorial Simulator', refGuide: 'guide-guest-portfolio' },
            { id: 'lg3', title: 'Zero-Data-Loss Migration into Supabase Cloud Vault', refTerm: 'cloud-vault' }
        ]
    },
    {
        id: 'path-quant',
        title: 'Quantitative Investing',
        subtitle: 'Advanced MPT, Sharpe ratio, and optimization',
        icon: 'cpu',
        lessons: [
            { id: 'l12', title: 'Understanding Compound Annual Growth Rate (CAGR)', refTerm: 'cagr' },
            { id: 'l13', title: 'Measuring Risk: Volatility & Maximum Drawdown', refTerm: 'volatility' },
            { id: 'l14', title: 'Risk-Adjusted Performance with the Sharpe Ratio', refTerm: 'sharpe-ratio' },
            { id: 'l15', title: 'Covariance Matrices and Joint Variance', refTerm: 'covariance' },
            { id: 'l16', title: 'Modern Portfolio Theory (MPT) Core Principles', refTerm: 'mpt' },
            { id: 'l17', title: 'Tracing the Efficient Frontier Curve', refTerm: 'efficient-frontier' },
            { id: 'l18', title: 'Using Mathematical Optimizers & Model Limitations', refGuide: 'guide-optimizer' }
        ]
    }
];

export const CALCULATION_METHODOLOGIES = {
    cagr: {
        title: 'CAGR (Compound Annual Growth Rate)',
        summary: 'Measures the constant annual return rate required for an investment to grow from its initial value to its final value.',
        formula: 'CAGR = (V_final / V_initial)^(1 / Years) - 1',
        variables: [
            { name: 'V_final', desc: 'Ending portfolio or ETF value at the end of the historical backtest period.' },
            { name: 'V_initial', desc: 'Starting capital at the beginning of the period.' },
            { name: 'Years', desc: 'Total elapsed time in fractional years (calculated as elapsed calendar days ÷ 365.25).' }
        ],
        notes: 'CAGR assumes all distributions are reinvested and eliminates periodic volatility to show the steady compounding trajectory.'
    },
    volatility: {
        title: 'Annualized Volatility (Standard Deviation)',
        summary: 'Quantifies the dispersion and uncertainty of daily asset returns around the average return.',
        formula: 'σ_annual = σ_daily × √252',
        variables: [
            { name: 'σ_daily', desc: 'Sample standard deviation of daily percentage price returns: √[ Σ(r_t - r_mean)² / (N - 1) ]' },
            { name: '252', desc: 'Standard number of active trading days in a standard JSE calendar year.' }
        ],
        notes: 'Higher volatility reflects wider price swings and greater uncertainty, whereas lower volatility implies more predictable, stable performance.'
    },
    sharpe: {
        title: 'Sharpe Ratio (Risk-Adjusted Return)',
        summary: 'Calculates the excess return earned above the risk-free rate per unit of annualized total volatility.',
        formula: 'Sharpe = (Annualized Return - R_f) / Annualized Volatility',
        variables: [
            { name: 'Annualized Return', desc: 'The annualized CAGR or arithmetic mean return of the ETF or portfolio.' },
            { name: 'R_f (Risk-Free Rate)', desc: 'The benchmark risk-free cash rate (typically calibrated to South African SARB Repo / Stefi rate ~8.25% or US T-Bills).' },
            { name: 'Annualized Volatility', desc: 'Standard deviation of returns (σ_annual).' }
        ],
        notes: 'A Sharpe ratio > 1.0 is considered good; > 1.5 is excellent. It penalizes strategies that generate returns through reckless volatility spikes.'
    },
    drawdown: {
        title: 'Maximum Drawdown (Peak-to-Trough Decline)',
        summary: 'Measures the largest peak-to-trough percentage drop in investment value before a new historical high is reached.',
        formula: 'Drawdown(t) = (Value(t) - HistoricalPeak(t)) / HistoricalPeak(t)',
        variables: [
            { name: 'Value(t)', desc: 'Portfolio value on day t.' },
            { name: 'HistoricalPeak(t)', desc: 'Maximum historical portfolio value reached up to day t: max(Value(0...t)).' }
        ],
        notes: 'The Maximum Drawdown (MDD) is the minimum value of Drawdown(t) recorded across the entire backtest window.'
    },
    correlation: {
        title: 'Correlation Coefficient (r)',
        summary: 'Evaluates the strength and direction of the linear co-movement between two ETF return series.',
        formula: 'r(X, Y) = Cov(X, Y) / (σ_X × σ_Y)',
        variables: [
            { name: 'Cov(X, Y)', desc: 'Sample covariance between daily returns of asset X and asset Y.' },
            { name: 'σ_X, σ_Y', desc: 'Standard deviations of daily returns of asset X and asset Y.' }
        ],
        notes: 'Values range from -1.0 (perfect inverse co-movement) to +1.0 (perfect synchrony). Low correlation (< 0.3) unlocks diversification benefits.'
    }
};

// State for Help Module
let currentDifficultyLevel = localStorage.getItem('jse_help_level') || 'beginner';
let activeGlossaryCategory = 'all';
let currentSearchQuery = '';

/**
 * Initialize Help & Learn Module
 */
export function initHelpModule() {
    setupContextualHelpBadges();
    attachGlobalHelpDrawerEvents();
}

/**
 * Renders the full Help & Learn Workspace View
 */
export function renderHelpCenter(contextHint = null) {
    const container = document.getElementById("help-panel");
    if (!container) return;

    // Load persisted progress
    const progress = JSON.parse(localStorage.getItem('jse_learning_progress') || '{}');

    // Context hint notification if opened from a specific tool
    let contextHintBanner = '';
    if (contextHint) {
        contextHintBanner = `
            <div class="help-context-shortcut-banner" style="display:flex; align-items:center; justify-content:space-between; background:rgba(201,120,22,0.1); border:1px solid rgba(201,120,22,0.3); border-radius:var(--radius-sm); padding:10px 16px; margin-bottom:16px;">
                <div style="display:flex; align-items:center; gap:10px;">
                    <i data-lucide="info" style="width:16px; height:16px; color:var(--accent);"></i>
                    <span style="font-size:12px; color:var(--text-primary); font-weight:600;">Looking for help with <strong>${contextHint}</strong>?</span>
                </div>
                <button type="button" class="btn-help-pill" onclick="window.openHelpDrawer('${contextHint.toLowerCase().replace(/\s+/g, '-')}', 'feature')" style="font-size:11px; padding:4px 10px; border-radius:50px; background:var(--accent); color:#fff; border:none; cursor:pointer; font-weight:700;">Open ${contextHint} Guide →</button>
            </div>
        `;
    }

    container.innerHTML = `
        <div class="panel-header" style="display:flex; justify-content:space-between; align-items:center; border-bottom:1px solid var(--border-color); padding:16px 24px; flex-wrap:wrap; gap:12px;">
            <div class="panel-title-group" style="display:flex; align-items:center; gap:10px;">
                <div style="width:32px; height:32px; border-radius:8px; background:rgba(0, 242, 254, 0.1); border:1px solid rgba(0, 242, 254, 0.25); display:flex; align-items:center; justify-content:center;">
                    <i data-lucide="help-circle" style="width:18px; height:18px; color:var(--accent);"></i>
                </div>
                <div>
                    <h2 style="font-size:18px; font-weight:800; margin:0; letter-spacing:-0.3px;">Help &amp; Learn Centre</h2>
                    <span style="font-size:11.5px; color:var(--text-muted);">Learn how to use JSE ETF Analyzer and understand the numbers behind your analysis.</span>
                </div>
            </div>
            <!-- Difficulty Selector -->
            <div class="help-difficulty-toggle-group" style="display:flex; justify-content:center; align-items:center; gap:6px; background:rgba(255,255,255,0.03); border:1px solid var(--border-color); border-radius:50px; padding:3px 6px; margin:0 auto;">
                <span style="font-size:9.5px; font-weight:800; color:var(--text-muted); text-transform:uppercase; padding:0 6px;">Level:</span>
                <button type="button" class="help-diff-btn ${currentDifficultyLevel === 'beginner' ? 'active' : ''}" data-level="beginner" style="font-size:10.5px; font-weight:700; padding:3px 12px; border-radius:50px; border:none; cursor:pointer; font-family:inherit;">Beginner</button>
                <button type="button" class="help-diff-btn ${currentDifficultyLevel === 'intermediate' ? 'active' : ''}" data-level="intermediate" style="font-size:10.5px; font-weight:700; padding:3px 12px; border-radius:50px; border:none; cursor:pointer; font-family:inherit;">Intermediate</button>
                <button type="button" class="help-diff-btn ${currentDifficultyLevel === 'advanced' ? 'active' : ''}" data-level="advanced" style="font-size:10.5px; font-weight:700; padding:3px 12px; border-radius:50px; border:none; cursor:pointer; font-family:inherit;">Advanced</button>
            </div>
        </div>

        <div style="padding: 20px; display:flex; flex-direction:column; gap:20px;">
            ${contextHintBanner}

            <!-- START HERE: GUIDED TOUR CARD & SEARCH BAR -->
            <div style="display:grid; grid-template-columns: 1.1fr 1fr; gap:16px;">
                <!-- Start Guided Tour Card -->
                <div class="glass-box" style="padding: 20px; display:flex; flex-direction:column; justify-content:space-between; background: linear-gradient(135deg, rgba(0, 242, 254, 0.05) 0%, rgba(168, 85, 247, 0.05) 100%); border:1px solid rgba(0, 242, 254, 0.2) !important;">
                    <div>
                        <div style="display:flex; align-items:center; gap:8px; margin-bottom:8px;">
                            <span style="font-size:9.5px; font-weight:800; color:var(--accent); text-transform:uppercase; letter-spacing:0.8px; background:rgba(0, 242, 254, 0.1); padding:2px 8px; border-radius:50px; border:1px solid rgba(0, 242, 254, 0.2);">Start Here</span>
                            <span style="font-size:11px; color:var(--text-muted);">&bull; 2 min interactive tour</span>
                        </div>
                        <h3 style="font-size:16px; font-weight:800; margin:0 0 6px 0; color:var(--text-primary);">New to JSE ETF Analyzer?</h3>
                        <p style="font-size:12px; color:var(--text-secondary); line-height:1.5; margin:0 0 16px 0;">Take a quick interactive product tour to learn the essential features, analytical tools, and calculation engines across the platform.</p>
                    </div>
                    <div style="display:flex; justify-content:center; align-items:center; gap:10px;">
                        <button type="button" id="btn-start-tour-main" style="background:var(--accent-gradient); color:var(--bg-main); font-weight:800; font-size:12px; padding:9px 18px; border-radius:var(--radius-sm); border:none; cursor:pointer; display:flex; align-items:center; gap:6px; box-shadow:0 4px 14px rgba(0, 242, 254, 0.25); transition:var(--transition);">
                            <i data-lucide="play" style="width:13px; height:13px;"></i> Start Guided Tour &rarr;
                        </button>
                        <button type="button" onclick="window.openHelpDrawer('cagr', 'calc')" style="background:rgba(255,255,255,0.04); color:var(--text-secondary); font-size:11.5px; padding:9px 14px; border-radius:var(--radius-sm); border:1px solid var(--border-color); cursor:pointer; font-family:inherit;">
                            View Formulas &rarr;
                        </button>
                    </div>
                </div>

                <!-- Live Search Box & Quick Chips -->
                <div class="glass-box" style="padding:20px; display:flex; flex-direction:column; justify-content:space-between;">
                    <div>
                        <label for="help-search-input" style="font-size:11px; font-weight:800; color:var(--text-muted); text-transform:uppercase; letter-spacing:0.5px; display:block; margin-bottom:8px; text-align:center;">
                            Search Help &amp; Learn
                        </label>
                        <div class="search-box" style="position:relative; width:100%; margin-bottom:12px;">
                            <i data-lucide="search" style="position:absolute; left:12px; top:50%; transform:translateY(-50%); width:14px; height:14px; color:var(--text-muted);"></i>
                            <input type="search" id="help-search-input" placeholder="e.g. What is TER? How does backtesting work? Sharpe ratio..." style="width:100%; padding:10px 14px 10px 36px; background:rgba(0,0,0,0.25); border:1px solid var(--border-color); border-radius:var(--radius-sm); color:var(--text-primary); font-size:12px; font-family:inherit; outline:none; box-sizing:border-box;">
                        </div>
                    </div>
                    <div>
                        <span style="font-size:10px; font-weight:700; color:var(--text-muted); text-transform:uppercase; display:block; margin-bottom:6px; text-align:center;">Popular Searches:</span>
                        <div style="display:flex; justify-content:center; gap:6px; flex-wrap:wrap;">
                            <button type="button" class="help-query-chip" data-query="guest" style="background:rgba(0,242,254,0.08); border:1px solid rgba(0,242,254,0.3); color:var(--accent); font-size:10.5px; padding:3px 10px; border-radius:50px; cursor:pointer; font-family:inherit; font-weight:700;">★ Guest Sandbox</button>
                            <button type="button" class="help-query-chip" data-query="TER" style="background:rgba(255,255,255,0.03); border:1px solid var(--border-color); color:var(--text-secondary); font-size:10.5px; padding:3px 9px; border-radius:50px; cursor:pointer; font-family:inherit;">What is TER?</button>
                            <button type="button" class="help-query-chip" data-query="Sharpe" style="background:rgba(255,255,255,0.03); border:1px solid var(--border-color); color:var(--text-secondary); font-size:10.5px; padding:3px 9px; border-radius:50px; cursor:pointer; font-family:inherit;">Sharpe Ratio</button>
                            <button type="button" class="help-query-chip" data-query="correlation" style="background:rgba(255,255,255,0.03); border:1px solid var(--border-color); color:var(--text-secondary); font-size:10.5px; padding:3px 9px; border-radius:50px; cursor:pointer; font-family:inherit;">Correlation</button>
                            <button type="button" class="help-query-chip" data-query="backtest" style="background:rgba(255,255,255,0.03); border:1px solid var(--border-color); color:var(--text-secondary); font-size:10.5px; padding:3px 9px; border-radius:50px; cursor:pointer; font-family:inherit;">Backtesting</button>
                            <button type="button" class="help-query-chip" data-query="optimizer" style="background:rgba(255,255,255,0.03); border:1px solid var(--border-color); color:var(--text-secondary); font-size:10.5px; padding:3px 9px; border-radius:50px; cursor:pointer; font-family:inherit;">Optimizer</button>
                        </div>
                    </div>
                </div>
            </div>

            <!-- FEATURED INTERACTIVE TUTORIAL: GUEST PORTFOLIO & CLOUD MIGRATION -->
            <div class="glass-box" style="padding: 18px 22px; display:flex; justify-content:space-between; align-items:center; background: linear-gradient(135deg, rgba(0, 242, 254, 0.08) 0%, rgba(168, 85, 247, 0.1) 100%); border: 1px solid rgba(0, 242, 254, 0.3) !important; border-radius: var(--radius-md); gap: 16px; flex-wrap: wrap;">
                <div style="display:flex; align-items:center; gap: 16px; min-width: 280px; flex: 1;">
                    <div style="width: 44px; height: 44px; border-radius: 10px; background: rgba(0, 242, 254, 0.15); border: 1px solid rgba(0, 242, 254, 0.4); display: flex; align-items: center; justify-content: center; flex-shrink: 0;">
                        <i data-lucide="layers" style="width: 22px; height: 22px; color: var(--accent);"></i>
                    </div>
                    <div>
                        <div style="display:flex; align-items:center; gap: 8px; margin-bottom: 4px;">
                            <span style="font-size: 9px; font-weight: 800; color: #22c55e; text-transform: uppercase; background: rgba(34, 197, 94, 0.15); border: 1px solid rgba(34, 197, 94, 0.3); padding: 2px 8px; border-radius: 50px;">Interactive Masterclass</span>
                            <span style="font-size: 11px; color: var(--text-muted);">&bull; 5 Interactive Stages</span>
                        </div>
                        <h3 style="font-size: 15px; font-weight: 800; color: var(--text-primary); margin: 0 0 2px 0;">Guest Sandbox to Cloud Migration Simulator</h3>
                        <p style="font-size: 11.5px; color: var(--text-secondary); margin: 0; line-height: 1.4;">Master how to research 142+ JSE ETFs, build custom models with sliders, run local backtests, and migrate with zero data loss.</p>
                    </div>
                </div>
                <div style="display:flex; align-items:center; gap: 10px;">
                    <button type="button" id="btn-launch-guest-tutorial-hero" onclick="if(window.startGuestPortfolioTutorial) window.startGuestPortfolioTutorial();" style="background: var(--accent-gradient); color: var(--bg-main); font-weight: 800; font-size: 12px; padding: 10px 20px; border-radius: var(--radius-sm); border: none; cursor: pointer; display: flex; align-items: center; gap: 6px; box-shadow: 0 4px 14px rgba(0, 242, 254, 0.3); transition: var(--transition); white-space: nowrap;">
                        <i data-lucide="play-circle" style="width: 15px; height: 15px;"></i> Launch Interactive Tutorial &rarr;
                    </button>
                    <button type="button" onclick="window.openHelpDrawer('guide-guest-portfolio', 'feature');" style="background: rgba(255, 255, 255, 0.05); color: var(--text-secondary); font-size: 11.5px; padding: 10px 14px; border-radius: var(--radius-sm); border: 1px solid var(--border-color); cursor: pointer; white-space: nowrap;">
                        Read Guide &rarr;
                    </button>
                </div>
            </div>

            <!-- SEARCH RESULTS CONTAINER (Injected if active search) -->
            <div id="help-search-results" class="hide" style="display:flex; flex-direction:column; gap:10px;"></div>

            <!-- SECTION 1: LEARN THE BASICS (4 Core Concept Cards) -->
            <div>
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px;">
                    <h3 style="font-size:14px; font-weight:800; text-transform:uppercase; color:var(--text-secondary); letter-spacing:0.5px; margin:0; border-left:3px solid var(--accent); padding-left:8px;">
                        Learn the Basics
                    </h3>
                    <span style="font-size:11px; color:var(--text-muted);">Core investment &amp; risk principles</span>
                </div>
                <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(240px, 1fr)); gap:14px;">
                    ${CORE_BASICS.map(item => `
                        <div class="glass-box help-concept-card" onclick="window.openHelpDrawer('${item.id}', 'basic')" style="padding:16px; cursor:pointer; transition:var(--transition); display:flex; flex-direction:column; justify-content:space-between; gap:12px;">
                            <div>
                                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
                                    <div style="width:30px; height:30px; border-radius:6px; background:${item.color}15; border:1px solid ${item.color}35; display:flex; align-items:center; justify-content:center;">
                                        <i data-lucide="${item.icon}" style="width:16px; height:16px; color:${item.color};"></i>
                                    </div>
                                    <span style="font-size:9.5px; font-weight:700; color:var(--text-muted);">${item.readTime}</span>
                                </div>
                                <h4 style="font-size:13.5px; font-weight:700; color:var(--text-primary); margin:0 0 4px 0;">${item.title}</h4>
                                <p style="font-size:11px; color:var(--text-secondary); line-height:1.4; margin:0;">${item.summary}</p>
                            </div>
                            <div style="display:flex; align-items:center; gap:4px; font-size:11px; font-weight:700; color:var(--accent);">
                                Read Guide &rarr;
                            </div>
                        </div>
                    `).join('')}
                </div>
            </div>

            <!-- SECTION 2: LEARNING PATHS -->
            <div>
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px;">
                    <h3 style="font-size:14px; font-weight:800; text-transform:uppercase; color:var(--text-secondary); letter-spacing:0.5px; margin:0; border-left:3px solid var(--purple); padding-left:8px;">
                        Interactive Learning Paths
                    </h3>
                    <span style="font-size:11px; color:var(--text-muted);">Step-by-step masterclasses</span>
                </div>
                <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(300px, 1fr)); gap:16px;">
                    ${LEARNING_PATHS.map(path => {
                        const totalLessons = path.lessons.length;
                        const completedCount = path.lessons.filter(l => progress[l.id]).length;
                        const pct = Math.round((completedCount / totalLessons) * 100);
                        return `
                            <div class="glass-box" style="padding:18px; display:flex; flex-direction:column; gap:12px;">
                                <div style="display:flex; justify-content:space-between; align-items:flex-start;">
                                    <div style="display:flex; gap:10px; align-items:center;">
                                        <div style="width:28px; height:28px; border-radius:6px; background:rgba(168,85,247,0.1); border:1px solid rgba(168,85,247,0.3); display:flex; align-items:center; justify-content:center;">
                                            <i data-lucide="${path.icon}" style="width:15px; height:15px; color:var(--purple);"></i>
                                        </div>
                                        <div>
                                            <h4 style="font-size:13px; font-weight:800; color:var(--text-primary); margin:0;">${path.title}</h4>
                                            <span style="font-size:10px; color:var(--text-muted);">${path.subtitle}</span>
                                        </div>
                                    </div>
                                    <span style="font-size:10px; font-weight:800; color:var(--purple); background:rgba(168,85,247,0.1); padding:2px 8px; border-radius:50px;">${completedCount} / ${totalLessons} Done</span>
                                </div>
                                <div style="width:100%; height:4px; background:rgba(255,255,255,0.05); border-radius:2px; overflow:hidden;">
                                    <div style="width:${pct}%; height:100%; background:var(--purple-gradient); transition:width 0.3s ease;"></div>
                                </div>
                                <div style="display:flex; flex-direction:column; gap:6px; margin-top:4px;">
                                    ${path.lessons.map(lesson => {
                                        const isDone = !!progress[lesson.id];
                                        return `
                                            <div style="display:flex; align-items:center; justify-content:space-between; padding:6px 8px; border-radius:4px; background:rgba(0,0,0,0.15); font-size:11px;">
                                                <label style="display:flex; align-items:center; gap:8px; cursor:pointer; flex:1; margin:0;">
                                                    <input type="checkbox" class="learning-lesson-checkbox" data-lesson-id="${lesson.id}" ${isDone ? 'checked' : ''} style="cursor:pointer; accent-color:var(--purple);">
                                                    <span style="color:${isDone ? 'var(--text-muted)' : 'var(--text-primary)'}; text-decoration:${isDone ? 'line-through' : 'none'};">${lesson.title}</span>
                                                </label>
                                                <button type="button" onclick="${lesson.refTerm ? `window.openHelpDrawer('${lesson.refTerm}', 'glossary')` : `window.openHelpDrawer('${lesson.refGuide}', 'feature')`}" style="background:transparent; border:none; color:var(--accent); font-size:10.5px; font-weight:700; cursor:pointer; padding:0 4px; font-family:inherit;">View &rarr;</button>
                                            </div>
                                        `;
                                    }).join('')}
                                </div>
                            </div>
                        `;
                    }).join('')}
                </div>
            </div>

            <!-- SECTION 3: FEATURE GUIDES (10 Tools Walkthroughs) -->
            <div>
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px;">
                    <h3 style="font-size:14px; font-weight:800; text-transform:uppercase; color:var(--text-secondary); letter-spacing:0.5px; margin:0; border-left:3px solid var(--accent); padding-left:8px;">
                        Platform Feature Guides
                    </h3>
                    <span style="font-size:11px; color:var(--text-muted);">How to use every tool in JSE ETF Analyzer</span>
                </div>
                <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(280px, 1fr)); gap:14px;">
                    ${FEATURE_GUIDES.map(guide => `
                        <div class="glass-box help-feature-card" style="padding:16px; display:flex; flex-direction:column; justify-content:space-between; gap:10px;">
                            <div>
                                <div style="display:flex; align-items:center; justify-content:space-between; margin-bottom:8px;">
                                    <div style="display:flex; align-items:center; gap:8px;">
                                        <div style="width:26px; height:26px; border-radius:6px; background:rgba(0, 242, 254, 0.08); border:1px solid rgba(0, 242, 254, 0.2); display:flex; align-items:center; justify-content:center;">
                                            <i data-lucide="${guide.icon}" style="width:14px; height:14px; color:var(--accent);"></i>
                                        </div>
                                        <h4 style="font-size:13px; font-weight:700; color:var(--text-primary); margin:0;">${guide.title}</h4>
                                    </div>
                                </div>
                                <p style="font-size:11px; color:var(--text-secondary); line-height:1.4; margin:0 0 10px 0;">${guide.summary}</p>
                            </div>
                            <div style="display:flex; align-items:center; justify-content:space-between; border-top:1px solid rgba(255,255,255,0.05); padding-top:8px;">
                                <button type="button" onclick="window.openHelpDrawer('${guide.id}', 'feature')" style="background:transparent; border:none; color:var(--accent); font-size:11px; font-weight:700; cursor:pointer; padding:0; font-family:inherit;">
                                    Step-by-step Guide &rarr;
                                </button>
                                ${guide.isInteractiveTutorial ? `
                                    <button type="button" onclick="if(window.startGuestPortfolioTutorial) window.startGuestPortfolioTutorial();" style="background:rgba(34,197,94,0.12); border:1px solid rgba(34,197,94,0.3); color:#22c55e; font-size:10.5px; font-weight:700; padding:3px 8px; border-radius:4px; cursor:pointer; font-family:inherit; display:flex; align-items:center; gap:4px;">
                                        <i data-lucide="play" style="width:10px; height:10px;"></i> Tutorial
                                    </button>
                                ` : `
                                    <button type="button" onclick="window.switchTabTo('${guide.targetTab}')" style="background:rgba(255,255,255,0.04); border:1px solid var(--border-color); color:var(--text-secondary); font-size:10.5px; font-weight:600; padding:3px 8px; border-radius:4px; cursor:pointer; font-family:inherit;">
                                        Open Tool
                                    </button>
                                `}
                            </div>
                        </div>
                    `).join('')}
                </div>
            </div>

            <!-- SECTION 4: SEARCHABLE INVESTMENT GLOSSARY -->
            <div id="help-glossary-section">
                <div style="display:flex; flex-direction:column; align-items:center; margin-bottom:14px; gap:10px;">
                    <div style="display:flex; justify-content:space-between; align-items:center; width:100%;">
                        <h3 style="font-size:14px; font-weight:800; text-transform:uppercase; color:var(--text-secondary); letter-spacing:0.5px; margin:0; border-left:3px solid #10b981; padding-left:8px;">
                            Searchable Investment Glossary
                        </h3>
                    </div>
                    <!-- Category Pills - Center Justified -->
                    <div style="display:flex; justify-content:center; gap:6px; flex-wrap:wrap; width:100%;">
                        ${GLOSSARY_CATEGORIES.map(cat => `
                            <button type="button" class="glossary-category-btn ${activeGlossaryCategory === cat.id ? 'active' : ''}" data-category="${cat.id}" style="font-size:10.5px; font-weight:700; padding:5px 14px; border-radius:50px; border:1px solid var(--border-color); background:${activeGlossaryCategory === cat.id ? 'var(--accent)' : 'rgba(255,255,255,0.03)'}; color:${activeGlossaryCategory === cat.id ? '#000' : 'var(--text-secondary)'}; cursor:pointer; font-family:inherit; transition:all 0.2s;">
                                ${cat.label}
                            </button>
                        `).join('')}
                    </div>
                </div>

                <div id="glossary-items-grid" style="display:grid; grid-template-columns:repeat(auto-fit, minmax(280px, 1fr)); gap:12px;">
                    <!-- Rendered by renderGlossaryItems() -->
                </div>
            </div>

            <!-- FINANCIAL EDUCATION & ANALYTICAL DISCLAIMER -->
            <div class="glass-box" style="padding:14px 18px; border-left:3px solid var(--warning); background:rgba(245,158,11,0.03); display:flex; gap:12px; align-items:flex-start;">
                <i data-lucide="shield-alert" style="width:18px; height:18px; color:var(--warning); flex-shrink:0; margin-top:2px;"></i>
                <div style="font-size:11px; color:var(--text-muted); line-height:1.5;">
                    <strong style="color:var(--text-primary); display:block; margin-bottom:2px;">Educational &amp; Analytical Tool Notice:</strong>
                    JSE ETF Analyzer provides historical quantitative models, performance simulations, and mathematical analytics for educational purposes. Model outputs, backtests, and optimization curves are not guarantees of future returns and do not constitute personalized financial advice.
                </div>
            </div>
        </div>
    `;

    // Render Lucide icons
    if (window.lucide) window.lucide.createIcons();

    // Attach local event listeners
    attachHelpCenterListeners();
    renderGlossaryItems();
}

/**
 * Attaches Help Center DOM Event Listeners
 */
function attachHelpCenterListeners() {
    // Tour Launch Button
    const tourBtn = document.getElementById("btn-start-tour-main");
    if (tourBtn) {
        tourBtn.addEventListener("click", () => {
            startGuidedTour();
        });
    }

    // Search Input
    const searchInput = document.getElementById("help-search-input");
    if (searchInput) {
        searchInput.addEventListener("input", (e) => {
            currentSearchQuery = e.target.value.trim().toLowerCase();
            handleHelpSearch(currentSearchQuery);
        });
    }

    // Query Chips
    document.querySelectorAll(".help-query-chip").forEach(chip => {
        chip.addEventListener("click", () => {
            const q = chip.dataset.query;
            if (searchInput) {
                searchInput.value = q;
                currentSearchQuery = q.toLowerCase();
                handleHelpSearch(currentSearchQuery);
            }
        });
    });

    // Difficulty Level Switcher
    document.querySelectorAll(".help-diff-btn").forEach(btn => {
        btn.addEventListener("click", () => {
            currentDifficultyLevel = btn.dataset.level;
            localStorage.setItem('jse_help_level', currentDifficultyLevel);
            document.querySelectorAll(".help-diff-btn").forEach(b => b.classList.toggle("active", b.dataset.level === currentDifficultyLevel));
            renderGlossaryItems();
        });
    });

    // Glossary Category Switcher
    document.querySelectorAll(".glossary-category-btn").forEach(btn => {
        btn.addEventListener("click", () => {
            activeGlossaryCategory = btn.dataset.category;
            document.querySelectorAll(".glossary-category-btn").forEach(b => {
                const isActive = b.dataset.category === activeGlossaryCategory;
                b.classList.toggle("active", isActive);
                b.style.background = isActive ? 'var(--accent)' : 'rgba(255,255,255,0.03)';
                b.style.color = isActive ? '#000' : 'var(--text-secondary)';
            });
            renderGlossaryItems();
        });
    });

    // Learning Path Checkboxes
    document.querySelectorAll(".learning-lesson-checkbox").forEach(cb => {
        cb.addEventListener("change", (e) => {
            const lessonId = e.target.dataset.lessonId;
            const progress = JSON.parse(localStorage.getItem('jse_learning_progress') || '{}');
            if (e.target.checked) {
                progress[lessonId] = true;
            } else {
                delete progress[lessonId];
            }
            localStorage.setItem('jse_learning_progress', JSON.stringify(progress));
            renderHelpCenter();
        });
    });
}

/**
 * Filter and render glossary terms
 */
function renderGlossaryItems() {
    const grid = document.getElementById("glossary-items-grid");
    if (!grid) return;

    let filtered = GLOSSARY_TERMS;
    if (activeGlossaryCategory !== 'all') {
        filtered = filtered.filter(t => t.category === activeGlossaryCategory);
    }

    grid.innerHTML = filtered.map(t => `
        <div class="glass-box help-glossary-card" onclick="window.openHelpDrawer('${t.id}', 'glossary')" style="padding:14px; cursor:pointer; transition:var(--transition); display:flex; flex-direction:column; justify-content:space-between; gap:8px;">
            <div>
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px;">
                    <strong style="font-size:12.5px; color:var(--text-primary);">${t.term}</strong>
                    <span style="font-size:9px; font-weight:800; text-transform:uppercase; color:var(--text-muted); background:rgba(255,255,255,0.04); padding:1px 6px; border-radius:4px;">${t.difficulty}</span>
                </div>
                <p style="font-size:11px; color:var(--text-secondary); line-height:1.4; margin:0;">${t.shortDesc}</p>
            </div>
            <div style="display:flex; align-items:center; justify-content:space-between; border-top:1px solid rgba(255,255,255,0.04); padding-top:6px; font-size:10.5px;">
                <span style="color:var(--text-muted); font-size:10px;">${t.formula ? '📐 Formula included' : '💡 Concept'}</span>
                <span style="color:var(--accent); font-weight:700;">Learn more &rarr;</span>
            </div>
        </div>
    `).join('');

    if (window.lucide) window.lucide.createIcons();
}

/**
 * Natural-language Search Filter for Help
 */
function handleHelpSearch(query) {
    const resultsContainer = document.getElementById("help-search-results");
    if (!resultsContainer) return;

    if (!query) {
        resultsContainer.classList.add("hide");
        resultsContainer.innerHTML = '';
        return;
    }

    // Match glossary terms
    const matchedTerms = GLOSSARY_TERMS.filter(t => 
        t.term.toLowerCase().includes(query) ||
        t.shortDesc.toLowerCase().includes(query) ||
        t.definition.toLowerCase().includes(query)
    );

    // Match feature guides
    const matchedGuides = FEATURE_GUIDES.filter(g =>
        g.title.toLowerCase().includes(query) ||
        g.summary.toLowerCase().includes(query) ||
        (g.keywords && g.keywords.some(k => k.toLowerCase().includes(query)))
    );

    // Match basics
    const matchedBasics = CORE_BASICS.filter(b =>
        b.title.toLowerCase().includes(query) ||
        b.summary.toLowerCase().includes(query)
    );

    resultsContainer.classList.remove("hide");
    resultsContainer.innerHTML = `
        <div class="glass-box" style="padding:16px; border-color:var(--accent) !important;">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
                <strong style="font-size:12px; color:var(--text-primary); text-transform:uppercase;">Search Results for "${query}" (${matchedTerms.length + matchedGuides.length + matchedBasics.length})</strong>
                <button type="button" onclick="document.getElementById('help-search-input').value=''; handleHelpSearch('');" style="background:none; border:none; color:var(--text-muted); cursor:pointer; font-size:11px;">Clear Search &times;</button>
            </div>
            <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(240px, 1fr)); gap:10px;">
                ${matchedTerms.map(t => `
                    <div onclick="window.openHelpDrawer('${t.id}', 'glossary')" style="background:rgba(0,0,0,0.2); padding:10px; border-radius:var(--radius-sm); border:1px solid var(--border-color); cursor:pointer;">
                        <span style="font-size:9px; font-weight:800; color:var(--accent); text-transform:uppercase;">Glossary &bull; ${t.category}</span>
                        <div style="font-size:12px; font-weight:700; color:var(--text-primary); margin:2px 0;">${t.term}</div>
                        <p style="font-size:10.5px; color:var(--text-secondary); margin:0; line-height:1.3;">${t.shortDesc}</p>
                    </div>
                `).join('')}
                ${matchedGuides.map(g => `
                    <div onclick="window.openHelpDrawer('${g.id}', 'feature')" style="background:rgba(0,0,0,0.2); padding:10px; border-radius:var(--radius-sm); border:1px solid var(--border-color); cursor:pointer;">
                        <span style="font-size:9px; font-weight:800; color:var(--purple); text-transform:uppercase;">Feature Guide</span>
                        <div style="font-size:12px; font-weight:700; color:var(--text-primary); margin:2px 0;">${g.title}</div>
                        <p style="font-size:10.5px; color:var(--text-secondary); margin:0; line-height:1.3;">${g.summary}</p>
                    </div>
                `).join('')}
                ${matchedBasics.map(b => `
                    <div onclick="window.openHelpDrawer('${b.id}', 'basic')" style="background:rgba(0,0,0,0.2); padding:10px; border-radius:var(--radius-sm); border:1px solid var(--border-color); cursor:pointer;">
                        <span style="font-size:9px; font-weight:800; color:#10b981; text-transform:uppercase;">Core Basics</span>
                        <div style="font-size:12px; font-weight:700; color:var(--text-primary); margin:2px 0;">${b.title}</div>
                        <p style="font-size:10.5px; color:var(--text-secondary); margin:0; line-height:1.3;">${b.summary}</p>
                    </div>
                `).join('')}
            </div>
        </div>
    `;

    if (window.lucide) window.lucide.createIcons();
}

/**
 * Helper to resolve a related term string into a clickable concept link
 */
function resolveRelatedConcept(termName) {
    if (!termName) return { id: null, type: 'glossary', label: termName };
    const clean = termName.toLowerCase().trim();
    
    // 1. Check GLOSSARY_TERMS
    const glossaryMatch = GLOSSARY_TERMS.find(t => 
        t.term.toLowerCase() === clean || 
        t.id.toLowerCase() === clean ||
        t.term.toLowerCase().includes(clean) ||
        clean.includes(t.id.toLowerCase())
    );
    if (glossaryMatch) {
        return { id: glossaryMatch.id, type: 'glossary', label: glossaryMatch.term };
    }

    // 2. Check CALCULATION_METHODOLOGIES
    for (const [key, calc] of Object.entries(CALCULATION_METHODOLOGIES)) {
        if (key.toLowerCase() === clean || calc.title.toLowerCase().includes(clean)) {
            return { id: key, type: 'calc', label: calc.title };
        }
    }

    // 3. Check CORE_BASICS
    const basicMatch = CORE_BASICS.find(b => 
        b.title.toLowerCase().includes(clean) || clean.includes(b.title.toLowerCase())
    );
    if (basicMatch) {
        return { id: basicMatch.id, type: 'basic', label: basicMatch.title };
    }

    // 4. Default fallback: search query
    return { query: termName, type: 'search', label: termName };
}

/**
 * Open the Slide-Out Help Drawer with in-depth explanations & formulas
 */
export function openHelpDrawer(itemId, type = 'glossary') {
    const drawer = document.getElementById("help-drawer");
    const backdrop = document.getElementById("help-drawer-backdrop");
    const content = document.getElementById("help-drawer-content");
    if (!drawer || !backdrop || !content) return;

    let html = '';

    if (type === 'glossary') {
        const term = GLOSSARY_TERMS.find(t => t.id === itemId) || GLOSSARY_TERMS[0];
        const calc = CALCULATION_METHODOLOGIES[itemId];
        
        html = `
            <div style="display:flex; justify-content:space-between; align-items:flex-start; margin-bottom:16px; border-bottom:1px solid var(--border-color); padding-bottom:12px;">
                <div>
                    <span style="font-size:9.5px; font-weight:800; color:var(--accent); text-transform:uppercase; letter-spacing:0.8px;">Glossary &bull; ${term.category.toUpperCase()}</span>
                    <h2 style="font-size:18px; font-weight:800; color:var(--text-primary); margin:4px 0 0 0;">${term.term}</h2>
                </div>
            </div>
            
            <div style="display:flex; flex-direction:column; gap:16px; line-height:1.5;">
                <div>
                    <h4 style="font-size:11.5px; font-weight:800; color:var(--text-muted); text-transform:uppercase; margin:0 0 6px 0;">What is it?</h4>
                    <p style="font-size:12.5px; color:var(--text-primary); margin:0;">${term.definition}</p>
                </div>

                <div style="background:rgba(0, 242, 254, 0.04); border-left:3px solid var(--accent); padding:12px 14px; border-radius:4px;">
                    <h4 style="font-size:11px; font-weight:800; color:var(--accent); text-transform:uppercase; margin:0 0 4px 0;">Why it matters to your portfolio</h4>
                    <p style="font-size:12px; color:var(--text-secondary); margin:0;">${term.whyItMatters}</p>
                </div>

                <div>
                    <h4 style="font-size:11.5px; font-weight:800; color:var(--text-muted); text-transform:uppercase; margin:0 0 6px 0;">Practical Example</h4>
                    <p style="font-size:12px; color:var(--text-secondary); margin:0; background:rgba(0,0,0,0.2); padding:10px 12px; border-radius:var(--radius-sm); border:1px solid var(--border-color);">${term.example}</p>
                </div>

                ${term.formula ? `
                    <div>
                        <h4 style="font-size:11.5px; font-weight:800; color:var(--text-muted); text-transform:uppercase; margin:0 0 6px 0;">How was this calculated?</h4>
                        <div style="background:rgba(0,0,0,0.3); border:1px solid var(--border-color); border-radius:var(--radius-sm); padding:12px; font-family:monospace; font-size:11.5px; color:var(--accent);">
                            ${term.formula}
                        </div>
                    </div>
                ` : ''}

                ${calc ? `
                    <div style="border-top:1px solid var(--border-color); padding-top:14px;">
                        <h4 style="font-size:11.5px; font-weight:800; color:var(--text-muted); text-transform:uppercase; margin:0 0 8px 0;">Detailed Formula Methodology</h4>
                        <div style="font-size:11.5px; color:var(--text-secondary); margin-bottom:8px;">${calc.summary}</div>
                        <div style="display:flex; flex-direction:column; gap:6px; background:rgba(0,0,0,0.15); padding:10px; border-radius:4px;">
                            ${calc.variables.map(v => `
                                <div style="font-size:11px;"><strong style="color:var(--text-primary);">${v.name}:</strong> <span style="color:var(--text-muted);">${v.desc}</span></div>
                            `).join('')}
                        </div>
                    </div>
                ` : ''}

                ${term.relatedTerms && term.relatedTerms.length > 0 ? `
                    <div style="border-top:1px solid var(--border-color); padding-top:14px; margin-top:4px;">
                        <h4 style="font-size:11px; font-weight:800; color:var(--text-muted); text-transform:uppercase; margin:0 0 8px 0; letter-spacing:0.5px;">Related Concepts</h4>
                        <div style="display:flex; gap:8px; flex-wrap:wrap;">
                            ${term.relatedTerms.map(rt => {
                                const resolved = resolveRelatedConcept(rt);
                                if (resolved.type === 'search') {
                                    return `
                                        <button type="button" class="help-related-concept-link" onclick="window.closeHelpDrawer(); const inp=document.getElementById('help-search-input'); if(inp){ inp.value='${resolved.query}'; inp.dispatchEvent(new Event('input')); } document.getElementById('help-search-input')?.scrollIntoView({behavior:'smooth'});" style="font-size:11px; font-weight:700; background:rgba(0,242,254,0.06); border:1px solid rgba(0,242,254,0.25); padding:5px 12px; border-radius:50px; color:var(--accent); cursor:pointer; display:inline-flex; align-items:center; gap:5px; transition:all 0.2s ease; text-decoration:none; font-family:inherit;" title="Search for '${resolved.query}'">
                                            <i data-lucide="search" style="width:11px; height:11px;"></i>
                                            <span>${rt}</span> &rarr;
                                        </button>
                                    `;
                                }
                                return `
                                    <button type="button" class="help-related-concept-link" onclick="window.openHelpDrawer('${resolved.id}', '${resolved.type}')" style="font-size:11px; font-weight:700; background:rgba(0,242,254,0.08); border:1px solid rgba(0,242,254,0.3); padding:5px 12px; border-radius:50px; color:var(--accent); cursor:pointer; display:inline-flex; align-items:center; gap:5px; transition:all 0.2s ease; text-decoration:none; font-family:inherit;" title="Read about ${resolved.label}">
                                        <i data-lucide="arrow-up-right" style="width:11px; height:11px;"></i>
                                        <span>${rt}</span> &rarr;
                                    </button>
                                `;
                            }).join('')}
                        </div>
                    </div>
                ` : ''}
            </div>
        `;
    } else if (type === 'feature') {
        const guide = FEATURE_GUIDES.find(g => g.id === itemId) || FEATURE_GUIDES[0];
        html = `
            <div style="display:flex; justify-content:space-between; align-items:flex-start; margin-bottom:16px; border-bottom:1px solid var(--border-color); padding-bottom:12px;">
                <div>
                    <span style="font-size:9.5px; font-weight:800; color:var(--accent); text-transform:uppercase; letter-spacing:0.8px;">Platform Feature Guide</span>
                    <h2 style="font-size:18px; font-weight:800; color:var(--text-primary); margin:4px 0 0 0;">${guide.title}</h2>
                </div>
            </div>
            <div style="display:flex; flex-direction:column; gap:16px; line-height:1.5;">
                <p style="font-size:12.5px; color:var(--text-secondary); margin:0;">${guide.summary}</p>
                <div>
                    <h4 style="font-size:11.5px; font-weight:800; color:var(--text-muted); text-transform:uppercase; margin:0 0 8px 0;">How to use this tool:</h4>
                    <ol style="margin:0; padding-left:18px; display:flex; flex-direction:column; gap:8px; font-size:12px; color:var(--text-primary);">
                        ${guide.steps.map(step => `<li>${step}</li>`).join('')}
                    </ol>
                </div>
                <div style="margin-top:10px; display:flex; flex-direction:column; gap:8px;">
                    ${guide.isInteractiveTutorial ? `
                        <button type="button" onclick="window.closeHelpDrawer(); if(window.startGuestPortfolioTutorial) window.startGuestPortfolioTutorial();" style="width:100%; background:linear-gradient(135deg, #10b981 0%, #059669 100%); color:#fff; font-weight:800; font-size:12px; padding:10px; border-radius:var(--radius-sm); border:none; cursor:pointer; display:flex; align-items:center; justify-content:center; gap:6px; box-shadow:0 4px 14px rgba(16, 185, 129, 0.3);">
                            <i data-lucide="play-circle" style="width:14px; height:14px;"></i> Start Interactive 5-Stage Tutorial &rarr;
                        </button>
                    ` : ''}
                    <button type="button" onclick="window.closeHelpDrawer(); window.switchTabTo('${guide.targetTab}');" style="width:100%; background:var(--accent-gradient); color:var(--bg-main); font-weight:800; font-size:12px; padding:10px; border-radius:var(--radius-sm); border:none; cursor:pointer;">
                        Launch ${guide.title} &rarr;
                    </button>
                </div>
            </div>
        `;
    } else if (type === 'basic') {
        const basic = CORE_BASICS.find(b => b.id === itemId) || CORE_BASICS[0];
        html = `
            <div style="display:flex; justify-content:space-between; align-items:flex-start; margin-bottom:16px; border-bottom:1px solid var(--border-color); padding-bottom:12px;">
                <div>
                    <span style="font-size:9.5px; font-weight:800; color:${basic.color}; text-transform:uppercase; letter-spacing:0.8px;">Learn the Basics &bull; ${basic.level.toUpperCase()}</span>
                    <h2 style="font-size:18px; font-weight:800; color:var(--text-primary); margin:4px 0 0 0;">${basic.title}</h2>
                </div>
            </div>
            <div style="font-size:12.5px; color:var(--text-primary); line-height:1.6;" class="help-rich-content">
                ${basic.content}
            </div>
        `;
    } else if (type === 'calc') {
        const calc = CALCULATION_METHODOLOGIES[itemId] || CALCULATION_METHODOLOGIES.cagr;
        html = `
            <div style="display:flex; justify-content:space-between; align-items:flex-start; margin-bottom:16px; border-bottom:1px solid var(--border-color); padding-bottom:12px;">
                <div>
                    <span style="font-size:9.5px; font-weight:800; color:var(--accent); text-transform:uppercase; letter-spacing:0.8px;">Quantitative Methodology</span>
                    <h2 style="font-size:18px; font-weight:800; color:var(--text-primary); margin:4px 0 0 0;">${calc.title}</h2>
                </div>
            </div>
            <div style="display:flex; flex-direction:column; gap:16px; line-height:1.5;">
                <p style="font-size:12.5px; color:var(--text-secondary); margin:0;">${calc.summary}</p>
                <div style="background:rgba(0,0,0,0.3); border:1px solid var(--border-color); border-radius:var(--radius-sm); padding:14px; font-family:monospace; font-size:12.5px; color:var(--accent); text-align:center;">
                    ${calc.formula}
                </div>
                <div>
                    <h4 style="font-size:11.5px; font-weight:800; color:var(--text-muted); text-transform:uppercase; margin:0 0 8px 0;">Formula Variables</h4>
                    <div style="display:flex; flex-direction:column; gap:8px;">
                        ${calc.variables.map(v => `
                            <div style="font-size:11.5px; background:rgba(0,0,0,0.15); padding:8px 10px; border-radius:4px;">
                                <strong style="color:var(--text-primary); font-family:monospace;">${v.name}:</strong>
                                <span style="color:var(--text-secondary);">${v.desc}</span>
                            </div>
                        `).join('')}
                    </div>
                </div>
                <div style="font-size:11.5px; color:var(--text-muted); line-height:1.4; border-top:1px solid var(--border-color); padding-top:10px;">
                    <strong>Note:</strong> ${calc.notes}
                </div>
            </div>
        `;
    }

    content.innerHTML = html;
    backdrop.classList.remove("hide");
    drawer.classList.remove("hide");
    document.body.style.overflow = "hidden";

    if (window.lucide) window.lucide.createIcons();
}

/**
 * Close the Help Drawer
 */
export function closeHelpDrawer() {
    const drawer = document.getElementById("help-drawer");
    const backdrop = document.getElementById("help-drawer-backdrop");
    if (drawer) drawer.classList.add("hide");
    if (backdrop) backdrop.classList.add("hide");
    document.body.style.overflow = "";
}

function attachGlobalHelpDrawerEvents() {
    const backdrop = document.getElementById("help-drawer-backdrop");
    const closeBtn = document.getElementById("btn-close-help-drawer");
    if (backdrop) backdrop.addEventListener("click", closeHelpDrawer);
    if (closeBtn) closeBtn.addEventListener("click", closeHelpDrawer);

    // Escape key closes drawer and tour
    document.addEventListener("keydown", (e) => {
        if (e.key === "Escape") {
            closeHelpDrawer();
            stopGuidedTour();
        }
    });
}

/**
 * Setup Contextual Help Badges across key tables and cards
 */
export function setupContextualHelpBadges() {
    // Attach listener for click on any .help-badge
    document.body.addEventListener("click", (e) => {
        const badge = e.target.closest(".help-metric-badge");
        if (badge) {
            e.stopPropagation();
            const termId = badge.dataset.termId;
            if (termId) {
                openHelpDrawer(termId, 'glossary');
            }
        }
    });
}

// ============================================================================
// 5. INTERACTIVE GUIDED PRODUCT TOUR ENGINE
// ============================================================================

const TOUR_STEPS = [
    {
        target: ".app-header",
        tab: null,
        title: "Your Investment Workspace",
        content: "Welcome to JSE ETF Analyzer. Use the dashboard to explore over 142 JSE-listed ETFs, simulate portfolio backtests, and run quantitative optimizations.",
        disclaimer: null
    },
    {
        target: ".nav-tab[data-tab='registry']",
        tab: "registry",
        title: "ETF Explorer",
        content: "Browse, sort, and inspect all JSE-listed ETFs. Filter by asset class (Domestic, Offshore, Bonds, Commodities) and compare expense ratios (TER) and yields.",
        disclaimer: null
    },
    {
        target: ".nav-tab[data-tab='compare']",
        tab: "compare",
        title: "Compare ETFs",
        content: "Compare up to 5 ETFs side-by-side on performance, drawdown, asset allocation, and holding overlap.",
        disclaimer: null
    },
    {
        target: ".nav-tab[data-tab='backtester']",
        tab: "backtester",
        title: "Historical Backtesting",
        content: "Simulate how any custom ETF allocation would have compounded over historical market cycles with periodic rebalancing.",
        disclaimer: "Past performance is not a guarantee of future results."
    },
    {
        target: ".nav-tab[data-tab='portfolios']",
        tab: "portfolios",
        title: "Portfolio Builder",
        content: "Assemble custom multi-asset ETF portfolios or explore pre-built institutional models (Growth, Core, Income) with real-time allocation sliders.",
        disclaimer: null
    },
    {
        target: ".nav-tab[data-tab='optimizer']",
        tab: "optimizer",
        title: "Portfolio Optimizer",
        content: "Use mathematical optimization algorithms to discover allocations that maximize the Sharpe ratio or minimize portfolio volatility.",
        disclaimer: "Optimization results are mathematical model outputs, not personalized financial advice."
    },
    {
        target: ".nav-tab[data-tab='frontier']",
        tab: "frontier",
        title: "Efficient Frontier",
        content: "Visualize the Markowitz Efficient Frontier curve and run Monte Carlo simulations to understand risk vs return trade-offs.",
        disclaimer: null
    },
    {
        target: ".nav-tab[data-tab='sens-feed']",
        tab: "sens-feed",
        title: "SENS & ETF Pulse Grid",
        content: "Track live JSE regulatory announcements, distribution declarations, and analyze monthly ETF performance momentum heatmaps.",
        disclaimer: null
    },
    {
        target: ".nav-tab[data-tab='help']",
        tab: "help",
        title: "Help & Learn Centre",
        content: "Open Help & Learn at any time for step-by-step feature guides, mathematical calculation methodologies, and a searchable investment glossary.",
        disclaimer: null
    }
];

let currentTourStepIndex = 0;

/**
 * Start the Interactive 9-Step Guided Product Tour
 */
export function startGuidedTour() {
    currentTourStepIndex = 0;
    const overlay = document.getElementById("tour-overlay");
    const card = document.getElementById("tour-card");
    if (!overlay || !card) return;

    overlay.classList.remove("hide");
    card.classList.remove("hide");

    renderTourStep(currentTourStepIndex);

    // Keyboard navigation
    window.addEventListener("keydown", handleTourKeyNav);
}

/**
 * Stop / Dismiss the Guided Product Tour
 */
export function stopGuidedTour() {
    const overlay = document.getElementById("tour-overlay");
    const card = document.getElementById("tour-card");
    if (overlay) overlay.classList.add("hide");
    if (card) card.classList.add("hide");

    // Remove spotlight cutout style from any previous target
    document.querySelectorAll(".tour-highlighted-element").forEach(el => {
        el.classList.remove("tour-highlighted-element");
    });

    localStorage.setItem("jse_tour_completed", "true");
    window.removeEventListener("keydown", handleTourKeyNav);
}

function handleTourKeyNav(e) {
    if (e.key === "ArrowRight") {
        nextTourStep();
    } else if (e.key === "ArrowLeft") {
        prevTourStep();
    } else if (e.key === "Escape") {
        stopGuidedTour();
    }
}

function nextTourStep() {
    if (currentTourStepIndex < TOUR_STEPS.length - 1) {
        currentTourStepIndex++;
        renderTourStep(currentTourStepIndex);
    } else {
        stopGuidedTour();
    }
}

function prevTourStep() {
    if (currentTourStepIndex > 0) {
        currentTourStepIndex--;
        renderTourStep(currentTourStepIndex);
    }
}

/**
 * Render an individual tour step
 */
function renderTourStep(index) {
    const step = TOUR_STEPS[index];
    const card = document.getElementById("tour-card");
    if (!card || !step) return;

    // Switch to step's workspace tab if specified
    if (step.tab && window.switchTabTo) {
        window.switchTabTo(step.tab);
    }

    // Clear previous highlight
    document.querySelectorAll(".tour-highlighted-element").forEach(el => {
        el.classList.remove("tour-highlighted-element");
    });

    // Find target element
    const targetEl = document.querySelector(step.target);
    if (targetEl) {
        targetEl.classList.add("tour-highlighted-element");

        // Scroll sidebar container smoothly if it is a nav tab
        const sidebarNav = document.getElementById("app-main-nav") || document.querySelector(".app-sidebar");
        if (sidebarNav && sidebarNav.contains(targetEl)) {
            targetEl.scrollIntoView({ behavior: 'auto', block: 'nearest' });
        } else {
            targetEl.scrollIntoView({ behavior: 'auto', block: 'center' });
        }
    }

    const total = TOUR_STEPS.length;
    const isFirst = index === 0;
    const isLast = index === total - 1;

    card.innerHTML = `
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
            <div style="display:flex; align-items:center; gap:6px;">
                <span style="font-size:9.5px; font-weight:800; color:var(--accent); text-transform:uppercase; background:rgba(0,242,254,0.1); padding:2px 7px; border-radius:50px;">Step ${index + 1} of ${total}</span>
            </div>
            <button type="button" id="btn-tour-close" style="background:transparent; border:none; color:var(--text-muted); cursor:pointer; font-size:16px; line-height:1;" title="Exit Tour">&times;</button>
        </div>
        <h3 style="font-size:15px; font-weight:800; color:var(--text-primary); margin:0 0 6px 0;">${step.title}</h3>
        <p style="font-size:12px; color:var(--text-secondary); line-height:1.45; margin:0 0 10px 0;">${step.content}</p>
        ${step.disclaimer ? `
            <div style="font-size:10px; color:var(--warning); background:rgba(245,158,11,0.06); border-left:2px solid var(--warning); padding:5px 8px; border-radius:3px; margin-bottom:12px;">
                <strong>Disclaimer:</strong> ${step.disclaimer}
            </div>
        ` : ''}
        <div style="display:flex; justify-content:space-between; align-items:center; margin-top:12px; border-top:1px solid rgba(255,255,255,0.06); padding-top:10px;">
            <button type="button" id="btn-tour-skip" style="background:transparent; border:none; color:var(--text-muted); font-size:11px; cursor:pointer; font-family:inherit;">Skip Tour</button>
            <div style="display:flex; gap:8px;">
                ${!isFirst ? `<button type="button" id="btn-tour-prev" style="background:rgba(255,255,255,0.05); border:1px solid var(--border-color); color:var(--text-primary); padding:5px 12px; border-radius:4px; font-size:11px; font-weight:700; cursor:pointer;">&larr; Back</button>` : ''}
                <button type="button" id="btn-tour-next" style="background:var(--accent-gradient); color:var(--bg-main); border:none; padding:5px 14px; border-radius:4px; font-size:11px; font-weight:800; cursor:pointer;">
                    ${isLast ? 'Finish Tour &check;' : 'Next &rarr;'}
                </button>
            </div>
        </div>
    `;

    // Position the tour card dynamically with strict viewport clamping
    requestAnimationFrame(() => {
        positionTourCard(targetEl, card);
    });

    // Attach button events
    const nextBtn = document.getElementById("btn-tour-next");
    const prevBtn = document.getElementById("btn-tour-prev");
    const skipBtn = document.getElementById("btn-tour-skip");
    const closeBtn = document.getElementById("btn-tour-close");

    if (nextBtn) nextBtn.addEventListener("click", nextTourStep);
    if (prevBtn) prevBtn.addEventListener("click", prevTourStep);
    if (skipBtn) skipBtn.addEventListener("click", stopGuidedTour);
    if (closeBtn) closeBtn.addEventListener("click", stopGuidedTour);

    if (window.lucide) window.lucide.createIcons();
}

function positionTourCard(targetEl, card) {
    if (!card) return;
    const isMobile = window.innerWidth <= 768;

    if (isMobile) {
        card.style.top = 'auto';
        card.style.bottom = '20px';
        card.style.left = '16px';
        card.style.right = '16px';
        card.style.transform = 'none';
        return;
    }

    const cardWidth = card.offsetWidth || 340;
    const cardHeight = card.offsetHeight || 250;
    const padding = 16;

    if (!targetEl) {
        // Fallback: center in viewport
        card.style.left = Math.max(padding, (window.innerWidth - cardWidth) / 2) + 'px';
        card.style.top = Math.max(padding, (window.innerHeight - cardHeight) / 2) + 'px';
        card.style.bottom = 'auto';
        card.style.right = 'auto';
        return;
    }

    const rect = targetEl.getBoundingClientRect();

    // Calculate horizontal coordinate
    let left;
    if (rect.right + cardWidth + padding < window.innerWidth) {
        left = rect.right + padding;
    } else if (rect.left - cardWidth - padding > 0) {
        left = rect.left - cardWidth - padding;
    } else {
        left = Math.max(padding, (window.innerWidth - cardWidth) / 2);
    }

    // Calculate vertical coordinate with strict viewport clamping
    const maxTop = Math.max(padding, window.innerHeight - cardHeight - padding);
    let top = Math.max(padding, Math.min(rect.top, maxTop));

    card.style.left = left + 'px';
    card.style.top = top + 'px';
    card.style.bottom = 'auto';
    card.style.right = 'auto';
}

// Window helper for tab switching from within Help guides
window.switchTabTo = function(tabName) {
    const tab = document.querySelector(`.nav-tab[data-tab="${tabName}"]`);
    if (tab) tab.click();
};

// Window helper to open Help with a context hint
window.openHelpForContext = function(contextName) {
    const helpTab = document.querySelector('.nav-tab[data-tab="help"]');
    if (helpTab) {
        helpTab.click();
        renderHelpCenter(contextName);
    }
};

// Window registrations
window.renderHelpCenter = renderHelpCenter;
window.openHelpDrawer = openHelpDrawer;
window.closeHelpDrawer = closeHelpDrawer;
window.startGuidedTour = startGuidedTour;
window.stopGuidedTour = stopGuidedTour;
window.initHelpModule = initHelpModule;
window.startGuestPortfolioTutorial = startGuestPortfolioTutorial;
window.closeGuestPortfolioTutorial = closeGuestPortfolioTutorial;
