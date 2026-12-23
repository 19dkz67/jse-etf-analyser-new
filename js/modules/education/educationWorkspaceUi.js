/**
 * js/modules/education/educationWorkspaceUi.js
 * Prompt 12 — Investment Education & Interactive Learning Centre Workspace UI
 *
 * Renders inside Help & Learn (#help-panel) as a comprehensive 7-tab academy:
 *  1. Learning Paths (Beginner 6, Intermediate 6, Advanced 8 = 20 interactive lessons + progress tracker)
 *  2. Interactive Labs (5 live sandboxes powered by actual JSE ETF data + Chart.js)
 *  3. Video Tutorials (9 studio-narrated .webp + .mp3 platform walkthroughs)
 *  4. Knowledge Assessments (Graded Beginner, Intermediate & Advanced quizzes)
 *  5. Example Portfolios (5 curated educational JSE portfolios with 1-click Builder/Wizard handoff)
 *  6. Financial Glossary (30+ searchable terms with formulas & metric explainer launch)
 *  7. Downloadable Material (Study Guides, Complete Handbook, Glossary CSV & 7-Page PDF Manual)
 */

import {
    LEARNING_LESSONS,
    EDUCATION_GLOSSARY,
    ASSESSMENT_QUIZZES,
    EXAMPLE_PORTFOLIOS,
    gradeAssessment,
    runWeightRiskLab,
    runCostComparisonLab,
    runMonthlySimulationLab,
    runCurrencyShockLab,
    runOptimizationComparisonLab,
    buildStudyGuideHtml,
    buildGlossaryCsv
} from "./educationEngine.js";
import { state, saveCustomAllocations } from "../../core/state.js";
import { escapeHtml } from "../../core/utils.js";

const KEY_PROGRESS = "jse_education_progress_v1";

const VIDEO_TUTORIALS = [
    { id: "command", title: "Command Centre & Daily Market Briefing", duration: "1:45", level: "Beginner", webp: "assets/videos/help_command.webp", mp3: "assets/videos/help_command.mp3", desc: "Tour the live JSE KPIs, top movers, and daily briefing card." },
    { id: "builder", title: "Portfolio Builder & Vault Management", duration: "2:10", level: "Beginner", webp: "assets/videos/help_builder.webp", mp3: "assets/videos/help_builder.mp3", desc: "Build custom ETF allocations, check Reg 28 compliance, and save vaults." },
    { id: "compare", title: "Side-by-Side ETF Comparison & TER Analysis", duration: "1:55", level: "Beginner", webp: "assets/videos/help_compare.webp", mp3: "assets/videos/help_compare.mp3", desc: "Compare JSE ETF fees, returns, drawdowns, and quality scores." },
    { id: "pnl_dividends", title: "Portfolio P&L, Payment-Date Dividends & TFSA", duration: "2:20", level: "Intermediate", webp: "assets/videos/help_pnl_dividends.webp", mp3: "assets/videos/help_pnl_dividends.mp3", desc: "Track exact dividend payouts, 20% DWT vs 0% TFSA, and realised gains." },
    { id: "overlap", title: "Portfolio X-Ray & Hidden Constituent Overlap", duration: "2:05", level: "Intermediate", webp: "assets/videos/help_overlap.webp", mp3: "assets/videos/help_overlap.mp3", desc: "Uncover look-through Naspers, FirstRand, and US mega-cap duplication." },
    { id: "backtester", title: "Historical Backtesting & Benchmark Attribution", duration: "2:00", level: "Intermediate", webp: "assets/videos/help_backtester.webp", mp3: "assets/videos/help_backtester.mp3", desc: "Backtest ETF portfolios across historical JSE cycles and crises." },
    { id: "ai_committee", title: "20-Agent AI Research Desk & Committee", duration: "2:30", level: "Advanced", webp: "assets/videos/help_ai_committee.webp", mp3: "assets/videos/help_ai_committee.mp3", desc: "Run structured multi-agent ETF research memos and investment debates." },
    { id: "search_alerts", title: "Global Search, SENS Filings & 13-Trigger ETF Alerts", duration: "1:40", level: "Beginner", webp: "assets/videos/help_search_alerts.webp", mp3: "assets/videos/help_search_alerts.mp3", desc: "Use Ctrl+K search, Alt+P portfolio switching, live JSE SENS declarations, and the 13-trigger ETF Alerts Engine with Telegram, Email & Webhook delivery." },
    { id: "payfast_pricing", title: "Plans, PayFast Billing & POPIA Vault Security", duration: "1:50", level: "Beginner", webp: "assets/videos/help_payfast_pricing.webp", mp3: "assets/videos/help_payfast_pricing.mp3", desc: "Understand subscription tiers, encrypted vaults, and privacy controls." }
];

const eduState = {
    activeTab: "paths", // paths | labs | videos | quizzes | portfolios | glossary | downloads
    activeTrack: "beginner", // beginner | intermediate | advanced
    activeLessonId: "what_is_etf",
    lessonCheckPicked: null,
    activeLab: "weights", // weights | cost | dca | currency | optimization
    labWeights: { STX40: 35, STXWDM: 35, STXGVI: 20, GLD: 10 },
    labCost: { lowCostTicker: "STX40", highCostTerPct: 1.50, initialZar: 100000, monthlyZar: 3000, years: 20 },
    labDca: { initialZar: 25000, monthlyZar: 3500, annualReturnPct: 11.5, years: 15 },
    labFx: { fxShockPct: 15, usdZarSpot: 17.55, portfolioValueZar: 250000 },
    quizTrack: "beginner",
    quizAnswers: {},
    quizResult: null,
    glossarySearch: "",
    glossaryCategory: "All",
    activeVideoId: null,
    toast: "",
    charts: {}
};

function readProgress() {
    try {
        const raw = localStorage.getItem(KEY_PROGRESS);
        return raw ? JSON.parse(raw) : { completedLessons: [], passedQuizzes: [] };
    } catch {
        return { completedLessons: [], passedQuizzes: [] };
    }
}

function writeProgress(p) {
    try { localStorage.setItem(KEY_PROGRESS, JSON.stringify(p)); } catch (_) {}
}

function destroyEduCharts() {
    Object.values(eduState.charts).forEach(ch => { try { ch.destroy(); } catch (_) {} });
    eduState.charts = {};
}

function fmtZar(n) {
    const val = Number(n || 0);
    const sign = val < 0 ? "-" : "";
    return `${sign}R ${Math.round(Math.abs(val)).toLocaleString("en-ZA")}`;
}

function fmtZarCompact(n) {
    const val = Number(n || 0);
    const sign = val < 0 ? "-" : "";
    const abs = Math.abs(val);
    if (abs >= 1e6) return `${sign}R ${(abs / 1e6).toFixed(2)}m`;
    return `${sign}R ${Math.round(abs).toLocaleString("en-ZA")}`;
}

