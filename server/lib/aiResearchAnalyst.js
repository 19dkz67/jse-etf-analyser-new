/**
 * server/lib/aiResearchAnalyst.js
 * JSE ETF Analyzer — Retrieval-Augmented Generation (RAG) AI Investment Research Analyst
 *
 * Architecture:
 *   1. RETRIEVAL: Pulls structured ETF records, live/EOD price histories, TERs, yields,
 *      holdings, issuers, replication, and data freshness from the platform's catalog + user portfolio.
 *   2. DETERMINISTIC QUANTITATIVE ENGINE: Computes every numeric metric (1Y/3Y/5Y CAGR,
 *      volatility, Sharpe, Sortino, max drawdown, correlation matrix, look-through company
 *      exposure, TER comparisons, Rand FX shocks) purely in deterministic JS — NEVER via LLM.
 *   3. AI INTERPRETATION LAYER: Optionally sends ONLY the verified factual JSON bundle to the
 *      server-side LLM (using process.env.GEMINI_API_KEY only) for natural-language synthesis,
 *      with strict anti-hallucination guardrails and deterministic analytical fallback.
 *   4. TRANSPARENCY: Explicitly separates `factualData`, `aiInterpretation`, `methodology`,
 *      and `provenance` (data source, freshness timestamp, FAIS non-advice notice).
 */

const SA_RISK_FREE_RATE = 0.075; // 7.50% SARB benchmark
const TRADING_DAYS_PER_YEAR = 250;

const FAIS_ANALYST_DISCLAIMER =
    "Analytical & Educational Research Only: All supporting metrics are calculated deterministically from platform JSE EOD price histories and official fund factsheet disclosures. AI interpretation is grounded exclusively in these verified figures. Past performance is NOT a guarantee of future returns, and this analysis does not constitute personalised or regulated financial advice under the South African FAIS Act.";

// ─── DETERMINISTIC QUANTITATIVE PRIMITIVES ───────────────────────────────────

function round(v, d = 2) {
    if (!Number.isFinite(v)) return null;
    const f = Math.pow(10, d);
    return Math.round(v * f) / f;
}

function extractPrices(etf) {
    const hist = etf && Array.isArray(etf.history) ? etf.history : [];
    const out = [];
    for (let i = 0; i < hist.length; i++) {
        const pt = hist[i];
        const v = typeof pt === "number" ? pt : Number(pt && (pt.close ?? pt.price ?? pt.value));
        if (Number.isFinite(v) && v > 0) out.push(v);
    }
    return out;
}

function calcDailyReturns(prices) {
    const rets = [];
    for (let i = 1; i < prices.length; i++) {
        if (prices[i - 1] > 0) rets.push((prices[i] - prices[i - 1]) / prices[i - 1]);
    }
    return rets;
}

function calcCagr(start, end, years) {
    if (!start || start <= 0 || !end || end <= 0 || !years || years <= 0) return null;
    return (Math.pow(end / start, 1 / years) - 1) * 100;
}

function calcAnnVol(dailyReturns) {
    if (!dailyReturns || dailyReturns.length < 10) return null;
    const n = dailyReturns.length;
    const mean = dailyReturns.reduce((s, r) => s + r, 0) / n;
    const variance = dailyReturns.reduce((s, r) => s + Math.pow(r - mean, 2), 0) / (n - 1);
    return Math.sqrt(variance) * Math.sqrt(TRADING_DAYS_PER_YEAR) * 100;
}

function calcDownsideDev(dailyReturns) {
    if (!dailyReturns || dailyReturns.length < 10) return null;
    const n = dailyReturns.length;
    const sumSq = dailyReturns.reduce((s, r) => s + (r < 0 ? r * r : 0), 0);
    return Math.sqrt(sumSq / (n - 1)) * Math.sqrt(TRADING_DAYS_PER_YEAR) * 100;
}

function calcMaxDrawdown(prices) {
    if (!prices || prices.length < 2) return null;
    let peak = prices[0];
    let maxDd = 0;
    for (let i = 1; i < prices.length; i++) {
        if (prices[i] > peak) peak = prices[i];
        const dd = peak > 0 ? (prices[i] - peak) / peak : 0;
        if (dd < maxDd) maxDd = dd;
    }
    return maxDd * 100; // negative %
}

function calcPearson(a, b) {
    const n = Math.min(a.length, b.length);
    if (n < 15) return null;
    const sa = a.slice(a.length - n);
    const sb = b.slice(b.length - n);
    let ma = 0, mb = 0;
    for (let i = 0; i < n; i++) { ma += sa[i]; mb += sb[i]; }
    ma /= n; mb /= n;
    let num = 0, da = 0, db = 0;
    for (let i = 0; i < n; i++) {
        const xa = sa[i] - ma;
        const xb = sb[i] - mb;
        num += xa * xb;
        da += xa * xa;
        db += xb * xb;
    }
    const den = Math.sqrt(da * db);
    return den > 0 ? Math.max(-1, Math.min(1, num / den)) : 0;
}

function normalizeTerPct(raw) {
    const n = Number(raw);
    if (!Number.isFinite(n) || n <= 0) return null;
    return round(n <= 0.05 ? n * 100 : n, 2);
}

function normalizeYieldPct(raw) {
    const n = Number(raw);
    if (!Number.isFinite(n) || n < 0) return 0;
    return round(n <= 0.2 ? n * 100 : n, 2);
}

/**
 * Computes full verifiable quantitative profile for a single ETF from its history & metadata.
 */
function computeEtfQuantProfile(etf) {
    const prices = extractPrices(etf);
    const n = prices.length;
    const lastPrice = n > 0 ? prices[n - 1] : Number(etf.price || 0);

    const trailingCagr = (days) => {
        if (n <= 20) return null;
        if (n > days) return round(calcCagr(prices[n - 1 - days], prices[n - 1], days / TRADING_DAYS_PER_YEAR), 2);
        return null;
    };

    const cagr1Y = trailingCagr(250) ?? (Number.isFinite(Number(etf.r250)) ? round(Number(etf.r250), 2) : null);
    const cagr3Y = trailingCagr(750) ?? (Number.isFinite(Number(etf.return3Y)) ? round(Number(etf.return3Y), 2) : null);
    const cagr5Y = trailingCagr(1250) ?? (n >= 400 ? round(calcCagr(prices[0], prices[n - 1], (n - 1) / TRADING_DAYS_PER_YEAR), 2) : (Number.isFinite(Number(etf.return5Y)) ? round(Number(etf.return5Y), 2) : null));
    const hasTrue5Y = n >= 1100;

    // Use 5Y window if available, else full available window
    const windowPrices = n >= 1250 ? prices.slice(n - 1250) : prices;
    const dailyRets = calcDailyReturns(windowPrices);
    const annVol = round(calcAnnVol(dailyRets), 2) ?? (Number.isFinite(Number(etf.volatility)) ? round(Number(etf.volatility), 2) : null);
    const downDev = round(calcDownsideDev(dailyRets), 2);
    const maxDd = round(calcMaxDrawdown(windowPrices), 2);

    const refCagr = cagr5Y ?? cagr3Y ?? cagr1Y;
    const sharpe5Y = (refCagr !== null && annVol && annVol > 0)
        ? round((refCagr - SA_RISK_FREE_RATE * 100) / annVol, 2)
        : (Number.isFinite(Number(etf.metrics?.sharpe)) ? round(Number(etf.metrics.sharpe), 2) : null);
    const sortino5Y = (refCagr !== null && downDev && downDev > 0)
        ? round((refCagr - SA_RISK_FREE_RATE * 100) / downDev, 2)
        : null;

    const terPct = normalizeTerPct(etf.ter);
    const yieldPct = normalizeYieldPct(etf.yield ?? etf.dividendYield);
    const holdings = Array.isArray(etf.holdings) ? etf.holdings : [];
    const top10Weight = round(holdings.slice(0, 10).reduce((s, h) => s + (Number(h.weight) || 0), 0), 1);

    return {
        ticker: String(etf.ticker || "").toUpperCase(),
        name: etf.name || etf.fundName || etf.ticker,
        issuer: etf.issuer || etf.provider || "JSE Listed",
        assetClass: etf.assetClass || "SA Equity",
        geography: etf.geography || (String(etf.assetClass || "").toLowerCase().includes("global") ? "Global" : "South Africa"),
        replication: etf.replication || "Physical",
        priceZar: round(lastPrice, 2),
        terPct,
        yieldPct,
        cagr1Y,
        cagr3Y,
        cagr5Y,
        hasTrue5Y,
        annVolPct: annVol,
        downsideDevPct: downDev,
        sharpe: sharpe5Y,
        sortino: sortino5Y,
        maxDrawdownPct: maxDd,
        historyDays: n,
        holdingsCount: Number(etf.holdingsCount) || holdings.length || null,
        top10WeightPct: top10Weight,
        holdings,
        profileUrl: `analytics.html?ticker=${encodeURIComponent(String(etf.ticker || "").toUpperCase())}`
    };
}

// ─── ENTITY & NATURAL-LANGUAGE ETF RESOLVER ──────────────────────────────────

const NATURAL_NAME_ALIASES = [
    { patterns: ["satrix top 40", "satrix 40", "stx40"], ticker: "STX40" },
    { patterns: ["capped all share", "satrix capped all share", "stxcap", "capped all-share"], ticker: "STXCAP" },
    { patterns: ["capped swix", "satrix swix", "stxswx", "swix top 40"], ticker: "STXSWX" },
    { patterns: ["top 50", "coreshares top 50", "ctop50"], ticker: "CTOP50" },
    { patterns: ["satrix msci world", "msci world", "stxwdm"], ticker: "STXWDM" },
    { patterns: ["sygnia msci world", "sygwd"], ticker: "SYGWD" },
    { patterns: ["sygnia s&p 500", "sygnia s&p500", "syg500"], ticker: "SYG500" },
    { patterns: ["satrix s&p 500", "satrix s&p500", "stx500"], ticker: "STX500" },
    { patterns: ["1nvest s&p 500", "csp500"], ticker: "CSP500" },
    { patterns: ["nasdaq", "satrix nasdaq", "stxndq"], ticker: "STXNDQ" },
    { patterns: ["newgold", "absa gold", "gld"], ticker: "GLD" },
    { patterns: ["1nvest gold", "etfgld"], ticker: "ETFGLD" },
    { patterns: ["satrix govi", "sa government bond", "stxgvi"], ticker: "STXGVI" },
    { patterns: ["satrix divi", "dividend plus", "stxdiv"], ticker: "STXDIV" },
    { patterns: ["satrix property", "stxpro"], ticker: "STXPRO" },
    { patterns: ["4th industrial", "sygnia 4ir", "syg4ir"], ticker: "SYG4IR" },
    { patterns: ["satrix emerging", "emerging markets", "stxemg"], ticker: "STXEMG" },
    { patterns: ["total world", "all-world", "global aggregate", "10x total world", "global"], ticker: null }
];

