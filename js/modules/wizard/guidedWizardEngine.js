/**
 * js/modules/wizard/guidedWizardEngine.js
 * Prompt 11 — Guided Investment & Portfolio Builder Wizard Quantitative Engine
 *
 * Pure ES module (zero DOM dependency — runs identically in browser & Node tests).
 * Connects directly to:
 *  - Central Data Repository / Canonical JSE ETF Universe
 *  - ETF Quality Score Engine
 *  - Portfolio Analytics & Calc Engines (CAGR, Volatility, Sharpe, Sortino, Max Drawdown)
 *  - Investment Simulator Engine (initial + monthly + future lump sums projection)
 */

import { getAllCanonicalEtfs, getCanonicalEtf } from "../../core/canonicalUniverse.js";
import {
    calculateDailyReturns,
    calculateVolatility,
    calculateSharpeRatio,
    calculateSortinoRatio,
    calculateDrawdowns,
    DEFAULT_SA_RISK_FREE_RATE
} from "../../core/calcEngine.js";
import { calculateEtfQualityScore } from "../etfQualityScore.js";
import { resolveUniverseEtfs } from "../tracker/portfolioAnalyticsEngine.js";
import { runInvestmentSimulation } from "../tracker/investmentSimulatorEngine.js";

export const WIZARD_DISCLAIMER =
    "Educational & Analytical Tool Notice: The Guided Investment Wizard constructs illustrative JSE ETF model portfolios based solely on your selected preferences and historical market data. Outputs are mathematical illustrations for educational research and DO NOT constitute personalised or regulated financial advice under the South African Financial Advisory and Intermediary Services (FAIS) Act (Act 37 of 2002). Past backtested returns do not guarantee future performance; consult an FSCA-licensed financial advisor and review each fund's Minimum Disclosure Document (MDD) before investing.";

// ─── STEP 1: INVESTMENT OBJECTIVES ────────────────────────────────────────────
export const WIZARD_OBJECTIVES = [
    {
        id: "capital_growth",
        title: "Capital Growth",
        icon: "trending-up",
        color: "#00f2fe",
        desc: "Grow wealth significantly over the long term primarily through South African and global equity ETFs.",
        whyItMatters: "Prioritising capital growth tilts allocations toward productive equity markets that historically outpace inflation over long periods."
    },
    {
        id: "retirement",
        title: "Retirement",
        icon: "shield",
        color: "#10b981",
        desc: "Build a durable, diversified retirement nest egg balancing equity compounding with Regulation 28-style stability.",
        whyItMatters: "Retirement investing balances growth during accumulation years with multi-asset diversification to cushion pre-retirement drawdowns."
    },
    {
        id: "passive_income",
        title: "Passive Income",
        icon: "coins",
        color: "#f59e0b",
        desc: "Generate regular quarterly cashflow from SA dividend equities, government bonds, and listed property REITs.",
        whyItMatters: "Income-focused portfolios emphasise higher distribution yields and predictable quarterly payout schedules."
    },
    {
        id: "capital_preservation",
        title: "Capital Preservation",
        icon: "lock",
        color: "#38bdf8",
        desc: "Protect purchasing power with lower drawdown risk using money-market, government bond, and defensive ETFs.",
        whyItMatters: "Preservation mandates minimise sharp equity volatility when capital may be needed within a shorter window."
    },
    {
        id: "inflation_protection",
        title: "Inflation Protection",
        icon: "flame",
        color: "#a855f7",
        desc: "Guard real Rand purchasing power through inflation-linked bonds (ILBs), gold bullion, and offshore equities.",
        whyItMatters: "South African CPI and Rand depreciation erode cash over time; real assets and offshore earnings provide natural hedges."
    },
    {
        id: "wealth_creation",
        title: "General Wealth Creation",
        icon: "sparkles",
        color: "#ec4899",
        desc: "Flexible all-weather ETF portfolio for building long-term discretionary or TFSA wealth with regular contributions.",
        whyItMatters: "A clean, low-cost multi-asset core lets you compound steadily and adjust contributions as life circumstances evolve."
    }
];

