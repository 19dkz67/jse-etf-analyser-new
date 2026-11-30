/**
 * server/routes/etfScanner.js
 * Advanced ETF Opportunity Scanner 2.0 Engine — adapted from `jse ai agents`
 * (backend/app/quantitative/radar.py :: OpportunityRadarEngine) and tailored
 * specifically for the JSE ETF universe.
 *
 * Implements:
 *   1. Configurable 10-Factor ETF Opportunity Scoring Framework (0-100) with
 *      dynamic missing-evidence weight renormalization (NEVER silently zeros
 *      missing inputs; reports `evidence_coverage_pct` and `missing_factors`).
 *   2. Independent 10-Factor ETF Risk Assessment Score (0-100, higher = riskier)
 *      with Low / Moderate / Elevated / High risk levels.
 *   3. 7-Tier Analytical Opportunity Classifications:
 *      Strong Buy Candidate | Buy Candidate | Accumulate | Watch | Neutral | Reduce | Avoid.
 *   4. Live technical indicator extraction (RSI-14, SMA-20/50/200, 52W range,
 *      annualized volatility, max drawdown, Sharpe ratio, Beta vs STX40).
 *   5. Live cross-referencing against Moneyweb + Sharenet SENS wire for both
 *      direct ETF notices and underlying top-10 constituent holdings.
 *   6. Full institutional multi-criteria filtering across 12 ETF dimensions.
 *
 * Endpoints:
 *   GET  /api/etf-scanner/opportunities
 *   GET  /api/etf-scanner/weights
 *   POST /api/etf-scanner/weights
 *   POST /api/etf-scanner/weights/reset
 */

const { sendJson, readJsonBody } = require('../lib/http');
const { getYahooMarketDataCache } = require('./marketData');
const sensLiveWire = require('../lib/sensLiveWire');

const SA_RISK_FREE_RATE_PCT = 7.75; // South African 1Y T-bill / STEFI proxy (%)

const ETF_SCANNER_DEFAULT_WEIGHTS = {
    cost_efficiency: 0.15,
    technical_trend: 0.15,
    momentum: 0.15,
    risk_adjusted_return: 0.10,
    relative_strength: 0.10,
    liquidity_tradability: 0.10,
    diversification_quality: 0.10,
    income_yield: 0.05,
    sens_sentiment: 0.05,
    macro_alignment: 0.05
};

const ETF_SCANNER_FACTOR_LABELS = {
    cost_efficiency: 'Cost Efficiency (TER)',
    technical_trend: 'Technical Trend (SMA)',
    momentum: 'Momentum & RSI',
    risk_adjusted_return: 'Risk-Adjusted (Sharpe)',
    relative_strength: 'Rel. Strength vs Top 40',
    liquidity_tradability: 'Liquidity & ADTV',
    diversification_quality: 'Diversification & HHI',
    income_yield: 'Distribution Yield',
    sens_sentiment: 'SENS & Holdings Pulse',
    macro_alignment: 'Macro & Regime Fit'
};

let _activeWeights = { ...ETF_SCANNER_DEFAULT_WEIGHTS };
let _cachedScanResult = null;
let _cachedScanAt = 0;
const SCAN_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes

// ─── Numeric & Technical Helpers ─────────────────────────────────────────

function clamp(v, lo = 0, hi = 100) {
    return Math.max(lo, Math.min(hi, Number(v)));
}

function finite(v) {
    if (v === null || v === undefined || typeof v === 'boolean' || v === '') return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
}

function round1(v) {
    return Number.isFinite(v) ? Math.round(v * 10) / 10 : null;
}

function round2(v) {
    return Number.isFinite(v) ? Math.round(v * 100) / 100 : null;
}

function isForeignOffshoreEtf(etf) {
    const ac = String(etf.assetClass || '').toLowerCase();
    const tk = String(etf.ticker || '').toUpperCase();
    const nm = String(etf.name || '').toLowerCase();
    return (
        ac.includes('global') ||
        ac.includes('offshore') ||
        ac.includes('international') ||
        nm.includes('global') ||
        nm.includes('msci') ||
        nm.includes('s&p') ||
        nm.includes('nasdaq') ||
        nm.includes('world') ||
        nm.includes('china') ||
        nm.includes('us ') ||
        nm.includes('euro') ||
        nm.includes('uk ') ||
        nm.includes('emerging') ||
        /(500|WDM|4IR|WORLD|NDQ|SP5|GLB|EUS|EMK|CHN|WLD|ACW|US|GB|EU)/.test(tk)
    );
}

function computeSma(arr, period) {
    if (!Array.isArray(arr) || arr.length < period) return null;
    let sum = 0;
    for (let i = arr.length - period; i < arr.length; i++) sum += arr[i];
    return sum / period;
}

function computeRsi14(prices) {
    if (!Array.isArray(prices) || prices.length < 16) return null;
    const period = 14;
    const start = Math.max(1, prices.length - 60);
    let gains = 0;
    let losses = 0;
    const count = Math.min(period, prices.length - start);
    if (count < period) return null;

    for (let i = start; i < start + period; i++) {
        const diff = prices[i] - prices[i - 1];
        if (diff >= 0) gains += diff;
        else losses += Math.abs(diff);
    }
    let avgGain = gains / period;
    let avgLoss = losses / period;

    for (let i = start + period; i < prices.length; i++) {
        const diff = prices[i] - prices[i - 1];
        const g = diff > 0 ? diff : 0;
        const l = diff < 0 ? Math.abs(diff) : 0;
        avgGain = ((avgGain * (period - 1)) + g) / period;
        avgLoss = ((avgLoss * (period - 1)) + l) / period;
    }

    if (avgLoss === 0) return avgGain === 0 ? 50.0 : 95.0;
    const rs = avgGain / avgLoss;
    return 100 - (100 / (1 + rs));
}

function computeDailyReturns(prices) {
    const out = [];
    for (let i = 1; i < prices.length; i++) {
        if (prices[i - 1] > 0 && prices[i] > 0) {
            out.push((prices[i] - prices[i - 1]) / prices[i - 1]);
        }
    }
    return out;
}

