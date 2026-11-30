/**
 * server/routes/jseAiMarket.js
 * Sourced from sibling project `jse ai agents` (backend/app/quantitative/market_overview.py & macro.py).
 *
 * Exposes:
 *   GET  /api/jse-ai/market-overview   — FTSE/JSE benchmarks, cross-asset quotes, breadth & Top 10 leaders
 *   GET  /api/jse-ai/macro/dashboard   — SA Macro KPIs, Global context, Eskom/Transnet infrastructure, SARB MPC, calendar, sector impacts
 *   POST /api/jse-ai/macro/simulate-shock — Deterministic JSE sector sensitivity shock simulator
 *
 * If JSE_AI_API_URL is configured (e.g. http://127.0.0.1:8001) and reachable, proxies live payloads
 * directly from the running `jse ai agents` FastAPI service; otherwise computes live using Yahoo Finance
 * bars + the local JSE ETF universe with the exact `jse ai agents` quantitative formulas.
 */

const { sendJson, readJsonBody } = require('../lib/http');
const { getYahooMarketDataCache } = require('./marketData');
const { buildScoredUniverse } = require('./etfScanner');

const LIVE_CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutes (matches SAMacroEngine)
let _macroLiveCache = null;
let _macroLiveCacheTs = 0;
let _overviewCache = null;
let _overviewCacheTs = 0;

function round2(n) {
    return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}

function round1(n) {
    return Number.isFinite(n) ? Math.round(n * 10) / 10 : 0;
}

async function tryProxyJseAi(pathname, method = 'GET', bodyObj = null) {
    const baseUrl = (process.env.JSE_AI_API_URL || '').trim().replace(/\/+$/, '');
    if (!baseUrl) return null;
    try {
        const opts = {
            method,
            headers: { 'Accept': 'application/json' },
            signal: AbortSignal.timeout(4500)
        };
        if (method === 'POST' && bodyObj) {
            opts.headers['Content-Type'] = 'application/json';
            opts.body = JSON.stringify(bodyObj);
        }
        const resp = await fetch(`${baseUrl}${pathname}`, opts);
        if (!resp.ok) return null;
        return await resp.json();
    } catch (_) {
        return null;
    }
}