// ─── STEP 2: INVESTMENT HORIZONS ──────────────────────────────────────────────
export const WIZARD_HORIZONS = [
    { id: "lt3", label: "Less than 3 years", years: 2, equityCapPct: 35, desc: "Short-term goal — prioritises liquidity and drawdown protection." },
    { id: "3to5", label: "3–5 years", years: 4, equityCapPct: 55, desc: "Medium-short term — balanced blend of bonds, income, and core equities." },
    { id: "5to10", label: "5–10 years", years: 7, equityCapPct: 75, desc: "Medium-long term — sufficient runway to recover from typical market cycles." },
    { id: "10to20", label: "10–20 years", years: 15, equityCapPct: 90, desc: "Long-term horizon — compounding and global equity growth become dominant drivers." },
    { id: "gt20", label: "More than 20 years", years: 25, equityCapPct: 100, desc: "Multi-decade horizon — maximum capacity to ride through short-term volatility." }
];

// ─── STEP 4: 5-QUESTION RISK PROFILE QUESTIONNAIRE ────────────────────────────
export const RISK_QUESTIONS = [
    {
        id: "experience",
        title: "1. Investment Experience",
        prompt: "How familiar are you with investing in JSE ETFs, shares, or unit trusts?",
        options: [
            { value: 1, label: "Beginner — This is my first investment portfolio" },
            { value: 2, label: "Developing — I own a TFSA or a few ETFs/unit trusts" },
            { value: 3, label: "Intermediate — I understand asset classes, TERs, and diversification" },
            { value: 4, label: "Experienced — I actively track risk metrics, FX, and market cycles" }
        ]
    },
    {
        id: "loss_tolerance",
        title: "2. Tolerance for Temporary Losses",
        prompt: "What is the largest temporary 12-month decline you could tolerate on your portfolio without abandoning your plan?",
        options: [
            { value: 1, label: "Up to -5% (I prefer minimal fluctuations above all else)" },
            { value: 2, label: "Up to -12% (Modest dips are fine for steady real growth)" },
            { value: 3, label: "Up to -20% (Normal equity market corrections do not worry me)" },
            { value: 4, label: "Up to -30%+ (I accept steep swings in pursuit of maximum long-term return)" }
        ]
    },
    {
        id: "decline_reaction",
        title: "3. Reaction to Market Declines",
        prompt: "If your ETF portfolio suddenly dropped 15% during a JSE or global sell-off, what would you most likely do?",
        options: [
            { value: 1, label: "Sell everything into cash immediately to stop further losses" },
            { value: 2, label: "Sell part of the portfolio and move to safer bond/cash ETFs" },
            { value: 3, label: "Hold steady and continue my scheduled monthly contributions" },
            { value: 4, label: "Treat the drop as a discount and invest additional capital" }
        ]
    },
    {
        id: "income_requirement",
        title: "4. Income Requirements",
        prompt: "How much do you rely on regular cash distributions from this portfolio right now?",
        options: [
            { value: 1, label: "High — I need dependable quarterly income right away" },
            { value: 2, label: "Moderate — I like steady dividend payouts alongside modest growth" },
            { value: 3, label: "Low — I plan to reinvest most dividends automatically (DRIP)" },
            { value: 4, label: "None — I want 100% long-term compounding and will reinvest all payouts" }
        ]
    },
    {
        id: "horizon_comfort",
        title: "5. Investment Time Horizon Comfort",
        prompt: "How certain are you that you will not need to withdraw the bulk of this capital early?",
        options: [
            { value: 1, label: "Uncertain — I may need access to these funds within 1–2 years" },
            { value: 2, label: "Somewhat certain — Unlikely to withdraw for 3–5 years" },
            { value: 3, label: "Very certain — Committed for 5–10+ years with a separate emergency fund" },
            { value: 4, label: "Locked-in long term — Dedicated 10–20+ year wealth / retirement capital" }
        ]
    }
];