function computeTechnicals(prices, benchmarkReturns) {
    const clean = Array.isArray(prices)
        ? prices.map(Number).filter(p => Number.isFinite(p) && p > 0)
        : [];
    if (clean.length < 5) {
        return {
            price: clean[clean.length - 1] || null,
            sma20: null,
            sma50: null,
            sma200: null,
            rsi14: null,
            pctFrom52wHigh: null,
            range52wPos: null,
            volatilityAnn: null,
            maxDrawdownPct: null,
            betaTop40: null,
            goldenCross: false,
            aboveSma50: false,
            aboveSma200: false,
            r5: null,
            r21: null,
            r63: null,
            r126: null,
            r250: null
        };
    }

    const last = clean[clean.length - 1];
    const sma20 = computeSma(clean, 20);
    const sma50 = computeSma(clean, 50);
    const sma200 = computeSma(clean, Math.min(200, clean.length >= 120 ? clean.length : 200));
    const rsi14 = computeRsi14(clean);

    const win250 = clean.slice(-250);
    let hi52 = -Infinity;
    let lo52 = Infinity;
    let peak = win250[0];
    let maxDd = 0;
    for (const p of win250) {
        if (p > hi52) hi52 = p;
        if (p < lo52) lo52 = p;
        if (p > peak) peak = p;
        const dd = peak > 0 ? ((peak - p) / peak) * 100 : 0;
        if (dd > maxDd) maxDd = dd;
    }

    const pctFrom52wHigh = hi52 > 0 ? ((last - hi52) / hi52) * 100 : null;
    const range52wPos = (hi52 > lo52) ? ((last - lo52) / (hi52 - lo52)) * 100 : 50;

    const rets = computeDailyReturns(win250);
    let volatilityAnn = null;
    if (rets.length >= 15) {
        const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
        const variance = rets.reduce((a, r) => a + (r - mean) ** 2, 0) / (rets.length - 1);
        volatilityAnn = Math.sqrt(variance) * Math.sqrt(252) * 100;
    }

    let betaTop40 = null;
    if (Array.isArray(benchmarkReturns) && benchmarkReturns.length >= 20 && rets.length >= 20) {
        const n = Math.min(rets.length, benchmarkReturns.length);
        const a = rets.slice(-n);
        const b = benchmarkReturns.slice(-n);
        const mA = a.reduce((s, x) => s + x, 0) / n;
        const mB = b.reduce((s, x) => s + x, 0) / n;
        let cov = 0;
        let varB = 0;
        for (let i = 0; i < n; i++) {
            cov += (a[i] - mA) * (b[i] - mB);
            varB += (b[i] - mB) ** 2;
        }
        if (varB > 1e-10) betaTop40 = cov / varB;
    }

    const retLookback = (days) => {
        if (clean.length <= days) return null;
        const base = clean[clean.length - 1 - days];
        return base > 0 ? ((last - base) / base) * 100 : null;
    };

    return {
        price: round2(last),
        sma20: round2(sma20),
        sma50: round2(sma50),
        sma200: round2(sma200),
        rsi14: round1(rsi14),
        pctFrom52wHigh: round1(pctFrom52wHigh),
        range52wPos: round1(range52wPos),
        volatilityAnn: round1(volatilityAnn),
        maxDrawdownPct: round1(maxDd),
        betaTop40: round2(betaTop40),
        goldenCross: Boolean(sma50 && sma200 && sma50 > sma200),
        aboveSma50: Boolean(sma50 && last > sma50),
        aboveSma200: Boolean(sma200 && last > sma200),
        r5: round2(retLookback(5)),
        r21: round2(retLookback(21)),
        r63: round2(retLookback(63)),
        r126: round2(retLookback(126)),
        r250: clean.length >= 245 ? round2(retLookback(Math.min(249, clean.length - 1))) : null
    };
}

// ─── Constituent Ticker Matching Against Live SENS Wire ──────────────────

const HOLDING_NAME_TO_JSE_TICKER = {
    naspers: 'NPN', prosus: 'PRX', firstrand: 'FSR', 'standard bank': 'SBK',
    capitec: 'CPI', 'gold fields': 'GFI', anglogold: 'ANG', harmony: 'HAR',
    sasol: 'SOL', shoprite: 'SHP', mtn: 'MTN', vodacom: 'VOD',
    'anglo american': 'AGL', impala: 'IMP', sibanye: 'SSW', northam: 'NPH',
    nedbank: 'NED', absa: 'ABG', sanlam: 'SLM', discovery: 'DSY',
    bidcorp: 'BID', bidvest: 'BVT', clicks: 'CLS', 'pick n pay': 'PIK',
    woolworths: 'WHL', 'mr price': 'MRP', foschini: 'TFG', pepkor: 'PPH',
    growthpoint: 'GRT', nepi: 'NRP', redefine: 'RDF', resilient: 'RES',
    hyprop: 'HYP', vukile: 'VKE', fortress: 'FFB', aspen: 'APN',
    richemont: 'CFR', 'british american': 'BTI', exxaro: 'EXX', kumba: 'KIO',
    mondi: 'MNP', sappi: 'SAP', remgro: 'REM', 'old mutual': 'OMU',
    investec: 'INL', outsurance: 'OUT', tiger: 'TBS', telkom: 'TKG',
    'blue label': 'BLU', 'blu label': 'BLU', multichoice: 'MCG', thungela: 'TGA'
};

function buildSensIndex() {
    const archive = sensLiveWire.loadArchiveFromDisk();
    const stories = Array.isArray(archive?.stories) ? archive.stories : [];
    const byTicker = new Map();
    for (const s of stories) {
        const tk = String(s.companyTicker || s.ticker || '').toUpperCase().trim();
        if (!tk) continue;
        if (!byTicker.has(tk)) byTicker.set(tk, []);
        byTicker.get(tk).push(s);
    }
    return { byTicker, totalStories: stories.length };
}

function getEtfSensSignals(etf, sensIndex) {
    const matched = [];
    const seenIds = new Set();

    const addStories = (tk, relation) => {
        const list = sensIndex.byTicker.get(tk) || [];
        for (const s of list) {
            if (seenIds.has(s.id)) continue;
            seenIds.add(s.id);
            matched.push({ ...s, relation });
        }
    };

    const etfTk = String(etf.ticker || '').toUpperCase();
    addStories(etfTk, 'Direct ETF Filing');

    const holdings = Array.isArray(etf.holdings) ? etf.holdings : [];
    for (const h of holdings) {
        const hName = String(h?.name || h || '').toLowerCase();
        const hTk = String(h?.ticker || '').toUpperCase().trim();
        if (hTk) addStories(hTk, `Holding (${hTk})`);
        for (const [kw, mappedTk] of Object.entries(HOLDING_NAME_TO_JSE_TICKER)) {
            if (hName.includes(kw)) {
                addStories(mappedTk, `Holding (${mappedTk})`);
            }
        }
    }

    let pos = 0;
    let neg = 0;
    let cautionary = 0;
    for (const m of matched) {
        const sent = String(m.sentiment || m.financialImpact || 'Neutral').toLowerCase();
        const cat = String(m.pro30Category || m.category || '').toLowerCase();
        if (sent.includes('positive')) pos++;
        if (sent.includes('negative')) neg++;
        if (cat.includes('cautionary') || cat.includes('litigation')) cautionary++;
    }

    return {
        totalCount: matched.length,
        positiveCount: pos,
        negativeCount: neg,
        cautionaryCount: cautionary,
        recentItems: matched.slice(0, 4).map(m => ({
            ticker: m.companyTicker || m.ticker,
            relation: m.relation,
            headline: m.title || m.headline,
            date: m.date,
            sentiment: m.sentiment || 'Neutral',
            category: m.pro30Category || m.category || 'SENS',
            url: m.url
        }))
    };
}

