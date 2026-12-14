/**
 * js/modules/wizard/guidedWizardWorkspaceUi.js
 * Prompt 11 — Interactive 9-Step Guided Investment & Portfolio Builder Wizard UI
 *
 * Guides beginner & intermediate investors through:
 *  Step 1: Investment Objective (6 choices)
 *  Step 2: Investment Horizon (5 choices)
 *  Step 3: Investment Amount (Initial, Monthly, Optional Future Lump Sums)
 *  Step 4: Risk Profile (5-question scored questionnaire)
 *  Step 5: Investment Preferences (SA vs Offshore, Income vs Growth, Low-Cost, Max ETFs, Currency)
 *  Step 6: Portfolio Construction (Conservative, Balanced & Growth alternatives)
 *  Step 7: Portfolio Comparison (Expected Risk, Return, TER, Diversification, Income + Chart)
 *  Step 8: Automated Historical Backtest (3-Year EOD Growth Curve vs FTSE/JSE Top 40)
 *  Step 9: Save to Portfolio Builder (persists to state.customAllocations & encrypted vault)
 */

import {
    WIZARD_DISCLAIMER,
    WIZARD_OBJECTIVES,
    WIZARD_HORIZONS,
    RISK_QUESTIONS,
    STEP_EXPLANATIONS,
    scoreRiskProfile,
    constructGuidedPortfolios
} from "./guidedWizardEngine.js";
import { state, saveCustomAllocations } from "../../core/state.js";
import { escapeHtml } from "../../core/utils.js";

const STEP_LABELS = [
    { num: 1, short: "Objective" },
    { num: 2, short: "Horizon" },
    { num: 3, short: "Amount" },
    { num: 4, short: "Risk Profile" },
    { num: 5, short: "Preferences" },
    { num: 6, short: "Portfolios" },
    { num: 7, short: "Compare" },
    { num: 8, short: "Backtest" },
    { num: 9, short: "Save" }
];

const wizardState = {
    step: 1,
    objective: "wealth_creation",
    horizon: "10to20",
    initialInvestment: 50000,
    monthlyContribution: 3500,
    futureLumpSums: [{ year: 3, amount: 25000, label: "Bonus / Tax Refund" }],
    riskAnswers: {
        experience: 2,
        loss_tolerance: 3,
        decline_reaction: 3,
        income_requirement: 3,
        horizon_comfort: 3
    },
    saOffshoreSplit: "balanced_reg28",
    incomeVsGrowth: "balanced",
    preferLowCost: true,
    maxEtfs: 5,
    currencyPreference: "balanced_fx",
    selectedPortfolioId: null, // conservative | balanced | growth
    customPortfolioName: "",
    savedBanner: "",
    charts: {}
};

function fmtZar(n) {
    const val = Number(n || 0);
    return `R ${Math.round(val).toLocaleString("en-ZA")}`;
}

function fmtZarCompact(n) {
    const abs = Math.abs(Number(n || 0));
    if (abs >= 1e6) return `R ${(abs / 1e6).toFixed(2)}m`;
    return `R ${Math.round(abs).toLocaleString("en-ZA")}`;
}

function fmtPct(n, showSign = false) {
    const val = Number(n || 0);
    return `${showSign && val > 0 ? "+" : ""}${val.toFixed(2)}%`;
}

function destroyWizardCharts() {
    Object.values(wizardState.charts).forEach(ch => {
        try { ch.destroy(); } catch (_) {}
    });
    wizardState.charts = {};
}

function computeModelBundle() {
    const bundle = constructGuidedPortfolios({
        objective: wizardState.objective,
        horizon: wizardState.horizon,
        initialInvestment: wizardState.initialInvestment,
        monthlyContribution: wizardState.monthlyContribution,
        futureLumpSums: wizardState.futureLumpSums,
        riskAnswers: wizardState.riskAnswers,
        saOffshoreSplit: wizardState.saOffshoreSplit,
        incomeVsGrowth: wizardState.incomeVsGrowth,
        preferLowCost: wizardState.preferLowCost,
        maxEtfs: wizardState.maxEtfs,
        currencyPreference: wizardState.currencyPreference
    });
    if (!wizardState.selectedPortfolioId) {
        wizardState.selectedPortfolioId = bundle.riskProfile.profileKey;
    }
    if (!wizardState.customPortfolioName) {
        const objTitle = WIZARD_OBJECTIVES.find(o => o.id === wizardState.objective)?.title || "My";
        const pName = bundle.portfolios.find(p => p.id === wizardState.selectedPortfolioId)?.name || "Balanced Portfolio";
        wizardState.customPortfolioName = `${objTitle} — ${pName}`;
    }
    return bundle;
}