function extractMentionedEtfs(query, etfs) {
    const qLower = String(query || "").toLowerCase();
    const qUpper = String(query || "").toUpperCase();
    const matched = [];
    const seen = new Set();

    const addIfPresent = (ticker) => {
        if (!ticker || seen.has(ticker)) return;
        const found = etfs.find(e => String(e.ticker || "").toUpperCase() === ticker);
        if (found) {
            matched.push(found);
            seen.add(ticker);
        }
    };

    // 1. Exact alias matching (handles natural names like "Satrix Top 40" and "Capped All Share")
    NATURAL_NAME_ALIASES.forEach(alias => {
        if (!alias.ticker) return;
        if (alias.patterns.some(p => qLower.includes(p))) {
            addIfPresent(alias.ticker);
        }
    });

    // 2. Direct ticker word-boundary scan across full catalog
    const tokens = new Set(qUpper.match(/\b[A-Z0-9]{3,8}\b/g) || []);
    etfs.forEach(e => {
        const t = String(e.ticker || "").toUpperCase();
        if (tokens.has(t)) addIfPresent(t);
    });

    // 3. Fuzzy name token match for phrases like "capped all share" when exact alias wasn't in catalog
    if (matched.length < 2 && (qLower.includes("compare") || qLower.includes(" vs ") || qLower.includes("versus"))) {
        const parts = qLower
            .replace(/^compare\s+(the\s+)?/i, "")
            .split(/\s+(?:and|vs\.?|versus|with|to)\s+/i)
            .map(s => s.replace(/\betfs?\b/g, "").replace(/[?.!,]/g, "").trim())
            .filter(s => s.length >= 3);

        parts.forEach(part => {
            const words = part.split(/\s+/).filter(w => w.length >= 3 && !["the", "fund", "index", "jse"].includes(w));
            if (words.length === 0) return;
            let bestEtf = null;
            let bestScore = 0;
            etfs.forEach(e => {
                const nameLow = `${e.ticker} ${e.name || ""} ${e.fundName || ""}`.toLowerCase();
                let score = 0;
                words.forEach(w => { if (nameLow.includes(w)) score += 1; });
                if (score > bestScore && score >= Math.min(2, words.length)) {
                    bestScore = score;
                    bestEtf = e;
                }
            });
            if (bestEtf) addIfPresent(String(bestEtf.ticker).toUpperCase());
        });
    }

    return matched;
}

function normalizePortfolioInput(rawPortfolio, etfs) {
    const allocs = (rawPortfolio && typeof rawPortfolio === "object" && Object.keys(rawPortfolio).length > 0)
        ? rawPortfolio
        : { STX40: 30, STXWDM: 35, SYG500: 15, STXDIV: 10, GLD: 10 };

    const clean = {};
    let total = 0;
    Object.entries(allocs).forEach(([t, w]) => {
        const num = Number(w);
        if (Number.isFinite(num) && num > 0) {
            const up = String(t).toUpperCase();
            clean[up] = (clean[up] || 0) + num;
            total += num;
        }
    });
    if (total <= 0) return { normalized: {}, items: [] };
    const normalized = {};
    const items = [];
    Object.entries(clean).forEach(([t, w]) => {
        const pct = round((w / total) * 100, 2);
        normalized[t] = pct;
        const etf = etfs.find(e => String(e.ticker || "").toUpperCase() === t);
        if (etf) items.push({ ticker: t, weightPct: pct, etf, profile: computeEtfQuantProfile(etf) });
        else items.push({ ticker: t, weightPct: pct, etf: { ticker: t, name: t, assetClass: "SA Equity", ter: 0.35, holdings: [], history: [] }, profile: computeEtfQuantProfile({ ticker: t, name: t }) });
    });
    return { normalized, items };
}

function classifyFxBuckets(etf) {
    const ticker = String(etf.ticker || "").toUpperCase();
    const name = `${etf.name || ""} ${etf.fundName || ""}`.toLowerCase();
    const ac = String(etf.assetClass || "").toLowerCase();
    if (ac.includes("commod") || ticker === "GLD" || ticker === "ETFGLD" || name.includes("gold")) {
        return { directZar: 0, randHedge: 0, directFx: 1, usd: 1 };
    }
    if (ac.includes("fixed") || ac.includes("bond") || ac.includes("property") || name.includes("govi") || name.includes("traci") || name.includes("ilbi")) {
        const isGlob = ac.includes("global") || name.includes("global");
        return isGlob ? { directZar: 0, randHedge: 0, directFx: 1, usd: 0.5 } : { directZar: 1, randHedge: 0, directFx: 0, usd: 0 };
    }
    if (ac.includes("global") || name.includes("s&p") || name.includes("world") || name.includes("nasdaq") || name.includes("msci") || name.includes("global")) {
        const isUs = name.includes("s&p") || name.includes("nasdaq") || ticker.includes("500") || ticker.includes("NDQ") || ticker.includes("4IR");
        return { directZar: 0, randHedge: 0, directFx: 1, usd: isUs ? 1.0 : 0.68 };
    }
    // SA Equity: JSE Top 40 ~52% Rand-hedge foreign revenues, ~48% domestic ZAR
    if (name.includes("div") || name.includes("fin")) return { directZar: 0.80, randHedge: 0.20, directFx: 0, usd: 0 };
    if (name.includes("res")) return { directZar: 0.20, randHedge: 0.80, directFx: 0, usd: 0 };
    return { directZar: 0.48, randHedge: 0.52, directFx: 0, usd: 0 };
}

// ─── DETERMINISTIC QUERY HANDLERS (ALL 9 PROMPT EXAMPLES + GENERAL RAG) ──────

function buildProvenance(etfs, dataSource, freshnessTs) {
    const withHistory = etfs.filter(e => Array.isArray(e.history) && e.history.length >= 30).length;
    return {
        dataSource: dataSource || "JSE ETF Analyzer Verified Database (EOD Price Series + Official Factsheet Disclosures)",
        freshnessTimestamp: freshnessTs || new Date().toISOString(),
        catalogCount: etfs.length,
        etfHistoryCoverage: `${withHistory}/${etfs.length} ETFs with multi-period EOD price history`,
        disclaimer: FAIS_ANALYST_DISCLAIMER
    };
}

function handleBestRiskAdjusted5Y(etfs, freshnessTs) {
    const scored = etfs
        .map(e => computeEtfQuantProfile(e))
        .filter(p => p.sharpe !== null && p.cagr5Y !== null && p.historyDays >= 200)
        .sort((a, b) => (b.sharpe - a.sharpe) || ((b.cagr5Y || 0) - (a.cagr5Y || 0)));

    const top = scored.slice(0, 8);
    const columns = ["Ticker", "ETF Name", "5Y / Max CAGR", "Ann. Vol", "Sharpe Ratio", "Sortino", "Max Drawdown", "TER"];
    const rows = top.map(p => [
        p.ticker,
        p.name,
        `${p.cagr5Y !== null ? `${p.cagr5Y}%` : "N/A"}${p.hasTrue5Y ? "" : " *"}`,
        p.annVolPct !== null ? `${p.annVolPct}%` : "N/A",
        p.sharpe !== null ? p.sharpe.toFixed(2) : "N/A",
        p.sortino !== null ? p.sortino.toFixed(2) : "N/A",
        p.maxDrawdownPct !== null ? `${p.maxDrawdownPct}%` : "N/A",
        p.terPct !== null ? `${p.terPct.toFixed(2)}%` : "N/A"
    ]);

    const leader = top[0];
    return {
        intent: "best_risk_adjusted_5y",
        title: "Top JSE ETFs by 5-Year Risk-Adjusted Return (Sharpe Ratio)",
        factualData: {
            keyMetrics: [
                { label: "Top Sharpe Leader", value: leader ? `${leader.ticker} (${leader.sharpe})` : "N/A" },
                { label: "Leader CAGR", value: leader && leader.cagr5Y !== null ? `${leader.cagr5Y}% p.a.` : "N/A" },
                { label: "Risk-Free Rate Used", value: "7.50% (SARB)" },
                { label: "Eligible ETFs Evaluated", value: String(scored.length) }
            ],
            summaryTable: { columns, rows, footnote: "* Where fewer than 5 full trading years (1,250 sessions) exist, CAGR reflects maximum available JSE history." },
            matchedEtfs: top.slice(0, 6).map(p => ({ ticker: p.ticker, name: p.name, terPct: p.terPct, sharpe: p.sharpe, cagr5Y: p.cagr5Y, profileUrl: p.profileUrl }))
        },
        deterministicInterpretation: {
            narrative: leader
                ? `Based strictly on verified JSE EOD price series across ${scored.length} eligible ETFs, **${leader.ticker}** (${leader.name}) achieved the highest historical risk-adjusted efficiency with a Sharpe ratio of **${leader.sharpe}** (${leader.cagr5Y}% annualised return at ${leader.annVolPct}% volatility, max drawdown ${leader.maxDrawdownPct}%). Strong risk-adjusted leaders typically pair sustained compounding with lower downside variance or hard-currency/gold tailwinds.`
                : "Insufficient multi-year price history was available in the catalog to rank 5-year Sharpe ratios.",
            keyTakeaways: top.slice(0, 3).map((p, i) => `#${i + 1} ${p.ticker} (${p.name}): Sharpe ${p.sharpe}, CAGR ${p.cagr5Y}%, Vol ${p.annVolPct}%, TER ${p.terPct ?? "N/A"}%.`),
            caveats: [
                "Historical 5-year Sharpe ratios reflect past market regimes (including USD/ZAR moves) and are not guaranteed to persist.",
                "Always evaluate risk-adjusted returns alongside TER, asset class role, and portfolio correlation."
            ]
        },
        methodology: {
            title: "5-Year Risk-Adjusted Return (Sharpe & Sortino) Methodology",
            formula: "Sharpe = (CAGR_5Y − R_f) / σ_ann  |  Sortino = (CAGR_5Y − R_f) / σ_downside",
            steps: [
                "Retrieve up to 1,250 daily closing prices (~5 JSE trading years) per ETF from the platform database.",
                "Compute annualised CAGR = (P_end / P_start)^(250 / N) − 1 and annualised sample volatility σ_ann = std(daily_returns) × √250.",
                "Subtract the 7.50% South African risk-free benchmark (SARB Rf) and divide by σ_ann to obtain Sharpe ratio."
            ],
            riskFreeRate: "7.50% p.a.",
            tradingDaysPerYear: TRADING_DAYS_PER_YEAR
        },
        provenance: buildProvenance(etfs, "JSE EOD Historical Price Database + Issuer TER Factsheets", freshnessTs),
        actions: top.slice(0, 4).map(p => ({ type: "view_etf", label: `View ${p.ticker} Profile`, ticker: p.ticker }))
    };
}