// ─── Core 10-Factor ETF Risk & Opportunity Scorers ───────────────────────

function classifyOpportunity(oppScore, riskScore) {
    if (oppScore >= 76.0 && riskScore < 68.0) return ['Strong Buy Candidate', 'High'];
    if (oppScore >= 66.0 && riskScore < 76.0) return ['Buy Candidate', 'High'];
    if (oppScore >= 58.0) return ['Accumulate', 'Medium'];
    if (oppScore >= 48.0) return ['Watch', 'Medium'];
    if (oppScore >= 38.0) return ['Neutral', 'Low'];
    if (oppScore >= 28.0) return ['Reduce', 'Low'];
    return ['Avoid', 'Low'];
}

function classifyRiskLevel(riskScore) {
    if (riskScore < 32.0) return 'Low';
    if (riskScore < 54.0) return 'Moderate';
    if (riskScore < 72.0) return 'Elevated';
    return 'High';
}

function computeHoldingsStats(etf) {
    const holdings = Array.isArray(etf.holdings) ? etf.holdings : [];
    const weights = holdings
        .map(h => finite(h?.weight ?? h?.allocation))
        .filter(w => w !== null && w > 0);
    if (weights.length === 0) {
        return { count: 0, top1Weight: null, top5Weight: null, hhi: null, effectiveN: null };
    }
    const sorted = [...weights].sort((a, b) => b - a);
    const sumW = sorted.reduce((a, b) => a + b, 0);
    const scale = sumW > 1.5 ? 1 : 100; // normalize to %
    const pctWeights = sorted.map(w => w * scale);
    const top1Weight = pctWeights[0];
    const top5Weight = pctWeights.slice(0, 5).reduce((a, b) => a + b, 0);
    const hhi = pctWeights.reduce((acc, w) => acc + (w / 100) ** 2, 0);
    const effectiveN = hhi > 0 ? 1 / hhi : null;
    return {
        count: pctWeights.length,
        top1Weight: round1(top1Weight),
        top5Weight: round1(top5Weight),
        hhi: round2(hhi),
        effectiveN: round1(effectiveN)
    };
}

function calculateEtfRiskAssessment(etf, tech, holdStats, sensSignals, isOffshore) {
    const components = [];
    const ac = String(etf.assetClass || 'Equity');
    const acLow = ac.toLowerCase();
    const ter = finite(etf.ter);
    const adtv = finite(etf.adtvZar ?? etf.dailyVolumeZar);
    const aumM = finite(etf.aumZarMillions ?? etf.aum);

    // 1. Annualized volatility
    if (tech.volatilityAnn !== null) {
        const sVol = clamp((tech.volatilityAnn - 6.0) * 2.8);
        components.push(['historical_volatility', 'Annualized Volatility', round1(sVol), `${tech.volatilityAnn.toFixed(1)}% annualized vol`]);
    } else {
        components.push(['historical_volatility', 'Annualized Volatility', null, 'Daily return history insufficient']);
    }

    // 2. Max 1Y drawdown
    if (tech.maxDrawdownPct !== null) {
        const sDd = clamp(tech.maxDrawdownPct * 2.4);
        components.push(['max_drawdown', 'Maximum 1Y Drawdown', round1(sDd), `-${tech.maxDrawdownPct.toFixed(1)}% peak-to-trough`]);
    } else {
        components.push(['max_drawdown', 'Maximum 1Y Drawdown', null, 'Drawdown history unavailable']);
    }

    // 3. Beta vs JSE Top 40
    if (tech.betaTop40 !== null) {
        const sBeta = clamp((Math.abs(tech.betaTop40) - 0.35) * 62.0);
        components.push(['beta_top40', 'Market Beta (vs STX40)', round1(sBeta), `Beta ${tech.betaTop40.toFixed(2)} vs JSE Top 40`]);
    } else {
        components.push(['beta_top40', 'Market Beta (vs STX40)', null, 'Empirical beta unavailable']);
    }

    // 4. Liquidity & spread risk
    if (adtv !== null && adtv > 0) {
        let sLiq = 82;
        if (adtv >= 30_000_000) sLiq = 14;
        else if (adtv >= 10_000_000) sLiq = 28;
        else if (adtv >= 3_000_000) sLiq = 48;
        else if (adtv >= 750_000) sLiq = 66;
        components.push(['liquidity_risk', 'Liquidity & Spread Risk', sLiq, `ADTV R${(adtv / 1e6).toFixed(2)}m/day`]);
    } else if (aumM !== null && aumM > 0) {
        const sLiq = aumM >= 5000 ? 20 : (aumM >= 1000 ? 40 : 68);
        components.push(['liquidity_risk', 'Liquidity & Spread Risk', sLiq, `AUM R${aumM.toFixed(0)}m liquidity proxy`]);
    } else {
        components.push(['liquidity_risk', 'Liquidity & Spread Risk', null, 'ADTV and AUM unavailable']);
    }

    // 5. Fee drag risk (TER)
    if (ter !== null) {
        const sFee = clamp((ter - 0.08) * 95.0);
        components.push(['fee_drag', 'TER Cost Drag Risk', round1(sFee), `Net TER ${ter.toFixed(2)}% p.a.`]);
    } else {
        components.push(['fee_drag', 'TER Cost Drag Risk', null, 'TER unavailable']);
    }

    // 6. Single-stock / constituent concentration risk
    if (holdStats.top1Weight !== null) {
        let sConc = 30;
        if (acLow.includes('commodit') || holdStats.top1Weight >= 60) sConc = 84;
        else if (holdStats.top1Weight >= 25) sConc = 68;
        else if (holdStats.top1Weight >= 14) sConc = 50;
        else if (holdStats.top1Weight >= 8) sConc = 34;
        else sConc = 20;
        components.push(['concentration_risk', 'Constituent Concentration', sConc, `Top holding ${holdStats.top1Weight.toFixed(1)}% · Top 5 ${holdStats.top5Weight.toFixed(1)}%`]);
    } else {
        components.push(['concentration_risk', 'Constituent Concentration', null, 'Constituent holdings breakdown unavailable']);
    }

    // 7. Currency / offshore FX risk
    if (isOffshore) {
        components.push(['fx_currency_risk', 'Currency & Offshore FX Risk', 58.0, 'Unhedged offshore currency translation sensitivity']);
    } else if (acLow.includes('commodit')) {
        components.push(['fx_currency_risk', 'Currency & Offshore FX Risk', 62.0, 'USD-priced global commodity & ZAR FX sensitivity']);
    } else {
        components.push(['fx_currency_risk', 'Currency & Offshore FX Risk', 26.0, 'ZAR-denominated domestic SA exposure']);
    }

    // 8. Technical overextension / breakdown risk
    if (tech.rsi14 !== null) {
        let sTech = 32;
        let note = `RSI(14) ${tech.rsi14.toFixed(1)} in balanced range`;
        if (tech.rsi14 >= 78) { sTech = 78; note = `Overbought RSI(14) ${tech.rsi14.toFixed(1)} pullback risk`; }
        else if (tech.rsi14 <= 26) { sTech = 68; note = `Deeply oversold RSI(14) ${tech.rsi14.toFixed(1)} downtrend stress`; }
        else if (!tech.aboveSma200 && tech.sma200 !== null) { sTech = 58; note = `Trading below SMA-200 (R${tech.sma200})`; }
        components.push(['technical_stress', 'Technical Overextension', sTech, note]);
    } else {
        components.push(['technical_stress', 'Technical Overextension', null, 'RSI-14 unavailable']);
    }

    // 9. SENS event & constituent disclosure risk
    if (sensSignals.cautionaryCount > 0 || sensSignals.negativeCount > 0) {
        const sEvt = clamp(42 + sensSignals.cautionaryCount * 22 + sensSignals.negativeCount * 15);
        components.push(['sens_event_risk', 'SENS Disclosure Risk', round1(sEvt), `${sensSignals.cautionaryCount} cautionary / ${sensSignals.negativeCount} negative SENS notices`]);
    } else {
        components.push(['sens_event_risk', 'SENS Disclosure Risk', 20.0, 'No active negative or cautionary SENS flags']);
    }

    // 10. Asset-class cyclicality
    let sClass = 48.0;
    let cNote = `${ac} core market profile`;
    if (acLow.includes('fixed income') || acLow.includes('bond') || acLow.includes('money') || acLow.includes('cash')) {
        sClass = 22.0;
        cNote = `Defensive ${ac} income profile`;
    } else if (acLow.includes('commodit')) {
        sClass = 72.0;
        cNote = 'Single-commodity cyclical volatility';
    } else if (acLow.includes('real estate') || acLow.includes('property')) {
        sClass = 56.0;
        cNote = 'Rate-sensitive listed property / REIT exposure';
    } else if (acLow.includes('multi')) {
        sClass = 36.0;
        cNote = 'Diversified multi-asset risk smoothing';
    }
    components.push(['asset_class_risk', 'Asset-Class Cyclicality', sClass, cNote]);

    const avail = components.filter(c => c[2] !== null);
    const missing = components.filter(c => c[2] === null).map(c => c[0]);
    const riskScore = avail.length > 0
        ? round1(avail.reduce((acc, c) => acc + c[2], 0) / avail.length)
        : 50.0;
    const coveragePct = round1((avail.length / components.length) * 100);

    return {
        risk_score: riskScore,
        risk_level: classifyRiskLevel(riskScore),
        risk_evidence_coverage_pct: coveragePct,
        missing_risk_factors: missing,
        risk_breakdown: components.map(([key, label, score, detail]) => ({
            key,
            label,
            score,
            status: score !== null ? 'available' : 'missing',
            detail
        }))
    };
}