export const STEP_EXPLANATIONS = {
    1: "Your investment objective anchors every quantitative trade-off between growth, income stability, and inflation protection.",
    2: "Investment horizon determines how much market volatility you can comfortably ride through before needing your capital.",
    3: "Combining your starting capital, recurring monthly debit order, and optional future lump sums models real South African wealth compounding.",
    4: "A structured risk profile aligns portfolio drawdown characteristics with both your financial capacity and emotional comfort during sell-offs.",
    5: "Your preferences control the SA vs offshore Rand-hedge balance, income vs growth tilt, low-cost TER screening, and maximum number of ETFs.",
    6: "We connect directly to the live JSE ETF database and Quality Score engine to assemble three distinct model portfolios tailored to your inputs.",
    7: "Comparing expected return, historical risk, TER cost drag, diversification, and dividend income reveals the trade-offs of each model.",
    8: "Each proposed portfolio is automatically backtested against actual historical JSE EOD closing prices alongside the FTSE/JSE Top 40.",
    9: "Save your preferred portfolio directly into Portfolio Builder to refine weights, run Stress Tests, or track real trades in Portfolio Tracker."
};

function round(v, d = 2) {
    if (!Number.isFinite(v)) return 0;
    const f = Math.pow(10, d);
    return Math.round(v * f) / f;
}

function getPriceNum(p) {
    if (typeof p === "number") return p;
    if (p && typeof p === "object") return Number(p.close ?? p.price ?? p.value ?? NaN);
    return NaN;
}

/**
 * Scores the 5-question risk questionnaire into a 0–100 score and Conservative / Balanced / Growth band.
 */
export function scoreRiskProfile(answers = {}, horizonId = "5to10") {
    const vals = RISK_QUESTIONS.map(q => {
        const raw = Number(answers[q.id]);
        return Number.isFinite(raw) && raw >= 1 && raw <= 4 ? raw : 2.5;
    });
    const sum = vals.reduce((a, b) => a + b, 0); // 5..20
    let score = Math.round(((sum - 5) / 15) * 100);

    // Guardrail: short horizons gently cap risk score for educational prudence
    if (horizonId === "lt3") score = Math.min(score, 42);
    else if (horizonId === "3to5") score = Math.min(score, 68);

    let profileKey = "balanced";
    let label = "Balanced";
    let summary = "You value a measured balance between long-term capital growth and downside protection across market cycles.";
    if (score < 40) {
        profileKey = "conservative";
        label = "Conservative";
        summary = "You prioritise capital preservation, predictable income, and lower drawdowns over chasing maximum equity returns.";
    } else if (score >= 68) {
        profileKey = "growth";
        label = "Growth";
        summary = "You have the time horizon and drawdown resilience to favour equity-led compounding across SA and global markets.";
    }

    return { score, profileKey, label, summary };
}

// ─── STEP 6: QUANTITATIVE PORTFOLIO CONSTRUCTION ──────────────────────────────
// Curated liquid JSE sleeves mapped to real JSE ETFs (ranked by TER & Quality Score)
const SLEEVE_CANDIDATES = {
    sa_equity: [
        { ticker: "STX40", lowCostRank: 1, incomeTilt: false },
        { ticker: "CTOP50", lowCostRank: 2, incomeTilt: false },
        { ticker: "STXCAP", lowCostRank: 3, incomeTilt: false },
        { ticker: "STXDIV", lowCostRank: 4, incomeTilt: true }
    ],
    global_equity: [
        { ticker: "STXWDM", lowCostRank: 1, usdHeavy: false },
        { ticker: "SYG500", lowCostRank: 2, usdHeavy: true },
        { ticker: "STX500", lowCostRank: 3, usdHeavy: true },
        { ticker: "STXEMG", lowCostRank: 4, usdHeavy: false }
    ],
    sa_bonds: [
        { ticker: "STXGVI", lowCostRank: 1, ilb: false },
        { ticker: "STXILB", lowCostRank: 2, ilb: true },
        { ticker: "STXTRA", lowCostRank: 3, ilb: false }
    ],
    sa_income: [
        { ticker: "STXDIV", lowCostRank: 1 },
        { ticker: "STXPRO", lowCostRank: 2 },
        { ticker: "CSPROP", lowCostRank: 3 }
    ],
    gold_hedge: [
        { ticker: "GLD", lowCostRank: 1 },
        { ticker: "ETFGLD", lowCostRank: 2 }
    ]
};