function handleCompareEtfs(matchedEtfs, etfs, freshnessTs) {
    const profiles = matchedEtfs.slice(0, 4).map(e => computeEtfQuantProfile(e));
    const a = profiles[0];
    const b = profiles[1];

    // Pairwise overlap & historical correlation between first two ETFs
    let overlapPct = 0;
    const sharedHoldings = [];
    if (a.holdings.length > 0 && b.holdings.length > 0) {
        a.holdings.forEach(hA => {
            const matchB = b.holdings.find(hB => String(hB.name || "").toLowerCase() === String(hA.name || "").toLowerCase());
            if (matchB) {
                const wMin = Math.min(Number(hA.weight) || 0, Number(matchB.weight) || 0);
                overlapPct += wMin;
                sharedHoldings.push(`${hA.name} (${round(Number(hA.weight), 1)}% vs ${round(Number(matchB.weight), 1)}%)`);
            }
        });
    }
    overlapPct = round(Math.min(100, overlapPct), 1);

    const retsA = calcDailyReturns(extractPrices(matchedEtfs[0]));
    const retsB = calcDailyReturns(extractPrices(matchedEtfs[1]));
    const correlation = round(calcPearson(retsA, retsB), 2);

    const columns = ["Metric", ...profiles.map(p => `${p.ticker} (${p.issuer})`)];
    const rows = [
        ["Fund Name", ...profiles.map(p => p.name)],
        ["Asset Class / Geography", ...profiles.map(p => `${p.assetClass} · ${p.geography}`)],
        ["Latest Price (ZAR)", ...profiles.map(p => p.priceZar !== null ? `R ${p.priceZar}` : "N/A")],
        ["Total Expense Ratio (TER)", ...profiles.map(p => p.terPct !== null ? `${p.terPct.toFixed(2)}%` : "N/A")],
        ["Trailing Distribution Yield", ...profiles.map(p => `${p.yieldPct.toFixed(2)}%`)],
        ["1-Year Return", ...profiles.map(p => p.cagr1Y !== null ? `${p.cagr1Y}%` : "N/A")],
        ["3-Year CAGR", ...profiles.map(p => p.cagr3Y !== null ? `${p.cagr3Y}%` : "N/A")],
        ["5-Year / Max CAGR", ...profiles.map(p => p.cagr5Y !== null ? `${p.cagr5Y}%` : "N/A")],
        ["Annualised Volatility", ...profiles.map(p => p.annVolPct !== null ? `${p.annVolPct}%` : "N/A")],
        ["Sharpe Ratio (7.5% Rf)", ...profiles.map(p => p.sharpe !== null ? p.sharpe.toFixed(2) : "N/A")],
        ["Max Drawdown", ...profiles.map(p => p.maxDrawdownPct !== null ? `${p.maxDrawdownPct}%` : "N/A")],
        ["Top-10 Concentration", ...profiles.map(p => p.top10WeightPct > 0 ? `${p.top10WeightPct}%` : "N/A")],
        ["Top 3 Holdings", ...profiles.map(p => p.holdings.slice(0, 3).map(h => `${h.name} (${h.weight}%)`).join(", ") || "Factsheet pending")]
    ];

    const lowerTerEtf = (a.terPct !== null && b.terPct !== null) ? (a.terPct <= b.terPct ? a : b) : a;
    const higherSharpeEtf = (a.sharpe !== null && b.sharpe !== null) ? (a.sharpe >= b.sharpe ? a : b) : a;
    const terDiffBps = (a.terPct !== null && b.terPct !== null) ? Math.round(Math.abs(a.terPct - b.terPct) * 100) : 0;

    return {
        intent: "compare_etfs",
        title: `Side-by-Side Comparison: ${profiles.map(p => p.ticker).join(" vs ")}`,
        factualData: {
            keyMetrics: [
                { label: "Lower Cost Fund", value: `${lowerTerEtf.ticker} (${lowerTerEtf.terPct ?? "N/A"}% TER)` },
                { label: "TER Spread", value: `${terDiffBps} bps` },
                { label: "Higher Sharpe", value: `${higherSharpeEtf.ticker} (${higherSharpeEtf.sharpe ?? "N/A"})` },
                { label: "Return Correlation", value: correlation !== null ? `ρ = ${correlation}` : "N/A" },
                { label: "Disclosed Top-Holdings Overlap", value: `${overlapPct}%` }
            ],
            summaryTable: { columns, rows, footnote: sharedHoldings.length > 0 ? `Shared top constituents: ${sharedHoldings.slice(0, 6).join("; ")}.` : "Holdings comparison derived from latest issuer disclosures." },
            matchedEtfs: profiles.map(p => ({ ticker: p.ticker, name: p.name, terPct: p.terPct, sharpe: p.sharpe, cagr1Y: p.cagr1Y, profileUrl: p.profileUrl }))
        },
        deterministicInterpretation: {
            narrative: `Comparing **${a.ticker}** (${a.name}) against **${b.ticker}** (${b.name}): **${lowerTerEtf.ticker}** carries the lower ongoing fee (${lowerTerEtf.terPct ?? "N/A"}% TER, a ${terDiffBps} bps cost advantage). Historically, **${higherSharpeEtf.ticker}** delivered the higher risk-adjusted Sharpe ratio (${higherSharpeEtf.sharpe ?? "N/A"}). ${correlation !== null ? `Their daily return correlation is **${correlation}**${correlation >= 0.85 ? " (very high co-movement — holding both simultaneously offers limited diversification benefit)" : correlation <= 0.45 ? " (low correlation — strong complementary pairing)" : " (moderate co-movement)"}.` : ""}`,
            keyTakeaways: [
                `Cost comparison: ${a.ticker} TER ${a.terPct ?? "N/A"}% vs ${b.ticker} TER ${b.terPct ?? "N/A"}% (spread: ${terDiffBps} bps).`,
                `Historical return & risk: ${a.ticker} (1Y ${a.cagr1Y ?? "N/A"}%, Vol ${a.annVolPct ?? "N/A"}%) vs ${b.ticker} (1Y ${b.cagr1Y ?? "N/A"}%, Vol ${b.annVolPct ?? "N/A"}%).`,
                correlation !== null ? `Historical return correlation ρ = ${correlation} with ${overlapPct}% direct overlap across disclosed top holdings.` : `Disclosed top-holdings overlap is ${overlapPct}%.`
            ],
            caveats: [
                "Capped / broad indices (such as Capped All Share or Capped SWIX) reduce single-stock mega-cap dominance compared to uncapped Top 40 trackers, which matters during single-stock rallies or drawdowns.",
                "Historical return differences do not guarantee future relative performance."
            ]
        },
        methodology: {
            title: "Deterministic Multi-ETF Comparison Methodology",
            formula: "Overlap = Σ min(w_i,A, w_i,B)  |  ρ = cov(r_A, r_B) / (σ_A · σ_B)",
            steps: [
                "Retrieve matched ETF profiles, latest EOD prices, TERs, yields, and factsheet holdings from the platform catalog.",
                "Align overlapping daily return histories to compute exact Pearson correlation ρ and compare 1Y/3Y/5Y CAGR, volatility, Sharpe, and max drawdown."
            ],
            riskFreeRate: "7.50% p.a.",
            tradingDaysPerYear: TRADING_DAYS_PER_YEAR
        },
        provenance: buildProvenance(etfs, "JSE ETF Catalog + Aligned EOD Price Series + Factsheet Holdings", freshnessTs),
        actions: [
            { type: "compare_etfs", label: `Open ${profiles.map(p => p.ticker).join(" vs ")} in Compare Tool`, tickers: profiles.map(p => p.ticker) },
            ...profiles.map(p => ({ type: "view_etf", label: `View ${p.ticker} Profile`, ticker: p.ticker }))
        ]
    };
}

function handleGlobalDiversification(etfs, freshnessTs) {
    const globalEtfs = etfs
        .filter(e => {
            const ac = String(e.assetClass || "").toLowerCase();
            const name = String(e.name || "").toLowerCase();
            return ac.includes("global") || name.includes("world") || name.includes("global") || name.includes("all-world") || name.includes("msci") || name.includes("emerging");
        })
        .map(e => {
            const p = computeEtfQuantProfile(e);
            const nLow = String(p.name || "").toLowerCase();
            // Score breadth: All-World / Total World > MSCI World > Regional/US
            let breadthScore = 60;
            if (nLow.includes("total world") || nLow.includes("all-world") || nLow.includes("acwi") || nLow.includes("global equity")) breadthScore = 95;
            else if (nLow.includes("msci world") || nLow.includes("developed")) breadthScore = 88;
            else if (nLow.includes("emerging")) breadthScore = 76;
            else if (nLow.includes("s&p 500") || nLow.includes("nasdaq")) breadthScore = 68;
            const costBonus = p.terPct !== null ? Math.max(0, 35 - p.terPct * 50) : 10;
            const concPenalty = p.top10WeightPct > 35 ? (p.top10WeightPct - 35) * 0.6 : 0;
            const divScore = round(Math.min(100, Math.max(20, breadthScore * 0.72 + costBonus * 0.8 - concPenalty)), 1);
            return { ...p, divScore };
        })
        .sort((a, b) => (b.divScore - a.divScore) || ((a.terPct || 1) - (b.terPct || 1)));

    const top = globalEtfs.slice(0, 8);
    const columns = ["Ticker", "ETF Name", "Diversification Score", "TER", "1Y Return", "Sharpe", "Top-10 Weight"];
    const rows = top.map(p => [
        p.ticker, p.name, `${p.divScore}/100`,
        p.terPct !== null ? `${p.terPct.toFixed(2)}%` : "N/A",
        p.cagr1Y !== null ? `${p.cagr1Y}%` : "N/A",
        p.sharpe !== null ? p.sharpe.toFixed(2) : "N/A",
        p.top10WeightPct > 0 ? `${p.top10WeightPct}%` : "Broad Index"
    ]);

    return {
        intent: "global_diversification",
        title: "Best JSE ETFs for Broad Global Diversification",
        factualData: {
            keyMetrics: [
                { label: "Top Broad Global ETF", value: top[0] ? `${top[0].ticker} (${top[0].divScore}/100)` : "N/A" },
                { label: "Global ETFs Evaluated", value: String(globalEtfs.length) },
                { label: "Lowest Global TER", value: (() => { const c = [...globalEtfs].filter(x => x.terPct > 0).sort((a, b) => a.terPct - b.terPct)[0]; return c ? `${c.ticker} (${c.terPct}%)` : "N/A"; })() }
            ],
            summaryTable: { columns, rows, footnote: "Ranked by geographic breadth (All-World / MSCI World > single-country US), top-10 concentration, and TER efficiency." },
            matchedEtfs: top.slice(0, 6).map(p => ({ ticker: p.ticker, name: p.name, terPct: p.terPct, sharpe: p.sharpe, profileUrl: p.profileUrl }))
        },
        deterministicInterpretation: {
            narrative: top[0]
                ? `Among **${globalEtfs.length}** JSE-listed global ETFs, **${top[0].ticker}** (${top[0].name}) ranks highest for broad multi-country diversification (**${top[0].divScore}/100**, TER ${top[0].terPct ?? "N/A"}%). Broad Total-World and MSCI World trackers span 23+ developed (and emerging) economies and multiple currencies (USD, EUR, GBP, JPY), avoiding single-country risk compared to US-only S&P 500 trackers.`
                : "No global equity ETFs found in catalog.",
            keyTakeaways: top.slice(0, 3).map((p, i) => `#${i + 1} ${p.ticker} (${p.name}): Diversification ${p.divScore}/100, TER ${p.terPct ?? "N/A"}%, 1Y ${p.cagr1Y ?? "N/A"}%.`),
            caveats: ["Global equity indices still carry ~60–70% US market-cap weighting due to global equity market structure.", "Unhedged ZAR investors experience FX translation volatility when the Rand strengthens or weakens."]
        },
        methodology: {
            title: "Global Diversification Scoring Methodology",
            formula: "Score = 0.72 × GeographicBreadth + CostEfficiency − Top10ConcentrationPenalty",
            steps: [
                "Filter JSE ETFs with global, developed-world, all-world, or emerging-market mandates.",
                "Rank multi-region broad indices above single-country trackers, penalise high top-10 stock concentration, and reward low TER."
            ],
            riskFreeRate: "7.50% p.a.",
            tradingDaysPerYear: TRADING_DAYS_PER_YEAR
        },
        provenance: buildProvenance(etfs, "JSE Global ETF Catalog + Factsheet Disclosures", freshnessTs),
        actions: [
            ...(top.length >= 2 ? [{ type: "compare_etfs", label: `Compare ${top[0].ticker} vs ${top[1].ticker}`, tickers: [top[0].ticker, top[1].ticker] }] : []),
            ...top.slice(0, 3).map(p => ({ type: "view_etf", label: `View ${p.ticker} Profile`, ticker: p.ticker }))
        ]
    };
}