function evaluateEtfOpportunity(etf, ctx) {
    const {
        weights,
        stx40Ret1Y,
        stx40Ret3M,
        stx40Returns,
        sensIndex,
        peerMedianTerByClass
    } = ctx;

    const prices = Array.isArray(etf.history) && etf.history.length > 0 ? etf.history : [];
    const tech = computeTechnicals(prices, stx40Returns);
    const holdStats = computeHoldingsStats(etf);
    const sensSignals = getEtfSensSignals(etf, sensIndex);
    const isOffshore = isForeignOffshoreEtf(etf);

    const ter = finite(etf.ter);
    const yld = finite(etf.yield);
    const r1m = finite(etf.r30) ?? tech.r21;
    const r3m = finite(etf.r90) ?? tech.r63;
    const r6m = finite(etf.r180) ?? tech.r126;
    const r1y = finite(etf.r250) ?? tech.r250;
    const r3y = finite(etf.r750);
    const adtv = finite(etf.adtvZar ?? etf.dailyVolumeZar);
    const aumM = finite(etf.aumZarMillions ?? etf.aum);
    const ac = String(etf.assetClass || 'SA Equity');
    const acLow = ac.toLowerCase();

    const sharpe = (r1y !== null && tech.volatilityAnn !== null && tech.volatilityAnn > 0.5)
        ? round2((r1y - SA_RISK_FREE_RATE_PCT) / tech.volatilityAnn)
        : null;

    const rs1Y = (r1y !== null && stx40Ret1Y !== null) ? round1(r1y - stx40Ret1Y) : null;
    const rs3M = (r3m !== null && stx40Ret3M !== null) ? round1(r3m - stx40Ret3M) : null;

    const factorRaw = {};

    // 1. Cost Efficiency (15%)
    if (ter !== null) {
        let base = 24;
        if (ter <= 0.10) base = 96;
        else if (ter <= 0.20) base = 88;
        else if (ter <= 0.30) base = 79;
        else if (ter <= 0.45) base = 68;
        else if (ter <= 0.65) base = 54;
        else if (ter <= 0.85) base = 40;
        const peerMed = peerMedianTerByClass[ac];
        let peerNote = '';
        if (peerMed && ter < peerMed) {
            base = clamp(base + 5);
            peerNote = ` (below ${ac} median ${peerMed.toFixed(2)}%)`;
        }
        factorRaw.cost_efficiency = [round1(base), `Net TER ${ter.toFixed(2)}%${peerNote}`];
    } else {
        factorRaw.cost_efficiency = [null, 'TER unavailable'];
    }

    // 2. Technical Trend (15%)
    if (tech.price !== null && (tech.sma50 !== null || tech.sma20 !== null)) {
        let score = 48;
        const notes = [];
        if (tech.sma20 && tech.price > tech.sma20) { score += 10; notes.push('Above SMA20'); }
        else if (tech.sma20) { score -= 8; notes.push('Below SMA20'); }

        if (tech.sma50 && tech.price > tech.sma50) { score += 16; notes.push('Above SMA50'); }
        else if (tech.sma50) { score -= 14; notes.push('Below SMA50'); }

        if (tech.sma200 && tech.price > tech.sma200) { score += 16; notes.push('Above SMA200'); }
        else if (tech.sma200) { score -= 12; notes.push('Below SMA200'); }

        if (tech.goldenCross) { score += 10; notes.push('Golden Cross'); }
        if (tech.range52wPos !== null && tech.range52wPos >= 80) { score += 6; notes.push('Near 52W High'); }
        factorRaw.technical_trend = [round1(clamp(score)), notes.join(' · ') || 'Neutral trend'];
    } else {
        factorRaw.technical_trend = [null, 'Insufficient price history for SMA trend'];
    }

    // 3. Momentum & RSI (15%)
    const momParts = [];
    if (r1m !== null) momParts.push(clamp(50 + r1m * 3.0));
    if (r3m !== null) momParts.push(clamp(50 + r3m * 2.0));
    if (r6m !== null) momParts.push(clamp(50 + r6m * 1.4));
    if (r1y !== null) momParts.push(clamp(50 + r1y * 1.1));
    if (momParts.length > 0) {
        let mScore = momParts.reduce((a, b) => a + b, 0) / momParts.length;
        let rsiNote = '';
        if (tech.rsi14 !== null) {
            if (tech.rsi14 >= 50 && tech.rsi14 <= 68) { mScore += 6; rsiNote = ` · RSI ${tech.rsi14.toFixed(0)} sweet spot`; }
            else if (tech.rsi14 > 78) { mScore -= 8; rsiNote = ` · RSI ${tech.rsi14.toFixed(0)} overbought`; }
            else if (tech.rsi14 < 32) { mScore -= 4; rsiNote = ` · RSI ${tech.rsi14.toFixed(0)} oversold`; }
            else { rsiNote = ` · RSI ${tech.rsi14.toFixed(0)}`; }
        }
        const mSummary = [
            r1m !== null ? `1M ${r1m >= 0 ? '+' : ''}${r1m.toFixed(1)}%` : null,
            r3m !== null ? `3M ${r3m >= 0 ? '+' : ''}${r3m.toFixed(1)}%` : null,
            r1y !== null ? `1Y ${r1y >= 0 ? '+' : ''}${r1y.toFixed(1)}%` : null
        ].filter(Boolean).join(', ');
        factorRaw.momentum = [round1(clamp(mScore)), `${mSummary}${rsiNote}`];
    } else {
        factorRaw.momentum = [null, 'Trailing return history unavailable'];
    }

    // 4. Risk-Adjusted Return (Sharpe, 10%)
    if (sharpe !== null) {
        const sSharpe = clamp(45 + sharpe * 28.0);
        factorRaw.risk_adjusted_return = [round1(sSharpe), `Sharpe ${sharpe.toFixed(2)} (vs ${SA_RISK_FREE_RATE_PCT}% SA Rf) · Vol ${tech.volatilityAnn.toFixed(1)}%`];
    } else {
        factorRaw.risk_adjusted_return = [null, 'Sharpe ratio unavailable'];
    }

    // 5. Relative Strength vs JSE Top 40 (10%)
    if (rs1Y !== null || rs3M !== null) {
        const vals = [];
        if (rs1Y !== null) vals.push(clamp(50 + rs1Y * 1.8));
        if (rs3M !== null) vals.push(clamp(50 + rs3M * 2.5));
        const sRs = vals.reduce((a, b) => a + b, 0) / vals.length;
        const rsDesc = [
            rs1Y !== null ? `1Y Alpha ${rs1Y >= 0 ? '+' : ''}${rs1Y.toFixed(1)}%` : null,
            rs3M !== null ? `3M Alpha ${rs3M >= 0 ? '+' : ''}${rs3M.toFixed(1)}%` : null
        ].filter(Boolean).join(' · ');
        factorRaw.relative_strength = [round1(sRs), `${rsDesc} vs STX40`];
    } else {
        factorRaw.relative_strength = [null, 'Benchmark relative strength unavailable'];
    }

    // 6. Liquidity & Tradability (10%)
    if (adtv !== null && adtv > 0) {
        let sLiq = 30;
        if (adtv >= 40_000_000) sLiq = 96;
        else if (adtv >= 15_000_000) sLiq = 86;
        else if (adtv >= 5_000_000) sLiq = 74;
        else if (adtv >= 1_500_000) sLiq = 60;
        else if (adtv >= 400_000) sLiq = 44;
        const aumNote = aumM ? ` · AUM R${aumM.toFixed(0)}m` : '';
        factorRaw.liquidity_tradability = [sLiq, `ADTV R${(adtv / 1e6).toFixed(2)}m/day${aumNote}`];
    } else if (aumM !== null && aumM > 0) {
        const sLiq = aumM >= 5000 ? 84 : (aumM >= 1500 ? 68 : 48);
        factorRaw.liquidity_tradability = [sLiq, `AUM R${aumM.toFixed(0)}m proxy`];
    } else {
        factorRaw.liquidity_tradability = [null, 'Liquidity metrics unavailable'];
    }

    // 7. Diversification & Concentration (10%)
    if (holdStats.top1Weight !== null) {
        let sDiv = 65;
        if (acLow.includes('commodit') || holdStats.top1Weight >= 60) sDiv = 26;
        else if (holdStats.top1Weight <= 6 && holdStats.top5Weight <= 25) sDiv = 92;
        else if (holdStats.top1Weight <= 12 && holdStats.top5Weight <= 45) sDiv = 78;
        else if (holdStats.top1Weight <= 20) sDiv = 62;
        else sDiv = 44;
        factorRaw.diversification_quality = [sDiv, `Top 1: ${holdStats.top1Weight.toFixed(1)}% · Top 5: ${holdStats.top5Weight.toFixed(1)}% · Eff. N: ${holdStats.effectiveN || 'n/a'}`];
    } else {
        factorRaw.diversification_quality = [null, 'Holdings breakdown unavailable'];
    }

    // 8. Distribution & Income Yield (5%)
    if (yld !== null) {
        let sInc = 42;
        if (yld >= 7.5) sInc = 94;
        else if (yld >= 5.0) sInc = 84;
        else if (yld >= 3.0) sInc = 70;
        else if (yld >= 1.5) sInc = 56;
        else if (yld > 0) sInc = 44;
        else sInc = 32; // Total return / accumulating ETF
        const freq = etf.payoutFrequency ? ` (${etf.payoutFrequency})` : '';
        factorRaw.income_yield = [sInc, `Distribution Yield ${yld.toFixed(2)}%${freq}`];
    } else {
        factorRaw.income_yield = [null, 'Yield data unavailable'];
    }

    // 9. SENS & Holdings Sentiment (5%)
    if (sensSignals.totalCount > 0) {
        const net = sensSignals.positiveCount - sensSignals.negativeCount - sensSignals.cautionaryCount;
        const sSens = clamp(55 + net * 14);
        factorRaw.sens_sentiment = [round1(sSens), `${sensSignals.totalCount} live SENS match(es): +${sensSignals.positiveCount} / -${sensSignals.negativeCount}`];
    } else {
        factorRaw.sens_sentiment = [55.0, 'Clean SENS tape (no adverse constituent alerts)'];
    }

    // 10. Macro & Asset-Class Regime Fit (5%)
    let sMacro = 60.0;
    let mNote = 'Balanced SA / global allocation fit';
    if (acLow.includes('commodit')) {
        sMacro = (r3m !== null && r3m > 0) ? 78.0 : 54.0;
        mNote = 'Hard-asset inflation & ZAR hedge alignment';
    } else if (acLow.includes('global')) {
        sMacro = (r3m !== null && r3m > 0) ? 74.0 : 56.0;
        mNote = 'Offshore hard-currency diversification & ZAR hedge';
    } else if (acLow.includes('fixed income') || acLow.includes('bond')) {
        sMacro = 72.0;
        mNote = 'SA real yield carry & SARB easing cycle beneficiary';
    } else if (acLow.includes('real estate') || acLow.includes('property')) {
        sMacro = 68.0;
        mNote = 'SA rate-cut cycle & REIT income recovery alignment';
    } else {
        sMacro = (r3m !== null && r3m > 0) ? 72.0 : 58.0;
        mNote = 'Domestic JSE equity valuation & earnings recovery alignment';
    }
    factorRaw.macro_alignment = [sMacro, mNote];

    // Dynamic re-normalization across available factors (exact jse ai agents principle)
    const keys = Object.keys(ETF_SCANNER_DEFAULT_WEIGHTS);
    let availWeightSum = 0;
    const missingFactors = [];
    for (const k of keys) {
        const w = Number(weights[k] ?? ETF_SCANNER_DEFAULT_WEIGHTS[k]) || 0;
        if (factorRaw[k] && factorRaw[k][0] !== null) {
            availWeightSum += w;
        } else {
            missingFactors.push(k);
        }
    }

    let compositeScore = 50.0;
    const factorBreakdown = [];
    if (availWeightSum > 0) {
        let weightedTotal = 0;
        for (const k of keys) {
            const rawW = Number(weights[k] ?? ETF_SCANNER_DEFAULT_WEIGHTS[k]) || 0;
            const [score, detail] = factorRaw[k] || [null, 'Unavailable'];
            const effW = score !== null ? rawW / availWeightSum : 0;
            if (score !== null) weightedTotal += score * effW;
            factorBreakdown.push({
                key: k,
                label: ETF_SCANNER_FACTOR_LABELS[k],
                score,
                configured_weight_pct: round1(rawW * 100),
                effective_weight_pct: round1(effW * 100),
                status: score !== null ? 'available' : 'missing',
                detail
            });
        }
        compositeScore = round1(clamp(weightedTotal));
    }

    const evidenceCoveragePct = round1(((keys.length - missingFactors.length) / keys.length) * 100);
    const riskAssessment = calculateEtfRiskAssessment(etf, tech, holdStats, sensSignals, isOffshore);
    const [classification, urgency] = classifyOpportunity(compositeScore, riskAssessment.risk_score);

    // Build concise catalyst & warning chips
    const catalysts = [];
    if (ter !== null && ter <= 0.25) catalysts.push(`Low TER (${ter.toFixed(2)}%)`);
    if (tech.goldenCross) catalysts.push('Golden Cross');
    if (tech.aboveSma50 && tech.aboveSma200) catalysts.push('Bullish SMA Stack');
    if (rs1Y !== null && rs1Y >= 5) catalysts.push(`+${rs1Y.toFixed(1)}% Alpha vs Top 40`);
    if (yld !== null && yld >= 4.5) catalysts.push(`High Yield (${yld.toFixed(1)}%)`);
    if (sharpe !== null && sharpe >= 0.8) catalysts.push(`Strong Sharpe (${sharpe.toFixed(2)})`);
    if (sensSignals.positiveCount > 0) catalysts.push(`${sensSignals.positiveCount} Positive SENS`);

    const warnings = [];
    if (ter !== null && ter >= 0.65) warnings.push(`Elevated TER (${ter.toFixed(2)}%)`);
    if (tech.rsi14 !== null && tech.rsi14 >= 76) warnings.push(`Overbought RSI (${tech.rsi14.toFixed(0)})`);
    if (tech.maxDrawdownPct !== null && tech.maxDrawdownPct >= 22) warnings.push(`Deep Drawdown (-${tech.maxDrawdownPct.toFixed(1)}%)`);
    if (holdStats.top1Weight !== null && holdStats.top1Weight >= 25) warnings.push(`Concentrated Top Holding (${holdStats.top1Weight.toFixed(1)}%)`);
    if (sensSignals.cautionaryCount > 0 || sensSignals.negativeCount > 0) warnings.push(`${sensSignals.cautionaryCount + sensSignals.negativeCount} Adverse SENS`);

    const technicalSignal = (() => {
        if (tech.goldenCross && tech.aboveSma50 && tech.aboveSma200) return 'Strong Uptrend';
        if (tech.aboveSma50 && tech.aboveSma200) return 'Bullish Trend';
        if (tech.rsi14 !== null && tech.rsi14 <= 35) return 'Oversold Bounce';
        if (tech.aboveSma200) return 'Constructive';
        if (tech.sma200 !== null && !tech.aboveSma200 && !tech.aboveSma50) return 'Bearish Trend';
        return 'Consolidating';
    })();

    return {
        ticker: etf.ticker,
        name: etf.name,
        issuer: etf.issuer || 'JSE Issuer',
        asset_class: ac,
        reg28_status: isOffshore ? 'Offshore (45% Cap)' : 'Reg 28 Domestic Core',
        is_offshore: isOffshore,
        opportunity_score: compositeScore,
        classification,
        urgency,
        risk_score: riskAssessment.risk_score,
        risk_level: riskAssessment.risk_level,
        evidence_coverage_pct: evidenceCoveragePct,
        missing_factors: missingFactors,
        price_zar: round2(finite(etf.latestPrice ?? etf.price) ?? tech.price),
        eod_close_zar: round2(finite(etf.eodClosePrice) ?? tech.price),
        intraday_change_pct: finite(etf.intradayChangePct),
        price_delay_minutes: 15,
        returns_anchor_date: etf.returnsAnchorDate || null,
        ter_pct: ter,
        yield_pct: yld,
        r1m_pct: round1(r1m),
        r3m_pct: round1(r3m),
        ytd_pct: round1(finite(etf.ytdReturn ?? etf.rYtd)),
        r1y_pct: round1(r1y),
        r3y_pct: round1(r3y),
        rs_1y_vs_top40: rs1Y,
        rs_3m_vs_top40: rs3M,
        sharpe_ratio: sharpe,
        volatility_ann_pct: tech.volatilityAnn,
        max_drawdown_pct: tech.maxDrawdownPct,
        beta_top40: tech.betaTop40,
        rsi_14: tech.rsi14,
        sma_20: tech.sma20,
        sma_50: tech.sma50,
        sma_200: tech.sma200,
        pct_from_52w_high: tech.pctFrom52wHigh,
        range_52w_pos: tech.range52wPos,
        golden_cross: tech.goldenCross,
        above_sma50: tech.aboveSma50,
        above_sma200: tech.aboveSma200,
        technical_signal: technicalSignal,
        adtv_zar: adtv,
        aum_zar_m: aumM,
        top1_holding_pct: holdStats.top1Weight,
        top5_holding_pct: holdStats.top5Weight,
        effective_holdings_n: holdStats.effectiveN,
        holdings_preview: (Array.isArray(etf.holdings) ? etf.holdings : []).slice(0, 6).map(h => ({
            name: h?.name || String(h),
            weight: finite(h?.weight ?? h?.allocation)
        })),
        sens_signals: sensSignals,
        catalysts: catalysts.slice(0, 4),
        warnings: warnings.slice(0, 3),
        factor_breakdown: factorBreakdown,
        risk_breakdown: riskAssessment.risk_breakdown,
        risk_evidence_coverage_pct: riskAssessment.risk_evidence_coverage_pct
    };
}

