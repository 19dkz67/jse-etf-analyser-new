/**
 * js/modules/goalBuilder.js
 * JSE ETF Analyzer 2.0 — Goal-Based Portfolio Builder Wizard
 *
 * 6-step guided allocator translating real-world South African investment goals,
 * time horizons, and risk tolerance into concrete JSE ETF allocations.
 */

import { state, saveCustomAllocations } from "../core/state.js";

export const GOAL_OBJECTIVES = [
    { id: "retirement", title: "Retirement", icon: "shield-check", desc: "Long-term compounding to build a sustained post-work pension nest egg." },
    { id: "wealth", title: "Wealth Creation", icon: "trending-up", desc: "Maximise capital growth over a multi-year horizon through global equities." },
    { id: "tfsa", title: "Tax-Free Savings (TFSA)", icon: "piggy-bank", desc: "100% tax-free growth up to R36k/yr annual and R500k lifetime limits." },
    { id: "income", title: "Dividend Income", icon: "coins", desc: "Generate regular cash dividends with modest capital volatility." },
    { id: "house", title: "House Deposit", icon: "home", desc: "Medium-term capital preservation with steady yield for property down payment." },
    { id: "education", title: "Education Fund", icon: "graduation-cap", desc: "Beat education inflation over a 5–15 year horizon for schooling/tertiary." },
    { id: "general", title: "General Investing", icon: "briefcase", desc: "Flexible, balanced portfolio open to regular contributions and withdrawals." }
];

export const HORIZONS = [
    { id: "h1", label: "< 3 Years", desc: "Short horizon. Capital preservation is priority." },
    { id: "h2", label: "3 – 5 Years", desc: "Medium term. Balanced risk with income focus." },
    { id: "h3", label: "5 – 10 Years", desc: "Growth horizon. Ample time to weather market cycles." },
    { id: "h4", label: "10 – 20 Years", desc: "Long term. Maximum equity compounding potential." },
    { id: "h5", label: "20+ Years", desc: "Multi-decade horizon. Maximum aggressive equity bias." }
];

export const RISK_PROFILES = [
    { id: "conservative", name: "Conservative", badge: "Low Risk", desc: "Prioritises capital security and steady bond yield over growth." },
    { id: "balanced", name: "Balanced", badge: "Moderate Risk", desc: "Even blend of domestic equity, global index, and interest-bearing bonds." },
    { id: "growth", name: "Growth", badge: "High Growth", desc: "70%+ equity weighting tilted toward global technology and offshore markets." },
    { id: "aggressive", name: "Aggressive", badge: "Maximum Equity", desc: "90%+ equities designed for maximum long-term capital appreciation." }
];

/**
 * Generates an optimized allocation based on the user's wizard inputs.
 */