function handleCompanyExposureQuery(query, portfolioAllocations, capitalZar, etfs, freshnessTs) {
    // Extract target company name from natural question (e.g. "How much Naspers exposure do I have...")
    const q = String(query || "");
    const knownCompanies = ["naspers", "prosus", "apple", "microsoft", "nvidia", "firstrand", "standard bank", "gold fields", "amazon", "meta", "alphabet", "tesla", "capitec", "mtn", "shoprite", "anglo american", "bhp", "richemont", "sanlam", "absa", "nedbank", "sasol"];
    let target = knownCompanies.find(c => q.toLowerCase().includes(c));
    if (!target) {
        const m = q.match(/(?:much|exposure\s+to|holding\s+of|own\s+of)\s+([A-Za-z0-9&\-\s]{2,25}?)(?:\s+exposure|\s+do|\s+across|\s+in|\?|$)/i);
        target = m ? m[1].trim().toLowerCase() : "naspers";
    }
    const targetDisplay = target.replace(/\b\w/g, ch => ch.toUpperCase());

    const { items } = normalizePortfolioInput(portfolioAllocations, etfs);
    const matches = [];
    let totalEffectivePct = 0;

    items.forEach(item => {
        const holdings = Array.isArray(item.etf.holdings) ? item.etf.holdings : [];
        holdings.forEach(h => {
            const hName = String(h.name || h.company || "").toLowerCase();
            if (hName.includes(target)) {
                const wInEtf = Number(h.weight) || 0;
                const contribPct = round((item.weightPct / 100) * wInEtf, 2);
                totalEffectivePct += contribPct;
                matches.push({
                    ticker: item.ticker,
                    etfName: item.etf.name || item.ticker,
                    etfPortfolioWeight: item.weightPct,
                    holdingName: h.name || h.company,
                    weightInEtf: round(wInEtf, 2),
                    effectivePortfolioPct: contribPct,
                    effectiveZar: Math.round((contribPct / 100) * capitalZar),
                    profileUrl: item.profile.profileUrl
                });
            }
        });
    });

    totalEffectivePct = round(totalEffectivePct, 2);
    const totalEffectiveZar = Math.round((totalEffectivePct / 100) * capitalZar);

    const columns = ["Source ETF", "Portfolio Weight", "Matched Holding", "Weight in ETF", "Effective Exposure %", "Est. Rand Value"];
    const rows = matches.map(m => [
        m.ticker,
        `${m.etfPortfolioWeight.toFixed(1)}%`,
        m.holdingName,
        `${m.weightInEtf.toFixed(2)}%`,
        `${m.effectivePortfolioPct.toFixed(2)}%`,
        `R ${m.effectiveZar.toLocaleString("en-ZA")}`
    ]);

    return {
        intent: "portfolio_company_exposure",
        title: `Look-Through Portfolio Exposure to ${targetDisplay}`,
        factualData: {
            keyMetrics: [
                { label: `Total ${targetDisplay} Exposure`, value: `${totalEffectivePct.toFixed(2)}%` },
                { label: "Estimated Rand Value", value: `R ${totalEffectiveZar.toLocaleString("en-ZA")}` },
                { label: "Contributing ETFs", value: String(matches.length) },
                { label: "Portfolio Capital Basis", value: `R ${Math.round(capitalZar).toLocaleString("en-ZA")}` }
            ],
            summaryTable: {
                columns,
                rows: rows.length > 0 ? rows : [["None", "—", `No disclosed ${targetDisplay} holding in active ETFs`, "0.00%", "0.00%", "R 0"]],
                footnote: "Look-through calculations use the latest disclosed top holdings from each ETF's factsheet. Tail positions below issuer disclosure cutoffs may add minor residual weight."
            },
            matchedEtfs: matches.map(m => ({ ticker: m.ticker, name: m.etfName, effectiveExposurePct: m.effectivePortfolioPct, profileUrl: m.profileUrl }))
        },
        deterministicInterpretation: {
            narrative: matches.length > 0
                ? `Across your active portfolio (R ${Math.round(capitalZar).toLocaleString("en-ZA")} basis), your combined look-through exposure to **${targetDisplay}** is **${totalEffectivePct.toFixed(2)}%** (~**R ${totalEffectiveZar.toLocaleString("en-ZA")}**), held via **${matches.length}** ETF(s): ${matches.map(m => `${m.ticker} (${m.effectivePortfolioPct}%)`).join(", ")}. ${totalEffectivePct >= 10 ? "This exceeds the 10% single-company concentration guideline (and Regulation 28 single-issuer cap)." : totalEffectivePct >= 6 ? "This represents a meaningful single-company position worth monitoring alongside correlated holdings (e.g., Naspers + Prosus)." : "This single-company weight is well within standard diversification thresholds."}`
                : `None of the ETFs in your active portfolio (${items.map(i => i.ticker).join(", ")}) list **${targetDisplay}** in their disclosed constituent holdings, giving an estimated look-through exposure of **0.00%**.`,
            keyTakeaways: [
                `Combined look-through weight: ${totalEffectivePct.toFixed(2)}% (R ${totalEffectiveZar.toLocaleString("en-ZA")}).`,
                matches.length > 1 ? `Duplicated across ${matches.length} funds — check Portfolio Doctor for aggregate single-stock risk.` : `Exposure sourced from ${matches.length} ETF(s) in the active allocation.`
            ],
            caveats: ["Factsheets generally disclose top 10–25 constituents; small residual weights outside top holdings are not inferred or invented."]
        },
        methodology: {
            title: "Look-Through Constituent Exposure Formula",
            formula: "Effective Exposure (%) = Σ (PortfolioWeight_ETF_i × ConstituentWeight_in_ETF_i)",
            steps: [
                "Normalize active portfolio ETF weights to 100%.",
                "Retrieve disclosed constituent holdings for every ETF in the portfolio and match the requested security.",
                "Multiply each ETF's portfolio weight by the company's weight inside that ETF and sum across all funds."
            ],
            riskFreeRate: "N/A",
            tradingDaysPerYear: TRADING_DAYS_PER_YEAR
        },
        provenance: buildProvenance(etfs, "Portfolio Allocations + Official ETF Factsheet Holdings Disclosures", freshnessTs),
        actions: [
            { type: "open_doctor", label: "Open Full Portfolio Doctor" },
            ...matches.slice(0, 3).map(m => ({ type: "view_etf", label: `View ${m.ticker} Profile`, ticker: m.ticker }))
        ]
    };
}

function handleLowestTer(query, etfs, freshnessTs) {
    const q = String(query || "").toLowerCase();
    let pool = etfs;
    let label = "All JSE ETFs";
    if (q.includes("global") || q.includes("offshore") || q.includes("world")) {
        pool = etfs.filter(e => String(e.assetClass || "").toLowerCase().includes("global"));
        label = "Global ETFs";
    } else if (q.includes("bond") || q.includes("fixed")) {
        pool = etfs.filter(e => String(e.assetClass || "").toLowerCase().includes("fixed") || String(e.assetClass || "").toLowerCase().includes("bond"));
        label = "Fixed Income ETFs";
    } else if (q.includes("sa ") || q.includes("local") || q.includes("domestic")) {
        pool = etfs.filter(e => String(e.assetClass || "").toLowerCase().includes("sa equity"));
        label = "SA Equity ETFs";
    }

    const sorted = pool
        .filter(e => !e.terEstimated && e.terSource !== "default")
        .map(e => computeEtfQuantProfile(e))
        .filter(p => p.terPct !== null && p.terPct > 0)
        .sort((a, b) => a.terPct - b.terPct);

    const top = sorted.slice(0, 10);
    const columns = ["Rank", "Ticker", "ETF Name", "Asset Class", "TER (%)", "Annual Fee / R100k", "1Y Return"];
    const rows = top.map((p, idx) => [
        `#${idx + 1}`,
        p.ticker,
        p.name,
        p.assetClass,
        `${p.terPct.toFixed(2)}%`,
        `R ${Math.round(p.terPct * 1000).toLocaleString("en-ZA")}/yr`,
        p.cagr1Y !== null ? `${p.cagr1Y}%` : "N/A"
    ]);

    const cheapest = top[0];
    return {
        intent: "lowest_ter",
        title: `Lowest TER ETFs on the JSE (${label})`,
        factualData: {
            keyMetrics: [
                { label: "Lowest Cost ETF", value: cheapest ? `${cheapest.ticker} (${cheapest.terPct.toFixed(2)}%)` : "N/A" },
                { label: "Annual Cost per R100k", value: cheapest ? `R ${Math.round(cheapest.terPct * 1000)}/yr` : "N/A" },
                { label: "Verified ETFs Screened", value: String(sorted.length) }
            ],
            summaryTable: { columns, rows, footnote: "Sorted strictly by disclosed Total Expense Ratio (TER) from issuer factsheets." },
            matchedEtfs: top.slice(0, 6).map(p => ({ ticker: p.ticker, name: p.name, terPct: p.terPct, profileUrl: p.profileUrl }))
        },
        deterministicInterpretation: {
            narrative: cheapest
                ? `The lowest-cost verified fund in **${label}** is **${cheapest.ticker}** (${cheapest.name}) at **${cheapest.terPct.toFixed(2)}% TER** (R ${Math.round(cheapest.terPct * 1000)} per year on R100,000 invested). The top 5 lowest-cost trackers range from **${top[0].terPct.toFixed(2)}%** to **${top[Math.min(4, top.length - 1)].terPct.toFixed(2)}%**, substantially below the broader JSE passive median (~0.28%).`
                : "No verified TER disclosures matched the filter.",
            keyTakeaways: top.slice(0, 3).map((p, i) => `#${i + 1} ${p.ticker} (${p.name}): ${p.terPct.toFixed(2)}% TER (${p.assetClass}).`),
            caveats: ["TER excludes brokerage commission, bid-ask spreads, and dividend withholding taxes.", "Always compare TER together with tracking difference and index exposure."]
        },
        methodology: {
            title: "TER Cost Screening Methodology",
            formula: "Annual Management Fee (ZAR) = Invested Capital × (TER / 100)",
            steps: [
                "Retrieve verified issuer-disclosed TER values across the active JSE ETF catalog (excluding unverified placeholders).",
                "Sort ascending by TER and calculate equivalent annual Rand cost per R100,000 invested."
            ],
            riskFreeRate: "N/A",
            tradingDaysPerYear: TRADING_DAYS_PER_YEAR
        },
        provenance: buildProvenance(etfs, "Official JSE Issuer Factsheet TER Disclosures", freshnessTs),
        actions: top.slice(0, 4).map(p => ({ type: "view_etf", label: `View ${p.ticker} Profile`, ticker: p.ticker }))
    };
}

