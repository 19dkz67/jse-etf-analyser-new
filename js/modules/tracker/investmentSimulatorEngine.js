/**
 * js/modules/tracker/investmentSimulatorEngine.js
 * Prompt 09 — Interactive What-If Investment Simulator & Contributions Engine.
 *
 * Models all 6 required What-If levers with asset-level return, yield, TER,
 * annual rebalancing vs buy-and-hold drift, and baseline comparison:
 *  1. Investing a lump sum today
 *  2. Investing monthly (recurring contributions)
 *  3. Increasing monthly contributions (annual escalation % + immediate boost)
 *  4. Reinvesting distributions (DRIP) vs withdrawing cash distributions
 *  5. Changing ETF allocations
 *  6. Rebalancing annually vs allowing portfolio weight drift
 *  + Scheduled once-off future investments (Prompt 09 §4)
 */

import { getAllCanonicalEtfs, getCanonicalEtf } from "../../core/canonicalUniverse.js";

function round(v, d = 2) {
    if (!Number.isFinite(v)) return 0;
    const f = Math.pow(10, d);
    return Math.round(v * f) / f;
}

function getAssetAssumptions(ticker, universe) {
    const up = String(ticker || "").toUpperCase();
    const live = (universe || []).find(e => String(e.ticker || "").toUpperCase() === up);
    const canon = getCanonicalEtf(up);
    const ac = String(live?.assetClass || canon?.assetClass || "SA Equity").toLowerCase();
    const ter = Number.isFinite(Number(live?.ter ?? canon?.ter)) ? Number(live?.ter ?? canon?.ter) : 0.35;

    // Derive sensible long-term nominal ZAR expected total return & yield per asset class
    let expectedTotalReturnPct = 11.5;
    let yieldPct = Number(live?.dividendYield ?? live?.yield ?? canon?.dividendYield ?? 0);

    if (ac.includes("global") || up.includes("500") || up.includes("WDM") || up.includes("NDQ")) {
        expectedTotalReturnPct = up.includes("NDQ") ? 15.0 : (up.includes("500") ? 13.8 : 13.0);
        if (!yieldPct) yieldPct = 1.3;
    } else if (ac.includes("fixed") || ac.includes("bond") || ac.includes("cash") || up.includes("GOV") || up.includes("GVI") || up.includes("ILB") || up.includes("TRA")) {
        expectedTotalReturnPct = up.includes("TRA") ? 7.8 : 9.4;
        if (!yieldPct) yieldPct = up.includes("TRA") ? 7.5 : 8.5;
    } else if (ac.includes("property") || ac.includes("real estate") || up.includes("PRO")) {
        expectedTotalReturnPct = 10.6;
        if (!yieldPct) yieldPct = 7.8;
    } else if (ac.includes("commod") || up.includes("GLD") || up.includes("PLT")) {
        expectedTotalReturnPct = 10.0;
        yieldPct = 0.0;
    } else {
        // SA Equity
        expectedTotalReturnPct = up.includes("DIV") ? 11.2 : 11.8;
        if (!yieldPct) yieldPct = up.includes("DIV") ? 5.2 : 3.6;
    }

    // Clamp yield below total return so price growth stays realistic
    yieldPct = Math.max(0, Math.min(yieldPct, expectedTotalReturnPct - 0.3));
    const priceGrowthPct = Math.max(0, expectedTotalReturnPct - yieldPct);

    return {
        ticker: up,
        name: live?.name || canon?.fundName || up,
        assetClass: live?.assetClass || canon?.assetClass || "SA Equity",
        expectedTotalReturnPct: round(expectedTotalReturnPct, 2),
        yieldPct: round(yieldPct, 2),
        priceGrowthPct: round(priceGrowthPct, 2),
        terPct: round(ter, 2)
    };
}

function normalizeWeights(allocations) {
    const entries = Object.entries(allocations || {})
        .map(([k, v]) => [String(k).toUpperCase().trim(), Math.max(0, Number(v) || 0)])
        .filter(([k, v]) => k && v > 0);
    if (entries.length === 0) {
        return { STX40: 0.4, STXWDM: 0.4, STXGVI: 0.2 };
    }
    const sum = entries.reduce((s, [, v]) => s + v, 0);
    const out = {};
    entries.forEach(([k, v]) => { out[k] = v / sum; });
    return out;
}