function buildScoredUniverse(etfs, forceRefresh = false) {
    const now = Date.now();
    if (!forceRefresh && _cachedScanResult && (now - _cachedScanAt) < SCAN_CACHE_TTL_MS) {
        return _cachedScanResult;
    }

    const yahooCache = getYahooMarketDataCache ? getYahooMarketDataCache() : new Map();

    // Merge live Yahoo Finance daily prices & volumes onto static catalog entries
    const enrichedEtfs = (etfs || []).map(e => {
        const y = yahooCache && typeof yahooCache.get === 'function' ? yahooCache.get(e.ticker) : null;
        if (!y) return e;
        return {
            ...e,
            price: y.latestPrice ?? e.price,
            latestPrice: y.latestPrice ?? e.latestPrice,
            eodClosePrice: y.eodClosePrice ?? null,
            intradayChangePct: y.intradayChangePct ?? null,
            returnsAnchorDate: y.returnsAnchorDate ?? null,
            history: (Array.isArray(y.history) && y.history.length >= 20) ? y.history : e.history,
            ytdReturn: y.ytdReturn ?? null,
            rYtd: y.ytdReturn ?? null,
            r30: y.r30 ?? null,
            r90: y.r90 ?? null,
            r180: y.r180 ?? null,
            r250: y.r250 ?? null,
            r750: y.r750 ?? null,
            r1250: y.r1250 ?? null,
            volume: y.latestVolume ?? y.dailyVolume ?? y.volume ?? e.volume,
            dailyVolumeZar: y.turnoverZar ?? y.dailyVolumeZar ?? e.dailyVolumeZar,
            adtvZar: y.turnoverZar ?? y.adtvZar ?? y.dailyVolumeZar ?? e.adtvZar
        };
    });

    // Benchmark (STX40 — Satrix 40 ETF)
    const stx40 = enrichedEtfs.find(e => String(e.ticker || '').toUpperCase() === 'STX40') || enrichedEtfs[0];
    const stx40Prices = Array.isArray(stx40?.history) ? stx40.history.map(Number).filter(p => Number.isFinite(p) && p > 0) : [];
    const stx40Returns = computeDailyReturns(stx40Prices.slice(-250));
    const stx40Tech = computeTechnicals(stx40Prices, null);
    const stx40Ret1Y = finite(stx40?.r250) ?? stx40Tech.r250 ?? 12.0;
    const stx40Ret3M = finite(stx40?.r90) ?? stx40Tech.r63 ?? 3.0;

    // Median TER per asset class for peer cost bonus
    const tersByClass = {};
    for (const e of enrichedEtfs) {
        const ac = String(e.assetClass || 'SA Equity');
        const t = finite(e.ter);
        if (t !== null) {
            if (!tersByClass[ac]) tersByClass[ac] = [];
            tersByClass[ac].push(t);
        }
    }
    const peerMedianTerByClass = {};
    for (const [ac, vals] of Object.entries(tersByClass)) {
        vals.sort((a, b) => a - b);
        peerMedianTerByClass[ac] = vals[Math.floor(vals.length / 2)];
    }

    const sensIndex = buildSensIndex();
    const ctx = {
        weights: _activeWeights,
        stx40Ret1Y,
        stx40Ret3M,
        stx40Returns,
        sensIndex,
        peerMedianTerByClass
    };

    const scored = enrichedEtfs
        .map(e => evaluateEtfOpportunity(e, ctx))
        .sort((a, b) => (b.opportunity_score - a.opportunity_score) || (a.risk_score - b.risk_score));

    const summary = {
        total_scanned: scored.length,
        strong_buy_count: scored.filter(x => x.classification === 'Strong Buy Candidate').length,
        buy_count: scored.filter(x => x.classification === 'Buy Candidate').length,
        accumulate_count: scored.filter(x => x.classification === 'Accumulate').length,
        low_risk_count: scored.filter(x => x.risk_level === 'Low').length,
        avg_opportunity_score: scored.length ? round1(scored.reduce((s, x) => s + x.opportunity_score, 0) / scored.length) : 0,
        avg_risk_score: scored.length ? round1(scored.reduce((s, x) => s + x.risk_score, 0) / scored.length) : 0,
        benchmark_stx40_1y: round1(stx40Ret1Y),
        sens_stories_indexed: sensIndex.totalStories,
        scanned_at: new Date().toISOString()
    };

    _cachedScanResult = { opportunities: scored, summary };
    _cachedScanAt = now;
    return _cachedScanResult;
}