function handleRandShockQuery(query, portfolioAllocations, capitalZar, etfs, freshnessTs) {
    const q = String(query || "").toLowerCase();
    const pctMatch = q.match(/(\d+(?:\.\d+)?)\s*%/);
    const magnitudePct = pctMatch ? Math.min(50, Math.max(1, Number(pctMatch[1]))) : 10;
    const isStrengthen = q.includes("strong") || q.includes("appreciat") || q.includes("strengthen") || q.includes("rally");

    const { items } = normalizePortfolioInput(portfolioAllocations, etfs);
    let directZarPct = 0, randHedgePct = 0, directFxPct = 0, usdPct = 0;

    const perEtfRows = items.map(item => {
        const fx = classifyFxBuckets(item.etf);
        directZarPct += item.weightPct * fx.directZar;
        randHedgePct += item.weightPct * fx.randHedge;
        directFxPct += item.weightPct * fx.directFx;
        usdPct += item.weightPct * fx.usd;

        const etfFxBeta = fx.directFx + fx.randHedge * 0.65;
        const mult = isStrengthen ? ((1 / (1 + magnitudePct / 100)) - 1) : (magnitudePct / 100);
        const etfShockPct = round(etfFxBeta * mult * 100, 2);
        const contribPct = round((item.weightPct / 100) * etfShockPct, 2);
        return [
            item.ticker,
            `${item.weightPct.toFixed(1)}%`,
            `${round(etfFxBeta * 100, 0)}%`,
            `${etfShockPct >= 0 ? "+" : ""}${etfShockPct.toFixed(2)}%`,
            `${contribPct >= 0 ? "+" : ""}${contribPct.toFixed(2)}%`,
            `${contribPct >= 0 ? "+" : "-"}R ${Math.abs(Math.round((contribPct / 100) * capitalZar)).toLocaleString("en-ZA")}`
        ];
    });

    directZarPct = round(directZarPct, 1);
    randHedgePct = round(randHedgePct, 1);
    directFxPct = round(directFxPct, 1);
    const effBeta = round((directFxPct + randHedgePct * 0.65) / 100, 3);
    const mult = isStrengthen ? ((1 / (1 + magnitudePct / 100)) - 1) : (magnitudePct / 100);
    const portImpactPct = round(effBeta * mult * 100, 2);
    const portImpactZar = Math.round((portImpactPct / 100) * capitalZar);
    const postValue = Math.round(capitalZar + portImpactZar);

    const directionWord = isStrengthen ? "strengthened" : "weakened";
    return {
        intent: "rand_currency_shock",
        title: `Portfolio Currency Sensitivity: Rand ${isStrengthen ? "Appreciation" : "Depreciation"} (${isStrengthen ? "+" : "-"}${magnitudePct}% ZAR)`,
        factualData: {
            keyMetrics: [
                { label: `Est. Portfolio Impact (${isStrengthen ? "+" : "-"}${magnitudePct}% ZAR)`, value: `${portImpactPct >= 0 ? "+" : ""}${portImpactPct}%` },
                { label: "Estimated Rand Change", value: `${portImpactZar >= 0 ? "+" : "-"}R ${Math.abs(portImpactZar).toLocaleString("en-ZA")}` },
                { label: "Post-Shock Value", value: `R ${postValue.toLocaleString("en-ZA")}` },
                { label: "Direct FX / Rand-Hedge / Direct ZAR", value: `${directFxPct}% / ${randHedgePct}% / ${directZarPct}%` }
            ],
            summaryTable: {
                columns: ["ETF", "Portfolio Weight", "Effective FX Beta", "Est. ETF Move", "Portfolio Impact %", "Est. Rand Impact"],
                rows: perEtfRows,
                footnote: "Model estimate isolating pure FX translation (direct offshore = 1.0x FX sensitivity; JSE Rand-hedge offshore earnings = 0.65x; domestic SA ZAR assets = 0.0x)."
            },
            matchedEtfs: items.map(i => ({ ticker: i.ticker, name: i.etf.name || i.ticker, weightPct: i.weightPct, profileUrl: i.profile.profileUrl }))
        },
        deterministicInterpretation: {
            narrative: `If the South African Rand **${directionWord} by ${magnitudePct}%**, your portfolio's ZAR value is estimated to shift by **${portImpactPct >= 0 ? "+" : ""}${portImpactPct}%** (**${portImpactZar >= 0 ? "+" : "-"}R ${Math.abs(portImpactZar).toLocaleString("en-ZA")}**, from R ${Math.round(capitalZar).toLocaleString("en-ZA")} to R ${postValue.toLocaleString("en-ZA")}), holding underlying local-currency asset prices constant. Your portfolio carries **${directFxPct}%** direct foreign-currency exposure plus **${randHedgePct}%** indirect JSE Rand-hedge exposure (effective hard-currency beta **${effBeta}**).`,
            keyTakeaways: [
                `Direct foreign-currency assets (${directFxPct}%) translate 1-for-1 into ZAR on currency moves.`,
                `JSE Rand-hedge equities (${randHedgePct}%) contribute an estimated 0.65x FX cushion via offshore revenues.`,
                `Direct domestic ZAR exposure (${directZarPct}%) is insulated from direct FX translation, though second-order SARB rate effects can occur.`
            ],
            caveats: ["This is a ceteris paribus currency-translation model simulation — real market moves also involve equity/bond price reactions.", "Model estimates are not guaranteed outcomes."]
        },
        methodology: {
            title: "Direct & Indirect ZAR Currency Translation Model",
            formula: "ΔPortfolio_ZAR = (w_DirectFX × 1.0 + w_RandHedge × 0.65) × FX_Translation_Shock",
            steps: [
                "Decompose every held ETF into Direct ZAR, Indirect JSE Rand-Hedge, and Direct Foreign FX weights.",
                "Apply exact FX translation multiplier (+shock for ZAR depreciation; 1/(1+shock) − 1 for ZAR appreciation).",
                "Aggregate weighted % and Rand impact across the portfolio capital base."
            ],
            riskFreeRate: "N/A",
            tradingDaysPerYear: TRADING_DAYS_PER_YEAR
        },
        provenance: buildProvenance(etfs, "Portfolio Allocations + Currency Decomposition Model (Simulation)", freshnessTs),
        actions: [
            { type: "open_doctor", label: "Inspect Currency Risk in Portfolio Doctor" }
        ]
    };
}

function handleGoldExposure(etfs, freshnessTs) {
    const goldEtfs = etfs
        .filter(e => {
            const t = String(e.ticker || "").toUpperCase();
            const n = String(e.name || "").toLowerCase();
            return t === "GLD" || t === "ETFGLD" || (n.includes("gold") && !n.includes("miner"));
        })
        .map(e => computeEtfQuantProfile(e))
        .sort((a, b) => (a.terPct || 1) - (b.terPct || 1));

    const columns = ["Ticker", "ETF Name", "Issuer", "Price (ZAR)", "TER (%)", "1Y Return", "3Y CAGR", "5Y CAGR", "Volatility"];
    const rows = goldEtfs.map(p => [
        p.ticker, p.name, p.issuer,
        p.priceZar !== null ? `R ${p.priceZar}` : "N/A",
        p.terPct !== null ? `${p.terPct.toFixed(2)}%` : "N/A",
        p.cagr1Y !== null ? `${p.cagr1Y}%` : "N/A",
        p.cagr3Y !== null ? `${p.cagr3Y}%` : "N/A",
        p.cagr5Y !== null ? `${p.cagr5Y}%` : "N/A",
        p.annVolPct !== null ? `${p.annVolPct}%` : "N/A"
    ]);

    return {
        intent: "gold_exposure",
        title: "JSE ETFs Providing Physical Gold Exposure",
        factualData: {
            keyMetrics: [
                { label: "JSE Gold ETFs Found", value: String(goldEtfs.length) },
                { label: "Lowest TER Gold ETF", value: goldEtfs[0] ? `${goldEtfs[0].ticker} (${goldEtfs[0].terPct ?? "N/A"}%)` : "N/A" },
                { label: "Currency Backing", value: "USD Bullion (ZAR-translated)" }
            ],
            summaryTable: { columns, rows, footnote: "Physical gold ETFs hold vaulted London Good Delivery gold bullion and pay 0% dividends." },
            matchedEtfs: goldEtfs.map(p => ({ ticker: p.ticker, name: p.name, terPct: p.terPct, cagr1Y: p.cagr1Y, profileUrl: p.profileUrl }))
        },
        deterministicInterpretation: {
            narrative: goldEtfs.length > 0
                ? `There are **${goldEtfs.length}** physical gold ETF(s) in the JSE catalog: ${goldEtfs.map(g => `**${g.ticker}** (${g.name}, TER ${g.terPct ?? "N/A"}%)`).join(" and ")}. Because gold is priced in USD globally and traded in Rands on the JSE, physical gold ETFs serve both as a crisis hedge and an automatic Rand-depreciation hedge with 0% equity constituent overlap.`
                : "No physical gold ETFs found in the catalog.",
            keyTakeaways: goldEtfs.map(g => `${g.ticker} (${g.issuer}): TER ${g.terPct ?? "N/A"}%, 1Y ${g.cagr1Y ?? "N/A"}%, Vol ${g.annVolPct ?? "N/A"}%.`),
            caveats: ["Physical gold produces no income/dividend yield and is classified as a commodity (capped at 10% under Regulation 28 pension rules).", "ZAR returns fluctuate with both USD spot gold and the USD/ZAR exchange rate."]
        },
        methodology: {
            title: "Commodity & Gold ETF Screening Methodology",
            formula: "Filter: Physical Gold Bullion ETFs (excluding gold mining equities)",
            steps: [
                "Search the verified JSE ETF universe for physical bullion-backed gold trackers.",
                "Extract latest price, issuer TER, and historical ZAR total returns from EOD price series."
            ],
            riskFreeRate: "7.50% p.a.",
            tradingDaysPerYear: TRADING_DAYS_PER_YEAR
        },
        provenance: buildProvenance(etfs, "JSE ETF Catalog + Physical Bullion Issuer Disclosures", freshnessTs),
        actions: [
            ...(goldEtfs.length >= 2 ? [{ type: "compare_etfs", label: `Compare ${goldEtfs.map(g => g.ticker).join(" vs ")}`, tickers: goldEtfs.map(g => g.ticker) }] : []),
            ...goldEtfs.map(g => ({ type: "view_etf", label: `View ${g.ticker} Profile`, ticker: g.ticker }))
        ]
    };
}