/**
 * Simulates a single multi-asset path month-by-month with explicit asset sleeves so
 * annual rebalancing vs buy-and-hold weight drift is accurately modeled.
 */
function simulatePath({
    startingValue = 0,
    lumpSumToday = 0,
    monthlyContribution = 0,
    extraMonthlyBoost = 0,
    annualStepUpPct = 0,
    onceOffInjections = [],
    reinvestDistributions = true,
    rebalanceAnnually = true,
    rebalanceCostPct = 0.15,
    allocations = {},
    horizonYears = 10,
    etfUniverse = []
}) {
    const weights = normalizeWeights(allocations);
    const tickers = Object.keys(weights);
    const assets = {};
    tickers.forEach(tk => { assets[tk] = getAssetAssumptions(tk, etfUniverse); });

    const initialTotal = Math.max(0, Number(startingValue) || 0) + Math.max(0, Number(lumpSumToday) || 0);
    const sleeves = {};
    tickers.forEach(tk => { sleeves[tk] = initialTotal * weights[tk]; });

    let totalContributed = initialTotal;
    let totalDividendsGenerated = 0;
    let withdrawnDividends = 0;
    let totalFeesPaidZar = 0;
    let rebalanceEventsCount = 0;

    const totalMonths = Math.max(1, Math.min(360, Math.round(horizonYears * 12)));
    const baseMonthly = Math.max(0, Number(monthlyContribution) || 0) + Math.max(0, Number(extraMonthlyBoost) || 0);

    // Pre-index once-off injections by month index (1..totalMonths)
    const injectionByMonth = new Map();
    (onceOffInjections || []).forEach(inj => {
        const amt = Math.max(0, Number(inj?.amount) || 0);
        if (amt <= 0) return;
        const yr = Math.max(1, Number(inj.year) || 1);
        const mo = Math.max(1, Math.min(12, Number(inj.month) || 1));
        const mIdx = (yr - 1) * 12 + mo;
        injectionByMonth.set(mIdx, (injectionByMonth.get(mIdx) || 0) + amt);
    });

    const yearlyPoints = [{
        year: 0,
        portfolioValue: round(initialTotal, 2),
        totalWealth: round(initialTotal, 2),
        totalContributed: round(totalContributed, 2),
        annualDividends: 0,
        cumulativeDividends: 0,
        withdrawnDividends: 0,
        monthlyContributionRate: round(baseMonthly, 2),
        maxDriftPct: 0,
        weights: Object.fromEntries(tickers.map(tk => [tk, round(weights[tk] * 100, 1)]))
    }];

    let annualDivAcc = 0;

    for (let m = 1; m <= totalMonths; m++) {
        const yearIdx = Math.floor((m - 1) / 12);
        const escalatedMonthly = baseMonthly * Math.pow(1 + (Math.max(0, Number(annualStepUpPct) || 0) / 100), yearIdx);
        const onceOff = injectionByMonth.get(m) || 0;
        const inflow = escalatedMonthly + onceOff;

        if (inflow > 0) {
            tickers.forEach(tk => { sleeves[tk] += inflow * weights[tk]; });
            totalContributed += inflow;
        }

        // Monthly compounding per asset sleeve: price growth + dividend yield - TER drag
        for (const tk of tickers) {
            const a = assets[tk];
            const monthlyPriceRate = Math.pow(1 + a.priceGrowthPct / 100, 1 / 12) - 1;
            const monthlyDivRate = (a.yieldPct / 100) / 12;
            const monthlyTerRate = (a.terPct / 100) / 12;

            const sleeveStart = sleeves[tk];
            const terFee = sleeveStart * monthlyTerRate;
            totalFeesPaidZar += terFee;

            const divPayout = sleeveStart * monthlyDivRate;
            totalDividendsGenerated += divPayout;
            annualDivAcc += divPayout;

            sleeves[tk] = Math.max(0, sleeveStart * (1 + monthlyPriceRate) - terFee);
            if (reinvestDistributions) {
                sleeves[tk] += divPayout;
            } else {
                withdrawnDividends += divPayout;
            }
        }

        // Annual rebalancing check (at end of each 12-month cycle)
        if (m % 12 === 0) {
            let portVal = tickers.reduce((s, tk) => s + sleeves[tk], 0);
            let maxDrift = 0;
            if (portVal > 0) {
                tickers.forEach(tk => {
                    const drift = Math.abs((sleeves[tk] / portVal) - weights[tk]) * 100;
                    if (drift > maxDrift) maxDrift = drift;
                });
            }

            if (rebalanceAnnually && portVal > 0 && maxDrift > 0.5) {
                let turnover = 0;
                tickers.forEach(tk => {
                    const targetVal = portVal * weights[tk];
                    turnover += Math.abs(targetVal - sleeves[tk]);
                });
                const rebalCost = (turnover / 2) * (rebalanceCostPct / 100);
                totalFeesPaidZar += rebalCost;
                const netPortVal = Math.max(0, portVal - rebalCost);
                tickers.forEach(tk => { sleeves[tk] = netPortVal * weights[tk]; });
                portVal = netPortVal;
                rebalanceEventsCount++;
                maxDrift = 0;
            }

            const curWeights = {};
            tickers.forEach(tk => {
                curWeights[tk] = portVal > 0 ? round((sleeves[tk] / portVal) * 100, 1) : round(weights[tk] * 100, 1);
            });

            yearlyPoints.push({
                year: m / 12,
                portfolioValue: round(portVal, 2),
                totalWealth: round(portVal + withdrawnDividends, 2),
                totalContributed: round(totalContributed, 2),
                annualDividends: round(annualDivAcc, 2),
                cumulativeDividends: round(totalDividendsGenerated, 2),
                withdrawnDividends: round(withdrawnDividends, 2),
                monthlyContributionRate: round(escalatedMonthly, 2),
                maxDriftPct: round(maxDrift, 2),
                weights: curWeights
            });
            annualDivAcc = 0;
        }
    }

    const last = yearlyPoints[yearlyPoints.length - 1];
    const weightedTerPct = round(tickers.reduce((s, tk) => s + weights[tk] * assets[tk].terPct, 0), 2);
    const weightedExpectedReturnPct = round(tickers.reduce((s, tk) => s + weights[tk] * assets[tk].expectedTotalReturnPct, 0), 2);
    const weightedYieldPct = round(tickers.reduce((s, tk) => s + weights[tk] * assets[tk].yieldPct, 0), 2);

    const growthMultiple = totalContributed > 0 ? (last.totalWealth / totalContributed) : 1;
    const effectiveCagrPct = (horizonYears > 0 && growthMultiple > 0)
        ? round((Math.pow(growthMultiple, 1 / horizonYears) - 1) * 100, 2)
        : 0;

    return {
        yearlyPoints,
        terminalPortfolioValue: last.portfolioValue,
        terminalTotalWealth: last.totalWealth,
        totalContributed: last.totalContributed,
        totalInvestmentGrowth: round(last.totalWealth - last.totalContributed, 2),
        totalDividendsGenerated: round(totalDividendsGenerated, 2),
        withdrawnDividends: round(withdrawnDividends, 2),
        totalFeesPaidZar: round(totalFeesPaidZar, 2),
        weightedTerPct,
        weightedExpectedReturnPct,
        weightedYieldPct,
        effectiveCagrPct,
        rebalanceEventsCount,
        endingMaxDriftPct: last.maxDriftPct,
        endingWeights: last.weights,
        assetAssumptions: Object.values(assets)
    };
}