function downloadFile(content, filename, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function renderEducationCentre(containerId = "education-academy-root") {
    const root = document.getElementById(containerId);
    if (!root) return;

    const progress = readProgress();
    const completedSet = new Set(progress.completedLessons || []);
    const completionPct = Math.round((completedSet.size / LEARNING_LESSONS.length) * 100);

    const tabs = [
        { id: "paths", label: `Learning Paths (${completedSet.size}/20)`, icon: "book-open" },
        { id: "labs", label: "Interactive Labs (5)", icon: "flask-conical" },
        { id: "videos", label: "Video Tutorials (9)", icon: "play-circle" },
        { id: "quizzes", label: "Assessments", icon: "award" },
        { id: "portfolios", label: "Example Portfolios", icon: "briefcase" },
        { id: "glossary", label: `Glossary (${EDUCATION_GLOSSARY.length})`, icon: "book-a" },
        { id: "downloads", label: "Download Guides", icon: "download" }
    ];

    root.innerHTML = `
        <div class="glass-box" style="border: 1px solid rgba(0, 242, 254, 0.28); border-radius: 14px; padding: 18px 20px; background: rgba(9, 14, 26, 0.72); display: flex; flex-direction: column; gap: 16px;">
            <!-- Academy Header & Progress -->
            <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 12px; border-bottom: 1px solid var(--border-color); padding-bottom: 14px;">
                <div style="display: flex; align-items: center; gap: 12px;">
                    <div style="width: 42px; height: 42px; border-radius: 10px; background: rgba(0,242,254,0.14); border: 1px solid rgba(0,242,254,0.35); display: flex; align-items: center; justify-content: center;">
                        <i data-lucide="graduation-cap" style="width: 22px; height: 22px; color: var(--accent);"></i>
                    </div>
                    <div>
                        <h3 style="margin: 0; font-size: 17px; font-weight: 800; color: var(--text-primary); display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                            JSE ETF Investment Academy &amp; Interactive Learning Centre
                            <span style="font-size: 10px; font-weight: 800; padding: 2px 9px; border-radius: 999px; background: rgba(16,185,129,0.16); color: #34d399; border: 1px solid rgba(16,185,129,0.35);">Beginner · Intermediate · Advanced</span>
                        </h3>
                        <span style="font-size: 11.5px; color: var(--text-muted);">Structured lessons, live JSE ETF experimentation labs, narrated videos, quizzes &amp; downloadable study guides.</span>
                    </div>
                </div>
                <div style="min-width: 190px; background: rgba(255,255,255,0.03); border: 1px solid var(--border-color); border-radius: 8px; padding: 8px 12px;">
                    <div style="display: flex; justify-content: space-between; font-size: 10px; font-weight: 700; color: var(--text-secondary); margin-bottom: 4px;">
                        <span>Curriculum Progress</span>
                        <strong style="color: #34d399;">${completionPct}% (${completedSet.size}/20)</strong>
                    </div>
                    <div style="height: 6px; border-radius: 999px; background: rgba(255,255,255,0.08); overflow: hidden;">
                        <div style="height: 100%; width: ${completionPct}%; background: linear-gradient(90deg, #00f2fe, #10b981);"></div>
                    </div>
                </div>
            </div>

            ${eduState.toast ? `<div style="padding: 9px 13px; border-radius: 7px; background: rgba(16,185,129,0.14); border: 1px solid rgba(16,185,129,0.4); color: #34d399; font-size: 11.5px; font-weight: 700;">${escapeHtml(eduState.toast)}</div>` : ""}

            <!-- 7-Tab Academy Navigation -->
            <div style="display: flex; gap: 6px; flex-wrap: wrap;">
                ${tabs.map(t => {
                    const on = eduState.activeTab === t.id;
                    return `<button type="button" class="edu-tab-btn" data-tab="${t.id}" style="padding: 7px 13px; border-radius: 7px; font-size: 11.5px; font-weight: 700; cursor: pointer; display: inline-flex; align-items: center; gap: 6px; border: 1px solid ${on ? "var(--accent)" : "var(--border-color)"}; background: ${on ? "rgba(0,242,254,0.14)" : "rgba(255,255,255,0.03)"}; color: ${on ? "var(--accent)" : "var(--text-secondary)"};">
                        <i data-lucide="${t.icon}" style="width: 13px; height: 13px;"></i> ${t.label}
                    </button>`;
                }).join("")}
            </div>

            <!-- Active Tab Content -->
            <div id="edu-tab-body"></div>
        </div>
    `;

    root.querySelectorAll(".edu-tab-btn").forEach(btn => btn.addEventListener("click", () => {
        eduState.activeTab = btn.dataset.tab;
        eduState.toast = "";
        renderEducationCentre(containerId);
    }));

    const body = root.querySelector("#edu-tab-body");
    if (eduState.activeTab === "paths") renderPathsTab(body, containerId, completedSet);
    else if (eduState.activeTab === "labs") renderLabsTab(body, containerId);
    else if (eduState.activeTab === "videos") renderVideosTab(body, containerId);
    else if (eduState.activeTab === "quizzes") renderQuizzesTab(body, containerId, progress);
    else if (eduState.activeTab === "portfolios") renderExamplePortfoliosTab(body, containerId);
    else if (eduState.activeTab === "glossary") renderGlossaryTab(body, containerId);
    else if (eduState.activeTab === "downloads") renderDownloadsTab(body, containerId);

    if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();
}

// ─── TAB 1: STRUCTURED LEARNING PATHS (20 LESSONS) ────────────────────────────
function renderPathsTab(el, containerId, completedSet) {
    const trackLessons = LEARNING_LESSONS.filter(l => l.track === eduState.activeTrack);
    let activeLesson = trackLessons.find(l => l.id === eduState.activeLessonId) || trackLessons[0];
    eduState.activeLessonId = activeLesson.id;
    const isCompleted = completedSet.has(activeLesson.id);

    const tracks = [
        { id: "beginner", label: "Beginner (6 Lessons)", color: "#10b981" },
        { id: "intermediate", label: "Intermediate (6 Lessons)", color: "#38bdf8" },
        { id: "advanced", label: "Advanced Quant (8 Lessons)", color: "#a855f7" }
    ];

    el.innerHTML = `
        <div style="display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 14px;">
            ${tracks.map(tr => {
                const on = eduState.activeTrack === tr.id;
                return `<button type="button" class="edu-track-btn" data-track="${tr.id}" style="padding: 7px 14px; border-radius: 999px; font-size: 11.5px; font-weight: 800; cursor: pointer; border: 1.5px solid ${on ? tr.color : "var(--border-color)"}; background: ${on ? "rgba(255,255,255,0.08)" : "transparent"}; color: ${on ? tr.color : "var(--text-secondary)"};">
                    ${tr.label}
                </button>`;
            }).join("")}
        </div>

        <div style="display: grid; grid-template-columns: minmax(240px, 1fr) minmax(360px, 1.8fr); gap: 16px; align-items: start;">
            <!-- Lesson List -->
            <div style="display: flex; flex-direction: column; gap: 6px;">
                ${trackLessons.map(l => {
                    const on = l.id === activeLesson.id;
                    const done = completedSet.has(l.id);
                    return `<button type="button" class="edu-lesson-btn" data-lid="${l.id}" style="text-align: left; padding: 10px 12px; border-radius: 8px; cursor: pointer; border: 1px solid ${on ? "var(--accent)" : "var(--border-color)"}; background: ${on ? "rgba(0,242,254,0.12)" : "rgba(255,255,255,0.02)"}; display: flex; justify-content: space-between; align-items: center; gap: 8px;">
                        <div>
                            <div style="font-size: 11.5px; font-weight: 800; color: ${on ? "var(--accent)" : "var(--text-primary)"};">${l.order}. ${escapeHtml(l.title)}</div>
                            <div style="font-size: 10px; color: var(--text-muted); margin-top: 2px;">${l.durationMin} min read</div>
                        </div>
                        <span style="font-size: 11px; color: ${done ? "#34d399" : "var(--text-muted)"}; font-weight: 800;">${done ? "✓" : "→"}</span>
                    </button>`;
                }).join("")}
            </div>

            <!-- Active Interactive Lesson Reader -->
            <div style="background: rgba(0,0,0,0.25); border: 1px solid var(--border-color); border-radius: 10px; padding: 18px;">
                <div style="display: flex; justify-content: space-between; align-items: flex-start; flex-wrap: wrap; gap: 10px; margin-bottom: 10px;">
                    <div>
                        <span style="font-size: 9.5px; font-weight: 800; text-transform: uppercase; color: var(--accent); letter-spacing: 0.6px;">${activeLesson.track} Track · Lesson ${activeLesson.order} of 20 · ${activeLesson.durationMin} min</span>
                        <h4 style="margin: 4px 0 0; font-size: 16px; font-weight: 800; color: var(--text-primary);">${escapeHtml(activeLesson.title)}</h4>
                    </div>
                    <div style="display: flex; gap: 6px; flex-wrap: wrap;">
                        <button type="button" id="edu-try-tool-btn" data-tab="${activeLesson.toolTab}" style="padding: 6px 11px; border-radius: 6px; font-size: 11px; font-weight: 700; cursor: pointer; background: rgba(0,242,254,0.12); border: 1px solid rgba(0,242,254,0.35); color: var(--accent);">
                            Try in Live Tool &rarr;
                        </button>
                        <button type="button" id="edu-mark-done-btn" style="padding: 6px 12px; border-radius: 6px; font-size: 11px; font-weight: 800; cursor: pointer; border: none; background: ${isCompleted ? "rgba(16,185,129,0.22)" : "linear-gradient(135deg,#10b981,#059669)"}; color: ${isCompleted ? "#34d399" : "#fff"};">
                            ${isCompleted ? "✓ Lesson Completed" : "Mark Complete"}
                        </button>
                    </div>
                </div>

                <p style="margin: 0 0 12px; font-size: 12px; color: var(--text-secondary); line-height: 1.55;">${escapeHtml(activeLesson.summary)}</p>

                <div style="padding: 10px 12px; border-radius: 7px; background: rgba(0,242,254,0.06); border: 1px solid rgba(0,242,254,0.22); font-family: monospace; font-size: 11.5px; color: var(--accent); margin-bottom: 12px;">
                    <strong>Key Formula:</strong> ${escapeHtml(activeLesson.formula)}
                </div>

                <ul style="margin: 0 0 12px; padding-left: 18px; display: flex; flex-direction: column; gap: 7px; font-size: 12px; color: var(--text-primary); line-height: 1.5;">
                    ${activeLesson.keyConcepts.map(c => `<li>${escapeHtml(c)}</li>`).join("")}
                </ul>

                <div style="padding: 10px 12px; border-radius: 7px; background: rgba(16,185,129,0.08); border-left: 3px solid #10b981; font-size: 11.5px; color: var(--text-secondary); margin-bottom: 14px;">
                    <strong style="color: #34d399;">Real JSE Example:</strong> ${escapeHtml(activeLesson.jseExample)}
                </div>

                <!-- Inline Check Your Understanding -->
                <div style="padding: 12px; border-radius: 8px; background: rgba(255,255,255,0.03); border: 1px solid var(--border-color);">
                    <div style="font-size: 11px; font-weight: 800; color: #f59e0b; text-transform: uppercase; margin-bottom: 5px;">Quick Concept Check</div>
                    <div style="font-size: 12px; font-weight: 700; color: var(--text-primary); margin-bottom: 8px;">${escapeHtml(activeLesson.checkQuestion.prompt)}</div>
                    <div style="display: flex; flex-direction: column; gap: 6px;">
                        ${activeLesson.checkQuestion.options.map((opt, idx) => {
                            const picked = eduState.lessonCheckPicked === idx;
                            const isRight = idx === activeLesson.checkQuestion.correctIndex;
                            let bg = "rgba(255,255,255,0.03)";
                            let bd = "var(--border-color)";
                            if (eduState.lessonCheckPicked !== null) {
                                if (isRight) { bg = "rgba(16,185,129,0.16)"; bd = "#10b981"; }
                                else if (picked) { bg = "rgba(239,68,68,0.16)"; bd = "#ef4444"; }
                            }
                            return `<button type="button" class="edu-check-opt" data-idx="${idx}" style="text-align:left; padding:8px 10px; border-radius:6px; font-size:11.5px; cursor:pointer; background:${bg}; border:1px solid ${bd}; color:var(--text-primary);">${escapeHtml(opt)}</button>`;
                        }).join("")}
                    </div>
                    ${eduState.lessonCheckPicked !== null ? `
                        <div style="margin-top: 8px; font-size: 11px; color: ${eduState.lessonCheckPicked === activeLesson.checkQuestion.correctIndex ? "#34d399" : "#f59e0b"}; font-weight: 600;">
                            ${eduState.lessonCheckPicked === activeLesson.checkQuestion.correctIndex ? "✓ Correct! " : "Explanation: "}${escapeHtml(activeLesson.checkQuestion.explanation)}
                        </div>
                    ` : ""}
                </div>
            </div>
        </div>
    `;

    el.querySelectorAll(".edu-track-btn").forEach(b => b.addEventListener("click", () => {
        eduState.activeTrack = b.dataset.track;
        eduState.lessonCheckPicked = null;
        renderEducationCentre(containerId);
    }));
    el.querySelectorAll(".edu-lesson-btn").forEach(b => b.addEventListener("click", () => {
        eduState.activeLessonId = b.dataset.lid;
        eduState.lessonCheckPicked = null;
        renderEducationCentre(containerId);
    }));
    el.querySelectorAll(".edu-check-opt").forEach(b => b.addEventListener("click", () => {
        eduState.lessonCheckPicked = Number(b.dataset.idx);
        if (eduState.lessonCheckPicked === activeLesson.checkQuestion.correctIndex) {
            const p = readProgress();
            if (!p.completedLessons.includes(activeLesson.id)) {
                p.completedLessons.push(activeLesson.id);
                writeProgress(p);
            }
        }
        renderEducationCentre(containerId);
    }));
    el.querySelector("#edu-mark-done-btn")?.addEventListener("click", () => {
        const p = readProgress();
        if (!p.completedLessons.includes(activeLesson.id)) {
            p.completedLessons.push(activeLesson.id);
            writeProgress(p);
        }
        renderEducationCentre(containerId);
    });
    el.querySelector("#edu-try-tool-btn")?.addEventListener("click", (e) => {
        const tab = e.currentTarget.dataset.tab;
        if (tab && typeof window.switchTabTo === "function") window.switchTabTo(tab);
        else if (tab && typeof window.activateTabAndPanel === "function") window.activateTabAndPanel(tab);
    });
}

// ─── TAB 2: FIVE LIVE INTERACTIVE EXPERIMENTATION LABS ────────────────────────
function renderLabsTab(el, containerId) {
    const labBtns = [
        { id: "weights", label: "1. Weights & Portfolio Risk" },
        { id: "cost", label: "2. Low-Cost vs High-Cost TER" },
        { id: "dca", label: "3. Monthly Investing (DCA)" },
        { id: "currency", label: "4. Currency Shock (USD/ZAR)" },
        { id: "optimization", label: "5. Optimisation Methods" }
    ];

    let labBodyHtml = "";
    let chartJob = null;

    if (eduState.activeLab === "weights") {
        const res = runWeightRiskLab(eduState.labWeights);
        labBodyHtml = `
            <div style="display: grid; grid-template-columns: minmax(260px, 1fr) minmax(320px, 1.4fr); gap: 16px;">
                <div style="background: rgba(0,0,0,0.22); border: 1px solid var(--border-color); border-radius: 10px; padding: 14px; display: flex; flex-direction: column; gap: 10px;">
                    <div style="font-size: 12px; font-weight: 800; color: var(--accent);">Adjust Real JSE ETF Weights</div>
                    ${Object.entries(eduState.labWeights).map(([tk, w]) => `
                        <div>
                            <div style="display: flex; justify-content: space-between; font-size: 11px; margin-bottom: 3px;">
                                <strong style="color: var(--text-primary);">${tk}</strong>
                                <span style="color: var(--accent); font-weight: 800;">${w}%</span>
                            </div>
                            <input type="range" class="edu-lab-w" data-tk="${tk}" min="0" max="100" step="5" value="${w}" style="width: 100%; accent-color: var(--accent);">
                        </div>
                    `).join("")}
                </div>
                <div style="display: flex; flex-direction: column; gap: 10px;">
                    <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 8px;">
                        <div style="background: rgba(16,185,129,0.10); border: 1px solid rgba(16,185,129,0.35); border-radius: 8px; padding: 10px;"><div style="font-size:9.5px;color:var(--text-muted);font-weight:700;">EXPECTED RETURN</div><div style="font-size:16px;font-weight:800;color:#34d399;">${res.expectedReturnPct >= 0 ? "+" : ""}${res.expectedReturnPct}%</div></div>
                        <div style="background: rgba(56,189,248,0.10); border: 1px solid rgba(56,189,248,0.35); border-radius: 8px; padding: 10px;"><div style="font-size:9.5px;color:var(--text-muted);font-weight:700;">PORTFOLIO VOLATILITY</div><div style="font-size:16px;font-weight:800;color:#38bdf8;">${res.portfolioVolPct}%</div></div>
                        <div style="background: rgba(168,85,247,0.10); border: 1px solid rgba(168,85,247,0.35); border-radius: 8px; padding: 10px;"><div style="font-size:9.5px;color:var(--text-muted);font-weight:700;">SHARPE RATIO</div><div style="font-size:16px;font-weight:800;color:#c084fc;">${res.sharpeRatio.toFixed(2)}</div></div>
                        <div style="background: rgba(245,158,11,0.10); border: 1px solid rgba(245,158,11,0.35); border-radius: 8px; padding: 10px;"><div style="font-size:9.5px;color:var(--text-muted);font-weight:700;">WEIGHTED TER / YIELD</div><div style="font-size:15px;font-weight:800;color:#f59e0b;">${res.weightedTerPct}% / ${res.weightedYieldPct}%</div></div>
                    </div>
                    <div style="background: rgba(0,0,0,0.22); border: 1px solid var(--border-color); border-radius: 10px; padding: 12px; height: 215px; position: relative;"><canvas id="edu-lab-chart"></canvas></div>
                </div>
            </div>
        `;
        chartJob = (ctx) => new Chart(ctx, {
            type: "bar",
            data: {
                labels: res.breakdown.map(b => b.ticker),
                datasets: [
                    { label: "Weight (%)", data: res.breakdown.map(b => b.weightPct), backgroundColor: "#00f2fe", borderRadius: 4 },
                    { label: "Volatility (%)", data: res.breakdown.map(b => b.volPct), backgroundColor: "#a855f7", borderRadius: 4 }
                ]
            },
            options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { labels: { color: "#cbd5e1" } } }, scales: { x: { ticks: { color: "#94a3b8" } }, y: { ticks: { color: "#94a3b8" } } } }
        });
    } else if (eduState.activeLab === "cost") {
        const res = runCostComparisonLab(eduState.labCost);
        labBodyHtml = `
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(155px, 1fr)); gap: 10px; margin-bottom: 12px;">
                <div><label style="font-size:10px;font-weight:700;color:var(--text-secondary);">Low-Cost JSE ETF</label><select id="edu-cost-tk" style="width:100%;padding:6px;border-radius:6px;background:var(--bg-main);border:1px solid var(--border-color);color:var(--text-primary);">${["STX40", "STXCAP", "SYG500", "STXWDM", "STXGVI"].map(t => `<option value="${t}" ${eduState.labCost.lowCostTicker === t ? "selected" : ""}>${t}</option>`).join("")}</select></div>
                <div><label style="font-size:10px;font-weight:700;color:var(--text-secondary);">High-Cost Fund TER (%)</label><input type="number" id="edu-cost-high" step="0.1" min="0.5" max="3.5" value="${eduState.labCost.highCostTerPct}" style="width:100%;padding:6px;border-radius:6px;background:var(--bg-main);border:1px solid var(--border-color);color:var(--text-primary);box-sizing:border-box;"></div>
                <div><label style="font-size:10px;font-weight:700;color:var(--text-secondary);">Horizon (Years)</label><input type="number" id="edu-cost-yrs" min="5" max="30" value="${eduState.labCost.years}" style="width:100%;padding:6px;border-radius:6px;background:var(--bg-main);border:1px solid var(--border-color);color:var(--text-primary);box-sizing:border-box;"></div>
                <div style="background: rgba(239,68,68,0.10); border: 1px solid rgba(239,68,68,0.35); border-radius: 8px; padding: 8px 10px;"><div style="font-size:9.5px;color:var(--text-muted);font-weight:700;">WEALTH LOST TO FEES</div><div style="font-size:15px;font-weight:800;color:#f87171;">${fmtZarCompact(res.feeDragZar)} (${res.feeDragPctOfWealth}%)</div></div>
            </div>
            <div style="background: rgba(0,0,0,0.22); border: 1px solid var(--border-color); border-radius: 10px; padding: 12px; height: 230px; position: relative;"><canvas id="edu-lab-chart"></canvas></div>
        `;
        chartJob = (ctx) => new Chart(ctx, {
            type: "line",
            data: {
                labels: res.labels,
                datasets: [
                    { label: `${res.lowCostTicker} (${res.lowTerPct}% TER) → ${fmtZarCompact(res.lowFinalZar)}`, data: res.lowSeries, borderColor: "#10b981", backgroundColor: "rgba(16,185,129,0.12)", fill: true, tension: 0.25 },
                    { label: `High-Cost Fund (${res.highTerPct}% TER) → ${fmtZarCompact(res.highFinalZar)}`, data: res.highSeries, borderColor: "#ef4444", borderDash: [5, 4], fill: false, tension: 0.25 }
                ]
            },
            options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { labels: { color: "#cbd5e1" } } }, scales: { x: { ticks: { color: "#94a3b8" } }, y: { ticks: { color: "#94a3b8", callback: v => fmtZarCompact(v) } } } }
        });
    } else if (eduState.activeLab === "dca") {
        const res = runMonthlySimulationLab(eduState.labDca);
        labBodyHtml = `
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(145px, 1fr)); gap: 10px; margin-bottom: 12px;">
                <div><label style="font-size:10px;font-weight:700;color:var(--text-secondary);">Initial (ZAR)</label><input type="number" id="edu-dca-init" step="5000" value="${eduState.labDca.initialZar}" style="width:100%;padding:6px;border-radius:6px;background:var(--bg-main);border:1px solid var(--border-color);color:var(--text-primary);box-sizing:border-box;"></div>
                <div><label style="font-size:10px;font-weight:700;color:var(--text-secondary);">Monthly Debit (R/mo)</label><input type="number" id="edu-dca-mo" step="500" value="${eduState.labDca.monthlyZar}" style="width:100%;padding:6px;border-radius:6px;background:var(--bg-main);border:1px solid var(--border-color);color:var(--text-primary);box-sizing:border-box;"></div>
                <div><label style="font-size:10px;font-weight:700;color:var(--text-secondary);">Years</label><input type="number" id="edu-dca-yrs" min="1" max="30" value="${eduState.labDca.years}" style="width:100%;padding:6px;border-radius:6px;background:var(--bg-main);border:1px solid var(--border-color);color:var(--text-primary);box-sizing:border-box;"></div>
                <div style="background: rgba(0,242,254,0.08); border: 1px solid rgba(0,242,254,0.35); border-radius: 8px; padding: 8px 10px;"><div style="font-size:9.5px;color:var(--text-muted);font-weight:700;">TERMINAL WEALTH</div><div style="font-size:15px;font-weight:800;color:var(--accent);">${fmtZarCompact(res.terminalValue)}</div><div style="font-size:9.5px;color:#34d399;">${res.gainSharePct}% from compounding</div></div>
            </div>
            <div style="background: rgba(0,0,0,0.22); border: 1px solid var(--border-color); border-radius: 10px; padding: 12px; height: 230px; position: relative;"><canvas id="edu-lab-chart"></canvas></div>
        `;
        chartJob = (ctx) => new Chart(ctx, {
            type: "line",
            data: {
                labels: res.labels,
                datasets: [
                    { label: "Total Compounded Wealth", data: res.totalSeries, borderColor: "#00f2fe", backgroundColor: "rgba(0,242,254,0.14)", fill: true, tension: 0.25 },
                    { label: "Total Capital Contributed", data: res.contribSeries, borderColor: "#94a3b8", borderDash: [4, 4], fill: false }
                ]
            },
            options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { labels: { color: "#cbd5e1" } } }, scales: { x: { ticks: { color: "#94a3b8" } }, y: { ticks: { color: "#94a3b8", callback: v => fmtZarCompact(v) } } } }
        });
    } else if (eduState.activeLab === "currency") {
        const res = runCurrencyShockLab({ ...eduState.labFx, allocations: eduState.labWeights });
        labBodyHtml = `
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 10px; margin-bottom: 12px; align-items: center;">
                <div>
                    <div style="display:flex;justify-content:space-between;font-size:11px;font-weight:700;color:var(--text-secondary);margin-bottom:4px;">
                        <span>USD/ZAR Shock</span>
                        <strong style="color:${res.fxShockPct >= 0 ? "#34d399" : "#f87171"};">${res.fxShockPct >= 0 ? "+" : ""}${res.fxShockPct}% (R ${res.shockedUsdZar})</strong>
                    </div>
                    <input type="range" id="edu-fx-shock" min="-25" max="35" step="5" value="${eduState.labFx.fxShockPct}" style="width:100%;accent-color:#f59e0b;">
                </div>
                <div style="background: rgba(255,255,255,0.03); border: 1px solid var(--border-color); border-radius: 8px; padding: 8px 10px;"><div style="font-size:9.5px;color:var(--text-muted);font-weight:700;">PORTFOLIO ZAR IMPACT</div><div style="font-size:15px;font-weight:800;color:${res.totalImpactZar >= 0 ? "#34d399" : "#f87171"};">${res.totalImpactZar >= 0 ? "+" : ""}${fmtZar(res.totalImpactZar)} (${res.totalImpactPct >= 0 ? "+" : ""}${res.totalImpactPct}%)</div></div>
                <div style="background: rgba(255,255,255,0.03); border: 1px solid var(--border-color); border-radius: 8px; padding: 8px 10px;"><div style="font-size:9.5px;color:var(--text-muted);font-weight:700;">NEW PORTFOLIO VALUE</div><div style="font-size:15px;font-weight:800;color:var(--accent);">${fmtZar(res.newPortfolioValueZar)}</div></div>
            </div>
            <div style="background: rgba(0,0,0,0.22); border: 1px solid var(--border-color); border-radius: 10px; padding: 12px; height: 220px; position: relative;"><canvas id="edu-lab-chart"></canvas></div>
        `;
        chartJob = (ctx) => new Chart(ctx, {
            type: "bar",
            data: {
                labels: res.rows.map(r => r.ticker),
                datasets: [{ label: "ETF ZAR Shock Impact (%)", data: res.rows.map(r => r.impactPct), backgroundColor: res.rows.map(r => r.impactPct >= 0 ? "#10b981" : "#ef4444"), borderRadius: 4 }]
            },
            options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { labels: { color: "#cbd5e1" } } }, scales: { x: { ticks: { color: "#94a3b8" } }, y: { ticks: { color: "#94a3b8", callback: v => `${v}%` } } } }
        });
    } else {
        const res = runOptimizationComparisonLab(["STX40", "STXWDM", "STXGVI", "GLD"]);
        labBodyHtml = `
            <div style="overflow-x: auto; margin-bottom: 12px;">
                <table class="etf-registry-table" style="width: 100%; border-collapse: collapse; font-size: 11px;">
                    <thead><tr><th>Optimisation Method</th>${res.tickers.map(t => `<th style="text-align:right;">${t}</th>`).join("")}<th style="text-align:right;">Exp. Return</th><th style="text-align:right;">Volatility</th><th style="text-align:right;">Sharpe</th></tr></thead>
                    <tbody>
                        ${res.rows.map(r => `<tr>
                            <td style="font-weight:800;color:var(--accent);">${escapeHtml(r.name)}</td>
                            ${res.tickers.map(t => `<td style="text-align:right;">${(r.weights[t] || 0).toFixed(1)}%</td>`).join("")}
                            <td style="text-align:right;color:${r.expectedReturnPct >= 0 ? "#34d399" : "#f87171"};font-weight:700;">${r.expectedReturnPct >= 0 ? "+" : ""}${r.expectedReturnPct}%</td>
                            <td style="text-align:right;">${r.volPct}%</td>
                            <td style="text-align:right;font-weight:800;">${r.sharpeRatio.toFixed(2)}</td>
                        </tr>`).join("")}
                    </tbody>
                </table>
            </div>
            <div style="background: rgba(0,0,0,0.22); border: 1px solid var(--border-color); border-radius: 10px; padding: 12px; height: 220px; position: relative;"><canvas id="edu-lab-chart"></canvas></div>
        `;
        chartJob = (ctx) => new Chart(ctx, {
            type: "bar",
            data: {
                labels: res.rows.map(r => r.name.split(" (")[0]),
                datasets: [
                    { label: "Expected Return (%)", data: res.rows.map(r => r.expectedReturnPct), backgroundColor: "#10b981", borderRadius: 4 },
                    { label: "Volatility (%)", data: res.rows.map(r => r.volPct), backgroundColor: "#38bdf8", borderRadius: 4 }
                ]
            },
            options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { labels: { color: "#cbd5e1" } } }, scales: { x: { ticks: { color: "#94a3b8" } }, y: { ticks: { color: "#94a3b8" } } } }
        });
    }

    el.innerHTML = `
        <div style="display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 14px;">
            ${labBtns.map(lb => {
                const on = eduState.activeLab === lb.id;
                return `<button type="button" class="edu-lab-btn" data-lab="${lb.id}" style="padding: 6px 12px; border-radius: 7px; font-size: 11px; font-weight: 700; cursor: pointer; border: 1px solid ${on ? "#34d399" : "var(--border-color)"}; background: ${on ? "rgba(16,185,129,0.16)" : "rgba(255,255,255,0.03)"}; color: ${on ? "#34d399" : "var(--text-secondary)"};">${lb.label}</button>`;
            }).join("")}
        </div>
        ${labBodyHtml}
    `;

    el.querySelectorAll(".edu-lab-btn").forEach(b => b.addEventListener("click", () => { eduState.activeLab = b.dataset.lab; renderEducationCentre(containerId); }));
    el.querySelectorAll(".edu-lab-w").forEach(inp => inp.addEventListener("change", () => { eduState.labWeights[inp.dataset.tk] = Number(inp.value) || 0; renderEducationCentre(containerId); }));
    el.querySelector("#edu-cost-tk")?.addEventListener("change", (e) => { eduState.labCost.lowCostTicker = e.target.value; renderEducationCentre(containerId); });
    el.querySelector("#edu-cost-high")?.addEventListener("change", (e) => { eduState.labCost.highCostTerPct = Number(e.target.value) || 1.5; renderEducationCentre(containerId); });
    el.querySelector("#edu-cost-yrs")?.addEventListener("change", (e) => { eduState.labCost.years = Number(e.target.value) || 20; renderEducationCentre(containerId); });
    el.querySelector("#edu-dca-init")?.addEventListener("change", (e) => { eduState.labDca.initialZar = Number(e.target.value) || 25000; renderEducationCentre(containerId); });
    el.querySelector("#edu-dca-mo")?.addEventListener("change", (e) => { eduState.labDca.monthlyZar = Number(e.target.value) || 3500; renderEducationCentre(containerId); });
    el.querySelector("#edu-dca-yrs")?.addEventListener("change", (e) => { eduState.labDca.years = Number(e.target.value) || 15; renderEducationCentre(containerId); });
    el.querySelector("#edu-fx-shock")?.addEventListener("change", (e) => { eduState.labFx.fxShockPct = Number(e.target.value) || 0; renderEducationCentre(containerId); });

    if (typeof Chart !== "undefined" && chartJob) {
        destroyEduCharts();
        const canvas = el.querySelector("#edu-lab-chart");
        if (canvas) eduState.charts.lab = chartJob(canvas.getContext("2d"));
    }
}

// ─── TAB 3: NARRATED VIDEO TUTORIALS (9 EXISTING STUDIO DEMOS) ────────────────
function renderVideosTab(el, containerId) {
    const activeVid = VIDEO_TUTORIALS.find(v => v.id === eduState.activeVideoId) || VIDEO_TUTORIALS[0];
    el.innerHTML = `
        <div style="display: grid; grid-template-columns: minmax(260px, 1fr) minmax(360px, 1.5fr); gap: 16px; align-items: start;">
            <div style="display: flex; flex-direction: column; gap: 6px; max-height: 440px; overflow-y: auto;">
                ${VIDEO_TUTORIALS.map(v => {
                    const on = v.id === activeVid.id;
                    return `<button type="button" class="edu-vid-btn" data-vid="${v.id}" style="text-align: left; padding: 10px 12px; border-radius: 8px; cursor: pointer; border: 1px solid ${on ? "var(--accent)" : "var(--border-color)"}; background: ${on ? "rgba(0,242,254,0.12)" : "rgba(255,255,255,0.02)"};">
                        <div style="font-size: 11.5px; font-weight: 800; color: ${on ? "var(--accent)" : "var(--text-primary)"};">${escapeHtml(v.title)}</div>
                        <div style="font-size: 10px; color: var(--text-muted); margin-top: 2px;">${v.level} · ${v.duration} narrated demo</div>
                    </button>`;
                }).join("")}
            </div>
            <div style="background: rgba(0,0,0,0.28); border: 1px solid var(--border-color); border-radius: 10px; padding: 14px;">
                <div style="font-size: 14px; font-weight: 800; color: var(--text-primary); margin-bottom: 4px;">${escapeHtml(activeVid.title)}</div>
                <p style="margin: 0 0 10px; font-size: 11.5px; color: var(--text-secondary);">${escapeHtml(activeVid.desc)}</p>
                <img src="${activeVid.webp}" alt="${escapeHtml(activeVid.title)}" style="width: 100%; max-height: 310px; object-fit: contain; border-radius: 8px; border: 1px solid var(--border-color); background: #050811; display: block; margin-bottom: 10px;">
                <audio controls src="${activeVid.mp3}" style="width: 100%; height: 34px;"></audio>
            </div>
        </div>
    `;
    el.querySelectorAll(".edu-vid-btn").forEach(b => b.addEventListener("click", () => {
        eduState.activeVideoId = b.dataset.vid;
        renderEducationCentre(containerId);
    }));
}

// ─── TAB 4: KNOWLEDGE ASSESSMENTS ─────────────────────────────────────────────
function renderQuizzesTab(el, containerId, progress) {
    const quiz = ASSESSMENT_QUIZZES[eduState.quizTrack] || ASSESSMENT_QUIZZES.beginner;
    const res = eduState.quizResult && eduState.quizResult.track === quiz.id ? eduState.quizResult : null;

    el.innerHTML = `
        <div style="display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 14px;">
            ${Object.values(ASSESSMENT_QUIZZES).map(q => {
                const on = eduState.quizTrack === q.id;
                const passed = (progress.passedQuizzes || []).includes(q.id);
                return `<button type="button" class="edu-quiz-track" data-qt="${q.id}" style="padding: 7px 14px; border-radius: 999px; font-size: 11.5px; font-weight: 800; cursor: pointer; border: 1.5px solid ${on ? "var(--accent)" : "var(--border-color)"}; background: ${on ? "rgba(0,242,254,0.14)" : "transparent"}; color: ${on ? "var(--accent)" : "var(--text-secondary)"};">
                    ${passed ? "✓ " : ""}${q.id.charAt(0).toUpperCase() + q.id.slice(1)} Assessment
                </button>`;
            }).join("")}
        </div>

        ${res ? `
            <div style="padding: 14px 16px; border-radius: 10px; margin-bottom: 14px; background: ${res.passed ? "rgba(16,185,129,0.14)" : "rgba(245,158,11,0.14)"}; border: 1px solid ${res.passed ? "#10b981" : "#f59e0b"};">
                <div style="font-size: 15px; font-weight: 800; color: ${res.passed ? "#34d399" : "#f59e0b"};">${res.passed ? "Assessment Passed!" : "Keep Practising"} — Score: ${res.scorePct}% (${res.correct}/${res.total})</div>
                <div style="font-size: 11px; color: var(--text-secondary); margin-top: 3px;">Review the question explanations below or retake the quiz at any time.</div>
            </div>
        ` : ""}

        <div style="display: flex; flex-direction: column; gap: 10px; margin-bottom: 14px;">
            ${quiz.questions.map((q, qi) => {
                const det = res?.details.find(d => d.id === q.id);
                return `<div style="background: rgba(0,0,0,0.22); border: 1px solid var(--border-color); border-radius: 9px; padding: 12px 14px;">
                    <div style="font-size: 12px; font-weight: 800; color: var(--text-primary); margin-bottom: 8px;">${qi + 1}. ${escapeHtml(q.prompt)}</div>
                    <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 6px;">
                        ${q.options.map((opt, oi) => {
                            const picked = Number(eduState.quizAnswers[q.id]) === oi;
                            return `<button type="button" class="edu-quiz-opt" data-qid="${q.id}" data-oi="${oi}" style="text-align:left; padding:8px 10px; border-radius:6px; font-size:11px; cursor:pointer; border:1px solid ${picked ? "var(--accent)" : "var(--border-color)"}; background:${picked ? "rgba(0,242,254,0.14)" : "rgba(255,255,255,0.02)"}; color:${picked ? "var(--accent)" : "var(--text-secondary)"}; font-weight:${picked ? "700" : "500"};">${escapeHtml(opt)}</button>`;
                        }).join("")}
                    </div>
                    ${det ? `<div style="margin-top: 7px; font-size: 11px; color: ${det.isCorrect ? "#34d399" : "#f87171"};">${det.isCorrect ? "✓ Correct — " : "✗ Review — "}${escapeHtml(det.explanation)}</div>` : ""}
                </div>`;
            }).join("")}
        </div>
        <button type="button" id="edu-submit-quiz" style="padding: 9px 20px; border-radius: 8px; font-size: 12px; font-weight: 800; border: none; cursor: pointer; background: linear-gradient(135deg, #10b981, #059669); color: #fff;">
            Grade Assessment
        </button>
    `;

    el.querySelectorAll(".edu-quiz-track").forEach(b => b.addEventListener("click", () => {
        eduState.quizTrack = b.dataset.qt;
        eduState.quizResult = null;
        renderEducationCentre(containerId);
    }));
    el.querySelectorAll(".edu-quiz-opt").forEach(b => b.addEventListener("click", () => {
        eduState.quizAnswers[b.dataset.qid] = Number(b.dataset.oi);
        renderEducationCentre(containerId);
    }));
    el.querySelector("#edu-submit-quiz")?.addEventListener("click", () => {
        eduState.quizResult = gradeAssessment(eduState.quizTrack, eduState.quizAnswers);
        if (eduState.quizResult.passed) {
            const p = readProgress();
            if (!p.passedQuizzes.includes(eduState.quizTrack)) {
                p.passedQuizzes.push(eduState.quizTrack);
                writeProgress(p);
            }
        }
        renderEducationCentre(containerId);
    });
}

// ─── TAB 5: EXAMPLE PORTFOLIOS ────────────────────────────────────────────────
function renderExamplePortfoliosTab(el, containerId) {
    el.innerHTML = `
        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(270px, 1fr)); gap: 14px;">
            ${EXAMPLE_PORTFOLIOS.map(ep => `
                <div style="background: rgba(0,0,0,0.24); border: 1px solid var(--border-color); border-top: 3px solid ${ep.color}; border-radius: 10px; padding: 16px; display: flex; flex-direction: column; gap: 10px;">
                    <div>
                        <span style="font-size: 9.5px; font-weight: 800; text-transform: uppercase; color: ${ep.color};">${ep.level} Blueprint</span>
                        <h4 style="margin: 3px 0 4px; font-size: 14px; font-weight: 800; color: var(--text-primary);">${escapeHtml(ep.name)}</h4>
                        <p style="margin: 0; font-size: 11px; color: var(--text-secondary); line-height: 1.45;">${escapeHtml(ep.objective)}</p>
                    </div>
                    <div style="display: flex; flex-direction: column; gap: 4px; border-top: 1px solid var(--border-color); padding-top: 8px; font-size: 11px;">
                        ${Object.entries(ep.allocations).map(([tk, w]) => `<div style="display:flex;justify-content:space-between;"><strong style="color:var(--accent);">${tk}</strong><span>${w}%</span></div>`).join("")}
                    </div>
                    <div style="font-size: 10.5px; color: var(--text-muted);">Est. TER: <strong>${ep.estTer}%</strong> · Est. Yield: <strong style="color:#f59e0b;">${ep.estYield}%</strong></div>
                    <button type="button" class="edu-load-ex-btn" data-exid="${ep.id}" style="margin-top: auto; width: 100%; padding: 8px; border-radius: 7px; font-size: 11.5px; font-weight: 800; border: none; cursor: pointer; background: ${ep.color}; color: #000;">
                        Load into Portfolio Builder &rarr;
                    </button>
                </div>
            `).join("")}
        </div>
    `;

    el.querySelectorAll(".edu-load-ex-btn").forEach(btn => btn.addEventListener("click", () => {
        const ep = EXAMPLE_PORTFOLIOS.find(x => x.id === btn.dataset.exid);
        if (!ep) return;
        state.customAllocations = { ...ep.allocations };
        saveCustomAllocations(ep.allocations);
        if (typeof window.switchTabTo === "function") window.switchTabTo("portfolios");
        else if (typeof window.activateTabAndPanel === "function") window.activateTabAndPanel("portfolios");
        setTimeout(() => {
            const customTab = document.querySelector('.portfolio-tab[data-portfolio="custom"], [data-portfolio="custom"]');
            if (customTab) customTab.click();
        }, 80);
    }));
}

// ─── TAB 6: SEARCHABLE FINANCIAL GLOSSARY (30 TERMS) ──────────────────────────
function renderGlossaryTab(el, containerId) {
    const q = eduState.glossarySearch.trim().toLowerCase();
    const cats = ["All", ...Array.from(new Set(EDUCATION_GLOSSARY.map(g => g.category)))];
    const filtered = EDUCATION_GLOSSARY.filter(g => {
        if (eduState.glossaryCategory !== "All" && g.category !== eduState.glossaryCategory) return false;
        if (!q) return true;
        return g.term.toLowerCase().includes(q) || g.definition.toLowerCase().includes(q) || g.formula.toLowerCase().includes(q);
    });

    el.innerHTML = `
        <div style="display: flex; gap: 10px; flex-wrap: wrap; margin-bottom: 12px;">
            <input type="text" id="edu-gloss-search" value="${escapeHtml(eduState.glossarySearch)}" placeholder="Search 30+ JSE ETF &amp; quant terms (e.g. XIRR, TER, HRP, Reg 28, LDT)..." style="flex: 1; min-width: 240px; padding: 8px 12px; border-radius: 7px; background: var(--bg-main); border: 1px solid var(--border-color); color: var(--text-primary); font-size: 12px;">
            <select id="edu-gloss-cat" style="padding: 8px 12px; border-radius: 7px; background: var(--bg-main); border: 1px solid var(--border-color); color: var(--text-primary); font-size: 11.5px;">
                ${cats.map(c => `<option value="${escapeHtml(c)}" ${eduState.glossaryCategory === c ? "selected" : ""}>${escapeHtml(c)}</option>`).join("")}
            </select>
        </div>
        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(290px, 1fr)); gap: 10px; max-height: 440px; overflow-y: auto;">
            ${filtered.map(g => `
                <div style="background: rgba(0,0,0,0.22); border: 1px solid var(--border-color); border-radius: 8px; padding: 12px;">
                    <div style="display: flex; justify-content: space-between; align-items: center; gap: 6px; margin-bottom: 4px;">
                        <strong style="font-size: 12px; color: var(--accent);">${escapeHtml(g.term)}</strong>
                        <span style="font-size: 9.5px; font-weight: 700; padding: 2px 7px; border-radius: 999px; background: rgba(255,255,255,0.06); color: var(--text-muted);">${escapeHtml(g.category)}</span>
                    </div>
                    <div style="font-family: monospace; font-size: 10px; color: #34d399; margin-bottom: 5px;">${escapeHtml(g.formula)}</div>
                    <div style="font-size: 11px; color: var(--text-secondary); line-height: 1.45;">${escapeHtml(g.definition)}</div>
                </div>
            `).join("")}
        </div>
    `;

    el.querySelector("#edu-gloss-search")?.addEventListener("input", (e) => {
        eduState.glossarySearch = e.target.value;
        const pos = e.target.selectionStart || eduState.glossarySearch.length;
        renderEducationCentre(containerId);
        const inp = document.getElementById("edu-gloss-search");
        if (inp) { inp.focus(); try { inp.setSelectionRange(pos, pos); } catch (_) {} }
    });
    el.querySelector("#edu-gloss-cat")?.addEventListener("change", (e) => {
        eduState.glossaryCategory = e.target.value;
        renderEducationCentre(containerId);
    });
}

// ─── TAB 7: DOWNLOADABLE LEARNING MATERIAL ────────────────────────────────────
function renderDownloadsTab(el, containerId) {
    const guides = [
        { id: "all", title: "Complete JSE ETF Investor Handbook (All 20 Lessons)", desc: "Printable A4 handbook covering Beginner, Intermediate, and Advanced Quant curricula with formulas and JSE examples.", btn: "Download Complete Handbook" },
        { id: "beginner", title: "Beginner JSE ETF Study Guide (6 Lessons)", desc: "ETFs, JSE mechanics, TER costs, dividends, risk/return, and offshore exposure.", btn: "Download Beginner Guide" },
        { id: "intermediate", title: "Intermediate Portfolio Construction Guide (6 Lessons)", desc: "ETF selection, diversification, asset allocation, currency risk, rebalancing, and benchmarks.", btn: "Download Intermediate Guide" },
        { id: "advanced", title: "Advanced Quantitative Methods Cheat Sheet (8 Lessons)", desc: "MPT, Efficient Frontier, Sharpe/Sortino, Black-Litterman, Risk Parity/HRP, Monte Carlo, Correlation & Factors.", btn: "Download Advanced Guide" }
    ];

    el.innerHTML = `
        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 12px;">
            ${guides.map(g => `
                <div style="background: rgba(0,0,0,0.22); border: 1px solid var(--border-color); border-radius: 10px; padding: 15px; display: flex; flex-direction: column; gap: 8px;">
                    <div style="font-size: 13px; font-weight: 800; color: var(--text-primary);">${escapeHtml(g.title)}</div>
                    <div style="font-size: 11px; color: var(--text-secondary); line-height: 1.45;">${escapeHtml(g.desc)}</div>
                    <button type="button" class="edu-dl-guide" data-track="${g.id}" style="margin-top: auto; padding: 8px 12px; border-radius: 7px; font-size: 11px; font-weight: 800; cursor: pointer; background: rgba(0,242,254,0.14); border: 1px solid rgba(0,242,254,0.35); color: var(--accent);">
                        ${escapeHtml(g.btn)} (.html / Print PDF)
                    </button>
                </div>
            `).join("")}
            <div style="background: rgba(0,0,0,0.22); border: 1px solid var(--border-color); border-radius: 10px; padding: 15px; display: flex; flex-direction: column; gap: 8px;">
                <div style="font-size: 13px; font-weight: 800; color: var(--text-primary);">Financial Glossary &amp; Formulas Reference (CSV)</div>
                <div style="font-size: 11px; color: var(--text-secondary); line-height: 1.45;">Spreadsheet-ready CSV export of all 30 JSE ETF &amp; quantitative glossary terms, formulas, and definitions.</div>
                <button type="button" id="edu-dl-gloss-csv" style="margin-top: auto; padding: 8px 12px; border-radius: 7px; font-size: 11px; font-weight: 800; cursor: pointer; background: rgba(16,185,129,0.14); border: 1px solid rgba(16,185,129,0.4); color: #34d399;">
                    Download Glossary CSV
                </button>
            </div>
            <div style="background: rgba(0,0,0,0.22); border: 1px solid var(--border-color); border-radius: 10px; padding: 15px; display: flex; flex-direction: column; gap: 8px;">
                <div style="font-size: 13px; font-weight: 800; color: var(--text-primary);">JSE ETF Analyzer Platform User Manual (PDF)</div>
                <div style="font-size: 11px; color: var(--text-secondary); line-height: 1.45;">Official 7-page illustrated PDF reference manual covering all platform tools and workflows.</div>
                <a href="/JSE_ETF_Analyzer_User_Manual.pdf" target="_blank" download="JSE_ETF_Analyzer_User_Manual.pdf" style="margin-top: auto; text-align: center; text-decoration: none; padding: 8px 12px; border-radius: 7px; font-size: 11px; font-weight: 800; background: rgba(168,85,247,0.16); border: 1px solid rgba(168,85,247,0.4); color: #c084fc;">
                    Download 7-Page PDF Manual
                </a>
            </div>
        </div>
    `;

    el.querySelectorAll(".edu-dl-guide").forEach(b => b.addEventListener("click", () => {
        const track = b.dataset.track;
        downloadFile(buildStudyGuideHtml(track), `JSE_ETF_Study_Guide_${track}.html`, "text/html;charset=utf-8");
        eduState.toast = `Downloaded ${track} study guide (open in browser to print/save as PDF).`;
        renderEducationCentre(containerId);
    }));
    el.querySelector("#edu-dl-gloss-csv")?.addEventListener("click", () => {
        downloadFile(buildGlossaryCsv(), "JSE_ETF_Financial_Glossary.csv", "text/csv;charset=utf-8");
        eduState.toast = "Downloaded 30-term Financial Glossary & Formulas CSV.";
        renderEducationCentre(containerId);
    });
}

if (typeof window !== "undefined") {
    window.renderEducationCentre = renderEducationCentre;
}