function resolveEtfMetrics(ticker, catalog) {
    const up = String(ticker || "").toUpperCase();
    const live = (catalog || []).find(e => String(e.ticker || "").toUpperCase() === up);
    const canon = getCanonicalEtf(up);
    const hist = (Array.isArray(live?.history) && live.history.length >= 20) ? live.history : (canon?.history || []);
    const prices = hist.map(getPriceNum).filter(v => Number.isFinite(v) && v > 0);
    const ac = live?.assetClass || canon?.assetClass || "SA Equity";
    const ter = Number.isFinite(Number(live?.ter ?? canon?.ter)) ? Number(live?.ter ?? canon?.ter) : 0.30;
    const divYield = Number(live?.dividendYield ?? live?.yield ?? canon?.dividendYield ?? 2.8) || 0;

    const rawR250 = Number(live?.r250);
    const canonR1y = canon?.performance?.return1y != null ? Number(canon.performance.return1y) * 100 : NaN;
    let cagrPct = (Number.isFinite(rawR250) && Math.abs(rawR250) > 0.01) ? rawR250 : (Number.isFinite(canonR1y) ? canonR1y : 11.5);
    let volPct = Number.isFinite(Number(live?.volatility)) && Number(live?.volatility) > 0.5
        ? Number(live.volatility)
        : (canon?.riskMetrics?.volatility != null ? Number(canon.riskMetrics.volatility) * 100 : 15.0);
    let maxDdPct = canon?.riskMetrics?.maxDrawdown != null ? Number(canon.riskMetrics.maxDrawdown) * 100 : -14.0;

    if (prices.length >= 30) {
        const daily = calculateDailyReturns(prices);
        const yrs = Math.max(0.12, (prices.length - 1) / 252);
        const c = (prices[0] > 0 && prices[prices.length - 1] > 0) ? (Math.pow(prices[prices.length - 1] / prices[0], 1 / yrs) - 1) : NaN;
        const v = calculateVolatility(daily);
        const dd = calculateDrawdowns(prices);
        if (Number.isFinite(c) && Math.abs(c) < 2.0) cagrPct = round(c * 100, 2);
        if (Number.isFinite(v) && v > 0.005 && v < 1.5) volPct = round(v * 100, 2);
        if (dd && Number.isFinite(dd.maxDrawdown)) maxDdPct = round(dd.maxDrawdown * 100, 2);
    }

    const q = calculateEtfQualityScore({ ...(canon || {}), ...(live || {}), ticker: up, assetClass: ac, ter, dividendYield: divYield, volatility: volPct, r250: cagrPct });

    return {
        ticker: up,
        name: live?.name || canon?.fundName || up,
        issuer: live?.issuer || canon?.issuer || "JSE Listed",
        assetClass: ac,
        ter: round(ter, 2),
        dividendYield: round(divYield, 2),
        cagrPct: round(cagrPct, 2),
        volPct: round(volPct, 2),
        maxDdPct: round(maxDdPct, 2),
        qualityScore: round(q?.totalScore ?? 76, 1),
        isOffshore: String(ac).toLowerCase().includes("global") || up.includes("500") || up.includes("WDM") || up.includes("NDQ") || up === "STXEMG",
        prices
    };
}

function pickBestFromSleeve(sleeveList, catalog, { preferLowCost = true, filterFn = null, exclude = new Set() } = {}) {
    const scored = sleeveList
        .filter(item => !exclude.has(item.ticker) && (!filterFn || filterFn(item)))
        .map(item => {
            const m = resolveEtfMetrics(item.ticker, catalog);
            const costBonus = preferLowCost ? (1.0 - Math.min(1.0, m.ter)) * 40 : 0;
            return { ...item, metrics: m, score: m.qualityScore + costBonus };
        })
        .sort((a, b) => b.score - a.score);
    return scored[0] || { ticker: sleeveList[0].ticker, metrics: resolveEtfMetrics(sleeveList[0].ticker, catalog) };
}