export function renderGuidedWizardWorkspace(containerId = "wizard-workspace-container") {
    const container = document.getElementById(containerId);
    if (!container) return;

    const riskPreview = scoreRiskProfile(wizardState.riskAnswers, wizardState.horizon);
    const bundle = wizardState.step >= 6 ? computeModelBundle() : null;
    const progressPct = Math.round((wizardState.step / 9) * 100);

    container.innerHTML = `
        <div style="display: flex; flex-direction: column; gap: 16px; width: 100%; box-sizing: border-box;">
            <!-- Header & Progress -->
            <div class="glass-box" style="padding: 18px 20px; border-radius: 12px; border: 1px solid rgba(0,242,254,0.28);">
                <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 12px; margin-bottom: 14px;">
                    <div style="display: flex; align-items: center; gap: 12px;">
                        <div style="width: 42px; height: 42px; border-radius: 10px; background: rgba(0,242,254,0.14); border: 1px solid rgba(0,242,254,0.35); display: flex; align-items: center; justify-content: center;">
                            <i data-lucide="compass" style="width: 22px; height: 22px; color: var(--accent);"></i>
                        </div>
                        <div>
                            <h2 style="margin: 0; font-size: 18px; font-weight: 800; color: var(--text-primary); display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                                Guided Investment &amp; Portfolio Builder Wizard
                                <span style="font-size: 10px; font-weight: 800; padding: 2px 9px; border-radius: 999px; background: rgba(0,242,254,0.14); color: var(--accent); border: 1px solid rgba(0,242,254,0.35);">Step ${wizardState.step} of 9 · ${progressPct}%</span>
                            </h2>
                            <span style="font-size: 11.5px; color: var(--text-muted);">Step-by-step portfolio design powered by live JSE ETF data, quantitative scoring &amp; historical backtesting.</span>
                        </div>
                    </div>
                    <div style="font-size: 11px; color: var(--text-secondary); background: rgba(255,255,255,0.03); border: 1px solid var(--border-color); border-radius: 8px; padding: 6px 12px;">
                        Live Risk Profile: <strong style="color: #34d399;">${riskPreview.label} (${riskPreview.score}/100)</strong>
                    </div>
                </div>

                <!-- 9-Step Interactive Stepper -->
                <div style="display: grid; grid-template-columns: repeat(9, minmax(68px, 1fr)); gap: 5px; overflow-x: auto; padding-bottom: 4px;">
                    ${STEP_LABELS.map(s => {
                        const isCur = s.num === wizardState.step;
                        const isDone = s.num < wizardState.step;
                        const border = isCur ? "var(--accent)" : (isDone ? "rgba(16,185,129,0.45)" : "var(--border-color)");
                        const bg = isCur ? "rgba(0,242,254,0.16)" : (isDone ? "rgba(16,185,129,0.10)" : "rgba(255,255,255,0.02)");
                        const color = isCur ? "var(--accent)" : (isDone ? "#34d399" : "var(--text-muted)");
                        return `<button type="button" class="wiz-step-pill" data-step="${s.num}" style="padding: 7px 6px; border-radius: 7px; cursor: pointer; border: 1px solid ${border}; background: ${bg}; color: ${color}; font-size: 10px; font-weight: 800; text-align: center; white-space: nowrap;">
                            ${isDone ? "✓ " : `${s.num}. `}${s.short}
                        </button>`;
                    }).join("")}
                </div>

                <!-- Stage Educational Explanation -->
                <div style="margin-top: 12px; padding: 10px 14px; border-radius: 8px; background: rgba(56,189,248,0.07); border-left: 3px solid #38bdf8; font-size: 11.5px; color: var(--text-secondary); display: flex; align-items: center; gap: 8px;">
                    <i data-lucide="info" style="width: 15px; height: 15px; color: #38bdf8; flex-shrink: 0;"></i>
                    <span><strong style="color: var(--text-primary);">Why Step ${wizardState.step} matters:</strong> ${escapeHtml(STEP_EXPLANATIONS[wizardState.step])}</span>
                </div>
            </div>

            ${wizardState.savedBanner ? `
                <div style="padding: 12px 16px; border-radius: 9px; background: rgba(16,185,129,0.15); border: 1px solid rgba(16,185,129,0.45); color: #34d399; font-size: 12px; font-weight: 700;">
                    ${escapeHtml(wizardState.savedBanner)}
                </div>
            ` : ""}

            <!-- Active Step Body -->
            <div class="glass-box" id="wiz-step-body" style="padding: 20px; border-radius: 12px; border: 1px solid var(--border-color);">
                ${renderStepBodyHtml(wizardState.step, riskPreview, bundle)}
            </div>

            <!-- Navigation Footer + Mandatory Educational Non-Advice Notice -->
            <div class="glass-box" style="padding: 14px 18px; border-radius: 10px; border: 1px solid var(--border-color); display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 12px;">
                <button type="button" id="wiz-btn-prev" ${wizardState.step === 1 ? "disabled" : ""} style="padding: 9px 18px; border-radius: 8px; font-size: 12px; font-weight: 700; cursor: ${wizardState.step === 1 ? "not-allowed" : "pointer"}; opacity: ${wizardState.step === 1 ? 0.45 : 1}; background: rgba(255,255,255,0.06); border: 1px solid var(--border-color); color: var(--text-primary);">
                    &larr; Previous Step
                </button>
                <span style="font-size: 10px; color: var(--text-muted); max-width: 560px; text-align: center; line-height: 1.4;">
                    ${escapeHtml(WIZARD_DISCLAIMER)}
                </span>
                ${wizardState.step < 9 ? `
                    <button type="button" id="wiz-btn-next" style="padding: 9px 22px; border-radius: 8px; font-size: 12px; font-weight: 800; border: none; cursor: pointer; background: linear-gradient(135deg, #00f2fe, #4facfe); color: #000;">
                        ${wizardState.step === 5 ? "Construct Model Portfolios →" : "Next Step →"}
                    </button>
                ` : `
                    <button type="button" id="wiz-btn-restart" style="padding: 9px 18px; border-radius: 8px; font-size: 12px; font-weight: 700; cursor: pointer; background: rgba(168,85,247,0.16); border: 1px solid rgba(168,85,247,0.4); color: #c084fc;">
                        Start New Wizard Run
                    </button>
                `}
            </div>
        </div>
    `;

    wireStepInteractions(container, containerId, bundle);
    if (bundle) renderStepCharts(container, wizardState.step, bundle);
    if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();
}