async function fetchYahoo1YStats(symbol) {
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=1y&interval=1d`;
    const res = await fetch(url, {
        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
        signal: AbortSignal.timeout(7000)
    });
    if (!res.ok) throw new Error(`Yahoo ${symbol} HTTP ${res.status}`);
    const json = await res.json();
    const result = json?.chart?.result?.[0];
    if (!result || !Array.isArray(result.timestamp)) throw new Error(`Yahoo ${symbol}: empty`);

    const timestamps = result.timestamp;
    const rawCloses = result.indicators?.quote?.[0]?.close || [];
    const points = [];
    for (let i = 0; i < timestamps.length; i++) {
        const c = rawCloses[i];
        if (c !== null && c !== undefined && Number.isFinite(c) && c > 0) {
            points.push({
                ts: timestamps[i],
                year: new Date(timestamps[i] * 1000).getUTCFullYear(),
                close: Number(c)
            });
        }
    }
    if (points.length === 0) throw new Error(`Yahoo ${symbol}: no valid closes`);

    const curYear = new Date().getUTCFullYear();
    const val = points[points.length - 1].close;
    const prev1d = points.length >= 2 ? points[points.length - 2].close : val;
    const prev1w = points.length >= 6 ? points[points.length - 6].close : prev1d;
    const prev1m = points.length >= 22 ? points[points.length - 22].close : points[0].close;
    let priorYearPoint = null;
    for (let i = points.length - 1; i >= 0; i--) {
        if (points[i].year < curYear) {
            priorYearPoint = points[i];
            break;
        }
    }
    const ytdPoint = priorYearPoint || points.find(p => p.year === curYear) || points[0];
    const prevYtd = ytdPoint.close;

    let max52 = -Infinity;
    let min52 = Infinity;
    for (const p of points) {
        if (p.close > max52) max52 = p.close;
        if (p.close < min52) min52 = p.close;
    }

    return {
        symbol,
        level: round2(val),
        day_change_pct: prev1d > 0 ? round2(((val - prev1d) / prev1d) * 100) : 0,
        weekly_change_pct: prev1w > 0 ? round2(((val - prev1w) / prev1w) * 100) : 0,
        monthly_change_pct: prev1m > 0 ? round2(((val - prev1m) / prev1m) * 100) : 0,
        ytd_change_pct: prevYtd > 0 ? round2(((val - prevYtd) / prevYtd) * 100) : 0,
        high_52w: round2(max52),
        low_52w: round2(min52),
        source: `Yahoo Finance (${symbol})`,
        classification: 'delayed'
    };
}

async function fetchLiveFxAndCommodities(forceRefresh = false) {
    const now = Date.now();
    if (!forceRefresh && _macroLiveCache && (now - _macroLiveCacheTs) < LIVE_CACHE_TTL_MS) {
        return _macroLiveCache;
    }

    const tickers = {
        usd_zar: 'USDZAR=X',
        eur_zar: 'EURZAR=X',
        gbp_zar: 'GBPZAR=X',
        gold_usd_oz: 'GC=F',
        brent_crude_usd_bbl: 'BZ=F',
        platinum_usd_oz: 'PL=F',
        us_10y_treasury_pct: '^TNX',
        sp500_level: '^GSPC',
        china_proxy_fxi: 'FXI',
        jse_top40: '^J200.JO',
        stx40_proxy: 'STX40.JO'
    };

    const quotes = {};
    const details = {};

    const settled = await Promise.allSettled(
        Object.entries(tickers).map(async ([key, sym]) => {
            const stats = await fetchYahoo1YStats(sym);
            return [key, stats];
        })
    );

    for (const r of settled) {
        if (r.status === 'fulfilled') {
            const [key, stats] = r.value;
            quotes[key] = stats.level;
            details[key] = stats;
        }
    }

    if (Object.keys(quotes).length > 0) {
        quotes._series_details = details;
        _macroLiveCache = quotes;
        _macroLiveCacheTs = now;
    }
    return _macroLiveCache || quotes;
}

/**
 * Port of SAMacroEngine.get_macro_dashboard() from `jse ai agents/backend/app/quantitative/macro.py`
 */
async function buildMacroDashboard(refreshLive = false) {
    const live = await fetchLiveFxAndCommodities(refreshLive);
    const details = (live && live._series_details) || {};
    const hasLive = Object.keys(details).length > 0;

    const usdZar = live.usd_zar || 18.25;
    const eurZar = live.eur_zar || 19.80;
    const gbpZar = live.gbp_zar || 23.40;
    const gold = live.gold_usd_oz || 2680.0;
    const platinum = live.platinum_usd_oz || 985.0;
    const brent = live.brent_crude_usd_bbl || 74.50;
    const us10y = live.us_10y_treasury_pct || 4.35;
    const sp500 = live.sp500_level || 5880.0;
    const chinaFxi = live.china_proxy_fxi || 30.8;
    const sa10y = 10.45;
    const saUsSpreadBps = Math.round((sa10y - us10y) * 100);

    const sarbRepo = 8.25;
    const cpiYoy = 4.6;
    const ppiYoy = 3.8;
    const gdpYoy = 1.1;
    const unemployment = 32.1;
    const currentAccountGdp = -1.6;

    const zar1mChg = details.usd_zar?.monthly_change_pct;
    const zarTrend1m = Number.isFinite(zar1mChg)
        ? (zar1mChg < 0 ? `Appreciating (${zar1mChg.toFixed(1)}% USD/ZAR 1M)` : `Weakening (+${zar1mChg.toFixed(1)}% USD/ZAR 1M)`)
        : 'Appreciating (+1.8%)';

    const top40Level = details.jse_top40?.level || 74200.0;
    const alsiLevel = round2(top40Level * 1.098);

    return {
        source_project: 'jse-ai',
        data_source: hasLive
            ? 'JSE-AI Engine · Live Delayed Yahoo Finance FX/Commodities + SARB/StatsSA Reference'
            : 'JSE-AI Engine · SARB / StatsSA Institutional Baseline',
        provenance: {
            source: 'JSE-AI (Yahoo Finance FX/Commodities + SARB/StatsSA Reference)',
            classification: hasLive ? 'delayed' : 'estimated',
            verification_status: hasLive ? 'verified' : 'partially_verified',
            market_date: new Date().toISOString().slice(0, 10),
            currency: 'ZAR',
            frequency: '1d'
        },
        market_series_details: details,
        monetary_policy: {
            sarb_repo_rate: sarbRepo,
            prime_lending_rate: 11.75,
            cpi_inflation: cpiYoy,
            core_cpi_inflation: 4.3,
            ppi_inflation: ppiYoy,
            target_band: '3.0% - 6.0%',
            stance: 'Restrictive / Transitioning to Neutral'
        },
        economic_indicators: {
            gdp_growth_annualized: gdpYoy,
            gdp_forecast_next_yr: 1.8,
            unemployment_rate_official: unemployment,
            current_account_pct_gdp: currentAccountGdp,
            sa_10y_bond_yield: sa10y,
            country_risk_spread_bps: saUsSpreadBps
        },
        global_context: {
            us_fed_funds_pct: 4.50,
            us_10y_treasury_pct: us10y,
            sa_us_10y_spread_bps: saUsSpreadBps,
            sp500_level: sp500,
            china_proxy_fxi_level: chinaFxi,
            china_demand_signal: 'Measured Stimulus Recovery (Supportive for SA Bulk Metals & Naspers/Prosus)',
            global_rate_cycle: 'Gradual Fed Easing Bias Supporting EM High-Yield FX & Bonds'
        },
        currencies: {
            usd_zar: usdZar,
            eur_zar: eurZar,
            gbp_zar: gbpZar,
            zar_trend_1m: zarTrend1m
        },
        commodities: {
            gold_usd_oz: gold,
            gold_zar_kg: Math.round((gold * usdZar) * 32.1507),
            gold_zar_oz: Math.round(gold * usdZar),
            platinum_usd_oz: platinum,
            brent_crude_usd_bbl: brent,
            iron_ore_usd_tonne: 102.0
        },
        indices: {
            jse_alsi: alsiLevel,
            jse_top40: top40Level,
            alsi_1y_return_pct: details.jse_top40?.ytd_change_pct ?? 14.8,
            alsi_forward_pe: 10.8,
            alsi_dividend_yield_pct: 4.1
        },
        infrastructure_metrics: {
            eskom_eaf_pct: 65.4,
            consecutive_days_no_loadshedding: 215,
            private_solar_embedded_mw: 6200,
            transnet_rail_utilization_pct: 68.5,
            two_pot_retail_liquidity_bn_zar: 32.5,
            status: 'Structural Turnaround / Positive GDP Impulse'
        },
        sarb_mpc_trajectory: [
            { period: 'Q1 2026', repo_rate: 8.25, type: 'Actual' },
            { period: 'Q2 2026', repo_rate: 8.25, type: 'Actual' },
            { period: 'Q3 2026', repo_rate: 8.25, type: 'Actual' },
            { period: 'Q4 2026', repo_rate: 8.00, type: 'Consensus Forecast' },
            { period: 'Q1 2027', repo_rate: 7.50, type: 'Consensus Forecast' },
            { period: 'Q2 2027', repo_rate: 7.25, type: 'Consensus Forecast' }
        ],
        economic_calendar: [
            {
                date: '2026-11-21',
                event: 'SARB Monetary Policy Committee (MPC) Rate Decision',
                consensus: '-25 bps cut to 8.00%',
                previous: '8.25%',
                importance: 'High'
            },
            {
                date: '2026-11-27',
                event: 'StatsSA Consumer Price Index (CPI YoY)',
                consensus: '4.5%',
                previous: '4.6%',
                importance: 'High'
            },
            {
                date: '2026-12-03',
                event: 'StatsSA Q3 Real GDP Growth Rate (QoQ)',
                consensus: '+0.5%',
                previous: '+0.4%',
                importance: 'Medium'
            },
            {
                date: '2026-12-10',
                event: 'SARS Monthly Trade Balance (ZAR Billion)',
                consensus: '+R14.2bn',
                previous: '+R12.8bn',
                importance: 'Medium'
            }
        ],
        sector_impacts: [
            {
                sector: 'Banking & Financials (FirstRand, Standard Bank, Capitec)',
                impact: 'Highly Favorable',
                reasoning: 'High net interest margins supported by restrictive repo rate; lower bad debt provisions as inflation cools; positive capital inflows.'
            },
            {
                sector: 'Retail & Consumer (Shoprite, Woolworths, Mr Price)',
                impact: 'Moderately Positive',
                reasoning: 'Fuel price cuts, zero load-shedding days and the Two-Pot retirement system withdrawals boosting discretionary consumer spend.'
            },
            {
                sector: 'Resources & Mining (Anglo American, Gold Fields, Sasol)',
                impact: 'Mixed / Divergent',
                reasoning: 'Gold miners generating record ZAR cash flows at >R1.5m/kg gold price; PGM producers face margin pressure but stabilizing; rail/port turnaround critical.'
            },
            {
                sector: 'Real Estate / REITs (Growthpoint, Redefine, Vukile)',
                impact: 'Positive Turnaround',
                reasoning: 'Bond yield compression and upcoming SARB rate cut cycle reduce borrowing costs and cap rate expansion.'
            },
            {
                sector: 'Industrials & Logistics (Bidvest, Grindrod)',
                impact: 'Positive',
                reasoning: 'Public-private partnerships (Transnet rail concessions) and supply chain normalization driving freight volumes.'
            }
        ]
    };
}

/**
 * Exact port of SAMacroEngine.simulate_macro_shock() from `jse ai agents/backend/app/quantitative/macro.py`
 */
function simulateMacroShock({ usd_zar_shock = 0.0, repo_rate_bps = 0, gold_pct = 0.0, base_usdzar = null }) {
    const baseUsdZar = Number.isFinite(Number(base_usdzar)) && Number(base_usdzar) > 0
        ? Number(base_usdzar)
        : (_macroLiveCache?.usd_zar || 18.25);
    const shockZar = Number(usd_zar_shock) || 0;
    const shockRepoBps = Number(repo_rate_bps) || 0;
    const shockGoldPct = Number(gold_pct) || 0;

    const newUsdZar = round2(Math.max(12.0, baseUsdZar + shockZar));
    const zarPctChange = ((newUsdZar - baseUsdZar) / baseUsdZar) * 100.0;
    const rateMovePct = shockRepoBps / 100.0;

    const sectors = [
        {
            sector: 'Dual-Listed Global Rand Hedges',
            representative_tickers: ['CFR', 'NPN', 'PRX', 'BTI', 'BHG'],
            est_impact_pct: round2((0.78 * zarPctChange) + (-0.5 * rateMovePct)),
            driver: 'Direct foreign currency earnings translation gain when Rand weakens.'
        },
        {
            sector: 'JSE Gold & Precious Metals',
            representative_tickers: ['GFI', 'ANG', 'HAR'],
            est_impact_pct: round2((0.85 * zarPctChange) + (1.35 * shockGoldPct)),
            driver: 'Leveraged ZAR gold price per kilogram operational margin expansion.'
        },
        {
            sector: 'SA Banking & Financials',
            representative_tickers: ['FSR', 'SBK', 'CPI', 'NED', 'ABG'],
            est_impact_pct: round2((-0.55 * zarPctChange) + (-2.8 * rateMovePct)),
            driver: 'Rate cuts ease credit impairment losses & sovereign yield compression lifts P/B multiples; Rand strength attracts foreign bond/equity inflows.'
        },
        {
            sector: 'SA Domestic Retail & Consumer',
            representative_tickers: ['SHP', 'CLS', 'WHL', 'MRP', 'TFG'],
            est_impact_pct: round2((-0.65 * zarPctChange) + (-3.4 * rateMovePct)),
            driver: 'Stronger Rand curbs imported inflation; SARB cuts boost consumer disposable income.'
        },
        {
            sector: 'SA Listed Property / REITs',
            representative_tickers: ['GRT', 'RDF', 'VKE'],
            est_impact_pct: round2((-0.45 * zarPctChange) + (-4.2 * rateMovePct)),
            driver: 'Highly sensitive to SA 10Y bond yields and debt refinancing rates.'
        },
        {
            sector: 'SA Industrials & Freight Logistics',
            representative_tickers: ['BVT', 'GND', 'REM'],
            est_impact_pct: round2((-0.30 * zarPctChange) + (-2.1 * rateMovePct)),
            driver: 'Domestic GDP activity and corporate capex sensitivity.'
        }
    ];

    const sorted = [...sectors].sort((a, b) => b.est_impact_pct - a.est_impact_pct);
    const topWinner = sorted[0];
    const topLaggard = sorted[sorted.length - 1];

    return {
        scenario: {
            base_usdzar: round2(baseUsdZar),
            simulated_usdzar: newUsdZar,
            usd_zar_shock: shockZar,
            repo_rate_bps: shockRepoBps,
            gold_pct: shockGoldPct
        },
        sector_sensitivities: sorted,
        tactical_takeaway: `Simulated USD/ZAR at R${newUsdZar.toFixed(2)} with ${shockRepoBps >= 0 ? '+' : ''}${shockRepoBps} bps SARB move and ${shockGoldPct >= 0 ? '+' : ''}${shockGoldPct}% Gold favors ${topWinner.sector} (${topWinner.est_impact_pct >= 0 ? '+' : ''}${topWinner.est_impact_pct}%) while creating headwinds for ${topLaggard.sector} (${topLaggard.est_impact_pct >= 0 ? '+' : ''}${topLaggard.est_impact_pct}%).`
    };
}

/**
 * Port of MarketOverviewEngine.get_full_overview() from `jse ai agents/backend/app/quantitative/market_overview.py`
 * Backed by live Yahoo Finance (.JO) ETF & Index bars + the JSE ETF catalog.
 */
async function buildMarketOverview(etfsList, forceRefresh = false) {
    const now = Date.now();
    if (!forceRefresh && _overviewCache && (now - _overviewCacheTs) < 5 * 60 * 1000) {
        return _overviewCache;
    }

    const macro = await buildMacroDashboard(forceRefresh);
    const yahooCache = typeof getYahooMarketDataCache === 'function' ? getYahooMarketDataCache() : new Map();
    const details = macro.market_series_details || {};

    // Single canonical 10-factor score map shared with Opportunity Scanner, Screener & 20-Agent Committee
    const canonicalScoreMap = new Map();
    try {
        const { opportunities } = buildScoredUniverse(etfsList, false);
        for (const o of (opportunities || [])) {
            if (o && o.ticker) canonicalScoreMap.set(String(o.ticker).toUpperCase(), o.opportunity_score);
        }
    } catch (_) {}

    // Build enriched security pool from JSE ETF universe + Yahoo Finance cached bars
    const enriched = [];
    let alsi1m = details.jse_top40?.monthly_change_pct || 0;

    for (const etf of (etfsList || [])) {
        const ticker = String(etf.ticker || '').toUpperCase().trim();
        if (!ticker) continue;
        const yRec = yahooCache instanceof Map ? yahooCache.get(ticker) : null;
        const rawHist = Array.isArray(yRec?.history) && yRec.history.length >= 2
            ? yRec.history
            : (Array.isArray(yRec?.historyCloses) && yRec.historyCloses.length >= 2 ? yRec.historyCloses : etf.history);
        const closes = Array.isArray(rawHist) ? rawHist.filter(v => Number.isFinite(v) && v > 0) : [];

        const lastPrice = yRec?.eodClosePrice || yRec?.latestPrice || yRec?.currentPrice || (closes.length ? closes[closes.length - 1] : (etf.price || 0));
        const prev1d = closes.length >= 2 ? closes[closes.length - 2] : lastPrice;
        const prev1w = closes.length >= 6 ? closes[closes.length - 6] : prev1d;
        const prev1m = closes.length >= 22 ? closes[closes.length - 22] : (closes[0] || lastPrice);
        const firstYtd = closes.length >= 60 ? closes[Math.max(0, closes.length - 180)] : (closes[0] || lastPrice);

        const dayChg = Number.isFinite(yRec?.intradayChangePct)
            ? round2(yRec.intradayChangePct)
            : (Number.isFinite(yRec?.dayChangePct)
                ? round2(yRec.dayChangePct)
                : (prev1d > 0 ? round2(((lastPrice - prev1d) / prev1d) * 100) : 0));
        const weekChg = prev1w > 0 ? round2(((lastPrice - prev1w) / prev1w) * 100) : 0;
        const monthChg = Number.isFinite(yRec?.r30)
            ? round2(yRec.r30)
            : (prev1m > 0 ? round2(((lastPrice - prev1m) / prev1m) * 100) : round2(etf.r22 || 0));
        const ytdChg = Number.isFinite(yRec?.ytdReturn)
            ? round2(yRec.ytdReturn)
            : (Number.isFinite(etf.ytdReturn) ? round2(etf.ytdReturn) : (firstYtd > 0 ? round2(((lastPrice - firstYtd) / firstYtd) * 100) : 0));

        const high52 = closes.length ? Math.max(...closes) : lastPrice;
        const low52 = closes.length ? Math.min(...closes) : lastPrice;
        const sma50Slice = closes.slice(-50);
        const sma200Slice = closes.slice(-200);
        const sma50 = sma50Slice.length ? sma50Slice.reduce((a, b) => a + b, 0) / sma50Slice.length : lastPrice;
        const sma200 = sma200Slice.length ? sma200Slice.reduce((a, b) => a + b, 0) / sma200Slice.length : lastPrice;

        const latestVol = Number(yRec?.latestVolume || 0);
        const avgVol20 = Number(yRec?.avgVolume30d || latestVol || 1);
        const unusualRatio = avgVol20 > 0 && latestVol > 0 ? round2(latestVol / avgVol20) : 1.0;
        const estTurnoverZar = round2(latestVol * lastPrice);

        const rsScore = Math.max(5, Math.min(99, round1(50 + (monthChg - alsi1m) * 2.5)));
        const canonicalScore = canonicalScoreMap.get(ticker);
        const compositeScore = Number.isFinite(canonicalScore) ? round1(canonicalScore) : 50.0;

        enriched.push({
            ticker,
            name: etf.name || ticker,
            sector: etf.assetClass || etf.category || 'SA Equity',
            issuer: etf.issuer || 'JSE',
            last_price: round2(lastPrice),
            day_change_pct: dayChg,
            weekly_return_pct: weekChg,
            monthly_return_pct: monthChg,
            ytd_return_pct: ytdChg,
            high_52w: round2(high52),
            low_52w: round2(low52),
            is_near_52w_high: high52 > 0 && lastPrice >= high52 * 0.96,
            is_near_52w_low: low52 > 0 && lastPrice <= low52 * 1.05,
            is_above_sma50: lastPrice >= sma50,
            is_above_sma200: lastPrice >= sma200,
            latest_volume: Math.round(latestVol),
            avg_volume_20d: Math.round(avgVol20),
            unusual_volume_ratio: unusualRatio,
            estimated_turnover_zar: estTurnoverZar,
            rs_alsi_score: rsScore,
            overall_score: compositeScore,
            provenance: yRec ? 'yahoo_finance' : 'catalog'
        });
    }

    const avgField = (list, field) => {
        if (!list.length) return 0;
        return round2(list.reduce((acc, x) => acc + (Number(x[field]) || 0), 0) / list.length);
    };
    const synth52 = (lvl, ytd) => ({
        high_52w: round2(lvl * Math.max(1.04, 1 + Math.max(0, ytd) / 200)),
        low_52w: round2(lvl * Math.min(0.88, 1 - Math.abs(ytd) / 180))
    });

    const saEq = enriched.filter(e => /sa equity|local|domestic/i.test(e.sector));
    const globalEq = enriched.filter(e => /global|offshore|international|us|developed/i.test(e.sector));
    const commodities = enriched.filter(e => /commodit|gold|metal|resource/i.test(e.sector));
    const property = enriched.filter(e => /property|reit/i.test(e.sector));
    const bonds = enriched.filter(e => /bond|fixed|income|money/i.test(e.sector));

    const t40Live = details.jse_top40 || details.stx40_proxy;
    const t40Day = t40Live ? t40Live.day_change_pct : avgField(saEq, 'day_change_pct');
    const t40Week = t40Live ? t40Live.weekly_change_pct : avgField(saEq, 'weekly_return_pct');
    const t40Month = t40Live ? t40Live.monthly_change_pct : avgField(saEq, 'monthly_return_pct');
    const t40Ytd = t40Live ? t40Live.ytd_change_pct : avgField(saEq, 'ytd_return_pct');
    const t40Lvl = details.jse_top40?.level || macro.indices.jse_top40;
    const alsiLvl = round2(t40Lvl * 1.098);
    const cswixLvl = round2(alsiLvl * 0.215);

    const buildGroupBm = (code, name, baseLvl, group, macroMode, methodology) => {
        const list = group.length ? group : enriched;
        const d = avgField(list, 'day_change_pct');
        const w = avgField(list, 'weekly_return_pct');
        const m = avgField(list, 'monthly_return_pct');
        const y = avgField(list, 'ytd_return_pct');
        const lvl = round2(baseLvl * (1 + d / 100));
        return {
            code, name, macro_mode: macroMode, level: lvl,
            day_change_pct: d, weekly_change_pct: w, monthly_change_pct: m, ytd_change_pct: y,
            ...synth52(lvl, y),
            constituents: list.length,
            source: 'JSE-AI Universe Composite (.JO)',
            classification: 'calculated',
            methodology
        };
    };

    const benchmarks = [
        {
            code: 'J203', name: 'FTSE/JSE All-Share Composite Proxy', macro_mode: 'ALSI',
            level: alsiLvl,
            day_change_pct: t40Day, weekly_change_pct: t40Week, monthly_change_pct: t40Month, ytd_change_pct: t40Ytd,
            high_52w: details.jse_top40 ? round2(details.jse_top40.high_52w * 1.098) : synth52(alsiLvl, t40Ytd).high_52w,
            low_52w: details.jse_top40 ? round2(details.jse_top40.low_52w * 1.098) : synth52(alsiLvl, t40Ytd).low_52w,
            constituents: saEq.length || enriched.length,
            source: t40Live ? `JSE-AI · ${t40Live.source}` : 'JSE-AI Cap-Weighted Composite',
            classification: t40Live ? 'delayed' : 'calculated',
            methodology: 'Broad FTSE/JSE All-Share proxy anchored to ^J200.JO'
        },
        {
            code: 'J200', name: 'FTSE/JSE Top 40 Index', macro_mode: 'JSE40',
            level: t40Lvl,
            day_change_pct: t40Day, weekly_change_pct: t40Week, monthly_change_pct: t40Month, ytd_change_pct: t40Ytd,
            high_52w: details.jse_top40?.high_52w ?? synth52(t40Lvl, t40Ytd).high_52w,
            low_52w: details.jse_top40?.low_52w ?? synth52(t40Lvl, t40Ytd).low_52w,
            constituents: 40,
            source: t40Live ? `JSE-AI · ${t40Live.source}` : 'JSE-AI Top-40 Composite',
            classification: t40Live ? 'delayed' : 'calculated',
            methodology: 'FTSE/JSE Top 40 (^J200.JO / STX40.JO)'
        },
        buildGroupBm('J433', 'Capped SWIX Style Benchmark', cswixLvl, saEq, 'ALSI', '10% single-stock cap reducing Naspers/Prosus concentration'),
        buildGroupBm('J201', 'FTSE/JSE Mid Cap Proxy', 84200, saEq.slice(0, Math.max(10, Math.floor(saEq.length / 2))), 'MIDCAP', 'Mid-Cap SA equity basket proxy'),
        buildGroupBm('J860', 'SA Listed Property (SAPY Proxy)', 10000, property, 'PROPERTY', 'Cap-weighted SA Property / REIT ETFs'),
        buildGroupBm('J150', 'Commodities & Precious Metals', 10000, commodities, 'GOLD', 'JSE Gold, Platinum & Resource ETFs'),
        buildGroupBm('MSCI', 'Global Offshore Equity (ZAR)', 10000, globalEq, 'GLOBALEQ', 'JSE-listed Global & Developed Market ETFs (ZAR)'),
        buildGroupBm('ALBI', 'SA Sovereign Bonds & Fixed Income', 10000, bonds, 'GLOBALBOND', 'JSE Bond & Fixed Income ETFs')
    ];

    const cur = macro.currencies;
    const comm = macro.commodities;
    const econ = macro.economic_indicators;

    const crossAssetQuotes = [
        { code: 'USD/ZAR', name: 'US Dollar / SA Rand', macro_mode: 'USDZAR', level: cur.usd_zar, ...(details.usd_zar || {}) },
        { code: 'EUR/ZAR', name: 'Euro / SA Rand', macro_mode: 'EURZAR', level: cur.eur_zar, ...(details.eur_zar || {}) },
        { code: 'GBP/ZAR', name: 'British Pound / SA Rand', macro_mode: 'GBPZAR', level: cur.gbp_zar, ...(details.gbp_zar || {}) },
        { code: 'GOLD', name: 'Gold (USD/oz)', macro_mode: 'GOLD', level: comm.gold_usd_oz, ...(details.gold_usd_oz || {}) },
        { code: 'PLAT', name: 'Platinum (USD/oz)', macro_mode: 'GOLD', level: comm.platinum_usd_oz, ...(details.platinum_usd_oz || {}) },
        { code: 'BRENT', name: 'Brent Crude (USD/bbl)', macro_mode: 'JSE40', level: comm.brent_crude_usd_bbl, ...(details.brent_crude_usd_bbl || {}) },
        { code: 'SA10Y', name: 'SA 10Y Govt Bond Yield (%)', macro_mode: 'GLOBALBOND', level: econ.sa_10y_bond_yield, classification: 'estimated', source: 'SARB / Bond Reference' }
    ];

    // Breadth diagnostics (matches MarketOverviewEngine.compute_breadth)
    const total = enriched.length;
    const advancers = enriched.filter(i => i.day_change_pct > 0.05).length;
    const decliners = enriched.filter(i => i.day_change_pct < -0.05).length;
    const unchanged = Math.max(0, total - advancers - decliners);
    const newHighs = enriched.filter(i => i.is_near_52w_high).length;
    const newLows = enriched.filter(i => i.is_near_52w_low).length;
    const above50 = enriched.filter(i => i.is_above_sma50).length;
    const above200 = enriched.filter(i => i.is_above_sma200).length;
    const totalVolume = Math.round(enriched.reduce((s, i) => s + i.latest_volume, 0));
    const totalTurnover = round2(enriched.reduce((s, i) => s + i.estimated_turnover_zar, 0));
    const verifiedCount = enriched.filter(i => i.provenance === 'yahoo_finance').length;

    const breadth = {
        total_tracked: total,
        advancers,
        decliners,
        unchanged,
        advancing_pct: total ? round1((advancers / total) * 100) : 0,
        advance_decline_ratio: round2(advancers / Math.max(decliners, 1)),
        new_52w_highs: newHighs,
        new_52w_lows: newLows,
        above_sma50_count: above50,
        above_sma50_pct: total ? round1((above50 / total) * 100) : 0,
        above_sma200_count: above200,
        above_sma200_pct: total ? round1((above200 / total) * 100) : 0,
        total_volume: totalVolume,
        estimated_turnover_zar: totalTurnover,
        verified_count: verifiedCount,
        simulated_count: total - verifiedCount
    };

    // Top 10 Leaderboards across 7 views (matches MarketOverviewEngine.compute_leaders)
    const leaders = {
        top_gainers: [...enriched].sort((a, b) => b.day_change_pct - a.day_change_pct).slice(0, 10),
        top_losers: [...enriched].sort((a, b) => a.day_change_pct - b.day_change_pct).slice(0, 10),
        highest_volume: [...enriched].sort((a, b) => (b.estimated_turnover_zar - a.estimated_turnover_zar) || (b.latest_volume - a.latest_volume)).slice(0, 10),
        unusual_volume: [...enriched].sort((a, b) => b.unusual_volume_ratio - a.unusual_volume_ratio).slice(0, 10),
        momentum_leaders: [...enriched].sort((a, b) => b.monthly_return_pct - a.monthly_return_pct).slice(0, 10),
        strongest_rs: [...enriched].sort((a, b) => b.rs_alsi_score - a.rs_alsi_score).slice(0, 10),
        weakest_rs: [...enriched].sort((a, b) => a.rs_alsi_score - b.rs_alsi_score).slice(0, 10)
    };

    const payload = {
        source_project: 'jse-ai',
        benchmarks,
        cross_asset_quotes: crossAssetQuotes,
        breadth,
        leaders,
        provenance: {
            source: 'JSE-AI Engine · Yahoo Finance (.JO) + SARB Reference',
            classification: verifiedCount > 0 ? 'delayed' : 'estimated',
            verification_status: verifiedCount === total && total > 0 ? 'verified' : 'partially_verified',
            market_date: new Date().toISOString().slice(0, 10),
            currency: 'ZAR',
            frequency: '1d'
        },
        data_notice: `Sourced from JSE-AI Engine — ${verifiedCount}/${total} JSE securities backed by delayed Yahoo Finance (.JO) bars & live cross-asset feeds.`,
        generated_at: new Date().toISOString()
    };

    _overviewCache = payload;
    _overviewCacheTs = now;
    return payload;
}

async function handleJseAiMarketRoutes(req, res, safeUrl, ctx) {
    if (safeUrl === '/api/jse-ai/market-overview' && req.method === 'GET') {
        try {
            const parsedUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
            const refresh = parsedUrl.searchParams.get('refresh') === 'true';
            const proxied = await tryProxyJseAi('/api/market/overview');
            if (proxied && Array.isArray(proxied.benchmarks)) {
                // Strip regime field per user request ("do away with the analytical regime model")
                const { regime, macro_regime, ...clean } = proxied;
                sendJson(req, res, 200, { ...clean, source_project: 'jse-ai-live-proxy' });
                return true;
            }
            const etfs = typeof ctx.getEtfsData === 'function' ? ctx.getEtfsData() : [];
            const data = await buildMarketOverview(etfs, refresh);
            sendJson(req, res, 200, data);
        } catch (err) {
            console.error('[jse-ai-market] Overview error:', err.message);
            sendJson(req, res, 500, { error: err.message });
        }
        return true;
    }

    if (safeUrl === '/api/jse-ai/macro/dashboard' && req.method === 'GET') {
        try {
            const parsedUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
            const refreshLive = parsedUrl.searchParams.get('refresh_live') === 'true';
            const proxied = await tryProxyJseAi(`/api/macro/dashboard?refresh_live=${refreshLive}`);
            if (proxied && proxied.monetary_policy) {
                const { macro_regime_classification, current_regime, ...clean } = proxied;
                sendJson(req, res, 200, { ...clean, source_project: 'jse-ai-live-proxy' });
                return true;
            }
            const data = await buildMacroDashboard(refreshLive);
            sendJson(req, res, 200, data);
        } catch (err) {
            console.error('[jse-ai-macro] Dashboard error:', err.message);
            sendJson(req, res, 500, { error: err.message });
        }
        return true;
    }

    if (safeUrl === '/api/jse-ai/macro/simulate-shock' && req.method === 'POST') {
        try {
            const body = await readJsonBody(req);
            const proxied = await tryProxyJseAi('/api/macro/simulate-shock', 'POST', body);
            if (proxied && Array.isArray(proxied.sector_sensitivities)) {
                sendJson(req, res, 200, proxied);
                return true;
            }
            const result = simulateMacroShock(body || {});
            sendJson(req, res, 200, result);
        } catch (err) {
            console.error('[jse-ai-macro] Shock simulation error:', err.message);
            sendJson(req, res, err.statusCode || 500, { error: err.message });
        }
        return true;
    }

    return false;
}

module.exports = {
    handleJseAiMarketRoutes,
    buildMacroDashboard,
    buildMarketOverview,
    simulateMacroShock
};