function normalizeAndCapAllocations(rawMap, maxEtfs = 5) {
    const entries = Object.entries(rawMap)
        .filter(([k, v]) => k && Number(v) > 0)
        .sort((a, b) => b[1] - a[1])
        .slice(0, Math.max(2, Math.min(8, Number(maxEtfs) || 5)));
    const total = entries.reduce((s, [, v]) => s + v, 0) || 100;
    const out = {};
    let running = 0;
    entries.forEach(([k, v], idx) => {
        if (idx === entries.length - 1) {
            out[k] = round(Math.max(1, 100 - running), 1);
        } else {
            const w = Math.round((v / total) * 100);
            out[k] = w;
            running += w;
        }
    });
    return out;
}

/**
 * Generates Conservative, Balanced, and Growth model portfolios tailored to all wizard inputs,
 * along with comparison metrics, projected horizon wealth, and historical backtest curves.
 */
export function constructGuidedPortfolios(inputs = {}, providedEtfs = null) {
    const catalog = resolveUniverseEtfs(providedEtfs);
    const objective = inputs.objective || "wealth_creation";
    const horizonObj = WIZARD_HORIZONS.find(h => h.id === inputs.horizon) || WIZARD_HORIZONS[2];
    const riskProfile = scoreRiskProfile(inputs.riskAnswers || {}, horizonObj.id);
    const prefs = {
        saOffshoreSplit: inputs.saOffshoreSplit || "balanced_reg28", // sa_focused | balanced_reg28 | global_tilt | offshore_heavy
        incomeVsGrowth: inputs.incomeVsGrowth || (objective === "passive_income" ? "income_first" : "balanced"),
        preferLowCost: inputs.preferLowCost !== false,
        maxEtfs: Math.max(3, Math.min(8, Number(inputs.maxEtfs) || 5)),
        currencyPreference: inputs.currencyPreference || "balanced_fx" // zar_core | balanced_fx | rand_hedge_usd | multi_currency_gold
    };

    const initialInvestment = Math.max(1000, Number(inputs.initialInvestment) || 50000);
    const monthlyContribution = Math.max(0, Number(inputs.monthlyContribution) || 3000);
    const futureLumpSums = Array.isArray(inputs.futureLumpSums) ? inputs.futureLumpSums : [];

    // Choose representative ETFs per sleeve respecting low-cost, income, and currency preferences
    const used = new Set();
    const saCore = pickBestFromSleeve(SLEEVE_CANDIDATES.sa_equity, catalog, {
        preferLowCost: prefs.preferLowCost,
        filterFn: prefs.incomeVsGrowth === "income_first" ? (x => x.incomeTilt) : (x => !x.incomeTilt)
    });
    used.add(saCore.ticker);

    const globalCore = pickBestFromSleeve(SLEEVE_CANDIDATES.global_equity, catalog, {
        preferLowCost: prefs.preferLowCost,
        filterFn: prefs.currencyPreference === "rand_hedge_usd" ? (x => x.usdHeavy) : null,
        exclude: used
    });
    used.add(globalCore.ticker);

    const bondCore = pickBestFromSleeve(SLEEVE_CANDIDATES.sa_bonds, catalog, {
        preferLowCost: prefs.preferLowCost,
        filterFn: objective === "inflation_protection" ? (x => x.ilb) : (x => !x.ilb),
        exclude: used
    });
    used.add(bondCore.ticker);

    const secondaryBond = pickBestFromSleeve(SLEEVE_CANDIDATES.sa_bonds, catalog, {
        preferLowCost: prefs.preferLowCost,
        exclude: used
    });
    used.add(secondaryBond.ticker);

    const incomeSleeve = pickBestFromSleeve(SLEEVE_CANDIDATES.sa_income, catalog, {
        preferLowCost: prefs.preferLowCost,
        exclude: used
    });
    used.add(incomeSleeve.ticker);

    const secondGlobal = pickBestFromSleeve(SLEEVE_CANDIDATES.global_equity, catalog, {
        preferLowCost: prefs.preferLowCost,
        exclude: used
    });
    used.add(secondGlobal.ticker);

    const goldSleeve = pickBestFromSleeve(SLEEVE_CANDIDATES.gold_hedge, catalog, {
        preferLowCost: prefs.preferLowCost,
        exclude: used
    });

    // Offshore equity share multiplier from preference
    const offshoreRatio = prefs.saOffshoreSplit === "sa_focused" ? 0.30
        : prefs.saOffshoreSplit === "balanced_reg28" ? 0.45
        : prefs.saOffshoreSplit === "global_tilt" ? 0.62
        : 0.75;

    const wantGold = prefs.currencyPreference === "multi_currency_gold" || objective === "inflation_protection";
    const goldW = wantGold ? 10 : 5;
    const wantIncomeBoost = prefs.incomeVsGrowth === "income_first" || objective === "passive_income";

    // Build 3 distinct portfolios: Conservative, Balanced, Growth
    const buildAlloc = (tier) => {
        const raw = {};
        if (tier === "conservative") {
            const eqBudget = wantIncomeBoost ? 25 : 30;
            const globW = Math.round(eqBudget * Math.min(0.45, offshoreRatio));
            const saW = eqBudget - globW;
            raw[bondCore.ticker] = 35;
            raw[secondaryBond.ticker] = 20;
            raw[saCore.ticker] = saW;
            raw[globalCore.ticker] = globW;
            raw[incomeSleeve.ticker] = wantIncomeBoost ? 15 : 10;
            if (wantGold) raw[goldSleeve.ticker] = goldW;
        } else if (tier === "balanced") {
            const eqBudget = wantIncomeBoost ? 55 : 65;
            const globW = Math.round(eqBudget * offshoreRatio);
            const saW = eqBudget - globW;
            raw[globalCore.ticker] = globW;
            raw[saCore.ticker] = saW;
            raw[bondCore.ticker] = wantIncomeBoost ? 25 : 20;
            raw[incomeSleeve.ticker] = wantIncomeBoost ? 15 : 10;
            raw[goldSleeve.ticker] = goldW;
        } else {
            // Growth
            const eqBudget = wantIncomeBoost ? 75 : 85;
            const globW = Math.round(eqBudget * Math.min(0.80, offshoreRatio + 0.10));
            const saW = eqBudget - globW;
            raw[globalCore.ticker] = Math.round(globW * 0.68);
            raw[secondGlobal.ticker] = globW - raw[globalCore.ticker];
            raw[saCore.ticker] = saW;
            raw[bondCore.ticker] = wantIncomeBoost ? 15 : 10;
            if (wantIncomeBoost) raw[incomeSleeve.ticker] = 10;
            else raw[goldSleeve.ticker] = goldW;
        }
        return normalizeAndCapAllocations(raw, prefs.maxEtfs);
    };

    const tiers = [
        {
            id: "conservative",
            name: "Conservative Portfolio",
            badge: "Capital Preservation & Steady Income",
            color: "#38bdf8",
            rationale: "Anchored in SA government/inflation-linked bonds and defensive dividend ETFs to dampen drawdowns while preserving real purchasing power.",
            allocations: buildAlloc("conservative")
        },
        {
            id: "balanced",
            name: "Balanced Portfolio",
            badge: "Diversified Core Growth & Resilience",
            color: "#10b981",
            rationale: "Combines global and South African equity index trackers with a bond & income stabiliser for all-weather compounding.",
            allocations: buildAlloc("balanced")
        },
        {
            id: "growth",
            name: "Growth Portfolio",
            badge: "Long-Term Equity Compounding",
            color: "#00f2fe",
            rationale: "Equity-led portfolio harnessing broad offshore and JSE blue-chip trackers to maximise long-term wealth creation.",
            allocations: buildAlloc("growth")
        }
    ];

    const portfolios = tiers.map(t => {
        const holdings = Object.entries(t.allocations).map(([tk, w]) => {
            const m = resolveEtfMetrics(tk, catalog);
            return { ...m, weightPct: w };
        });
        const expectedReturnPct = round(holdings.reduce((s, h) => s + (h.weightPct / 100) * h.cagrPct, 0), 2);
        const rawVol = holdings.reduce((s, h) => s + (h.weightPct / 100) * h.volPct, 0);
        const expectedVolPct = round(rawVol * 0.84, 2);
        const weightedTerPct = round(holdings.reduce((s, h) => s + (h.weightPct / 100) * h.ter, 0), 2);
        const dividendYieldPct = round(holdings.reduce((s, h) => s + (h.weightPct / 100) * h.dividendYield, 0), 2);
        const offshorePct = round(holdings.filter(h => h.isOffshore).reduce((s, h) => s + h.weightPct, 0), 1);
        const avgQualityScore = round(holdings.reduce((s, h) => s + (h.weightPct / 100) * h.qualityScore, 0), 1);
        const sharpeRatio = expectedVolPct > 0 ? round((expectedReturnPct - DEFAULT_SA_RISK_FREE_RATE * 100) / expectedVolPct, 2) : 0;
        const maxDrawdownPct = round(holdings.reduce((s, h) => s + (h.weightPct / 100) * h.maxDdPct, 0) * 0.85, 2);

        // Diversification score (0-100 based on HHI + asset class breadth + offshore balance)
        const hhi = holdings.reduce((s, h) => s + Math.pow(h.weightPct / 100, 2), 0);
        const effectiveN = hhi > 0 ? round(1 / hhi, 2) : holdings.length;
        const uniqueAssetClasses = new Set(holdings.map(h => h.assetClass)).size;
        const diversificationScore = Math.min(98, Math.round(45 + effectiveN * 7 + uniqueAssetClasses * 7));

        // Project horizon wealth via Investment Simulator Engine
        const sim = runInvestmentSimulation({
            startingValue: 0,
            lumpSumToday: initialInvestment,
            monthlyContribution,
            extraMonthlyBoost: 0,
            annualStepUpPct: 0,
            onceOffInjections: futureLumpSums,
            reinvestDistributions: prefs.incomeVsGrowth !== "income_first",
            rebalanceAnnually: true,
            allocations: t.allocations,
            horizonYears: horizonObj.years,
            etfUniverse: catalog
        });

        const estAnnualIncomeZar = round((initialInvestment * dividendYieldPct) / 100, 2);

        return {
            ...t,
            isProfileMatch: t.id === riskProfile.profileKey,
            holdings,
            metrics: {
                expectedReturnPct,
                expectedVolPct,
                sharpeRatio,
                maxDrawdownPct,
                weightedTerPct,
                annualFeeZar: round((initialInvestment * weightedTerPct) / 100, 2),
                dividendYieldPct,
                estAnnualIncomeZar,
                estMonthlyIncomeZar: round(estAnnualIncomeZar / 12, 2),
                offshorePct,
                saPct: round(100 - offshorePct, 1),
                diversificationScore,
                effectiveN,
                avgQualityScore,
                projectedHorizonWealth: sim.summary.terminalTotalWealth,
                totalContributedAtHorizon: sim.summary.totalContributed,
                projectedAnnualDividendsAtHorizon: sim.summary.annualDividendsAtHorizon
            }
        };
    });

    // Step 8: Automatic Historical Backtest of all 3 proposed portfolios + JSE Top 40 benchmark
    const backtest = backtestProposedPortfolios(portfolios, catalog, initialInvestment);

    return {
        inputs: {
            objective,
            horizon: horizonObj,
            initialInvestment,
            monthlyContribution,
            futureLumpSums,
            preferences: prefs
        },
        riskProfile,
        portfolios,
        backtest,
        disclaimer: WIZARD_DISCLAIMER
    };
}