function renderStepBodyHtml(step, riskPreview, bundle) {
    if (step === 1) {
        return `
            <h3 style="margin: 0 0 12px; font-size: 15px; font-weight: 800; color: var(--text-primary);">Step 1 — What is your primary investment objective?</h3>
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 12px;">
                ${WIZARD_OBJECTIVES.map(o => {
                    const on = wizardState.objective === o.id;
                    return `<button type="button" class="wiz-obj-card" data-obj="${o.id}" style="text-align: left; padding: 14px; border-radius: 10px; cursor: pointer; border: 1.5px solid ${on ? o.color : "var(--border-color)"}; background: ${on ? "rgba(255,255,255,0.07)" : "rgba(255,255,255,0.02)"}; display: flex; flex-direction: column; gap: 6px;">
                        <div style="display: flex; align-items: center; gap: 8px; font-size: 13px; font-weight: 800; color: ${on ? o.color : "var(--text-primary)"};">
                            <i data-lucide="${o.icon}" style="width: 16px; height: 16px; color: ${o.color};"></i>
                            ${escapeHtml(o.title)}
                        </div>
                        <div style="font-size: 11px; color: var(--text-secondary); line-height: 1.45;">${escapeHtml(o.desc)}</div>
                        <div style="font-size: 10px; color: var(--text-muted); border-top: 1px solid rgba(255,255,255,0.06); padding-top: 6px;">${escapeHtml(o.whyItMatters)}</div>
                    </button>`;
                }).join("")}
            </div>
        `;
    }

    if (step === 2) {
        return `
            <h3 style="margin: 0 0 12px; font-size: 15px; font-weight: 800; color: var(--text-primary);">Step 2 — How long do you plan to stay invested?</h3>
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 12px;">
                ${WIZARD_HORIZONS.map(h => {
                    const on = wizardState.horizon === h.id;
                    return `<button type="button" class="wiz-hor-card" data-hor="${h.id}" style="text-align: left; padding: 15px; border-radius: 10px; cursor: pointer; border: 1.5px solid ${on ? "var(--accent)" : "var(--border-color)"}; background: ${on ? "rgba(0,242,254,0.10)" : "rgba(255,255,255,0.02)"};">
                        <div style="font-size: 14px; font-weight: 800; color: ${on ? "var(--accent)" : "var(--text-primary)"}; margin-bottom: 5px;">${escapeHtml(h.label)}</div>
                        <div style="font-size: 11px; color: var(--text-secondary); line-height: 1.45;">${escapeHtml(h.desc)}</div>
                        <div style="margin-top: 8px; font-size: 10px; font-weight: 700; color: #34d399;">Model Horizon: ~${h.years} Years · Indicative Equity Ceiling: ${h.equityCapPct}%</div>
                    </button>`;
                }).join("")}
            </div>
        `;
    }

    if (step === 3) {
        const horYears = WIZARD_HORIZONS.find(h => h.id === wizardState.horizon)?.years || 10;
        const lumpSumTotal = (wizardState.futureLumpSums || []).reduce((s, x) => s + (Number(x.amount) || 0), 0);
        const totalPlanned = wizardState.initialInvestment + wizardState.monthlyContribution * 12 * horYears + lumpSumTotal;
        return `
            <h3 style="margin: 0 0 14px; font-size: 15px; font-weight: 800; color: var(--text-primary);">Step 3 — Enter your planned investment amounts (ZAR)</h3>
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 16px;">
                <div style="background: rgba(0,0,0,0.22); border: 1px solid var(--border-color); border-radius: 10px; padding: 14px;">
                    <label style="font-size: 11px; font-weight: 800; color: var(--text-secondary); display: block; margin-bottom: 6px;">Initial Investment Today (ZAR)</label>
                    <input type="number" id="wiz-initial-amt" min="1000" step="5000" value="${wizardState.initialInvestment}" style="width: 100%; padding: 9px 10px; font-size: 14px; font-weight: 800; border-radius: 7px; background: var(--bg-main); border: 1px solid var(--border-color); color: var(--accent); box-sizing: border-box;">
                    <div style="display: flex; gap: 6px; margin-top: 8px; flex-wrap: wrap;">
                        ${[10000, 50000, 100000, 250000, 500000].map(v => `<button type="button" class="wiz-quick-init" data-val="${v}" style="padding: 4px 8px; font-size: 10px; font-weight: 700; border-radius: 5px; background: rgba(255,255,255,0.05); border: 1px solid var(--border-color); color: var(--text-secondary); cursor: pointer;">${fmtZarCompact(v)}</button>`).join("")}
                    </div>
                </div>
                <div style="background: rgba(0,0,0,0.22); border: 1px solid var(--border-color); border-radius: 10px; padding: 14px;">
                    <label style="font-size: 11px; font-weight: 800; color: var(--text-secondary); display: block; margin-bottom: 6px;">Monthly Contribution / Debit Order (ZAR/mo)</label>
                    <input type="number" id="wiz-monthly-amt" min="0" step="500" value="${wizardState.monthlyContribution}" style="width: 100%; padding: 9px 10px; font-size: 14px; font-weight: 800; border-radius: 7px; background: var(--bg-main); border: 1px solid var(--border-color); color: #34d399; box-sizing: border-box;">
                    <div style="display: flex; gap: 6px; margin-top: 8px; flex-wrap: wrap;">
                        ${[1000, 2500, 3833, 5000, 10000].map(v => `<button type="button" class="wiz-quick-mo" data-val="${v}" style="padding: 4px 8px; font-size: 10px; font-weight: 700; border-radius: 5px; background: rgba(255,255,255,0.05); border: 1px solid var(--border-color); color: var(--text-secondary); cursor: pointer;">R${v.toLocaleString("en-ZA")}/mo</button>`).join("")}
                    </div>
                </div>
                <div style="background: rgba(0,0,0,0.22); border: 1px solid var(--border-color); border-radius: 10px; padding: 14px;">
                    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
                        <label style="font-size: 11px; font-weight: 800; color: var(--text-secondary);">Optional Future Lump Sums</label>
                        <button type="button" id="wiz-add-lump" style="padding: 3px 8px; font-size: 10px; font-weight: 700; border-radius: 5px; background: rgba(168,85,247,0.16); border: 1px solid rgba(168,85,247,0.4); color: #c084fc; cursor: pointer;">+ Add Lump Sum</button>
                    </div>
                    <div style="display: flex; flex-direction: column; gap: 6px;">
                        ${(wizardState.futureLumpSums || []).map((ls, idx) => `
                            <div style="display: flex; gap: 6px; align-items: center;">
                                <span style="font-size: 10px; color: var(--text-muted);">Yr</span>
                                <input type="number" class="wiz-ls-yr" data-idx="${idx}" min="1" max="30" value="${ls.year}" style="width: 48px; padding: 4px; font-size: 11px; border-radius: 5px; background: var(--bg-main); border: 1px solid var(--border-color); color: var(--text-primary);">
                                <input type="number" class="wiz-ls-amt" data-idx="${idx}" min="0" step="5000" value="${ls.amount}" style="flex: 1; padding: 4px 6px; font-size: 11px; border-radius: 5px; background: var(--bg-main); border: 1px solid var(--border-color); color: var(--text-primary);">
                                <button type="button" class="wiz-ls-del" data-idx="${idx}" style="background: rgba(239,68,68,0.14); border: 1px solid rgba(239,68,68,0.3); color: #f87171; border-radius: 4px; padding: 3px 7px; font-size: 10px; cursor: pointer;">&times;</button>
                            </div>
                        `).join("") || `<span style="font-size: 10.5px; color: var(--text-muted);">No future lump sums scheduled.</span>`}
                    </div>
                    <div style="margin-top: 10px; padding-top: 8px; border-top: 1px solid var(--border-color); font-size: 11px; color: var(--text-secondary);">
                        Planned Total Capital (${horYears}Y): <strong style="color: var(--text-primary);">${fmtZar(totalPlanned)}</strong>
                    </div>
                </div>
            </div>
        `;
    }

    if (step === 4) {
        return `
            <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px; margin-bottom: 14px;">
                <h3 style="margin: 0; font-size: 15px; font-weight: 800; color: var(--text-primary);">Step 4 — Risk Profile Questionnaire</h3>
                <div style="padding: 8px 14px; border-radius: 8px; background: rgba(16,185,129,0.12); border: 1px solid rgba(16,185,129,0.35); font-size: 12px; color: #34d399; font-weight: 800;">
                    Assessed Profile: ${riskPreview.label} (${riskPreview.score}/100)
                </div>
            </div>
            <p style="margin: 0 0 14px; font-size: 11.5px; color: var(--text-secondary);">${escapeHtml(riskPreview.summary)}</p>
            <div style="display: flex; flex-direction: column; gap: 12px;">
                ${RISK_QUESTIONS.map(q => `
                    <div style="background: rgba(0,0,0,0.22); border: 1px solid var(--border-color); border-radius: 10px; padding: 12px 14px;">
                        <div style="font-size: 12px; font-weight: 800; color: var(--accent); margin-bottom: 3px;">${escapeHtml(q.title)}</div>
                        <div style="font-size: 11.5px; color: var(--text-primary); margin-bottom: 8px;">${escapeHtml(q.prompt)}</div>
                        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 6px;">
                            ${q.options.map(opt => {
                                const on = Number(wizardState.riskAnswers[q.id]) === opt.value;
                                return `<button type="button" class="wiz-risk-opt" data-qid="${q.id}" data-val="${opt.value}" style="text-align: left; padding: 8px 10px; border-radius: 7px; font-size: 11px; cursor: pointer; border: 1px solid ${on ? "#34d399" : "var(--border-color)"}; background: ${on ? "rgba(16,185,129,0.16)" : "rgba(255,255,255,0.02)"}; color: ${on ? "#34d399" : "var(--text-secondary)"}; font-weight: ${on ? "700" : "500"};">
                                    ${escapeHtml(opt.label)}
                                </button>`;
                            }).join("")}
                        </div>
                    </div>
                `).join("")}
            </div>
        `;
    }

    if (step === 5) {
        return `
            <h3 style="margin: 0 0 14px; font-size: 15px; font-weight: 800; color: var(--text-primary);">Step 5 — Investment &amp; Currency Preferences</h3>
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(270px, 1fr)); gap: 14px;">
                <div style="background: rgba(0,0,0,0.22); border: 1px solid var(--border-color); border-radius: 10px; padding: 14px;">
                    <div style="font-size: 11.5px; font-weight: 800; color: var(--accent); margin-bottom: 8px;">SA vs Offshore Exposure</div>
                    <div style="display: flex; flex-direction: column; gap: 6px;">
                        ${[
                            { id: "sa_focused", label: "SA Focused (~70% SA / 30% Offshore)" },
                            { id: "balanced_reg28", label: "Balanced Reg 28 (~55% SA / 45% Offshore)" },
                            { id: "global_tilt", label: "Global Tilt (~38% SA / 62% Offshore)" },
                            { id: "offshore_heavy", label: "Offshore Rand-Hedge (~25% SA / 75% Offshore)" }
                        ].map(x => `<button type="button" class="wiz-pref-btn" data-key="saOffshoreSplit" data-val="${x.id}" style="text-align:left; padding:8px 10px; border-radius:7px; font-size:11px; cursor:pointer; border:1px solid ${wizardState.saOffshoreSplit === x.id ? "var(--accent)" : "var(--border-color)"}; background:${wizardState.saOffshoreSplit === x.id ? "rgba(0,242,254,0.14)" : "rgba(255,255,255,0.02)"}; color:${wizardState.saOffshoreSplit === x.id ? "var(--accent)" : "var(--text-secondary)"}; font-weight:700;">${x.label}</button>`).join("")}
                    </div>
                </div>

                <div style="background: rgba(0,0,0,0.22); border: 1px solid var(--border-color); border-radius: 10px; padding: 14px;">
                    <div style="font-size: 11.5px; font-weight: 800; color: #f59e0b; margin-bottom: 8px;">Income vs Capital Growth Tilt</div>
                    <div style="display: flex; flex-direction: column; gap: 6px; margin-bottom: 12px;">
                        ${[
                            { id: "income_first", label: "Income Priority (Higher dividend & bond yield)" },
                            { id: "balanced", label: "Balanced (Total return: dividends + growth)" },
                            { id: "growth_first", label: "Growth Priority (Reinvested equity compounding)" }
                        ].map(x => `<button type="button" class="wiz-pref-btn" data-key="incomeVsGrowth" data-val="${x.id}" style="text-align:left; padding:8px 10px; border-radius:7px; font-size:11px; cursor:pointer; border:1px solid ${wizardState.incomeVsGrowth === x.id ? "#f59e0b" : "var(--border-color)"}; background:${wizardState.incomeVsGrowth === x.id ? "rgba(245,158,11,0.14)" : "rgba(255,255,255,0.02)"}; color:${wizardState.incomeVsGrowth === x.id ? "#f59e0b" : "var(--text-secondary)"}; font-weight:700;">${x.label}</button>`).join("")}
                    </div>
                    <label style="display: flex; align-items: center; gap: 8px; font-size: 11.5px; font-weight: 700; color: #34d399; cursor: pointer; padding: 8px; border-radius: 7px; background: rgba(16,185,129,0.08); border: 1px solid rgba(16,185,129,0.3);">
                        <input type="checkbox" id="wiz-low-cost" ${wizardState.preferLowCost ? "checked" : ""} style="accent-color: #10b981;">
                        Prioritise Lowest-TER Low-Cost JSE ETFs
                    </label>
                </div>

                <div style="background: rgba(0,0,0,0.22); border: 1px solid var(--border-color); border-radius: 10px; padding: 14px;">
                    <div style="font-size: 11.5px; font-weight: 800; color: #c084fc; margin-bottom: 8px;">Currency Exposure &amp; Simplicity</div>
                    <div style="display: flex; flex-direction: column; gap: 6px; margin-bottom: 12px;">
                        ${[
                            { id: "zar_core", label: "ZAR Domestic Core (Lower FX volatility)" },
                            { id: "balanced_fx", label: "Balanced ZAR + Developed Markets FX" },
                            { id: "rand_hedge_usd", label: "USD Rand-Hedge Focus (S&P 500 tilt)" },
                            { id: "multi_currency_gold", label: "Multi-Currency + Physical Gold Bullion Hedge" }
                        ].map(x => `<button type="button" class="wiz-pref-btn" data-key="currencyPreference" data-val="${x.id}" style="text-align:left; padding:8px 10px; border-radius:7px; font-size:11px; cursor:pointer; border:1px solid ${wizardState.currencyPreference === x.id ? "#c084fc" : "var(--border-color)"}; background:${wizardState.currencyPreference === x.id ? "rgba(168,85,247,0.14)" : "rgba(255,255,255,0.02)"}; color:${wizardState.currencyPreference === x.id ? "#c084fc" : "var(--text-secondary)"}; font-weight:700;">${x.label}</button>`).join("")}
                    </div>
                    <div style="padding-top: 8px; border-top: 1px solid var(--border-color);">
                        <div style="display: flex; justify-content: space-between; font-size: 11px; font-weight: 700; color: var(--text-secondary); margin-bottom: 4px;">
                            <span>Maximum Number of ETFs</span>
                            <strong style="color: var(--accent);">${wizardState.maxEtfs} ETFs</strong>
                        </div>
                        <input type="range" id="wiz-max-etfs" min="3" max="8" step="1" value="${wizardState.maxEtfs}" style="width: 100%; accent-color: var(--accent);">
                    </div>
                </div>
            </div>
        `;
    }

    if (step === 6 && bundle) {
        return `
            <h3 style="margin: 0 0 6px; font-size: 15px; font-weight: 800; color: var(--text-primary);">Step 6 — Constructed JSE ETF Portfolio Alternatives</h3>
            <p style="margin: 0 0 14px; font-size: 11.5px; color: var(--text-muted);">Select your preferred model below. Based on your Risk Score (${bundle.riskProfile.score}/100), the <strong>${bundle.riskProfile.label} Portfolio</strong> is highlighted as the closest quantitative match.</p>
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 14px;">
                ${bundle.portfolios.map(p => {
                    const selected = wizardState.selectedPortfolioId === p.id;
                    return `<div class="wiz-port-card" data-pid="${p.id}" style="background: ${selected ? "rgba(0,242,254,0.07)" : "rgba(0,0,0,0.22)"}; border: 2px solid ${selected ? p.color : "var(--border-color)"}; border-radius: 12px; padding: 16px; display: flex; flex-direction: column; gap: 10px; cursor: pointer;">
                        <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 8px;">
                            <div>
                                <div style="font-size: 14px; font-weight: 800; color: ${p.color};">${escapeHtml(p.name)}</div>
                                <div style="font-size: 10px; color: var(--text-muted);">${escapeHtml(p.badge)}</div>
                            </div>
                            ${p.isProfileMatch ? `<span style="font-size: 9.5px; font-weight: 800; padding: 3px 8px; border-radius: 999px; background: rgba(16,185,129,0.16); color: #34d399; border: 1px solid rgba(16,185,129,0.4);">Closest Match</span>` : ""}
                        </div>
                        <p style="margin: 0; font-size: 11px; color: var(--text-secondary); line-height: 1.45;">${escapeHtml(p.rationale)}</p>
                        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 6px; font-size: 10.5px;">
                            <div style="background: rgba(255,255,255,0.03); padding: 6px 8px; border-radius: 6px;"><span style="color:var(--text-muted);">Exp. CAGR:</span> <strong style="color:#34d399;">${fmtPct(p.metrics.expectedReturnPct, true)}</strong></div>
                            <div style="background: rgba(255,255,255,0.03); padding: 6px 8px; border-radius: 6px;"><span style="color:var(--text-muted);">Volatility:</span> <strong>${p.metrics.expectedVolPct.toFixed(1)}%</strong></div>
                            <div style="background: rgba(255,255,255,0.03); padding: 6px 8px; border-radius: 6px;"><span style="color:var(--text-muted);">Weighted TER:</span> <strong>${p.metrics.weightedTerPct.toFixed(2)}%</strong></div>
                            <div style="background: rgba(255,255,255,0.03); padding: 6px 8px; border-radius: 6px;"><span style="color:var(--text-muted);">Yield:</span> <strong style="color:#f59e0b;">${p.metrics.dividendYieldPct.toFixed(2)}%</strong></div>
                        </div>
                        <div style="border-top: 1px solid var(--border-color); padding-top: 8px; display: flex; flex-direction: column; gap: 5px;">
                            ${p.holdings.map(h => `
                                <div style="display: flex; justify-content: space-between; align-items: center; font-size: 11px;">
                                    <span><strong style="color: var(--accent);">${escapeHtml(h.ticker)}</strong> <span style="color: var(--text-muted); font-size: 10px;">${escapeHtml(h.name.slice(0, 22))}</span></span>
                                    <span style="font-weight: 800; color: var(--text-primary);">${h.weightPct}%</span>
                                </div>
                            `).join("")}
                        </div>
                        <button type="button" class="wiz-select-port-btn" data-pid="${p.id}" style="margin-top: auto; width: 100%; padding: 8px; border-radius: 7px; font-size: 11.5px; font-weight: 800; cursor: pointer; border: ${selected ? "none" : "1px solid var(--border-color)"}; background: ${selected ? p.color : "rgba(255,255,255,0.05)"}; color: ${selected ? "#000" : "var(--text-primary)"};">
                            ${selected ? "✓ Selected Model" : "Select This Portfolio"}
                        </button>
                    </div>`;
                }).join("")}
            </div>
        `;
    }

    if (step === 7 && bundle) {
        const horY = bundle.inputs.horizon.years;
        return `
            <h3 style="margin: 0 0 12px; font-size: 15px; font-weight: 800; color: var(--text-primary);">Step 7 — Side-by-Side Portfolio Comparison (${horY}-Year Horizon)</h3>
            <div style="overflow-x: auto; margin-bottom: 16px;">
                <table class="etf-registry-table" style="width: 100%; border-collapse: collapse; font-size: 11.5px;">
                    <thead>
                        <tr>
                            <th>Metric</th>
                            ${bundle.portfolios.map(p => `<th style="text-align:right; color:${p.color};">${escapeHtml(p.name)}${p.id === wizardState.selectedPortfolioId ? " ★" : ""}</th>`).join("")}
                        </tr>
                    </thead>
                    <tbody>
                        <tr><td>Expected Return (CAGR)</td>${bundle.portfolios.map(p => `<td style="text-align:right; font-weight:700; color:#34d399;">${fmtPct(p.metrics.expectedReturnPct, true)}</td>`).join("")}</tr>
                        <tr><td>Expected Risk (Volatility)</td>${bundle.portfolios.map(p => `<td style="text-align:right;">${p.metrics.expectedVolPct.toFixed(2)}%</td>`).join("")}</tr>
                        <tr><td>Historical Max Drawdown</td>${bundle.portfolios.map(p => `<td style="text-align:right; color:#f87171;">${p.metrics.maxDrawdownPct.toFixed(1)}%</td>`).join("")}</tr>
                        <tr><td>Sharpe Ratio (vs 7.5% Rf)</td>${bundle.portfolios.map(p => `<td style="text-align:right; font-weight:700;">${p.metrics.sharpeRatio.toFixed(2)}</td>`).join("")}</tr>
                        <tr><td>Weighted TER (Annual Fee)</td>${bundle.portfolios.map(p => `<td style="text-align:right;">${p.metrics.weightedTerPct.toFixed(2)}% (${fmtZar(p.metrics.annualFeeZar)}/yr)</td>`).join("")}</tr>
                        <tr><td>Diversification Score</td>${bundle.portfolios.map(p => `<td style="text-align:right; color:var(--accent); font-weight:700;">${p.metrics.diversificationScore}/100 (${p.metrics.effectiveN} eff. ETFs)</td>`).join("")}</tr>
                        <tr><td>SA / Offshore Split</td>${bundle.portfolios.map(p => `<td style="text-align:right;">${p.metrics.saPct}% SA / ${p.metrics.offshorePct}% Offshore</td>`).join("")}</tr>
                        <tr><td>Income Characteristics (Yield)</td>${bundle.portfolios.map(p => `<td style="text-align:right; color:#f59e0b; font-weight:700;">${p.metrics.dividendYieldPct.toFixed(2)}% (${fmtZar(p.metrics.estMonthlyIncomeZar)}/mo)</td>`).join("")}</tr>
                        <tr style="background: rgba(0,242,254,0.06); font-weight: 800;"><td>Projected ${horY}Y Total Wealth</td>${bundle.portfolios.map(p => `<td style="text-align:right; color:${p.color};">${fmtZarCompact(p.metrics.projectedHorizonWealth)}</td>`).join("")}</tr>
                    </tbody>
                </table>
            </div>
            <div style="background: rgba(0,0,0,0.22); border: 1px solid var(--border-color); border-radius: 10px; padding: 14px;">
                <div style="font-size: 11px; font-weight: 800; color: var(--text-secondary); margin-bottom: 8px;">Expected Return vs Volatility &amp; Dividend Yield (%)</div>
                <div style="height: 225px; position: relative;"><canvas id="wiz-compare-chart"></canvas></div>
            </div>
        `;
    }

    if (step === 8 && bundle) {
        const bt = bundle.backtest;
        return `
            <h3 style="margin: 0 0 6px; font-size: 15px; font-weight: 800; color: var(--text-primary);">Step 8 — Automated Historical Backtest (${escapeHtml(bt.windowLabel)})</h3>
            <p style="margin: 0 0 14px; font-size: 11.5px; color: var(--text-muted);">Simulated growth of <strong>${fmtZar(bt.initialCapital)}</strong> invested across actual historical JSE EOD closing prices compared with the FTSE/JSE Top 40 benchmark.</p>
            <div style="background: rgba(0,0,0,0.22); border: 1px solid var(--border-color); border-radius: 10px; padding: 14px; margin-bottom: 14px;">
                <div style="height: 250px; position: relative;"><canvas id="wiz-backtest-chart"></canvas></div>
            </div>
            <div style="overflow-x: auto;">
                <table class="etf-registry-table" style="width: 100%; border-collapse: collapse; font-size: 11.5px;">
                    <thead>
                        <tr>
                            <th>Portfolio / Benchmark</th>
                            <th style="text-align:right;">Starting Value</th>
                            <th style="text-align:right;">Ending Value</th>
                            <th style="text-align:right;">3Y Total Return</th>
                            <th style="text-align:right;">Backtested CAGR</th>
                            <th style="text-align:right;">Volatility</th>
                            <th style="text-align:right;">Sharpe</th>
                            <th style="text-align:right;">Max Drawdown</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${bt.portfolios.map(bp => `
                            <tr style="${bp.id === wizardState.selectedPortfolioId ? "background: rgba(0,242,254,0.08); font-weight: 700;" : ""}">
                                <td style="color:${bp.color}; font-weight:800;">${escapeHtml(bp.name)}${bp.id === wizardState.selectedPortfolioId ? " ★" : ""}</td>
                                <td style="text-align:right;">${fmtZar(bp.startValue)}</td>
                                <td style="text-align:right; font-weight:800;">${fmtZar(bp.endValue)}</td>
                                <td style="text-align:right; color:${bp.totalReturnPct >= 0 ? "#34d399" : "#f87171"};">${fmtPct(bp.totalReturnPct, true)}</td>
                                <td style="text-align:right;">${fmtPct(bp.cagrPct, true)}</td>
                                <td style="text-align:right;">${bp.volPct.toFixed(1)}%</td>
                                <td style="text-align:right;">${bp.sharpe.toFixed(2)}</td>
                                <td style="text-align:right; color:#f87171;">${bp.maxDrawdownPct.toFixed(1)}%</td>
                            </tr>
                        `).join("")}
                        <tr style="border-top: 1px dashed var(--border-color); color: var(--text-muted);">
                            <td style="font-weight:700; color:#f59e0b;">${escapeHtml(bt.benchmark.name)}</td>
                            <td style="text-align:right;">${fmtZar(bt.initialCapital)}</td>
                            <td style="text-align:right;">${fmtZar(bt.benchmark.endValue)}</td>
                            <td style="text-align:right;">${fmtPct(bt.benchmark.totalReturnPct, true)}</td>
                            <td style="text-align:right;">${fmtPct(bt.benchmark.cagrPct, true)}</td>
                            <td style="text-align:right;">-</td>
                            <td style="text-align:right;">-</td>
                            <td style="text-align:right;">-</td>
                        </tr>
                    </tbody>
                </table>
            </div>
        `;
    }

    // Step 9: Save to Portfolio Builder
    const chosen = bundle.portfolios.find(p => p.id === wizardState.selectedPortfolioId) || bundle.portfolios[1];
    return `
        <h3 style="margin: 0 0 12px; font-size: 15px; font-weight: 800; color: var(--text-primary);">Step 9 — Save Your Portfolio to Portfolio Builder</h3>
        <div style="display: grid; grid-template-columns: minmax(280px, 1.2fr) minmax(260px, 1fr); gap: 16px; align-items: start;">
            <div style="background: rgba(0,0,0,0.22); border: 1px solid var(--border-color); border-radius: 10px; padding: 16px; display: flex; flex-direction: column; gap: 12px;">
                <div>
                    <label style="font-size: 11px; font-weight: 700; color: var(--text-secondary); display: block; margin-bottom: 4px;">Preferred Model Portfolio</label>
                    <div style="display: flex; gap: 8px; flex-wrap: wrap;">
                        ${bundle.portfolios.map(p => `
                            <button type="button" class="wiz-final-pick" data-pid="${p.id}" style="flex: 1; padding: 8px 10px; border-radius: 7px; font-size: 11px; font-weight: 800; cursor: pointer; border: 1.5px solid ${chosen.id === p.id ? p.color : "var(--border-color)"}; background: ${chosen.id === p.id ? "rgba(255,255,255,0.08)" : "transparent"}; color: ${chosen.id === p.id ? p.color : "var(--text-secondary)"};">
                                ${escapeHtml(p.name.replace(" Portfolio", ""))}
                            </button>
                        `).join("")}
                    </div>
                </div>
                <div>
                    <label style="font-size: 11px; font-weight: 700; color: var(--text-secondary); display: block; margin-bottom: 4px;">Portfolio Name</label>
                    <input type="text" id="wiz-save-name" value="${escapeHtml(wizardState.customPortfolioName || chosen.name)}" style="width: 100%; padding: 9px 10px; font-size: 13px; font-weight: 700; border-radius: 7px; background: var(--bg-main); border: 1px solid var(--border-color); color: var(--text-primary); box-sizing: border-box;">
                </div>
                <div style="display: flex; flex-direction: column; gap: 8px; padding-top: 4px;">
                    <button type="button" id="wiz-btn-save-builder" style="width: 100%; padding: 11px 16px; border-radius: 8px; font-size: 12.5px; font-weight: 800; border: none; cursor: pointer; background: linear-gradient(135deg, #10b981, #059669); color: #fff;">
                        Save &amp; Open in Portfolio Builder &rarr;
                    </button>
                    <div style="display: flex; gap: 8px; flex-wrap: wrap;">
                        <button type="button" id="wiz-btn-save-tracker" style="flex: 1; padding: 8px 12px; border-radius: 7px; font-size: 11px; font-weight: 700; cursor: pointer; background: rgba(0,242,254,0.12); border: 1px solid rgba(0,242,254,0.35); color: var(--accent);">
                            Save &amp; Open Tracker
                        </button>
                        <button type="button" id="wiz-btn-save-report" style="flex: 1; padding: 8px 12px; border-radius: 7px; font-size: 11px; font-weight: 700; cursor: pointer; background: rgba(168,85,247,0.14); border: 1px solid rgba(168,85,247,0.4); color: #c084fc;">
                            Generate PDF / Excel Report
                        </button>
                    </div>
                </div>
            </div>

            <div style="background: rgba(0,0,0,0.22); border: 1px solid var(--border-color); border-radius: 10px; padding: 16px;">
                <div style="font-size: 12px; font-weight: 800; color: ${chosen.color}; margin-bottom: 10px;">Final Allocation Summary (${escapeHtml(chosen.name)})</div>
                <table class="etf-registry-table" style="width: 100%; border-collapse: collapse; font-size: 11px; margin-bottom: 10px;">
                    <thead><tr><th>ETF</th><th>Asset Class</th><th style="text-align:right;">Weight</th><th style="text-align:right;">Initial ZAR</th></tr></thead>
                    <tbody>
                        ${chosen.holdings.map(h => `
                            <tr>
                                <td style="font-weight:800; color:var(--accent);">${escapeHtml(h.ticker)}</td>
                                <td>${escapeHtml(h.assetClass)}</td>
                                <td style="text-align:right; font-weight:700;">${h.weightPct}%</td>
                                <td style="text-align:right;">${fmtZar((h.weightPct / 100) * wizardState.initialInvestment)}</td>
                            </tr>
                        `).join("")}
                    </tbody>
                </table>
                <div style="font-size: 10.5px; color: var(--text-muted); line-height: 1.5;">
                    Weighted TER: <strong style="color:var(--text-primary);">${chosen.metrics.weightedTerPct.toFixed(2)}%</strong> ·
                    Dividend Yield: <strong style="color:#f59e0b;">${chosen.metrics.dividendYieldPct.toFixed(2)}%</strong> ·
                    Projected ${bundle.inputs.horizon.years}Y Wealth: <strong style="color:#34d399;">${fmtZarCompact(chosen.metrics.projectedHorizonWealth)}</strong>
                </div>
            </div>
        </div>
    `;
}

function persistSelectedPortfolio(bundle, customName) {
    const chosen = bundle.portfolios.find(p => p.id === wizardState.selectedPortfolioId) || bundle.portfolios[1];
    const cleanName = (customName || chosen.name).trim();
    const uid = (typeof window !== "undefined" && window.currentUser && window.currentUser.id) ? window.currentUser.id : "guest-user";
    const pid = `wiz_${chosen.id}_${Date.now()}`;

    // Push into Portfolio Builder active customAllocations
    state.customAllocations = { ...chosen.allocations };
    saveCustomAllocations(chosen.allocations);
    try {
        sessionStorage.setItem("jse_etf_session_custom_allocations", JSON.stringify(chosen.allocations));
    } catch (_) {}

    // Save named portfolio to encrypted userPortfolios
    const newPortfolio = {
        id: pid,
        portfolio_id: pid,
        user_id: uid,
        name: cleanName,
        portfolio_name: cleanName,
        description: `Built via Guided Investment Wizard (${chosen.name} · Risk ${bundle.riskProfile.score}/100 · TER ${chosen.metrics.weightedTerPct.toFixed(2)}%)`,
        risk_profile: chosen.name.replace(" Portfolio", ""),
        strategy: chosen.id,
        is_tfsa: false,
        account_type: "STANDARD",
        allocations: { ...chosen.allocations },
        created_at: new Date().toISOString()
    };

    if (!Array.isArray(state.userPortfolios)) state.userPortfolios = [];
    state.userPortfolios.push(newPortfolio);
    try {
        localStorage.setItem("jse_etf_user_portfolios", JSON.stringify(state.userPortfolios));
        if (uid) localStorage.setItem(`local_portfolios_${uid}`, JSON.stringify(state.userPortfolios));
    } catch (_) {}
    if (uid && uid !== "guest-user" && typeof window.saveUserPortfolio === "function") {
        try { window.saveUserPortfolio(newPortfolio); } catch (_) {}
    }
    if (typeof window.updatePortfolioSwitcherUI === "function") window.updatePortfolioSwitcherUI();

    return { newPortfolio, chosen };
}

function wireStepInteractions(container, containerId, bundle) {
    const rerender = () => renderGuidedWizardWorkspace(containerId);

    container.querySelectorAll(".wiz-step-pill").forEach(btn => btn.addEventListener("click", () => {
        wizardState.step = Number(btn.dataset.step) || 1;
        wizardState.savedBanner = "";
        rerender();
    }));
    container.querySelector("#wiz-btn-prev")?.addEventListener("click", () => {
        if (wizardState.step > 1) { wizardState.step--; wizardState.savedBanner = ""; rerender(); }
    });
    container.querySelector("#wiz-btn-next")?.addEventListener("click", () => {
        if (wizardState.step < 9) { wizardState.step++; wizardState.savedBanner = ""; rerender(); }
    });
    container.querySelector("#wiz-btn-restart")?.addEventListener("click", () => {
        wizardState.step = 1;
        wizardState.selectedPortfolioId = null;
        wizardState.customPortfolioName = "";
        wizardState.savedBanner = "";
        rerender();
    });

    // Step 1
    container.querySelectorAll(".wiz-obj-card").forEach(c => c.addEventListener("click", () => {
        wizardState.objective = c.dataset.obj;
        wizardState.customPortfolioName = "";
        rerender();
    }));

    // Step 2
    container.querySelectorAll(".wiz-hor-card").forEach(c => c.addEventListener("click", () => {
        wizardState.horizon = c.dataset.hor;
        rerender();
    }));

    // Step 3
    container.querySelector("#wiz-initial-amt")?.addEventListener("change", (e) => { wizardState.initialInvestment = Math.max(1000, Number(e.target.value) || 50000); rerender(); });
    container.querySelector("#wiz-monthly-amt")?.addEventListener("change", (e) => { wizardState.monthlyContribution = Math.max(0, Number(e.target.value) || 0); rerender(); });
    container.querySelectorAll(".wiz-quick-init").forEach(b => b.addEventListener("click", () => { wizardState.initialInvestment = Number(b.dataset.val); rerender(); }));
    container.querySelectorAll(".wiz-quick-mo").forEach(b => b.addEventListener("click", () => { wizardState.monthlyContribution = Number(b.dataset.val); rerender(); }));
    container.querySelector("#wiz-add-lump")?.addEventListener("click", () => {
        wizardState.futureLumpSums.push({ year: 5, amount: 25000, label: "Future Lump Sum" });
        rerender();
    });
    container.querySelectorAll(".wiz-ls-yr").forEach(inp => inp.addEventListener("change", () => {
        const i = Number(inp.dataset.idx);
        if (wizardState.futureLumpSums[i]) { wizardState.futureLumpSums[i].year = Math.max(1, Number(inp.value) || 1); rerender(); }
    }));
    container.querySelectorAll(".wiz-ls-amt").forEach(inp => inp.addEventListener("change", () => {
        const i = Number(inp.dataset.idx);
        if (wizardState.futureLumpSums[i]) { wizardState.futureLumpSums[i].amount = Math.max(0, Number(inp.value) || 0); rerender(); }
    }));
    container.querySelectorAll(".wiz-ls-del").forEach(b => b.addEventListener("click", () => {
        wizardState.futureLumpSums.splice(Number(b.dataset.idx), 1);
        rerender();
    }));

    // Step 4
    container.querySelectorAll(".wiz-risk-opt").forEach(b => b.addEventListener("click", () => {
        wizardState.riskAnswers[b.dataset.qid] = Number(b.dataset.val);
        wizardState.selectedPortfolioId = null; // re-sync profile match
        rerender();
    }));

    // Step 5
    container.querySelectorAll(".wiz-pref-btn").forEach(b => b.addEventListener("click", () => {
        wizardState[b.dataset.key] = b.dataset.val;
        rerender();
    }));
    container.querySelector("#wiz-low-cost")?.addEventListener("change", (e) => { wizardState.preferLowCost = e.target.checked; rerender(); });
    container.querySelector("#wiz-max-etfs")?.addEventListener("change", (e) => { wizardState.maxEtfs = Number(e.target.value) || 5; rerender(); });

    // Step 6
    container.querySelectorAll(".wiz-port-card, .wiz-select-port-btn").forEach(el => el.addEventListener("click", (e) => {
        e.stopPropagation();
        wizardState.selectedPortfolioId = el.dataset.pid;
        wizardState.customPortfolioName = "";
        rerender();
    }));

    // Step 9
    container.querySelectorAll(".wiz-final-pick").forEach(b => b.addEventListener("click", () => {
        wizardState.selectedPortfolioId = b.dataset.pid;
        wizardState.customPortfolioName = "";
        rerender();
    }));
    container.querySelector("#wiz-save-name")?.addEventListener("input", (e) => {
        wizardState.customPortfolioName = e.target.value;
    });

    if (bundle) {
        container.querySelector("#wiz-btn-save-builder")?.addEventListener("click", () => {
            const nameVal = container.querySelector("#wiz-save-name")?.value || wizardState.customPortfolioName;
            const { newPortfolio } = persistSelectedPortfolio(bundle, nameVal);
            wizardState.savedBanner = `Saved "${newPortfolio.portfolio_name}" to Portfolio Builder & Encrypted Vault.`;
            if (typeof window.switchTabTo === "function") window.switchTabTo("portfolios");
            else if (typeof window.activateTabAndPanel === "function") window.activateTabAndPanel("portfolios");
            else rerender();
            setTimeout(() => {
                const customTab = document.querySelector('.portfolio-tab[data-portfolio="custom"], [data-portfolio="custom"]');
                if (customTab) customTab.click();
            }, 80);
        });
        container.querySelector("#wiz-btn-save-tracker")?.addEventListener("click", () => {
            const nameVal = container.querySelector("#wiz-save-name")?.value || wizardState.customPortfolioName;
            persistSelectedPortfolio(bundle, nameVal);
            if (typeof window.switchTabTo === "function") window.switchTabTo("tracker");
            else if (typeof window.activateTabAndPanel === "function") window.activateTabAndPanel("tracker");
        });
        container.querySelector("#wiz-btn-save-report")?.addEventListener("click", () => {
            const nameVal = container.querySelector("#wiz-save-name")?.value || wizardState.customPortfolioName;
            persistSelectedPortfolio(bundle, nameVal);
            if (typeof window.openReportStudio === "function") {
                window.openReportStudio("portfolio_performance", { portfolioValue: wizardState.initialInvestment });
            }
        });
    }
}

function renderStepCharts(container, step, bundle) {
    if (typeof Chart === "undefined") return;
    destroyWizardCharts();

    if (step === 7) {
        const c = container.querySelector("#wiz-compare-chart");
        if (c) {
            wizardState.charts.compare = new Chart(c.getContext("2d"), {
                type: "bar",
                data: {
                    labels: bundle.portfolios.map(p => p.name.replace(" Portfolio", "")),
                    datasets: [
                        { label: "Expected Return (%)", data: bundle.portfolios.map(p => p.metrics.expectedReturnPct), backgroundColor: "#10b981", borderRadius: 4 },
                        { label: "Expected Volatility (%)", data: bundle.portfolios.map(p => p.metrics.expectedVolPct), backgroundColor: "#38bdf8", borderRadius: 4 },
                        { label: "Dividend Yield (%)", data: bundle.portfolios.map(p => p.metrics.dividendYieldPct), backgroundColor: "#f59e0b", borderRadius: 4 }
                    ]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: { legend: { labels: { color: "#cbd5e1", font: { size: 11 } } } },
                    scales: {
                        x: { ticks: { color: "#94a3b8" }, grid: { color: "rgba(255,255,255,0.05)" } },
                        y: { ticks: { color: "#94a3b8", callback: v => `${v}%` }, grid: { color: "rgba(255,255,255,0.06)" } }
                    }
                }
            });
        }
    }

    if (step === 8) {
        const c = container.querySelector("#wiz-backtest-chart");
        if (c) {
            const bt = bundle.backtest;
            wizardState.charts.backtest = new Chart(c.getContext("2d"), {
                type: "line",
                data: {
                    labels: bt.labels,
                    datasets: [
                        ...bt.portfolios.map(bp => ({
                            label: bp.name,
                            data: bp.curve,
                            borderColor: bp.color,
                            borderWidth: bp.id === wizardState.selectedPortfolioId ? 3 : 2,
                            tension: 0.25,
                            fill: false,
                            pointRadius: 0
                        })),
                        {
                            label: bt.benchmark.name,
                            data: bt.benchmark.curve,
                            borderColor: "#f59e0b",
                            borderDash: [5, 4],
                            borderWidth: 1.8,
                            tension: 0.25,
                            fill: false,
                            pointRadius: 0
                        }
                    ]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: { legend: { labels: { color: "#cbd5e1", font: { size: 11 } } } },
                    scales: {
                        x: { ticks: { color: "#94a3b8", maxTicksLimit: 10 }, grid: { color: "rgba(255,255,255,0.05)" } },
                        y: { ticks: { color: "#94a3b8", callback: v => fmtZarCompact(v) }, grid: { color: "rgba(255,255,255,0.06)" } }
                    }
                }
            });
        }
    }
}

if (typeof window !== "undefined") {
    window.renderGuidedWizardWorkspace = renderGuidedWizardWorkspace;
}