export function generateGoalAllocation(inputs) {
    const { objective, horizon, risk, initialAmount = 25000, monthlyContribution = 2500, targetGoal = 500000 } = inputs;
    
    let allocations = {};
    let strategyTitle = "Balanced Growth Portfolio";
    let rationale = "Diversified across South African core blue chips and international markets.";

    if (risk === "conservative" || horizon === "h1" || objective === "income") {
        strategyTitle = "Conservative Income & Capital Preserver";
        allocations = {
            "STXGVI": 35, // SA Government Bonds
            "STXILB": 25, // SA Inflation-Linked Bonds
            "STXDIV": 25, // Satrix Dividend Plus
            "STX40": 10,  // Top 40 Equity Core
            "GLD": 5      // Gold Bullion Hedge
        };
        rationale = "Anchored in government bonds and high-dividend equities to guard against capital drawdown while beating inflation.";
    } else if (risk === "aggressive" || horizon === "h5" || horizon === "h4") {
        strategyTitle = "Aggressive Global Compounding Model";
        allocations = {
            "SYG500": 40, // S&P 500 Global Equity
            "STXWDM": 25, // MSCI World Developed Markets
            "STX40": 20,  // JSE Top 40 Core
            "SYG4IR": 10, // 4th Industrial Revolution Tech
            "GLD": 5      // Gold Hedge
        };
        rationale = "High global equity tilt (65% offshore / 35% domestic) providing strong Rand hedge characteristics and high historical compounding.";
    } else if (risk === "growth" || objective === "wealth" || objective === "tfsa") {
        strategyTitle = "Long-Term Growth & TFSA Maximiser";
        allocations = {
            "SYG500": 35, // S&P 500
            "STX40": 30,  // Top 40
            "STXWDM": 20, // MSCI World
            "STXGVI": 10, // Bonds Buffer
            "GLD": 5      // Commodities
        };
        rationale = "Optimized for tax-free compounding with 55% global equity, 30% South African market leaders, and 15% shock absorption.";
    } else {
        // Balanced default
        strategyTitle = "Balanced Multi-Asset Wealth Strategy";
        allocations = {
            "STX40": 35,  // JSE Top 40
            "SYG500": 30, // S&P 500
            "STXGVI": 20, // Government Bonds
            "STXDIV": 10, // Dividend Plus
            "GLD": 5      // Gold
        };
        rationale = "Classic 65/20/10/5 multi-asset framework balancing capital growth with volatility damping.";
    }

    // Compute expected financial metrics from underlying ETF universe
    const allEtfs = window.etfs || state.etfs || [];
    let expectedReturn = 0;
    let expectedVol = 0;
    let expectedYield = 0;
    let weightedTer = 0;

    Object.entries(allocations).forEach(([ticker, weight]) => {
        const etf = allEtfs.find(e => e.ticker === ticker);
        const wFraction = weight / 100;
        if (etf) {
            expectedReturn += (Number(etf.r250) || 12.5) * wFraction;
            expectedVol += (Number(etf.volatility) || 15.0) * wFraction;
            expectedYield += (Number(etf.yield) || 3.5) * wFraction;
            weightedTer += (Number(etf.ter) || 0.35) * wFraction;
        } else {
            expectedReturn += 12.0 * wFraction;
            expectedVol += 15.0 * wFraction;
            expectedYield += 3.5 * wFraction;
            weightedTer += 0.35 * wFraction;
        }
    });

    const sharpeRatio = Number(((expectedReturn - 7.5) / Math.max(expectedVol, 1)).toFixed(2));

    // Project growth over horizon
    let years = 5;
    if (horizon === "h1") years = 2;
    if (horizon === "h2") years = 4;
    if (horizon === "h3") years = 7;
    if (horizon === "h4") years = 15;
    if (horizon === "h5") years = 25;

    const monthlyRate = (expectedReturn / 100) / 12;
    let futureValue = initialAmount;
    let totalContributed = initialAmount;

    for (let m = 1; m <= years * 12; m++) {
        futureValue = (futureValue + monthlyContribution) * (1 + monthlyRate);
        totalContributed += monthlyContribution;
    }

    const estimatedGain = Math.round(futureValue - totalContributed);

    return {
        strategyTitle,
        rationale,
        allocations,
        metrics: {
            expectedReturn: Number(expectedReturn.toFixed(2)),
            expectedVol: Number(expectedVol.toFixed(2)),
            expectedYield: Number(expectedYield.toFixed(2)),
            weightedTer: Number(weightedTer.toFixed(2)),
            sharpeRatio: Math.max(0.1, sharpeRatio),
            years,
            totalContributed: Math.round(totalContributed),
            futureValue: Math.round(futureValue),
            estimatedGain
        }
    };
}

let wizardState = {
    step: 1,
    objective: "retirement",
    horizon: "h3",
    risk: "growth",
    initialAmount: 25000,
    monthlyContribution: 2500,
    targetGoal: 500000
};

/**
 * Launches the 6-Step Goal-Based Portfolio Builder Modal Wizard
 */
export function openGoalBuilderWizard() {
    wizardState.step = 1;
    renderGoalWizardModal();
}

