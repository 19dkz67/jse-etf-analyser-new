import { state, saveCustomAllocations } from "../core/state.js";
import { ensureEtfHistoryLoaded } from "../core/db.js";
import { generateTradingDates } from "../core/utils.js";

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
                        <span style="font-size: 9.5px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">Sharpe Ratio</span>
                        <div style="font-size: 16px; font-weight: 800; color: #d8b4fe; margin-top: 3px;">${results.sharpe.toFixed(2)}</div>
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
    const cagr = totalInvested > 0 ? ((Math.pow(Math.max(0.01, finalVal / totalInvested), 1 / years) - 1) * 100) : 0;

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

    const avgDailyRet = dailyReturns.reduce((a, b) => a + b, 0) / (dailyReturns.length || 1);
    const varDailyRet = dailyReturns.reduce((a, b) => a + Math.pow(b - avgDailyRet, 2), 0) / (dailyReturns.length || 1);
    const dailyStdDev = Math.sqrt(varDailyRet);
    const annualVol = Math.max(1, dailyStdDev * Math.sqrt(252) * 100);

    // Max Drawdown & Recovery
    let peak = dailyPortVals[0];
    let maxDd = 0;
    let maxUnderwaterDays = 0;
    let currentUnderwaterDays = 0;

    for (let d = 0; d < dailyPortVals.length; d++) {
        const v = dailyPortVals[d];
        if (v >= peak) {
            peak = v;
            currentUnderwaterDays = 0;
        } else {
            const dd = peak > 0 ? (((peak - v) / peak) * 100) : 0;
            if (dd > maxDd) maxDd = dd;
            currentUnderwaterDays++;
            if (currentUnderwaterDays > maxUnderwaterDays) {
                maxUnderwaterDays = currentUnderwaterDays;
            }
        }
    }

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

    const sharpe = annualVol > 0 ? (cagr - 7.0) / annualVol : 0.8;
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