function handlePortfolioCorrelation(portfolioAllocations, etfs, freshnessTs) {
    const { items } = normalizePortfolioInput(portfolioAllocations, etfs);
    const tickers = items.map(i => i.ticker);
    const returnsMap = {};
    items.forEach(i => { returnsMap[i.ticker] = calcDailyReturns(extractPrices(i.etf)); });

    const matrix = [];
    const pairs = [];
    for (let i = 0; i < tickers.length; i++) {
        const row = [tickers[i]];
        for (let j = 0; j < tickers.length; j++) {
            if (i === j) {
                row.push("1.00");
            } else {
                const rho = round(calcPearson(returnsMap[tickers[i]], returnsMap[tickers[j]]), 2);
                row.push(rho !== null ? rho.toFixed(2) : "N/A");
                if (j > i && rho !== null) {
                    pairs.push({ a: tickers[i], b: tickers[j], rho });
                }
            }
        }
        matrix.push(row);
    }

    const avgRho = pairs.length > 0 ? round(pairs.reduce((s, p) => s + p.rho, 0) / pairs.length, 2) : null;
    const highPairs = pairs.filter(p => p.rho >= 0.75).sort((a, b) => b.rho - a.rho);
    const lowPairs = [...pairs].sort((a, b) => a.rho - b.rho).slice(0, 2);

    return {
        intent: "portfolio_correlation",
        title: `Historical Return Correlation Matrix (${tickers.length} Portfolio ETFs)`,
        factualData: {
            keyMetrics: [
                { label: "Average Pairwise Correlation", value: avgRho !== null ? `ρ = ${avgRho}` : "N/A" },
                { label: "High-Correlation Pairs (≥0.75)", value: String(highPairs.length) },
                { label: "Lowest Correlated Pair", value: lowPairs[0] ? `${lowPairs[0].a}–${lowPairs[0].b} (${lowPairs[0].rho})` : "N/A" },
                { label: "Highest Correlated Pair", value: highPairs[0] ? `${highPairs[0].a}–${highPairs[0].b} (${highPairs[0].rho})` : (pairs.sort((a, b) => b.rho - a.rho)[0] ? `${pairs[0].a}–${pairs[0].b} (${pairs[0].rho})` : "N/A") }
            ],
            summaryTable: {
                columns: ["ETF", ...tickers],
                rows: matrix,
                footnote: "Pairwise Pearson correlation coefficients computed across aligned historical daily JSE returns (+1.00 = perfect co-movement, 0.00 = uncorrelated, −1.00 = inverse)."
            },
            matchedEtfs: items.map(i => ({ ticker: i.ticker, name: i.etf.name || i.ticker, weightPct: i.weightPct, profileUrl: i.profile.profileUrl }))
        },
        deterministicInterpretation: {
            narrative: avgRho !== null
                ? `Across your ${tickers.length} portfolio ETFs, the average pairwise daily return correlation is **ρ = ${avgRho}** (${avgRho >= 0.70 ? "high correlation concentration — holdings tend to move together during market sell-offs" : avgRho >= 0.45 ? "moderate cross-asset co-movement" : "well-diversified low-correlation structure"}). ${highPairs.length > 0 ? `Tightly correlated pairs (ρ ≥ 0.75): ${highPairs.map(p => `**${p.a}–${p.b}** (${p.rho})`).join(", ")}.` : "No ETF pairs exceed the 0.75 high-correlation threshold."}`
                : "At least two ETFs with overlapping EOD price histories are required to compute historical correlations.",
            keyTakeaways: [
                avgRho !== null ? `Portfolio average pairwise correlation: ρ = ${avgRho}.` : "Insufficient overlapping history.",
                lowPairs[0] ? `Best historical diversifier pair: ${lowPairs[0].a} and ${lowPairs[0].b} (ρ = ${lowPairs[0].rho}).` : "Add uncorrelated asset classes (bonds/gold) to lower correlation."
            ],
            caveats: ["Correlations are dynamic and historically tend to spike higher during acute systemic equity market crises."]
        },
        methodology: {
            title: "Aligned Daily Return Pearson Correlation",
            formula: "ρ(A, B) = Σ(r_A,t − r̄_A)(r_B,t − r̄_B) / √[ Σ(r_A,t − r̄_A)² · Σ(r_B,t − r̄_B)² ]",
            steps: [
                "Extract daily closing price histories for each ETF in the active portfolio and compute daily simple returns.",
                "Align overlapping return windows pairwise and calculate the Pearson correlation coefficient ρ."
            ],
            riskFreeRate: "N/A",
            tradingDaysPerYear: TRADING_DAYS_PER_YEAR
        },
        provenance: buildProvenance(etfs, "Aligned JSE EOD Daily Return Matrix", freshnessTs),
        actions: [
            { type: "open_doctor", label: "Inspect Full Risk & Correlation in Portfolio Doctor" }
        ]
    };
}

function handlePortfolioWeaknessesOrReport(portfolioAllocations, capitalZar, etfs, freshnessTs, isFullReport = false) {
    const { items } = normalizePortfolioInput(portfolioAllocations, etfs);
    const tickers = items.map(i => i.ticker);

    // Weighted TER & annual fee
    let weightedTer = 0;
    let directZar = 0, randHedge = 0, directFx = 0;
    const companyTotals = {};
    const companySources = {};

    items.forEach(item => {
        const w = item.weightPct / 100;
        weightedTer += w * (item.profile.terPct ?? 0.35);
        const fx = classifyFxBuckets(item.etf);
        directZar += item.weightPct * fx.directZar;
        randHedge += item.weightPct * fx.randHedge;
        directFx += item.weightPct * fx.directFx;

        (item.etf.holdings || []).forEach(h => {
            const name = String(h.name || "").trim();
            if (!name) return;
            const c = w * (Number(h.weight) || 0);
            companyTotals[name] = (companyTotals[name] || 0) + c;
            if (!companySources[name]) companySources[name] = [];
            companySources[name].push(`${item.ticker} (${round(c, 1)}%)`);
        });
    });

    weightedTer = round(weightedTer, 2);
    const annualFeeZar = Math.round((weightedTer / 100) * capitalZar);

    // Aligned portfolio return stream
    const seriesItems = items.map(i => ({ ...i, rets: calcDailyReturns(extractPrices(i.etf)) })).filter(i => i.rets.length >= 30);
    let portCagr = null, portVol = null, portSharpe = null, portSortino = null, portMaxDd = null;
    if (seriesItems.length > 0) {
        const minLen = Math.min(1250, ...seriesItems.map(s => s.rets.length));
        const wSum = seriesItems.reduce((s, i) => s + i.weightPct, 0) || 100;
        const portRets = [];
        for (let t = 0; t < minLen; t++) {
            let r = 0;
            seriesItems.forEach(s => {
                r += (s.weightPct / wSum) * s.rets[s.rets.length - minLen + t];
            });
            portRets.push(r);
        }
        const curve = [100];
        portRets.forEach(r => curve.push(curve[curve.length - 1] * (1 + r)));
        portCagr = round(calcCagr(curve[0], curve[curve.length - 1], portRets.length / TRADING_DAYS_PER_YEAR), 2);
        portVol = round(calcAnnVol(portRets), 2);
        const dDev = round(calcDownsideDev(portRets), 2);
        portMaxDd = round(calcMaxDrawdown(curve), 2);
        portSharpe = portVol > 0 ? round((portCagr - SA_RISK_FREE_RATE * 100) / portVol, 2) : null;
        portSortino = dDev > 0 ? round((portCagr - SA_RISK_FREE_RATE * 100) / dDev, 2) : null;
    }

    // Identify concrete weaknesses
    const weaknesses = [];
    const strengths = [];

    const maxEtf = [...items].sort((a, b) => b.weightPct - a.weightPct)[0];
    if (maxEtf && maxEtf.weightPct > 35) {
        weaknesses.push(`Single-ETF Concentration: ${maxEtf.ticker} carries ${maxEtf.weightPct.toFixed(1)}% of capital (>35% guideline).`);
    }
    const topCompanyEntry = Object.entries(companyTotals).sort((a, b) => b[1] - a[1])[0];
    if (topCompanyEntry && topCompanyEntry[1] >= 8) {
        weaknesses.push(`Single-Company Look-Through Exposure: ${topCompanyEntry[0]} accounts for ${round(topCompanyEntry[1], 1)}% across ${companySources[topCompanyEntry[0]].join(", ")}.`);
    }
    const duplicatedCompanies = Object.entries(companySources).filter(([, srcs]) => srcs.length >= 2);
    if (duplicatedCompanies.length >= 3) {
        weaknesses.push(`Constituent Duplication: ${duplicatedCompanies.length} underlying companies are held across multiple ETFs (e.g., ${duplicatedCompanies.slice(0, 3).map(([n]) => n).join(", ")}).`);
    }
    if (weightedTer > 0.35) {
        weaknesses.push(`Above-Median Fee Drag: Weighted TER of ${weightedTer.toFixed(2)}% (~R ${annualFeeZar.toLocaleString("en-ZA")}/yr) exceeds the 0.28% passive JSE peer median.`);
    } else {
        strengths.push(`Cost-Efficient Core: Weighted TER of ${weightedTer.toFixed(2)}% (~R ${annualFeeZar.toLocaleString("en-ZA")}/yr) keeps ongoing fee drag low.`);
    }
    const hasBonds = items.some(i => String(i.etf.assetClass || "").toLowerCase().includes("fixed") || String(i.etf.assetClass || "").toLowerCase().includes("bond"));
    if (!hasBonds) {
        weaknesses.push("Missing Fixed-Income Stabiliser: 0% allocation to sovereign or inflation-linked bonds leaves the portfolio exposed to equity drawdowns.");
    } else {
        strengths.push("Multi-Asset Cushion: Includes dedicated Fixed Income exposure to dampen equity volatility.");
    }
    if (directFx > 45) {
        weaknesses.push(`Regulation 28 Offshore Cap Exceeded: Direct offshore exposure is ${round(directFx, 1)}% (exceeds 45.0% statutory retirement ceiling; note TFSA/discretionary accounts are exempt).`);
    }
    if (directZar > 80) {
        weaknesses.push(`Domestic ZAR Concentration: ${round(directZar, 1)}% direct SA domestic exposure leaves real wealth vulnerable to sustained Rand weakness.`);
    }
    if (portSharpe !== null && portSharpe >= 0.45) {
        strengths.push(`Positive Historical Efficiency: Sharpe ratio of ${portSharpe} and Sortino of ${portSortino ?? "N/A"} over the 7.50% SARB benchmark.`);
    }

    const columns = ["ETF", "Weight", "Asset Class", "TER", "1Y Return", "Volatility", "Sharpe"];
    const rows = items.map(i => [
        i.ticker,
        `${i.weightPct.toFixed(1)}%`,
        i.profile.assetClass,
        i.profile.terPct !== null ? `${i.profile.terPct.toFixed(2)}%` : "N/A",
        i.profile.cagr1Y !== null ? `${i.profile.cagr1Y}%` : "N/A",
        i.profile.annVolPct !== null ? `${i.profile.annVolPct}%` : "N/A",
        i.profile.sharpe !== null ? i.profile.sharpe.toFixed(2) : "N/A"
    ]);

    return {
        intent: isFullReport ? "portfolio_analysis_report" : "portfolio_weaknesses",
        title: isFullReport ? `Comprehensive AI Portfolio Research Report (${tickers.length} ETFs)` : `Portfolio Weaknesses & Structural Audit (${weaknesses.length} Identified)`,
        factualData: {
            keyMetrics: [
                { label: "Weighted TER / Annual Fee", value: `${weightedTer.toFixed(2)}% (R ${annualFeeZar.toLocaleString("en-ZA")}/yr)` },
                { label: "Historical CAGR / Vol", value: `${portCagr ?? "N/A"}% / ${portVol ?? "N/A"}%` },
                { label: "Sharpe / Sortino", value: `${portSharpe ?? "N/A"} / ${portSortino ?? "N/A"}` },
                { label: "Max Drawdown", value: portMaxDd !== null ? `${portMaxDd}%` : "N/A" },
                { label: "Direct FX / Rand-Hedge / Direct ZAR", value: `${round(directFx, 1)}% / ${round(randHedge, 1)}% / ${round(directZar, 1)}%` },
                { label: "Weaknesses Flagged", value: String(weaknesses.length) }
            ],
            summaryTable: {
                columns,
                rows,
                footnote: `Evaluated on R ${Math.round(capitalZar).toLocaleString("en-ZA")} capital basis across ${tickers.length} ETFs.`
            },
            matchedEtfs: items.map(i => ({ ticker: i.ticker, name: i.etf.name || i.ticker, weightPct: i.weightPct, terPct: i.profile.terPct, profileUrl: i.profile.profileUrl })),
            weaknesses,
            strengths
        },
        deterministicInterpretation: {
            narrative: weaknesses.length > 0
                ? `Quantitative audit of your ${tickers.length}-ETF portfolio (R ${Math.round(capitalZar).toLocaleString("en-ZA")} basis, weighted TER **${weightedTer.toFixed(2)}%**, historical CAGR **${portCagr ?? "N/A"}%**, Sharpe **${portSharpe ?? "N/A"}**) identified **${weaknesses.length} key area(s) of vulnerability**:\n\n${weaknesses.map((w, idx) => `${idx + 1}. ${w}`).join("\n")}`
                : `Your ${tickers.length}-ETF portfolio shows well-balanced diversification, competitive costs (${weightedTer.toFixed(2)}% TER), and no severe structural breaches across the audited dimensions.`,
            keyTakeaways: [
                ...strengths.slice(0, 2).map(s => `Strength — ${s}`),
                ...weaknesses.slice(0, 3).map(w => `Weakness — ${w}`)
            ],
            caveats: [
                "Use the Portfolio Doctor's isolated Simulation Sandbox to test adjustments before making any live changes.",
                "Historical risk/return metrics do not guarantee future portfolio behaviour."
            ]
        },
        methodology: {
            title: "7-Dimension Portfolio Diagnostic Audit Methodology",
            formula: "Weighted TER = Σ w_i·TER_i  |  Look-Through = Σ w_i·h_ij  |  Sharpe = (CAGR − 7.5%) / σ",
            steps: [
                "Normalize active portfolio weights and align EOD daily return streams to calculate portfolio CAGR, volatility, Sharpe, Sortino, and max drawdown.",
                "Audit single-ETF weights (>35%), single-company look-through exposure (>8%), constituent duplication, currency exposure, Regulation 28 limits, and fee drag."
            ],
            riskFreeRate: "7.50% p.a.",
            tradingDaysPerYear: TRADING_DAYS_PER_YEAR
        },
        provenance: buildProvenance(etfs, "Active Portfolio Allocations + JSE EOD Price Series + Factsheet Holdings", freshnessTs),
        actions: [
            { type: "open_doctor", label: "Open 7-Dimension Portfolio Doctor & Simulator" },
            { type: "export_pdf", label: "Export Research Report to PDF" }
        ]
    };
}