function renderGoalWizardModal() {
    const modalId = "goal-builder-modal";
    let modal = document.getElementById(modalId);
    if (!modal) {
        modal = document.createElement("div");
        modal.id = modalId;
        modal.className = "auth-modal-overlay";
        modal.style.cssText = "position:fixed; inset:0; z-index:10009; background:rgba(0,0,0,0.8); backdrop-filter:blur(10px); display:flex; align-items:center; justify-content:center; padding:16px;";
        document.body.appendChild(modal);
    }

    let stepHtml = "";

    if (wizardState.step === 1) {
        stepHtml = `
            <div style="margin-bottom:16px;">
                <span class="badge" style="background:rgba(212, 168, 75,0.15); color:var(--accent); font-size:10px; font-weight:800; padding:2px 8px; border-radius:4px;">STEP 1 OF 5</span>
                <h3 style="margin:6px 0 2px 0; font-size:18px; font-weight:800; color:var(--text-primary);">What is your primary investment goal?</h3>
                <p style="margin:0; font-size:12px; color:var(--text-muted);">Choose the objective that best matches your financial milestone.</p>
            </div>
            <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(180px, 1fr)); gap:10px; margin-bottom:20px;">
                ${GOAL_OBJECTIVES.map(o => `
                    <div class="glass-box goal-card clickable ${wizardState.objective === o.id ? 'active' : ''}" onclick="window._setWizardObjective('${o.id}')" style="padding:14px; border-radius:8px; border:1px solid ${wizardState.objective === o.id ? 'var(--accent)' : 'var(--border-color)'}; background:${wizardState.objective === o.id ? 'rgba(212, 168, 75,0.06)' : 'rgba(0,0,0,0.2)'}; cursor:pointer; transition:all 0.2s ease;">
                        <i data-lucide="${o.icon}" style="width:20px; height:20px; color:${wizardState.objective === o.id ? 'var(--accent)' : 'var(--text-secondary)'}; margin-bottom:8px;"></i>
                        <h4 style="margin:0 0 4px 0; font-size:13px; font-weight:700; color:var(--text-primary);">${o.title}</h4>
                        <p style="margin:0; font-size:10.5px; color:var(--text-muted); line-height:1.3;">${o.desc}</p>
                    </div>
                `).join('')}
            </div>
        `;
    } else if (wizardState.step === 2) {
        stepHtml = `
            <div style="margin-bottom:16px;">
                <span class="badge" style="background:rgba(212, 168, 75,0.15); color:var(--accent); font-size:10px; font-weight:800; padding:2px 8px; border-radius:4px;">STEP 2 OF 5</span>
                <h3 style="margin:6px 0 2px 0; font-size:18px; font-weight:800; color:var(--text-primary);">What is your investment time horizon?</h3>
                <p style="margin:0; font-size:12px; color:var(--text-muted);">Longer horizons allow more aggressive compounding and equity tilt.</p>
            </div>
            <div style="display:flex; flex-direction:column; gap:10px; margin-bottom:20px;">
                ${HORIZONS.map(h => `
                    <div class="glass-box clickable" onclick="window._setWizardHorizon('${h.id}')" style="padding:14px; border-radius:8px; border:1px solid ${wizardState.horizon === h.id ? 'var(--accent)' : 'var(--border-color)'}; background:${wizardState.horizon === h.id ? 'rgba(212, 168, 75,0.06)' : 'rgba(0,0,0,0.2)'}; cursor:pointer; display:flex; justify-content:space-between; align-items:center;">
                        <div>
                            <strong style="font-size:14px; color:var(--text-primary); font-family:'Outfit';">${h.label}</strong>
                            <p style="margin:2px 0 0 0; font-size:11px; color:var(--text-muted);">${h.desc}</p>
                        </div>
                        <i data-lucide="${wizardState.horizon === h.id ? 'check-circle-2' : 'circle'}" style="width:18px; height:18px; color:${wizardState.horizon === h.id ? 'var(--accent)' : 'var(--text-muted)'};"></i>
                    </div>
                `).join('')}
            </div>
        `;
    } else if (wizardState.step === 3) {
        stepHtml = `
            <div style="margin-bottom:16px;">
                <span class="badge" style="background:rgba(212, 168, 75,0.15); color:var(--accent); font-size:10px; font-weight:800; padding:2px 8px; border-radius:4px;">STEP 3 OF 5</span>
                <h3 style="margin:6px 0 2px 0; font-size:18px; font-weight:800; color:var(--text-primary);">Select your risk tolerance profile</h3>
                <p style="margin:0; font-size:12px; color:var(--text-muted);">How comfortable are you with short-term market swings in exchange for long-term growth?</p>
            </div>
            <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(190px, 1fr)); gap:10px; margin-bottom:20px;">
                ${RISK_PROFILES.map(r => `
                    <div class="glass-box clickable" onclick="window._setWizardRisk('${r.id}')" style="padding:14px; border-radius:8px; border:1px solid ${wizardState.risk === r.id ? 'var(--accent)' : 'var(--border-color)'}; background:${wizardState.risk === r.id ? 'rgba(212, 168, 75,0.06)' : 'rgba(0,0,0,0.2)'}; cursor:pointer;">
                        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
                            <strong style="font-size:13px; color:var(--text-primary);">${r.name}</strong>
                            <span style="font-size:9.5px; font-weight:700; color:var(--accent); background:rgba(212, 168, 75,0.1); padding:2px 6px; border-radius:4px;">${r.badge}</span>
                        </div>
                        <p style="margin:0; font-size:11px; color:var(--text-muted); line-height:1.4;">${r.desc}</p>
                    </div>
                `).join('')}
            </div>
        `;
    } else if (wizardState.step === 4) {
        stepHtml = `
            <div style="margin-bottom:16px;">
                <span class="badge" style="background:rgba(212, 168, 75,0.15); color:var(--accent); font-size:10px; font-weight:800; padding:2px 8px; border-radius:4px;">STEP 4 OF 5</span>
                <h3 style="margin:6px 0 2px 0; font-size:18px; font-weight:800; color:var(--text-primary);">Enter your contributions</h3>
                <p style="margin:0; font-size:12px; color:var(--text-muted);">Provide your initial seed capital and planned monthly investment (ZAR).</p>
            </div>
            <div style="display:flex; flex-direction:column; gap:14px; margin-bottom:20px;">
                <div>
                    <label style="font-size:11.5px; font-weight:700; color:var(--text-secondary); display:block; margin-bottom:4px;">Initial Investment Amount (ZAR):</label>
                    <input type="number" id="wiz-initial" value="${wizardState.initialAmount}" step="1000" min="0" onchange="window.wizardState.initialAmount = Number(this.value)" style="width:100%; padding:10px; background:rgba(0,0,0,0.3); border:1px solid var(--border-color); color:var(--text-primary); border-radius:6px; font-size:14px; font-weight:700; font-family:'Outfit';">
                </div>
                <div>
                    <label style="font-size:11.5px; font-weight:700; color:var(--text-secondary); display:block; margin-bottom:4px;">Monthly Recurring Contribution (ZAR):</label>
                    <input type="number" id="wiz-monthly" value="${wizardState.monthlyContribution}" step="250" min="0" onchange="window.wizardState.monthlyContribution = Number(this.value)" style="width:100%; padding:10px; background:rgba(0,0,0,0.3); border:1px solid var(--border-color); color:var(--text-primary); border-radius:6px; font-size:14px; font-weight:700; font-family:'Outfit';">
                </div>
                <div>
                    <label style="font-size:11.5px; font-weight:700; color:var(--text-secondary); display:block; margin-bottom:4px;">Target Goal Milestone (ZAR, optional):</label>
                    <input type="number" id="wiz-target" value="${wizardState.targetGoal}" step="10000" min="10000" onchange="window.wizardState.targetGoal = Number(this.value)" style="width:100%; padding:10px; background:rgba(0,0,0,0.3); border:1px solid var(--border-color); color:var(--text-primary); border-radius:6px; font-size:14px; font-weight:700; font-family:'Outfit';">
                </div>
            </div>
        `;
    } else if (wizardState.step === 5) {
        const result = generateGoalAllocation(wizardState);
        stepHtml = `
            <div style="margin-bottom:16px;">
                <span class="badge" style="background:rgba(46, 194, 130,0.15); color:#2ec282; font-size:10px; font-weight:800; padding:2px 8px; border-radius:4px;">STEP 5 OF 5 — OPTIMAL ALLOCATION GENERATED</span>
                <h3 style="margin:6px 0 2px 0; font-size:18px; font-weight:800; color:var(--text-primary);">${result.strategyTitle}</h3>
                <p style="margin:0; font-size:11.5px; color:var(--text-muted);">${result.rationale}</p>
            </div>

            <!-- Projected Financial Outcomes Card -->
            <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(130px, 1fr)); gap:10px; margin-bottom:14px;">
                <div style="padding:10px; background:rgba(0,0,0,0.2); border-radius:6px; border:1px solid var(--border-color);">
                    <span style="font-size:10px; color:var(--text-muted); text-transform:uppercase;">Future Value</span>
                    <div style="font-size:18px; font-weight:800; color:#2ec282; font-family:'Outfit';">R ${result.metrics.futureValue.toLocaleString()}</div>
                    <span style="font-size:9.5px; color:var(--text-muted);">in ${result.metrics.years} years</span>
                </div>
                <div style="padding:10px; background:rgba(0,0,0,0.2); border-radius:6px; border:1px solid var(--border-color);">
                    <span style="font-size:10px; color:var(--text-muted); text-transform:uppercase;">Total Contributions</span>
                    <div style="font-size:18px; font-weight:800; color:var(--text-primary); font-family:'Outfit';">R ${result.metrics.totalContributed.toLocaleString()}</div>
                    <span style="font-size:9.5px; color:var(--text-muted);">seed + monthly</span>
                </div>
                <div style="padding:10px; background:rgba(0,0,0,0.2); border-radius:6px; border:1px solid var(--border-color);">
                    <span style="font-size:10px; color:var(--text-muted); text-transform:uppercase;">Compound Profit</span>
                    <div style="font-size:18px; font-weight:800; color:#d4a84b; font-family:'Outfit';">+R ${result.metrics.estimatedGain.toLocaleString()}</div>
                    <span style="font-size:9.5px; color:#2ec282;">compound gain</span>
                </div>
                <div style="padding:10px; background:rgba(0,0,0,0.2); border-radius:6px; border:1px solid var(--border-color);">
                    <span style="font-size:10px; color:var(--text-muted); text-transform:uppercase;">Expected Return</span>
                    <div style="font-size:18px; font-weight:800; color:var(--text-primary); font-family:'Outfit';">${result.metrics.expectedReturn}% p.a.</div>
                    <span style="font-size:9.5px; color:var(--text-muted);">${result.metrics.weightedTer}% TER</span>
                </div>
            </div>

            <!-- Target Allocation Weights -->
            <h5 style="margin:0 0 8px 0; font-size:11px; font-weight:700; color:var(--text-muted); text-transform:uppercase;">Target ETF Allocation (100% Total)</h5>
            <div style="display:flex; flex-direction:column; gap:6px; margin-bottom:16px; max-height:160px; overflow-y:auto;">
                ${Object.entries(result.allocations).map(([ticker, weight]) => `
                    <div style="display:flex; justify-content:space-between; align-items:center; padding:8px 12px; background:rgba(0,0,0,0.2); border-radius:4px; font-size:12px;">
                        <div>
                            <strong style="color:var(--text-primary);">${ticker}</strong>
                            <span style="color:var(--text-muted); font-size:11px; margin-left:6px;">${(window.etfs || []).find(e => e.ticker === ticker)?.name || ticker}</span>
                        </div>
                        <span style="font-weight:800; color:var(--accent); font-family:'Outfit';">${weight}%</span>
                    </div>
                `).join('')}
            </div>
        `;
    }

    modal.innerHTML = `
        <div class="glass-box" style="width:100%; max-width:680px; max-height:88vh; display:flex; flex-direction:column; border-radius:var(--radius-lg, 16px); border:1px solid var(--border-color); background:var(--bg-panel); box-shadow:0 20px 50px rgba(0,0,0,0.6); overflow:hidden;">
            <!-- Modal Header -->
            <div style="display:flex; justify-content:space-between; align-items:center; padding:16px 20px; border-bottom:1px solid var(--border-color);">
                <div style="display:flex; align-items:center; gap:8px;">
                    <i data-lucide="compass" style="width:18px; height:18px; color:var(--accent);"></i>
                    <h3 style="margin:0; font-size:15px; font-weight:800; color:var(--text-primary); text-transform:uppercase; letter-spacing:0.5px;">Goal-Based Portfolio Builder</h3>
                </div>
                <button type="button" onclick="document.getElementById('goal-builder-modal').remove()" style="background:transparent; border:none; color:var(--text-muted); cursor:pointer; font-size:20px; padding:4px 8px; border-radius:4px; display:flex; align-items:center; justify-content:center;" title="Close">&times;</button>
            </div>

            <!-- Modal Body -->
            <div style="padding:20px; overflow-y:auto; flex:1;">
                ${stepHtml}
            </div>

            <!-- Modal Footer -->
            <div style="padding:14px 20px; border-top:1px solid var(--border-color); display:flex; justify-content:space-between; align-items:center; background:rgba(0,0,0,0.2);">
                <button type="button" onclick="window._prevWizardStep()" style="padding:8px 16px; border-radius:50px; background:transparent; border:1px solid var(--border-color); color:var(--text-secondary); font-size:11px; font-weight:700; cursor:pointer; display:${wizardState.step > 1 ? 'inline-block' : 'none'};">
                    &larr; Back
                </button>
                <div style="display:flex; gap:8px; margin-left:auto;">
                    ${wizardState.step < 5 ? `
                        <button type="button" onclick="window._nextWizardStep()" style="padding:8px 18px; border-radius:50px; background:var(--accent); border:none; color:#000; font-size:11px; font-weight:800; cursor:pointer; display:flex; align-items:center; gap:4px;">
                            Next Step &rarr;
                        </button>
                    ` : `
                        <button type="button" onclick="window._applyGoalPortfolio()" style="padding:8px 22px; border-radius:50px; background:linear-gradient(135deg, #2ec282, #059669); border:none; color:#fff; font-size:11.5px; font-weight:800; cursor:pointer; display:flex; align-items:center; gap:6px; box-shadow:0 0 14px rgba(46, 194, 130,0.3);">
                            <i data-lucide="check" style="width:14px; height:14px;"></i> Apply to Portfolio Builder
                        </button>
                    `}
                </div>
            </div>
        </div>
    `;

    if (window.lucide) window.lucide.createIcons();
}