/**
 * Runs the full What-If Investment Simulation alongside a Baseline path for side-by-side comparison.
 */
export function runInvestmentSimulation({
    startingValue = 100000,
    lumpSumToday = 25000,
    monthlyContribution = 3500,
    extraMonthlyBoost = 0,
    annualStepUpPct = 6,
    onceOffInjections = [],
    reinvestDistributions = true,
    rebalanceAnnually = true,
    allocations = { STX40: 35, STXWDM: 40, STXGVI: 25 },
    baselineAllocations = null,
    horizonYears = 10,
    etfUniverse = null
} = {}) {
    const universe = Array.isArray(etfUniverse) && etfUniverse.length > 0
        ? etfUniverse
        : (typeof window !== "undefined" && Array.isArray(window.etfs) && window.etfs.length > 0
            ? window.etfs
            : getAllCanonicalEtfs());

    const horizon = Math.max(1, Math.min(30, Number(horizonYears) || 10));
    const maxHorizon = Math.max(20, horizon);

    // What-If Scenario path
    const whatIfFull = simulatePath({
        startingValue,
        lumpSumToday,
        monthlyContribution,
        extraMonthlyBoost,
        annualStepUpPct,
        onceOffInjections,
        reinvestDistributions,
        rebalanceAnnually,
        allocations,
        horizonYears: maxHorizon,
        etfUniverse: universe
    });

    // Baseline path (no extra lump sum, no monthly boost, no annual step-up, no once-offs, baseline allocations, buy-and-hold)
    const baselineFull = simulatePath({
        startingValue,
        lumpSumToday: 0,
        monthlyContribution,
        extraMonthlyBoost: 0,
        annualStepUpPct: 0,
        onceOffInjections: [],
        reinvestDistributions: true,
        rebalanceAnnually: false,
        allocations: baselineAllocations || allocations,
        horizonYears: maxHorizon,
        etfUniverse: universe
    });

    // Slice to requested horizon for active chart & KPIs
    const activeWhatIfPoints = whatIfFull.yearlyPoints.filter(p => p.year <= horizon);
    const activeBaselinePoints = baselineFull.yearlyPoints.filter(p => p.year <= horizon);
    const atHorizon = activeWhatIfPoints[activeWhatIfPoints.length - 1];
    const baseAtHorizon = activeBaselinePoints[activeBaselinePoints.length - 1];

    const milestoneYears = [1, 3, 5, 10, 15, 20];
    const milestones = milestoneYears.map(yr => {
        const w = whatIfFull.yearlyPoints.find(p => p.year === yr);
        const b = baselineFull.yearlyPoints.find(p => p.year === yr);
        if (!w || !b) return null;
        return {
            year: yr,
            whatIfPortfolioValue: w.portfolioValue,
            whatIfTotalWealth: w.totalWealth,
            baselineTotalWealth: b.totalWealth,
            wealthDeltaZar: round(w.totalWealth - b.totalWealth, 2),
            totalContributed: w.totalContributed,
            annualDividends: w.annualDividends,
            cumulativeDividends: w.cumulativeDividends,
            maxDriftPct: w.maxDriftPct
        };
    }).filter(Boolean);

    const wealthDeltaZar = round(atHorizon.totalWealth - baseAtHorizon.totalWealth, 2);
    const wealthDeltaPct = baseAtHorizon.totalWealth > 0 ? round((wealthDeltaZar / baseAtHorizon.totalWealth) * 100, 2) : 0;

    return {
        horizonYears: horizon,
        config: {
            startingValue,
            lumpSumToday,
            monthlyContribution,
            extraMonthlyBoost,
            annualStepUpPct,
            onceOffInjections,
            reinvestDistributions,
            rebalanceAnnually,
            allocations
        },
        summary: {
            terminalPortfolioValue: atHorizon.portfolioValue,
            terminalTotalWealth: atHorizon.totalWealth,
            baselineTotalWealth: baseAtHorizon.totalWealth,
            wealthDeltaZar,
            wealthDeltaPct,
            totalContributed: atHorizon.totalContributed,
            totalInvestmentGrowth: round(atHorizon.totalWealth - atHorizon.totalContributed, 2),
            annualDividendsAtHorizon: atHorizon.annualDividends,
            cumulativeDividends: atHorizon.cumulativeDividends,
            withdrawnDividends: atHorizon.withdrawnDividends,
            weightedExpectedReturnPct: whatIfFull.weightedExpectedReturnPct,
            weightedYieldPct: whatIfFull.weightedYieldPct,
            weightedTerPct: whatIfFull.weightedTerPct,
            totalFeesPaidZar: round(whatIfFull.totalFeesPaidZar * (horizon / maxHorizon), 2),
            rebalanceEventsCount: rebalanceAnnually ? horizon : 0,
            endingMaxDriftPct: atHorizon.maxDriftPct,
            baselineEndingMaxDriftPct: baseAtHorizon.maxDriftPct
        },
        timeline: activeWhatIfPoints.map((w, i) => ({
            ...w,
            baselineTotalWealth: activeBaselinePoints[i]?.totalWealth ?? w.totalWealth,
            baselinePortfolioValue: activeBaselinePoints[i]?.portfolioValue ?? w.portfolioValue
        })),
        milestones,
        assetAssumptions: whatIfFull.assetAssumptions
    };
}