// ─── STEP 8: AUTOMATED HISTORICAL BACKTEST ENGINE ─────────────────────────────
export function backtestProposedPortfolios(portfolios, catalog, initialCapital = 100000) {
    const startVal = Math.max(1000, Number(initialCapital) || 100000);
    const benchEtf = resolveEtfMetrics("STX40", catalog);

    // Determine common historical series length (up to 756 trading days ~3Y, sampled to 36 monthly checkpoints)
    const checkpoints = 36;
    const labels = Array.from({ length: checkpoints + 1 }, (_, i) => {
        if (i === 0) return "Start (-3Y)";
        if (i === checkpoints) return "Latest";
        return `M${i}`;
    });

    const sampleNormalizedSeries = (prices, fallbackAnnualPct) => {
        if (Array.isArray(prices) && prices.length >= 60) {
            const windowLen = Math.min(prices.length, 756);
            const slice = prices.slice(prices.length - windowLen);
            const p0 = slice[0];
            if (p0 > 0) {
                return Array.from({ length: checkpoints + 1 }, (_, i) => {
                    const idx = Math.min(slice.length - 1, Math.round((i / checkpoints) * (slice.length - 1)));
                    return slice[idx] / p0;
                });
            }
        }
        // Smooth fallback only if an ETF has insufficient EOD history
        const r = (fallbackAnnualPct || 10) / 100;
        return Array.from({ length: checkpoints + 1 }, (_, i) => Math.pow(1 + r, (i / checkpoints) * 3));
    };

    const benchMultipliers = sampleNormalizedSeries(benchEtf.prices, benchEtf.cagrPct);
    const benchCurve = benchMultipliers.map(m => round(startVal * m, 2));

    const results = portfolios.map(p => {
        const weightedCurve = Array(checkpoints + 1).fill(0);
        p.holdings.forEach(h => {
            const mults = sampleNormalizedSeries(h.prices, h.cagrPct);
            const w = h.weightPct / 100;
            for (let i = 0; i <= checkpoints; i++) {
                weightedCurve[i] += startVal * w * mults[i];
            }
        });

        const curve = weightedCurve.map(v => round(v, 2));
        const endVal = curve[curve.length - 1];
        const totalReturnPct = round(((endVal / startVal) - 1) * 100, 2);
        const cagrPct = endVal > 0 ? round((Math.pow(endVal / startVal, 1 / 3) - 1) * 100, 2) : 0;

        // Monthly returns for volatility, Sharpe, Sortino & max drawdown
        const mRets = [];
        let peak = curve[0];
        let maxDd = 0;
        for (let i = 1; i < curve.length; i++) {
            if (curve[i - 1] > 0) mRets.push((curve[i] - curve[i - 1]) / curve[i - 1]);
            if (curve[i] > peak) peak = curve[i];
            const dd = peak > 0 ? ((curve[i] - peak) / peak) * 100 : 0;
            if (dd < maxDd) maxDd = dd;
        }
        const mean = mRets.reduce((s, r) => s + r, 0) / Math.max(1, mRets.length);
        const variance = mRets.reduce((s, r) => s + Math.pow(r - mean, 2), 0) / Math.max(1, mRets.length - 1);
        const volPct = round(Math.sqrt(variance) * Math.sqrt(12) * 100, 2);
        const sharpe = volPct > 0.2 ? round((cagrPct - DEFAULT_SA_RISK_FREE_RATE * 100) / volPct, 2) : 0;

        return {
            id: p.id,
            name: p.name,
            color: p.color,
            startValue: startVal,
            endValue: endVal,
            totalReturnPct,
            cagrPct,
            volPct,
            sharpe,
            maxDrawdownPct: round(maxDd, 2),
            curve
        };
    });

    const benchEnd = benchCurve[benchCurve.length - 1];
    return {
        windowLabel: "Trailing 3-Year Historical EOD Backtest",
        initialCapital: startVal,
        labels,
        benchmark: {
            name: "FTSE/JSE Top 40 (STX40)",
            endValue: benchEnd,
            totalReturnPct: round(((benchEnd / startVal) - 1) * 100, 2),
            cagrPct: benchEnd > 0 ? round((Math.pow(benchEnd / startVal, 1 / 3) - 1) * 100, 2) : 0,
            curve: benchCurve
        },
        portfolios: results
    };
}