window.wizardState = wizardState;
window._setWizardObjective = function(id) { wizardState.objective = id; renderGoalWizardModal(); };
window._setWizardHorizon = function(id) { wizardState.horizon = id; renderGoalWizardModal(); };
window._setWizardRisk = function(id) { wizardState.risk = id; renderGoalWizardModal(); };
window._prevWizardStep = function() { if (wizardState.step > 1) { wizardState.step--; renderGoalWizardModal(); } };
window._nextWizardStep = function() { if (wizardState.step < 5) { wizardState.step++; renderGoalWizardModal(); } };
window._applyGoalPortfolio = function() {
    const result = generateGoalAllocation(wizardState);
    state.customAllocations = { ...result.allocations };
    if (window.saveCustomAllocations) window.saveCustomAllocations(result.allocations);
    const modal = document.getElementById("goal-builder-modal");
    if (modal) modal.remove();
    
    // Switch to portfolios tab and recalculate
    if (window.switchTabTo) {
        window.switchTabTo('portfolios');
    }
    setTimeout(() => {
        if (window.populateBuilderSelectOptions) window.populateBuilderSelectOptions();
        if (window.renderCustomSliders) window.renderCustomSliders();
        if (window.recalculateCustomPortfolio) window.recalculateCustomPortfolio();
    }, 100);
};

window.openGoalBuilderWizard = openGoalBuilderWizard;