function setScannerWeights(rawWeights) {
    const cleaned = {};
    let total = 0;
    for (const [k, defW] of Object.entries(ETF_SCANNER_DEFAULT_WEIGHTS)) {
        const val = finite(rawWeights?.[k]);
        cleaned[k] = val !== null ? Math.max(0, val) : defW;
        total += cleaned[k];
    }
    if (total <= 0) {
        _activeWeights = { ...ETF_SCANNER_DEFAULT_WEIGHTS };
    } else {
        const norm = {};
        for (const [k, v] of Object.entries(cleaned)) {
            norm[k] = Math.round((v / total) * 10000) / 10000;
        }
        _activeWeights = norm;
    }
    _cachedScanResult = null; // invalidate cache on weight change
    return { ..._activeWeights };
}

function resetScannerWeights() {
    _activeWeights = { ...ETF_SCANNER_DEFAULT_WEIGHTS };
    _cachedScanResult = null;
    return { ..._activeWeights };
}

// ─── HTTP Router ─────────────────────────────────────────────────────────

async function handleEtfScannerRoutes(req, res, safeUrl, ctx) {
    if (!safeUrl.startsWith('/api/etf-scanner')) return false;

    if (safeUrl === '/api/etf-scanner/weights' && req.method === 'GET') {
        sendJson(req, res, 200, {
            weights: { ..._activeWeights },
            defaults: { ...ETF_SCANNER_DEFAULT_WEIGHTS },
            labels: { ...ETF_SCANNER_FACTOR_LABELS }
        });
        return true;
    }

    if (safeUrl === '/api/etf-scanner/weights' && req.method === 'POST') {
        try {
            const body = await readJsonBody(req);
            const updated = setScannerWeights(body?.weights || body || {});
            sendJson(req, res, 200, {
                success: true,
                weights: updated,
                labels: { ...ETF_SCANNER_FACTOR_LABELS }
            });
        } catch (err) {
            sendJson(req, res, 400, { success: false, error: err.message });
        }
        return true;
    }

    if (safeUrl === '/api/etf-scanner/weights/reset' && req.method === 'POST') {
        const reset = resetScannerWeights();
        sendJson(req, res, 200, {
            success: true,
            weights: reset,
            labels: { ...ETF_SCANNER_FACTOR_LABELS }
        });
        return true;
    }

    if (safeUrl === '/api/etf-scanner/opportunities' && req.method === 'GET') {
        try {
            const urlObj = new URL(req.url, 'http://localhost');
            const qp = urlObj.searchParams;
            const forceRefresh = qp.get('refresh') === 'true' || qp.get('refresh') === '1';

            const etfs = typeof ctx.getEtfsData === 'function' ? ctx.getEtfsData() : [];
            const { opportunities: allScored, summary } = buildScoredUniverse(etfs, forceRefresh);

            // Apply all 12 institutional ETF filters
            const assetClass = (qp.get('asset_class') || 'all').trim();
            const issuer = (qp.get('issuer') || 'all').trim();
            const classification = (qp.get('classification') || 'all').trim();
            const riskTolerance = (qp.get('risk_tolerance') || 'all').trim();
            const reg28 = (qp.get('reg28') || 'all').trim();
            const techSignal = (qp.get('technical_signal') || 'all').trim();
            const minScore = finite(qp.get('min_score'));
            const maxRiskScore = finite(qp.get('max_risk_score'));
            const maxTer = finite(qp.get('max_ter'));
            const minYield = finite(qp.get('min_yield'));
            const minAdtvM = finite(qp.get('min_liquidity_m'));
            const search = (qp.get('search') || '').trim().toLowerCase();

            const filtered = allScored.filter(item => {
                if (assetClass !== 'all' && item.asset_class !== assetClass) return false;
                if (issuer !== 'all' && item.issuer !== issuer) return false;
                if (classification !== 'all' && item.classification !== classification) return false;
                if (riskTolerance !== 'all') {
                    if (riskTolerance === 'Low' && item.risk_level !== 'Low') return false;
                    if (riskTolerance === 'Moderate' && !['Low', 'Moderate'].includes(item.risk_level)) return false;
                    if (riskTolerance === 'Elevated' && item.risk_level === 'High') return false;
                    if (riskTolerance === 'High' && item.risk_level !== 'High') return false;
                }
                if (reg28 === 'domestic' && item.is_offshore) return false;
                if (reg28 === 'offshore' && !item.is_offshore) return false;
                if (techSignal !== 'all') {
                    if (techSignal === 'bullish_stack' && !(item.above_sma50 && item.above_sma200)) return false;
                    if (techSignal === 'golden_cross' && !item.golden_cross) return false;
                    if (techSignal === 'oversold' && !(item.rsi_14 !== null && item.rsi_14 <= 38)) return false;
                    if (techSignal === 'near_52w_high' && !(item.range_52w_pos !== null && item.range_52w_pos >= 85)) return false;
                }
                if (minScore !== null && item.opportunity_score < minScore) return false;
                if (maxRiskScore !== null && item.risk_score > maxRiskScore) return false;
                if (maxTer !== null && (item.ter_pct === null || item.ter_pct > maxTer)) return false;
                if (minYield !== null && (item.yield_pct === null || item.yield_pct < minYield)) return false;
                if (minAdtvM !== null && (item.adtv_zar === null || item.adtv_zar < minAdtvM * 1_000_000)) return false;
                if (search) {
                    const holdText = (item.holdings_preview || []).map(h => h.name).join(' ').toLowerCase();
                    const hit = (
                        String(item.ticker || '').toLowerCase().includes(search) ||
                        String(item.name || '').toLowerCase().includes(search) ||
                        String(item.issuer || '').toLowerCase().includes(search) ||
                        String(item.asset_class || '').toLowerCase().includes(search) ||
                        holdText.includes(search)
                    );
                    if (!hit) return false;
                }
                return true;
            });

            sendJson(req, res, 200, {
                opportunities: filtered,
                total_matched: filtered.length,
                total_scanned: summary.total_scanned,
                summary,
                weights: { ..._activeWeights },
                factor_labels: { ...ETF_SCANNER_FACTOR_LABELS },
                facets: {
                    asset_classes: [...new Set(allScored.map(x => x.asset_class).filter(Boolean))].sort(),
                    issuers: [...new Set(allScored.map(x => x.issuer).filter(Boolean))].sort()
                },
                analytical_disclaimer: 'Analytical ETF classifications based on historical/EOD JSE evidence, TERs, holdings, and live SENS disclosures — not financial advice.'
            });
        } catch (err) {
            console.error('[etf-scanner] Scan error:', err.message);
            sendJson(req, res, 500, { error: err.message });
        }
        return true;
    }

    return false;
}

module.exports = {
    handleEtfScannerRoutes,
    ETF_SCANNER_DEFAULT_WEIGHTS,
    ETF_SCANNER_FACTOR_LABELS,
    buildScoredUniverse
};