function handleSingleEtfDeepDive(etf, etfs, freshnessTs) {
    const p = computeEtfQuantProfile(etf);
    const columns = ["Metric", "Verified Platform Value"];
    const rows = [
        ["Ticker & Name", `${p.ticker} — ${p.name}`],
        ["Issuer / Asset Class", `${p.issuer} · ${p.assetClass} (${p.geography})`],
        ["Latest Price (ZAR)", p.priceZar !== null ? `R ${p.priceZar}` : "N/A"],
        ["Total Expense Ratio (TER)", p.terPct !== null ? `${p.terPct.toFixed(2)}%` : "N/A"],
        ["Trailing Distribution Yield", `${p.yieldPct.toFixed(2)}%`],
        ["1Y / 3Y / 5Y CAGR", `${p.cagr1Y ?? "N/A"}% / ${p.cagr3Y ?? "N/A"}% / ${p.cagr5Y ?? "N/A"}%`],
        ["Annualised Volatility", p.annVolPct !== null ? `${p.annVolPct}%` : "N/A"],
        ["Sharpe / Sortino Ratio", `${p.sharpe ?? "N/A"} / ${p.sortino ?? "N/A"}`],
        ["Historical Max Drawdown", p.maxDrawdownPct !== null ? `${p.maxDrawdownPct}%` : "N/A"],
        ["Top Disclosed Holdings", p.holdings.slice(0, 5).map(h => `${h.name} (${h.weight}%)`).join(", ") || "See issuer factsheet"]
    ];

    return {
        intent: "etf_profile_lookup",
        title: `Verified ETF Intelligence Brief: ${p.ticker} (${p.name})`,
        factualData: {
            keyMetrics: [
                { label: "Latest Price", value: p.priceZar !== null ? `R ${p.priceZar}` : "N/A" },
                { label: "TER", value: p.terPct !== null ? `${p.terPct.toFixed(2)}%` : "N/A" },
                { label: "1Y Return / Sharpe", value: `${p.cagr1Y ?? "N/A"}% / ${p.sharpe ?? "N/A"}` },
                { label: "Volatility / Max DD", value: `${p.annVolPct ?? "N/A"}% / ${p.maxDrawdownPct ?? "N/A"}%` }
            ],
            summaryTable: { columns, rows, footnote: `Metrics calculated from ${p.historyDays} JSE trading days and latest issuer disclosures.` },
            matchedEtfs: [{ ticker: p.ticker, name: p.name, terPct: p.terPct, sharpe: p.sharpe, profileUrl: p.profileUrl }]
        },
        deterministicInterpretation: {
            narrative: `**${p.ticker}** (${p.name}), issued by **${p.issuer}**, provides **${p.assetClass}** exposure (${p.geography}) at a TER of **${p.terPct !== null ? `${p.terPct.toFixed(2)}%` : "N/A"}** and trailing distribution yield of **${p.yieldPct.toFixed(2)}%**. Over the available price history (${p.historyDays} sessions), it recorded a 1Y return of **${p.cagr1Y ?? "N/A"}%**, annualised volatility of **${p.annVolPct ?? "N/A"}%**, Sharpe ratio of **${p.sharpe ?? "N/A"}**, and maximum drawdown of **${p.maxDrawdownPct ?? "N/A"}%**.`,
            keyTakeaways: [
                `Cost & Income: ${p.terPct ?? "N/A"}% TER with ${p.yieldPct.toFixed(2)}% trailing yield.`,
                `Risk-Return Profile: Sharpe ${p.sharpe ?? "N/A"} at ${p.annVolPct ?? "N/A"}% volatility.`
            ],
            caveats: ["Review top constituent concentration and how this fund correlates with your existing holdings before allocating."]
        },
        methodology: {
            title: "Single-ETF Quantitative Evaluation",
            formula: "CAGR = (P_end/P_start)^(250/N) − 1  |  Sharpe = (CAGR − 7.5%) / σ_ann",
            steps: [
                "Retrieve verified ETF metadata, TER, yield, holdings, and historical daily closing prices from the JSE catalog.",
                "Calculate multi-horizon returns, volatility, Sharpe, Sortino, and max drawdown deterministically."
            ],
            riskFreeRate: "7.50% p.a.",
            tradingDaysPerYear: TRADING_DAYS_PER_YEAR
        },
        provenance: buildProvenance(etfs, "JSE ETF Catalog + EOD Price History + Factsheet Disclosures", freshnessTs),
        actions: [{ type: "view_etf", label: `Open Full ${p.ticker} Analytics Profile`, ticker: p.ticker }]
    };
}

function handleDividendOrGeneralQuery(query, etfs, freshnessTs) {
    const q = String(query || "").toLowerCase();
    if (q.includes("dividend") || q.includes("yield") || q.includes("income") || q.includes("distribution")) {
        const top = etfs
            .map(e => computeEtfQuantProfile(e))
            .filter(p => p.yieldPct > 0)
            .sort((a, b) => b.yieldPct - a.yieldPct)
            .slice(0, 8);
        return {
            intent: "dividend_leaders",
            title: "Highest Trailing Distribution Yield JSE ETFs",
            factualData: {
                keyMetrics: [
                    { label: "Top Yield Leader", value: top[0] ? `${top[0].ticker} (${top[0].yieldPct.toFixed(2)}%)` : "N/A" },
                    { label: "Distributing ETFs Found", value: String(top.length) }
                ],
                summaryTable: {
                    columns: ["Ticker", "ETF Name", "Asset Class", "Trailing Yield", "TER", "1Y Return"],
                    rows: top.map(p => [p.ticker, p.name, p.assetClass, `${p.yieldPct.toFixed(2)}%`, p.terPct !== null ? `${p.terPct.toFixed(2)}%` : "N/A", p.cagr1Y !== null ? `${p.cagr1Y}%` : "N/A"]),
                    footnote: "Trailing 12-month cash distributions divided by latest market price."
                },
                matchedEtfs: top.slice(0, 5).map(p => ({ ticker: p.ticker, name: p.name, yieldPct: p.yieldPct, profileUrl: p.profileUrl }))
            },
            deterministicInterpretation: {
                narrative: top[0]
                    ? `The highest trailing distribution yield in the JSE ETF catalog is **${top[0].ticker}** (${top[0].name}) at **${top[0].yieldPct.toFixed(2)}%** (${top[0].assetClass}, TER ${top[0].terPct ?? "N/A"}%). High-yielding SA bond, REIT, and dividend-focused equity ETFs provide cashflow, though total return and tax treatment (interest vs dividends vs REIT distributions) should be evaluated together.`
                    : "No distribution yield data available.",
                keyTakeaways: top.slice(0, 3).map((p, i) => `#${i + 1} ${p.ticker}: ${p.yieldPct.toFixed(2)}% yield, TER ${p.terPct ?? "N/A"}%.`),
                caveats: ["Historical distributions can vary with corporate payouts and SARB interest rate cycles."]
            },
            methodology: {
                title: "Trailing 12-Month Distribution Yield",
                formula: "Trailing Yield (%) = (Sum of Last 12M Distributions / Current Price) × 100",
                steps: ["Retrieve trailing distribution yields from the JSE ETF catalog and rank descending."],
                riskFreeRate: "N/A",
                tradingDaysPerYear: TRADING_DAYS_PER_YEAR
            },
            provenance: buildProvenance(etfs, "JSE Trailing Distribution Disclosures", freshnessTs),
            actions: top.slice(0, 3).map(p => ({ type: "view_etf", label: `View ${p.ticker} Profile`, ticker: p.ticker }))
        };
    }

    // General keyword retrieval across ETF catalog
    const keywords = q.split(/\s+/).filter(w => w.length >= 3 && !["which", "what", "are", "the", "etfs", "etf", "for", "with", "provide", "exposure", "best", "give", "show"].includes(w));
    const scored = etfs
        .map(e => {
            const hay = `${e.ticker} ${e.name || ""} ${e.assetClass || ""} ${e.issuer || ""} ${e.geography || ""}`.toLowerCase();
            let hits = 0;
            keywords.forEach(k => { if (hay.includes(k)) hits += 1; });
            return { etf: e, hits };
        })
        .filter(x => x.hits > 0)
        .sort((a, b) => b.hits - a.hits)
        .slice(0, 6);

    const profiles = (scored.length > 0 ? scored.map(x => x.etf) : etfs.slice(0, 5)).map(e => computeEtfQuantProfile(e));
    return {
        intent: "catalog_retrieval",
        title: `Verified JSE ETF Research Results (${profiles.length} Matched Funds)`,
        factualData: {
            keyMetrics: [
                { label: "Active JSE ETF Catalog", value: `${etfs.length} ETFs` },
                { label: "Matched Records", value: String(profiles.length) }
            ],
            summaryTable: {
                columns: ["Ticker", "ETF Name", "Asset Class", "TER", "1Y Return", "Sharpe"],
                rows: profiles.map(p => [p.ticker, p.name, p.assetClass, p.terPct !== null ? `${p.terPct.toFixed(2)}%` : "N/A", p.cagr1Y !== null ? `${p.cagr1Y}%` : "N/A", p.sharpe !== null ? p.sharpe.toFixed(2) : "N/A"]),
                footnote: "Retrieved directly from the verified JSE ETF catalog."
            },
            matchedEtfs: profiles.map(p => ({ ticker: p.ticker, name: p.name, terPct: p.terPct, profileUrl: p.profileUrl }))
        },
        deterministicInterpretation: {
            narrative: `Retrieved **${profiles.length}** matching JSE ETF(s) from the verified ${etfs.length}-fund database. You can ask to compare any two tickers (e.g., *"Compare STX40 and STXCAP"*), check look-through exposure (*"How much Naspers exposure do I have?"*), run a Rand shock, inspect portfolio correlations, or generate a full portfolio research report.`,
            keyTakeaways: profiles.slice(0, 3).map(p => `${p.ticker} (${p.name}): TER ${p.terPct ?? "N/A"}%, 1Y ${p.cagr1Y ?? "N/A"}%, Sharpe ${p.sharpe ?? "N/A"}.`),
            caveats: ["All numeric figures above come exclusively from verified platform records."]
        },
        methodology: {
            title: "Structured Catalog RAG Retrieval",
            formula: "Keyword & Mandate Match → Deterministic Quant Profile Calculation",
            steps: ["Query the structured JSE ETF database using extracted keywords and compute verified return, risk, and TER metrics."],
            riskFreeRate: "7.50% p.a.",
            tradingDaysPerYear: TRADING_DAYS_PER_YEAR
        },
        provenance: buildProvenance(etfs, "JSE ETF Analyzer Structured Database", freshnessTs),
        actions: profiles.slice(0, 3).map(p => ({ type: "view_etf", label: `View ${p.ticker} Profile`, ticker: p.ticker }))
    };
}

// ─── OPTIONAL SERVER-SIDE LLM INTERPRETATION (STRICTLY GROUNDED) ─────────────

async function enhanceWithServerLlm(query, groundedResult) {
    const apiKey = (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || "").trim();
    if (!apiKey || process.env.DISABLE_LLM_FOR_TESTS === "true") {
        return {
            ...groundedResult.deterministicInterpretation,
            provider: "deterministic-rag",
            model: "JSE-Quant-RAG-v1"
        };
    }

    const model = process.env.GEMINI_MODEL || "gemini-2.5-flash";
    const factsBundle = {
        question: query,
        title: groundedResult.title,
        keyMetrics: groundedResult.factualData.keyMetrics,
        tableColumns: groundedResult.factualData.summaryTable?.columns,
        tableRows: (groundedResult.factualData.summaryTable?.rows || []).slice(0, 10),
        methodology: groundedResult.methodology.title
    };

    const systemPrompt = [
        "You are an institutional South African JSE ETF Investment Research Analyst.",
        "STRICT ANTI-HALLUCINATION RULES:",
        "1. ONLY cite numbers, ETF tickers, TERs, returns, correlations, or holdings explicitly present in VERIFIED_FACTS below.",
        "2. NEVER invent any price, holding weight, return, or ETF ticker not in VERIFIED_FACTS.",
        "3. Present a clear, concise 2-3 sentence analytical interpretation explaining WHY these verified metrics matter for a South African ETF investor.",
        "4. NEVER present historical results as guaranteed future returns and NEVER provide personalised regulated FAIS financial advice.",
        `VERIFIED_FACTS:\n${JSON.stringify(factsBundle)}`
    ].join("\n");

    try {
        const upstreamUrl = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
        const resp = await fetch(upstreamUrl, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "x-goog-api-key": apiKey
            },
            body: JSON.stringify({
                contents: [{ parts: [{ text: systemPrompt }] }],
                generationConfig: { temperature: 0.2, maxOutputTokens: 380 }
            }),
            signal: AbortSignal.timeout(12000)
        });

        if (!resp.ok) throw new Error(`Upstream HTTP ${resp.status}`);
        const json = await resp.json();
        const text = json?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
        if (!text) throw new Error("Empty LLM output");

        return {
            narrative: text,
            keyTakeaways: groundedResult.deterministicInterpretation.keyTakeaways,
            caveats: groundedResult.deterministicInterpretation.caveats,
            provider: "gemini-rag",
            model
        };
    } catch (_) {
        return {
            ...groundedResult.deterministicInterpretation,
            provider: "deterministic-rag",
            model: "JSE-Quant-RAG-v1"
        };
    }
}

// ─── MAIN RAG ENTRY POINT ────────────────────────────────────────────────────

/**
 * Answers any natural-language JSE ETF or portfolio research query using
 * strict Retrieval-Augmented Generation (deterministic facts + grounded AI interpretation).
 */
async function answerResearchQuery({ query, portfolioAllocations, capitalZar = 250000, etfs = [], freshnessTimestamp = null, forceFullReport = false }) {
    const cleanQuery = String(query || "").trim();
    const q = cleanQuery.toLowerCase();
    const safeCapital = Number(capitalZar) > 0 ? Number(capitalZar) : 250000;
    const freshnessTs = freshnessTimestamp || new Date().toISOString();

    let grounded = null;

    if (forceFullReport || q.includes("full portfolio analysis") || q.includes("portfolio report") || q.includes("generate report")) {
        grounded = handlePortfolioWeaknessesOrReport(portfolioAllocations, safeCapital, etfs, freshnessTs, true);
    } else {
        const mentionedEtfs = extractMentionedEtfs(cleanQuery, etfs);

        // Route accurately across all Prompt 04 scenarios & general research queries
        if ((q.includes("compare") || q.includes(" vs ") || q.includes("versus") || q.includes("difference between")) && mentionedEtfs.length >= 2) {
            grounded = handleCompareEtfs(mentionedEtfs, etfs, freshnessTs);
        } else if (q.includes("risk-adjusted") || q.includes("sharpe") || (q.includes("best") && (q.includes("five year") || q.includes("5 year") || q.includes("5-year") || q.includes("5y")))) {
            grounded = handleBestRiskAdjusted5Y(etfs, freshnessTs);
        } else if (q.includes("global diversification") || (q.includes("global") && q.includes("diversif"))) {
            grounded = handleGlobalDiversification(etfs, freshnessTs);
        } else if (q.includes("rand") && (q.includes("weak") || q.includes("strong") || q.includes("depreciat") || q.includes("appreciat") || q.includes("shock") || q.includes("%"))) {
            grounded = handleRandShockQuery(cleanQuery, portfolioAllocations, safeCapital, etfs, freshnessTs);
        } else if (q.includes("correlation") && (q.includes("my ") || q.includes("portfolio") || q.includes("etfs"))) {
            grounded = handlePortfolioCorrelation(portfolioAllocations, etfs, freshnessTs);
        } else if (q.includes("weakness") || q.includes("weaknesses") || q.includes("diagnose my portfolio") || (q.includes("my portfolio") && (q.includes("risk") || q.includes("issue") || q.includes("problem") || q.includes("review") || q.includes("audit") || q.includes("analys")))) {
            grounded = handlePortfolioWeaknessesOrReport(portfolioAllocations, safeCapital, etfs, freshnessTs, false);
        } else if (q.includes("gold") && !q.includes("my portfolio")) {
            grounded = handleGoldExposure(etfs, freshnessTs);
        } else if (q.includes("lowest ter") || q.includes("cheapest") || q.includes("lowest fee") || q.includes("lowest cost")) {
            grounded = handleLowestTer(cleanQuery, etfs, freshnessTs);
        } else if ((q.includes("exposure") && (q.includes("my portfolio") || q.includes("do i have") || q.includes("across my"))) || q.includes("naspers") || q.includes("prosus")) {
            grounded = handleCompanyExposureQuery(cleanQuery, portfolioAllocations, safeCapital, etfs, freshnessTs);
        } else if (mentionedEtfs.length >= 2) {
            grounded = handleCompareEtfs(mentionedEtfs, etfs, freshnessTs);
        } else if (mentionedEtfs.length === 1) {
            grounded = handleSingleEtfDeepDive(mentionedEtfs[0], etfs, freshnessTs);
        } else {
            grounded = handleDividendOrGeneralQuery(cleanQuery, etfs, freshnessTs);
        }
    }

    const aiInterpretation = await enhanceWithServerLlm(cleanQuery || grounded.title, grounded);

    return {
        id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        timestamp: new Date().toISOString(),
        query: cleanQuery || grounded.title,
        intent: grounded.intent,
        title: grounded.title,
        factualData: grounded.factualData,
        aiInterpretation,
        methodology: grounded.methodology,
        provenance: grounded.provenance,
        actions: grounded.actions || []
    };
}

module.exports = {
    answerResearchQuery,
    computeEtfQuantProfile,
    extractMentionedEtfs,
    FAIS_ANALYST_DISCLAIMER
};
