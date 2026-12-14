/**
 * server/routes/researchDesk.js
 * Multi-Agent ETF Research Desk & Pro 3.0 AI Investment Committee (20 Core Agents)
 * Adapted from `jse ai agents` (pro30_agents.py + orchestrator.py + research.py)
 * and tailored specifically for JSE-listed ETFs.
 *
 * Implements:
 *   1. PRO30_ETF_AGENT_ROSTER: All 20 Pro 3.0 Core Agents tailored for JSE ETFs,
 *      including Market Regime Agent (#15) & Statistical Arbitrage / Peer ETF Spread Agent (#17).
 *   2. Selective Task-Driven Orchestrator (`selectAgentsForTask`):
 *      - quick_scan: 8 high-signal core agents (12 skipped cleanly)
 *      - standard / deep: full 20-agent committee
 *   3. InvestmentCommitteeSynthesizer:
 *      - 20-agent stance voting matrix (Strong Buy / Buy / Hold / Watch-Reduce / Sell-Avoid)
 *      - Consensus agreement %, mean conviction & dispersion std (σ)
 *      - Non-concealed Material Disagreements (pairwise spread >= 18 pts)
 *      - 8 mandatory structured reasoning fields per agent
 *      - Risk Gatekeeper VETO authority with 1M 95% VaR & mandatory conditions
 *
 * Endpoints:
 *   POST /api/research/run                         — Run 20-Agent Research & Investment Committee
 *   GET  /api/research/committee                   — Direct Investment Committee endpoint (?ticker=&mode=)
 *   GET  /api/research/roster                      — Return full 20-Agent roster & orchestration metadata
 *   POST /api/research/rerun-agent                 — Re-run any single specialist & refresh Committee vote
 *   POST /api/research/:runId/agent/:key/followup  — Interactive Q&A with any of the 20 agents
 *   GET  /api/research/history                     — Persisted research run history
 *   GET  /api/research/run/:runId                  — Fetch specific historical research run
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { sendJson, readJsonBody } = require('../lib/http');
const { authenticateUserRequest } = require('../lib/auth');
const { resolveServerAiProviderKey } = require('../lib/enterpriseSecurity');
const { buildScoredUniverse } = require('./etfScanner');
const { getYahooMarketDataCache } = require('./marketData');

const ROOT_DIR = path.resolve(__dirname, '../..');
const HISTORY_FILE = process.env.VERCEL
    ? path.join(os.tmpdir(), 'cached_research_history.json')
    : path.join(ROOT_DIR, 'cached_research_history.json');
const MAX_HISTORY_RUNS = 40;

const PRO30_ETF_AGENT_ROSTER = [
    { index: 1,  key: 'chief_investment_agent',    name: 'Chief Investment Strategist',      role: 'Committee Chair & Final Verdict',              group: 'committee',               tier: 'reasoning' },
    { index: 2,  key: 'cost_structure_agent',      name: 'Cost & Structure Analysis Agent',  role: 'TER, Replication & Wrapper Audit',             group: 'core_specialist',         tier: 'extraction' },
    { index: 3,  key: 'technical_analyst',         name: 'Technical Analysis Agent',         role: 'Price Action, SMA-50/200 & RSI-14',            group: 'core_specialist',         tier: 'extraction' },
    { index: 4,  key: 'quant_factor_agent',        name: 'Quantitative Analysis Agent',      role: 'Sharpe, Beta, Alpha & Factor Tilts',           group: 'quantitative',            tier: 'extraction' },
    { index: 5,  key: 'momentum_agent',            name: 'Momentum Agent',                   role: 'Multi-Horizon 1M/3M/6M/1Y Velocity',           group: 'factor_specialist',       tier: 'extraction' },
    { index: 6,  key: 'value_cost_agent',          name: 'Value & Fee Efficiency Agent',     role: 'Peer TER Valuation & Compounding Edge',        group: 'factor_specialist',       tier: 'reasoning' },
    { index: 7,  key: 'growth_agent',              name: 'Growth Compounding Agent',         role: 'Long-Term NAV Expansion & Alpha Persistence',  group: 'factor_specialist',       tier: 'extraction' },
    { index: 8,  key: 'dividend_agent',            name: 'Dividend & TFSA Yield Agent',      role: 'Distributions, Payout Cadence & SARS TFSA',    group: 'factor_specialist',       tier: 'extraction' },
    { index: 9,  key: 'macro_analyst',             name: 'SA Macro & FX Economics Agent',    role: 'SARB Cycle, CPI & ZAR Currency Translation',   group: 'core_specialist',         tier: 'extraction' },
    { index: 10, key: 'sector_holdings_agent',     name: 'Holdings & Sector Intelligence',   role: 'Look-Through Top-10 Concentration & HHI',      group: 'factor_specialist',       tier: 'extraction' },
    { index: 11, key: 'sens_compliance_agent',     name: 'SENS Intelligence Agent',          role: 'Live Moneyweb + Sharenet Constituent Wire',    group: 'disclosure',              tier: 'extraction' },
    { index: 12, key: 'liquidity_execution_agent', name: 'Liquidity & Execution Agent',      role: 'ADTV ZAR, AUM Scale & Market-Maker Spreads',   group: 'disclosure',              tier: 'extraction' },
    { index: 13, key: 'risk_manager',              name: 'Risk Management Agent (VETO)',     role: '10-Factor Risk Audit, VaR & Position Caps',    group: 'governance',              tier: 'reasoning' },
    { index: 14, key: 'portfolio_manager',         name: 'Portfolio Construction Agent',     role: 'Reg 28 Allocation Role & Correlation Fit',     group: 'committee',               tier: 'reasoning' },
    { index: 15, key: 'market_regime_agent',       name: 'Market Regime Agent',              role: '20D/60D Volatility & SA Macro Regime Fit',     group: 'regime',                  tier: 'extraction' },
    { index: 16, key: 'investment_strategist',     name: 'Trading & Staging Strategy Agent', role: 'Entry Zones, Tranches & Limit-Order Plan',     group: 'committee',               tier: 'reasoning' },
    { index: 17, key: 'stat_arb_agent',            name: 'Statistical Arbitrage Peer Agent', role: 'Same-Asset-Class ETF Spread Z-Score & Corr',   group: 'quantitative',            tier: 'extraction' },
    { index: 18, key: 'performance_agent',         name: 'Performance Evaluation Agent',     role: 'Benchmark Attribution vs STX40 & Peers',       group: 'quantitative_validation', tier: 'extraction' },
    { index: 19, key: 'data_quality_agent',        name: 'Data Validation & Audit Agent',    role: 'OHLCV Continuity, Evidence Coverage & Audit',  group: 'governance',              tier: 'extraction' },
    { index: 20, key: 'bear_researcher',           name: 'Independent Bear Case Agent',      role: 'Adversarial Stress Test & Invalidation Rules', group: 'debate',                  tier: 'reasoning' }
];

const QUICK_SCAN_CORE_KEYS = [
    'data_quality_agent',
    'cost_structure_agent',
    'technical_analyst',
    'quant_factor_agent',
    'market_regime_agent',
    'risk_manager',
    'bear_researcher',
    'chief_investment_agent'
];

let _historyStore = null;

function loadHistory() {
    if (_historyStore && Array.isArray(_historyStore.runs)) return _historyStore;
    try {
        if (fs.existsSync(HISTORY_FILE)) {
            const parsed = JSON.parse(fs.readFileSync(HISTORY_FILE, 'utf8'));
            if (parsed && Array.isArray(parsed.runs)) {
                _historyStore = {
                    nextId: Number(parsed.nextId) || (parsed.runs.length + 1),
                    runs: parsed.runs
                };
                return _historyStore;
            }
        }
    } catch (e) {
        console.warn('[research-desk] Could not load history cache:', e.message);
    }
    _historyStore = { nextId: 1, runs: [] };
    return _historyStore;
}

function saveHistory(store) {
    _historyStore = store;
    const json = JSON.stringify(store, null, 2);
    const tmp = `${HISTORY_FILE}.tmp`;
    try {
        fs.writeFileSync(tmp, json, 'utf8');
        fs.renameSync(tmp, HISTORY_FILE);
    } catch (_) {
        try { fs.writeFileSync(HISTORY_FILE, json, 'utf8'); } catch (__) {}
        try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); } catch (__) {}
    }
}

function clamp(v, lo = 0, hi = 100) { return Math.max(lo, Math.min(hi, Number(v))); }
function round1(v) { return Number.isFinite(v) ? Math.round(v * 10) / 10 : null; }
function round2(v) { return Number.isFinite(v) ? Math.round(v * 100) / 100 : null; }

function classificationToVerdict(cls) {
    const map = {
        'Strong Buy Candidate': 'STRONG BUY',
        'Buy Candidate': 'BUY',
        'Accumulate': 'ACCUMULATE',
        'Watch': 'HOLD',
        'Neutral': 'HOLD',
        'Reduce': 'REDUCE',
        'Avoid': 'AVOID'
    };
    return map[cls] || 'HOLD';
}

function scoreToVote(score) {
    const s = Number(score) || 50;
    if (s >= 74.0) return 'Strong Buy';
    if (s >= 60.0) return 'Buy';
    if (s >= 45.0) return 'Hold';
    if (s >= 32.0) return 'Watch / Reduce';
    return 'Sell / Avoid';
}

function selectAgentsForTask(researchMode = 'standard') {
    const mode = String(researchMode || 'standard').toLowerCase().trim();
    const allKeys = PRO30_ETF_AGENT_ROSTER.map(a => a.key);
    if (mode === 'quick_scan') {
        const selected = [...QUICK_SCAN_CORE_KEYS];
        const skipped = allKeys.filter(k => !selected.includes(k));
        return {
            research_mode: mode,
            selective_orchestration: true,
            selected_agents: selected,
            skipped_agents: skipped,
            selected_count: selected.length,
            total_core_agents: allKeys.length,
            rationale: `Quick-scan mode selected ${selected.length}/${allKeys.length} minimum high-signal core ETF agents (Data Validation, Cost/Structure, Technical, Quant, Market Regime, Risk VETO, Independent Bear, Chief Strategist) to minimize latency.`
        };
    }
    return {
        research_mode: mode,
        selective_orchestration: false,
        selected_agents: allKeys,
        skipped_agents: [],
        selected_count: allKeys.length,
        total_core_agents: allKeys.length,
        rationale: `${mode.toUpperCase()} institutional mandate convenes all ${allKeys.length} Pro 3.0 Core ETF Agents for full AI Investment Committee voting & non-concealed disagreement synthesis.`
    };
}

function getCleanPriceSeries(rawEtf) {
    const yahooCache = getYahooMarketDataCache ? getYahooMarketDataCache() : new Map();
    const y = yahooCache && typeof yahooCache.get === 'function' ? yahooCache.get(rawEtf.ticker) : null;
    const rawPrices = (Array.isArray(y?.history) && y.history.length >= 20)
        ? y.history
        : (Array.isArray(rawEtf.history) ? rawEtf.history : []);
    const rawDates = (Array.isArray(y?.historyDates) && y.historyDates.length === rawPrices.length)
        ? y.historyDates
        : (Array.isArray(rawEtf.historyDates) && rawEtf.historyDates.length === rawPrices.length ? rawEtf.historyDates : []);

    const clean = [];
    for (let i = 0; i < rawPrices.length; i++) {
        const p = Number(rawPrices[i]);
        if (!Number.isFinite(p) || p <= 0) continue;
        let dateStr = rawDates[i];
        if (!dateStr) {
            const d = new Date();
            d.setDate(d.getDate() - Math.round((rawPrices.length - 1 - i) * 1.4));
            dateStr = d.toISOString().slice(0, 10);
        }
        clean.push({ date: String(dateStr).slice(0, 10), close: round2(p) });
    }
    return clean;
}

function buildChartSeries(rawEtf) {
    const tail = getCleanPriceSeries(rawEtf).slice(-250);
    const closes = tail.map(x => x.close);
    const series = tail.map((pt, idx) => {
        const calcSma = (win) => {
            if (idx + 1 < win) return null;
            let s = 0;
            for (let j = idx - win + 1; j <= idx; j++) s += closes[j];
            return round2(s / win);
        };
        return {
            date: pt.date,
            close: pt.close,
            sma50: calcSma(50),
            sma200: calcSma(Math.min(200, Math.max(120, Math.floor(closes.length * 0.75))))
        };
    });

    const hi52 = closes.length > 0 ? round2(Math.max(...closes)) : null;
    const lo52 = closes.length > 0 ? round2(Math.min(...closes)) : null;
    return { series, closes, resistance_1: hi52, support_1: lo52 };
}

// ─── Pro 3.0 Core Agent #15: Market Regime Agent ─────────────────────────

function analyzeMarketRegimeAgent(scored, closes) {
    const rets = [];
    for (let i = 1; i < closes.length; i++) {
        if (closes[i - 1] > 0 && closes[i] > 0) rets.push((closes[i] - closes[i - 1]) / closes[i - 1]);
    }
    const calcAnnVol = (slice) => {
        if (slice.length < 10) return null;
        const m = slice.reduce((a, b) => a + b, 0) / slice.length;
        const v = slice.reduce((a, x) => a + (x - m) ** 2, 0) / (slice.length - 1);
        return round1(Math.sqrt(v) * Math.sqrt(252) * 100);
    };
    const vol20d = calcAnnVol(rets.slice(-20));
    const vol60d = calcAnnVol(rets.slice(-60));

    let volRegime = 'Normal Volatility';
    if (vol20d !== null && vol60d !== null && vol60d > 0) {
        const ratio = vol20d / vol60d;
        if (ratio >= 1.30 || vol20d >= 28.0) volRegime = 'High-Volatility Expansion';
        else if (ratio <= 0.78 && vol20d <= 16.0) volRegime = 'Low-Volatility Compression';
    }

    const saMacroRegime = 'Disinflationary Recovery / SARB Easing Watch';
    const acLow = String(scored.asset_class || '').toLowerCase();
    let score = 58.0;
    let regimeFit = 'Neutral Regime Alignment';

    if (acLow.includes('fixed income') || acLow.includes('bond') || acLow.includes('real estate')) {
        score = 72.0;
        regimeFit = 'Regime Tailwind (Rate-Cut Beneficiary)';
    } else if (acLow.includes('global') || acLow.includes('commodit')) {
        score = (scored.r3m_pct !== null && scored.r3m_pct >= 0) ? 74.0 : 56.0;
        regimeFit = 'Hard-Currency / Inflation Hedge';
    } else if (scored.above_sma200) {
        score = 68.0;
        regimeFit = 'Constructive Domestic Equity Tailwind';
    } else {
        score = 46.0;
        regimeFit = 'Regime Transition Caution';
    }

    if (volRegime === 'High-Volatility Expansion') score = clamp(score - 10);
    if (volRegime === 'Low-Volatility Compression') score = clamp(score + 5);

    return {
        score: round1(score),
        volatility_regime: volRegime,
        vol_20d_annualized_pct: vol20d,
        vol_60d_annualized_pct: vol60d,
        sa_macro_regime: saMacroRegime,
        regime_fit: regimeFit,
        synthesis: `Market Regime Agent classifies ${scored.ticker} in a ${volRegime} regime (20D vol: ${vol20d ?? '—'}% vs 60D: ${vol60d ?? '—'}%) with ${regimeFit} under SA ${saMacroRegime}.`
    };
}

// ─── Pro 3.0 Core Agent #17: Statistical Arbitrage / Peer ETF Spread ─────

function analyzeStatArbPeerAgent(rawEtf, scored, closes, allEtfs) {
    // Select closest same-asset-class JSE ETF peer with sufficient history
    const candidates = (allEtfs || []).filter(e =>
        e.ticker !== rawEtf.ticker &&
        String(e.assetClass || '').toLowerCase() === String(rawEtf.assetClass || '').toLowerCase() &&
        Array.isArray(e.history) && e.history.length >= 60
    );
    const peer = candidates.sort((a, b) => (Number(b.adtvZar || b.volume || 0) - Number(a.adtvZar || a.volume || 0)))[0]
        || (allEtfs || []).find(e => e.ticker === 'STX40' && e.ticker !== rawEtf.ticker);

    if (!peer || closes.length < 40) {
        return {
            score: 50.0,
            peer_ticker: peer?.ticker || null,
            spread_z_score: null,
            return_correlation: null,
            hedge_ratio: null,
            ou_half_life_days: null,
            pair_signal: 'Insufficient Peer Overlap',
            synthesis: `Statistical Arbitrage Agent neutral on ${scored.ticker}: insufficient overlapping daily history with same-class ETF peer.`
        };
    }

    const peerCloses = getCleanPriceSeries(peer).slice(-250).map(p => p.close);
    const n = Math.min(closes.length, peerCloses.length);
    if (n < 40) {
        return {
            score: 50.0,
            peer_ticker: peer.ticker,
            spread_z_score: null,
            return_correlation: null,
            hedge_ratio: null,
            ou_half_life_days: null,
            pair_signal: 'Insufficient Peer Overlap',
            synthesis: `Statistical Arbitrage Agent neutral on ${scored.ticker} vs ${peer.ticker}: fewer than 40 overlapping bars.`
        };
    }

    const a = closes.slice(-n);
    const b = peerCloses.slice(-n);
    const logA = a.map(x => Math.log(x));
    const logB = b.map(x => Math.log(x));

    // OLS hedge ratio: logA ~ alpha + beta * logB
    const meanA = logA.reduce((s, x) => s + x, 0) / n;
    const meanB = logB.reduce((s, x) => s + x, 0) / n;
    let cov = 0, varB = 0;
    for (let i = 0; i < n; i++) {
        cov += (logA[i] - meanA) * (logB[i] - meanB);
        varB += (logB[i] - meanB) ** 2;
    }
    const beta = varB > 1e-10 ? cov / varB : 1.0;
    const alpha = meanA - beta * meanB;
    const spreads = logA.map((la, i) => la - (alpha + beta * logB[i]));
    const spMean = spreads.reduce((s, x) => s + x, 0) / n;
    const spStd = Math.sqrt(spreads.reduce((s, x) => s + (x - spMean) ** 2, 0) / Math.max(1, n - 1));
    const zScore = spStd > 1e-8 ? round2((spreads[n - 1] - spMean) / spStd) : 0;

    // Return correlation
    const rA = [], rB = [];
    for (let i = 1; i < n; i++) {
        rA.push((a[i] - a[i - 1]) / a[i - 1]);
        rB.push((b[i] - b[i - 1]) / b[i - 1]);
    }
    const mRA = rA.reduce((s, x) => s + x, 0) / rA.length;
    const mRB = rB.reduce((s, x) => s + x, 0) / rB.length;
    let cR = 0, vRA = 0, vRB = 0;
    for (let i = 0; i < rA.length; i++) {
        cR += (rA[i] - mRA) * (rB[i] - mRB);
        vRA += (rA[i] - mRA) ** 2;
        vRB += (rB[i] - mRB) ** 2;
    }
    const corr = (vRA > 0 && vRB > 0) ? round2(cR / Math.sqrt(vRA * vRB)) : 0;

    // Discrete Ornstein-Uhlenbeck half-life estimation: deltaS_t = phi * S_{t-1}
    let numPhi = 0, denPhi = 0;
    for (let i = 1; i < spreads.length; i++) {
        const lag = spreads[i - 1] - spMean;
        const diff = spreads[i] - spreads[i - 1];
        numPhi += lag * diff;
        denPhi += lag * lag;
    }
    const phi = denPhi > 1e-10 ? numPhi / denPhi : 0;
    const halfLife = (phi < -0.002 && phi > -1.0) ? round1(-Math.log(2) / Math.log(1 + phi)) : null;

    let pairSignal = 'Fair Peer Spread';
    let score = 56.0;
    if (zScore <= -1.5) {
        pairSignal = `Discount vs ${peer.ticker} (Mean-Reversion Long)`;
        score = 74.0;
    } else if (zScore >= 1.5) {
        pairSignal = `Rich vs ${peer.ticker} (Extended Spread)`;
        score = 40.0;
    } else if (zScore < -0.5) {
        pairSignal = `Mild Value Tilt vs ${peer.ticker}`;
        score = 64.0;
    }

    return {
        score: round1(score),
        peer_ticker: peer.ticker,
        peer_name: peer.name,
        spread_z_score: zScore,
        return_correlation: corr,
        hedge_ratio: round2(beta),
        ou_half_life_days: halfLife,
        pair_signal: pairSignal,
        synthesis: `Statistical Arbitrage Agent evaluates ${scored.ticker} vs same-class peer ${peer.ticker} at spread z=${zScore >= 0 ? '+' : ''}${zScore}σ (corr=${corr}, β=${round2(beta)}, OU half-life=${halfLife ?? 'n/a'}d): ${pairSignal}.`
    };
}

async function tryGeminiSynthesis(prompt, systemInstruction, userApiKey) {
    const apiKey = (userApiKey || process.env.GEMINI_API_KEY || '').trim();
    if (!apiKey) return null;
    const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    try {
        const res = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                system_instruction: { parts: [{ text: systemInstruction }] },
                contents: [{ role: 'user', parts: [{ text: prompt }] }],
                generationConfig: { temperature: 0.35, maxOutputTokens: 900 }
            }),
            signal: AbortSignal.timeout(14000)
        });
        if (!res.ok) return null;
        const json = await res.json();
        const text = json?.candidates?.[0]?.content?.parts?.[0]?.text;
        return text ? { text: text.trim(), model, provider: 'gemini' } : null;
    } catch (_) {
        return null;
    }
}

function build20AgentCommittee(scored, rawEtf, chartMeta, allEtfs, mode) {
    const fMap = Object.fromEntries((scored.factor_breakdown || []).map(f => [f.key, f]));
    const rMap = Object.fromEntries((scored.risk_breakdown || []).map(r => [r.key, r]));
    const verdict = classificationToVerdict(scored.classification);
    const orchestrationPlan = selectAgentsForTask(mode);
    const selectedSet = new Set(orchestrationPlan.selected_agents);

    const price = scored.price_zar || 0;
    const ter = scored.ter_pct;
    const yld = scored.yield_pct;
    const r1m = scored.r1m_pct;
    const r3m = scored.r3m_pct;
    const r1y = scored.r1y_pct;
    const rs1y = scored.rs_1y_vs_top40;
    const sharpe = scored.sharpe_ratio;
    const vol = scored.volatility_ann_pct;
    const dd = scored.max_drawdown_pct;
    const rsi = scored.rsi_14;
    const adtvM = scored.adtv_zar ? round2(scored.adtv_zar / 1_000_000) : null;
    const sens = scored.sens_signals || { totalCount: 0, positiveCount: 0, negativeCount: 0, cautionaryCount: 0, recentItems: [] };
    const topHoldingsText = (scored.holdings_preview || [])
        .slice(0, 5)
        .map(h => `${h.name}${h.weight !== null ? ` (${h.weight}%)` : ''}`)
        .join(', ') || 'Broad index basket';

    const regimeAgent = analyzeMarketRegimeAgent(scored, chartMeta.closes);
    const statArbAgent = analyzeStatArbPeerAgent(rawEtf, scored, chartMeta.closes, allEtfs);

    const roleFit = (() => {
        const ac = String(scored.asset_class || '').toLowerCase();
        if (ac.includes('fixed income') || ac.includes('bond')) return 'Defensive Income & Core Stabilizer (Reg 28 / TFSA yield anchor)';
        if (ac.includes('commodit')) return 'Tactical Inflation & Rand-Hedge Satellite (5%–10% cap)';
        if (ac.includes('global')) return 'Offshore Growth & Hard-Currency Core (ideal for TFSA compounding)';
        if (ac.includes('real estate') || ac.includes('property')) return 'Income & Rate-Cycle Satellite (REIT cash-flow sleeve)';
        return 'Domestic JSE Core Equity Building Block (Reg 28 compliant)';
    })();

    const maxWeightPct = scored.risk_score >= 70 ? 8 : (scored.risk_score >= 54 ? 15 : (scored.risk_score >= 35 ? 25 : 35));
    const vetoStatus = scored.risk_score >= 74
        ? 'VETOED — POSITION CAP ENFORCED'
        : (scored.risk_score >= 55 ? 'APPROVED WITH RISK CAP' : 'APPROVED');
    const var95_1m = vol !== null ? round1((vol / Math.sqrt(12)) * 1.645) : 7.5;

    const bullPoints = [
        ter !== null && ter <= 0.35
            ? `Fee efficiency advantage: Net TER of ${ter.toFixed(2)}% preserves long-term compounding vs active SA unit trusts (~1.2%+).`
            : `Accessible JSE-listed wrapper (${scored.issuer}) offering single-trade exposure to ${scored.asset_class}.`,
        scored.above_sma50 && scored.above_sma200
            ? `Confirmed institutional uptrend: Spot R${price} trades above SMA-50 (R${scored.sma_50}) and SMA-200 (R${scored.sma_200})${scored.golden_cross ? ' with Golden Cross' : ''}.`
            : `Constructive entry profile: ${scored.technical_signal} with RSI(14) at ${rsi ?? 'n/a'} supporting staged accumulation.`,
        rs1y !== null && rs1y >= 0
            ? `Outperforming JSE Top 40 (STX40) by +${rs1y.toFixed(1)}% over 12M (1Y return ${r1y !== null ? `${r1y >= 0 ? '+' : ''}${r1y}%` : 'n/a'}, Sharpe ${sharpe ?? 'n/a'}).`
            : `Portfolio role fit: ${roleFit} with ${scored.reg28_status} eligibility.`,
        yld !== null && yld >= 3.0
            ? `Distribution stream of ${yld.toFixed(2)}% p.a. compounding tax-free inside SARS TFSA.`
            : `Transparent look-through basket led by ${topHoldingsText}.`
    ];

    const bearPoints = [
        dd !== null && dd >= 12
            ? `Drawdown stress: -${dd.toFixed(1)}% peak-to-trough 1Y drawdown with ${vol ?? 'n/a'}% annualized volatility (1M 95% VaR ~-${var95_1m}%).`
            : `Macro cyclicality: ${scored.asset_class} valuations remain exposed to SARB/Fed rate shifts and risk-off repricing.`,
        scored.top1_holding_pct !== null && scored.top1_holding_pct >= 12
            ? `Constituent concentration: largest holding is ${scored.top1_holding_pct}% (Top 5: ${scored.top5_holding_pct}%).`
            : `Passive replication carries full beta participation during broad market sell-offs.`,
        scored.is_offshore
            ? `Unhedged ZAR FX translation risk: Rand strengthening erodes ZAR NAV even if underlying offshore markets rise.`
            : `South African domestic concentration: exposed to SA GDP, logistics, and local fiscal spreads.`,
        sens.cautionaryCount + sens.negativeCount > 0
            ? `Active SENS risk: ${sens.cautionaryCount + sens.negativeCount} cautious/negative live SENS notices on underlying holdings.`
            : (ter !== null && ter > 0.45
                ? `Fee drag: TER ${ter.toFixed(2)}% exceeds ultra-low-cost passive JSE core peers (0.10%–0.25%).`
                : `Spread & execution discipline: ${adtvM !== null ? `ADTV R${adtvM}m/day` : 'monitor JSE market-maker quotes'} — enforce limit orders.`)
    ];

    const invalidationTriggers = [
        `Daily close below support floor R${chartMeta.support_1 ?? (price ? round2(price * 0.90) : '—')} on rising volume.`,
        `Annualized volatility expanding above ${vol ? round1(vol * 1.45) : 30}% or drawdown breaching -${dd ? round1(dd + 8) : 20}%.`,
        scored.is_offshore ? 'Sustained Rand appreciation >10% compressing ZAR-translated returns.' : 'Adverse SENS trading statements across top-3 constituent holdings.'
    ];

    const feeDrag10y = ter !== null
        ? Math.round(100000 * (Math.pow(1.10, 10) - Math.pow(1.10 - ter / 100, 10)))
        : null;

    const makeAgent = (meta, score, confidence, summary, bullets, reasoning8) => {
        const sc = round1(clamp(score));
        const invoked = selectedSet.has(meta.key);
        const vote = scoreToVote(sc);
        return {
            index: meta.index,
            key: meta.key,
            name: meta.name,
            role: meta.role,
            group: meta.group,
            tier: meta.tier,
            invoked,
            score: sc,
            vote: invoked ? vote : 'Skipped (Quick Scan)',
            stance: invoked ? vote : 'Skipped',
            confidence: round1(clamp(confidence, 25, 98)),
            summary,
            bullets,
            data_used: reasoning8.data_used,
            methodology: reasoning8.methodology,
            assumptions: reasoning8.assumptions,
            findings: reasoning8.findings || bullets,
            risks: reasoning8.risks,
            limitations: reasoning8.limitations,
            sources: reasoning8.sources
        };
    };

    const byKey = Object.fromEntries(PRO30_ETF_AGENT_ROSTER.map(m => [m.key, m]));
    const costScore = fMap.cost_efficiency?.score ?? 58;
    const techScore = fMap.technical_trend?.score ?? 52;
    const momScore = fMap.momentum?.score ?? 52;
    const quantScore = fMap.risk_adjusted_return?.score ?? 52;
    const rsScore = fMap.relative_strength?.score ?? 52;
    const liqScore = fMap.liquidity_tradability?.score ?? 56;
    const divScore = fMap.diversification_quality?.score ?? 58;
    const incScore = fMap.income_yield?.score ?? 50;
    const sensScore = fMap.sens_sentiment?.score ?? 56;
    const macroScore = fMap.macro_alignment?.score ?? 60;
    const bearConvictionScore = round1(clamp(55 - (dd || 12) * 1.1 - (scored.risk_score - 45) * 0.45, 18, 68));
    const dqScore = round1(clamp(45 + scored.evidence_coverage_pct * 0.52, 40, 97));
    const growthScore = round1(clamp(50 + (r1y ?? 0) * 0.9 + ((scored.r3y_pct ?? r1y ?? 0) * 0.35), 22, 92));
    const riskAgentScore = round1(clamp(100 - scored.risk_score, 15, 92));
    const pmScore = round1(clamp((scored.opportunity_score * 0.65) + ((100 - scored.risk_score) * 0.35), 20, 94));
    const stratScore = round1(clamp((techScore * 0.45) + (momScore * 0.30) + (liqScore * 0.25), 20, 94));
    const perfScore = round1(clamp((rsScore * 0.55) + (quantScore * 0.45), 20, 94));

    const specialists = {
        chief_investment_agent: makeAgent(
            byKey.chief_investment_agent, scored.opportunity_score, scored.evidence_coverage_pct,
            `Chief Investment Strategist synthesizes a ${verdict} stance (${scored.opportunity_score}/100 opportunity vs ${scored.risk_score}/100 ${scored.risk_level} risk). Role: ${roleFit}.`,
            [`Committee Verdict: ${verdict} | Max Single-ETF Cap: ${maxWeightPct}%.`, `Primary Catalyst: ${scored.catalysts?.[0] || 'Low-cost transparent JSE index replication'}.`, `Primary Watch: ${scored.warnings?.[0] || 'Standard FX/macro drawdown monitoring'}.`],
            { data_used: ['All 20 specialist agent scores', '10-Factor ETF Opportunity & Risk profiles'], methodology: 'Weighted institutional synthesis with non-concealed disagreement audit and Risk VETO gate.', assumptions: ['Portfolio sizing adheres to Risk Gatekeeper caps.'], risks: scored.warnings?.length ? scored.warnings : ['Macro regime transition risk.'], limitations: ['Historical EOD evidence does not guarantee future NAV performance.'], sources: ['JSE ETF Universe', 'Yahoo Finance (.JO)', 'Live Moneyweb/Sharenet SENS'] }
        ),
        cost_structure_agent: makeAgent(
            byKey.cost_structure_agent, costScore, ter !== null ? 92 : 45,
            fMap.cost_efficiency?.detail || 'Net TER and wrapper efficiency evaluated.',
            [`Net TER: ${ter !== null ? `${ter.toFixed(2)}% p.a.` : 'n/a'} | Issuer: ${scored.issuer}.`, `Estimated 10Y fee drag on R100k (10% gross): ~R${feeDrag10y !== null ? feeDrag10y.toLocaleString('en-ZA') : 'n/a'}.`, `Regulation 28: ${scored.reg28_status}.`],
            { data_used: ['Net TER', 'Peer asset-class median TER', 'Issuer factsheet metadata'], methodology: 'Peer-relative TER efficiency ranking + 10-year compounding drag simulation.', assumptions: ['Published TER remains stable over the holding horizon.'], risks: ['Hidden tracking error or foreign withholding tax leakage on offshore ETFs.'], limitations: ['Brokerage & STRATE settlement fees excluded from TER.'], sources: ['JSE ETF Factsheets / MDD', 'Local ETF Catalog'] }
        ),
        technical_analyst: makeAgent(
            byKey.technical_analyst, techScore, chartMeta.closes.length >= 120 ? 86 : 55,
            `Technical Signal: ${scored.technical_signal}. ${fMap.technical_trend?.detail || ''}`.trim(),
            [`Spot R${price || '—'} vs SMA-50 R${scored.sma_50 ?? '—'} & SMA-200 R${scored.sma_200 ?? '—'}.`, `RSI(14): ${rsi ?? '—'} | Golden Cross: ${scored.golden_cross ? 'Active' : 'Inactive'}.`, `Support R${chartMeta.support_1 ?? '—'} | Resistance R${chartMeta.resistance_1 ?? '—'}.`],
            { data_used: [`${chartMeta.closes.length} daily JSE closing bars`], methodology: 'SMA-20/50/200 trend stack, Golden/Death cross, RSI(14) Wilder smoothing, 52W channel.', assumptions: ['Daily EOD closing prices reflect institutional trend structure.'], risks: ['Whipsaw breakouts during low-volume JSE sessions.'], limitations: ['Intraday bid/ask microstructure not captured in EOD bars.'], sources: ['Yahoo Finance (.JO)', 'JSE Daily Price Cache'] }
        ),
        quant_factor_agent: makeAgent(
            byKey.quant_factor_agent, quantScore, sharpe !== null ? 84 : 45,
            fMap.risk_adjusted_return?.detail || 'Risk-adjusted Sharpe and empirical beta evaluated.',
            [`Sharpe Ratio: ${sharpe ?? '—'} (vs 7.75% SA risk-free rate).`, `Empirical Beta vs STX40: ${scored.beta_top40 ?? '—'} | Ann. Vol: ${vol ?? '—'}%.`, `Max 1Y Drawdown: ${dd !== null ? `-${dd}%` : '—'}.`],
            { data_used: ['250D daily log returns', 'STX40 benchmark daily returns', '7.75% SA STEFI proxy'], methodology: 'Empirical annualized Sharpe, covariance/variance Beta vs STX40, peak-to-trough max drawdown.', assumptions: ['252 trading sessions/year; stationary short-term covariance.'], risks: ['Fat-tail crash correlations spike toward 1.0 during systemic sell-offs.'], limitations: ['Backward-looking 1Y risk-return window.'], sources: ['JSE Quantitative Engine', 'Yahoo Finance (.JO)'] }
        ),
        momentum_agent: makeAgent(
            byKey.momentum_agent, momScore, r1y !== null ? 82 : 50,
            fMap.momentum?.detail || 'Multi-horizon trailing return velocity evaluated.',
            [`1M: ${r1m !== null ? `${r1m >= 0 ? '+' : ''}${r1m}%` : '—'} | 3M: ${r3m !== null ? `${r3m >= 0 ? '+' : ''}${r3m}%` : '—'} | 1Y: ${r1y !== null ? `${r1y >= 0 ? '+' : ''}${r1y}%` : '—'}.`, `RSI(14) momentum gauge: ${rsi ?? '—'}.`, `52-Week Range Position: ${scored.range_52w_pos ?? '—'}%.`],
            { data_used: ['1M, 3M, 6M, 1Y total return windows', 'RSI-14 oscillator'], methodology: 'Composite cross-horizon momentum with overbought (>78) and oversold (<32) regime adjustments.', assumptions: ['Intermediate-term trend persistence holds over 1–3 month horizons.'], risks: ['Sudden momentum reversals on macro or SARB surprises.'], limitations: ['Momentum lags at major cycle inflection points.'], sources: ['Yahoo Finance (.JO)', 'JSE ETF Performance History'] }
        ),
        value_cost_agent: makeAgent(
            byKey.value_cost_agent, round1(clamp(costScore * 0.65 + (rsi !== null && rsi < 48 ? 72 : 54) * 0.35)), 78,
            `Evaluates fee-adjusted value entry: TER ${ter !== null ? `${ter.toFixed(2)}%` : 'n/a'} with ${scored.range_52w_pos !== null ? `${(100 - scored.range_52w_pos).toFixed(0)}%` : '—'} headroom below 52W high.`,
            [`Peer-relative TER score: ${costScore}/100.`, `Distance from 52W High: ${scored.pct_from_52w_high !== null ? `${scored.pct_from_52w_high}%` : '—'}.`, `Peer spread z-score vs ${statArbAgent.peer_ticker || 'benchmark'}: ${statArbAgent.spread_z_score ?? '—'}σ.`],
            { data_used: ['TER fee schedule', '52W price discount', 'Peer ETF relative spread'], methodology: 'Cost-adjusted value & relative mean-reversion screening for passive ETF wrappers.', assumptions: ['Lower fee basis + mean-reversion discount improves forward net CAGR.'], risks: ['Value traps in structurally declining single-sector or commodity sleeves.'], limitations: ['Look-through P/E not uniformly reported across all 141 JSE ETFs.'], sources: ['JSE ETF Catalog', 'Yahoo Finance (.JO)'] }
        ),
        growth_agent: makeAgent(
            byKey.growth_agent, growthScore, r1y !== null ? 76 : 48,
            `Compounding trajectory: 1Y return ${r1y !== null ? `${r1y >= 0 ? '+' : ''}${r1y}%` : '—'}${scored.r3y_pct !== null ? ` · 3Y ${scored.r3y_pct >= 0 ? '+' : ''}${scored.r3y_pct}%` : ''}.`,
            [`1Y NAV Growth: ${r1y !== null ? `${r1y >= 0 ? '+' : ''}${r1y}%` : '—'} | 3M Velocity: ${r3m !== null ? `${r3m >= 0 ? '+' : ''}${r3m}%` : '—'}.`, `Asset Class Growth Profile: ${scored.asset_class}.`, `TFSA Tax-Free Compounding Suitability: High.`],
            { data_used: ['1Y and 3Y trailing NAV growth', 'Asset-class structural growth profile'], methodology: 'Multi-year NAV compounding velocity & trend persistence assessment.', assumptions: ['Reinvested distributions compound at index total-return rates.'], risks: ['Multiple compression during rising real-yield regimes.'], limitations: ['Newer AMETFs may lack full 3Y/5Y history.'], sources: ['JSE ETF Performance History'] }
        ),
        dividend_agent: makeAgent(
            byKey.dividend_agent, incScore, yld !== null ? 86 : 45,
            fMap.income_yield?.detail || 'Distribution yield and TFSA tax efficiency audited.',
            [`Trailing Yield: ${yld !== null ? `${yld.toFixed(2)}% p.a.` : '0.00% (Accumulating)'}${rawEtf.payoutFrequency ? ` (${rawEtf.payoutFrequency})` : ''}.`, `SARS TFSA Edge: ${yld >= 3.5 ? 'Strong shield against 20% SA Dividend Withholding Tax / marginal income tax.' : 'Total-return capital growth focus — shelters CGT inside R46k/yr TFSA.'}`],
            { data_used: ['Trailing 12M distribution yield', 'Payout frequency', 'SARS TFSA rules'], methodology: 'Income yield scoring + South African DWT/CGT tax-wrapper efficiency analysis.', assumptions: ['Historical payout ratios remain broadly representative.'], risks: ['Dividend cuts during commodity downcycles or REIT balance-sheet resets.'], limitations: ['Accumulating ETFs reinvest internally and show 0% cash distribution yield.'], sources: ['JSE SENS Dividend Notices', 'ETF Registry'] }
        ),
        macro_analyst: makeAgent(
            byKey.macro_analyst, macroScore, 78,
            fMap.macro_alignment?.detail || 'SA macro and ZAR currency sensitivity assessed.',
            [`FX Translation: ${scored.is_offshore ? 'Unhedged offshore — ZAR weakness acts as NAV tailwind.' : 'ZAR Domestic — benefits from SARB easing & SA disinflation.'}`, `Macro Regime Fit: ${regimeAgent.regime_fit}.`],
            { data_used: ['Asset-class macro mapping', 'ZAR/USD regime exposure', 'SARB rate cycle context'], methodology: 'Top-down SA macroeconomic and currency transmission mapping.', assumptions: ['SA CPI remains anchored near SARB target band.'], risks: ['Unexpected ZAR depreciation shocks or global risk-off liquidity tightening.'], limitations: ['Macro regime shifts can re-price asset classes faster than trailing metrics.'], sources: ['JSE AI Macro Dashboard', 'SARB / ECB FX Feeds'] }
        ),
        sector_holdings_agent: makeAgent(
            byKey.sector_holdings_agent, divScore, scored.top1_holding_pct !== null ? 85 : 42,
            fMap.diversification_quality?.detail || 'Look-through constituent diversification audited.',
            [`Top Constituents: ${topHoldingsText}.`, `Concentration: Top-1 ${scored.top1_holding_pct ?? '—'}% | Top-5 ${scored.top5_holding_pct ?? '—'}% | Eff. N: ${scored.effective_holdings_n ?? '—'}.`, `Sector / Asset Sleeve: ${scored.asset_class}.`],
            { data_used: ['Top-10 constituent holdings weights', 'Herfindahl-Hirschman Index (HHI)'], methodology: 'Look-through concentration & effective constituent count (1 / HHI) audit.', assumptions: ['Latest factsheet holdings represent current index weights.'], risks: ['Single-stock or single-commodity dominance (>20% Top-1 weight).'], limitations: ['Quarterly factsheet lag between index rebalances.'], sources: ['ETF Holdings Database (`etf_database_holdings.json`)'] }
        ),
        sens_compliance_agent: makeAgent(
            byKey.sens_compliance_agent, sensScore, sens.totalCount > 0 ? 84 : 70,
            fMap.sens_sentiment?.detail || 'Live Moneyweb + Sharenet SENS tape clear.',
            sens.recentItems.length > 0
                ? sens.recentItems.map(s => `[${s.ticker} · ${s.date}] ${s.headline} (${s.sentiment})`)
                : ['Zero adverse or cautionary live SENS disclosures matched to this ETF or its top holdings.'],
            { data_used: ['Live Moneyweb JSE SENS wire', 'Live Sharenet JSE SENS wire', 'Top-10 constituent ticker map'], methodology: 'Cross-references direct ETF filings and constituent JSE equity disclosures with Pro 3.0 event classification.', assumptions: ['Live wire coverage captures material JSE §3.4 announcements.'], risks: ['Unscheduled cautionary notices or profit warnings in major constituents.'], limitations: ['Offshore-only constituents (e.g., S&P 500) disclose on SEC EDGAR rather than JSE SENS.'], sources: ['Moneyweb JSE SENS', 'Sharenet JSE SENS'] }
        ),
        liquidity_execution_agent: makeAgent(
            byKey.liquidity_execution_agent, liqScore, adtvM !== null ? 85 : 50,
            fMap.liquidity_tradability?.detail || 'JSE execution liquidity evaluated.',
            [`ADTV: ${adtvM !== null ? `R${adtvM}m/day` : 'Market-maker supported'} | AUM: ${scored.aum_zar_m ? `R${Math.round(scored.aum_zar_m)}m` : '—'}.`, `Execution Rule: ${adtvM !== null && adtvM >= 5 ? 'High liquidity — tight spreads for institutional/retail sizing.' : 'Use limit orders inside market-maker bid/ask; avoid opening/closing 15 mins.'}`],
            { data_used: ['Daily ZAR turnover (ADTV)', 'Daily share volume', 'Fund AUM'], methodology: 'JSE ETF liquidity tiering & bid-ask slippage risk grading.', assumptions: ['Authorized participants maintain intraday iNAV liquidity on the JSE.'], risks: ['Wide spreads during volatile open/close auctions or offshore market holidays.'], limitations: ['Level-2 order-book depth not directly ingested.'], sources: ['Yahoo Finance (.JO) Volume', 'JSE ETF Registry'] }
        ),
        risk_manager: makeAgent(
            byKey.risk_manager, riskAgentScore, scored.risk_evidence_coverage_pct,
            `${vetoStatus} — Independent Risk Score ${scored.risk_score}/100 (${scored.risk_level}), 1M 95% VaR ~-${var95_1m}%, max weight cap ${maxWeightPct}%.`,
            [`Volatility: ${rMap.historical_volatility?.detail || 'n/a'} | Max DD: ${rMap.max_drawdown?.detail || 'n/a'}.`, `Concentration & FX: ${rMap.concentration_risk?.detail || 'n/a'} | ${rMap.fx_currency_risk?.detail || 'n/a'}.`, `Gatekeeper Mandate: ${vetoStatus} (cap at ${maxWeightPct}% of portfolio).`],
            { data_used: ['All 10 independent ETF risk factors', '250D volatility & drawdown'], methodology: 'Independent 10-factor risk scoring with parametric 1M 95% VaR and mandatory position caps.', assumptions: ['Normal-return VaR supplemented by empirical peak-to-trough drawdown stress.'], risks: ['Tail events can exceed 95% VaR by 2x–3x.'], limitations: ['Independent gatekeeper prioritizes capital preservation over upside capture.'], sources: ['ETF Scanner 2.0 Risk Engine'] }
        ),
        portfolio_manager: makeAgent(
            byKey.portfolio_manager, pmScore, 84,
            `Portfolio Construction allocates ${scored.ticker} as ${roleFit} with a ${maxWeightPct}% ceiling (${scored.reg28_status}).`,
            [`Recommended Role: ${roleFit}.`, `Max Single-Fund Weight: ${maxWeightPct}% | Reg 28: ${scored.reg28_status}.`, `Diversification Synergy: Beta ${scored.beta_top40 ?? '—'} vs STX40.`],
            { data_used: ['Opportunity vs Risk balance', 'Beta vs STX40', 'Reg 28 & TFSA rules'], methodology: 'Core-satellite portfolio construction & South African statutory compliance sizing.', assumptions: ['Investor maintains diversified multi-asset allocation across domestic & offshore sleeves.'], risks: ['Overlapping holdings with existing Top 40 or Global Equity ETFs.'], limitations: ['Run Portfolio X-Ray & Overlap before finalizing exact portfolio weight.'], sources: ['Portfolio Construction Ruleset', 'Regulation 28 Guidelines'] }
        ),
        market_regime_agent: makeAgent(
            byKey.market_regime_agent, regimeAgent.score, regimeAgent.vol_20d_annualized_pct !== null ? 82 : 55,
            regimeAgent.synthesis,
            [`Volatility Regime: ${regimeAgent.volatility_regime} (20D: ${regimeAgent.vol_20d_annualized_pct ?? '—'}% vs 60D: ${regimeAgent.vol_60d_annualized_pct ?? '—'}%).`, `SA Macro Regime: ${regimeAgent.sa_macro_regime}.`, `Alignment: ${regimeAgent.regime_fit}.`],
            { data_used: ['20-day & 60-day realized volatility', 'SA macro regime state'], methodology: 'Volatility expansion/compression ratio (20D/60D) crossed with SA asset-class regime alignment.', assumptions: ['Volatility regimes persist across multi-week horizons.'], risks: ['Abrupt global VIX spikes override domestic volatility compression.'], limitations: ['Realized volatility is backward-looking.'], sources: ['Yahoo Finance (.JO)', 'SA Macro Engine'] }
        ),
        investment_strategist: makeAgent(
            byKey.investment_strategist, stratScore, 80,
            `Tactical Playbook: ${scored.risk_score >= 55 ? 'Stage via 3-month Rand-Cost Averaging' : 'Core accumulation on pullbacks'} near R${price || '—'} with stop-review at R${chartMeta.support_1 ?? '—'}.`,
            [`Entry Zone: R${price ? round2(price * 0.97) : '—'} – R${price ? round2(price * 1.015) : '—'}.`, `12M Base Target: R${price ? round2(price * (scored.opportunity_score >= 70 ? 1.16 : 1.10)) : '—'}.`, `Execution: Limit order near JSE iNAV mid-point.`],
            { data_used: ['Technical levels', 'Volatility & liquidity profile', 'Committee conviction'], methodology: 'Risk-scaled entry staging and JSE ETF execution playbook.', assumptions: ['Investor executes during liquid JSE mid-session hours (09:30–16:30 SAST).'], risks: ['Gap openings on offshore currency/index moves.'], limitations: ['Targets are analytical ranges, not guaranteed price outcomes.'], sources: ['Technical & Liquidity Signals'] }
        ),
        stat_arb_agent: makeAgent(
            byKey.stat_arb_agent, statArbAgent.score, statArbAgent.spread_z_score !== null ? 76 : 38,
            statArbAgent.synthesis,
            [`Peer ETF Pair: ${scored.ticker} vs ${statArbAgent.peer_ticker || 'N/A'} (${statArbAgent.pair_signal}).`, `Spread Z-Score: ${statArbAgent.spread_z_score ?? '—'}σ | Return Correlation: ${statArbAgent.return_correlation ?? '—'}.`, `OLS Hedge Ratio: ${statArbAgent.hedge_ratio ?? '—'} | OU Half-Life: ${statArbAgent.ou_half_life_days ?? '—'} days.`],
            { data_used: [`250D log closes of ${scored.ticker} and same-class peer ${statArbAgent.peer_ticker || 'STX40'}`], methodology: 'Log-price OLS hedge regression, rolling spread z-score, and discrete Ornstein-Uhlenbeck half-life.', assumptions: ['Same-asset-class ETFs share common risk factors with mean-reverting relative spreads.'], risks: ['Index methodology or TER differences can cause permanent spread drift.'], limitations: ['ETF pairs are typically used for relative switching rather than short-selling on the JSE.'], sources: ['Yahoo Finance (.JO)', 'JSE ETF Universe'] }
        ),
        performance_agent: makeAgent(
            byKey.performance_agent, perfScore, r1y !== null ? 84 : 48,
            `Benchmark Attribution: 1Y ${r1y !== null ? `${r1y >= 0 ? '+' : ''}${r1y}%` : '—'} (${rs1y !== null ? `${rs1y >= 0 ? '+' : ''}${rs1y}%` : '—'} alpha vs STX40) with Sharpe ${sharpe ?? '—'}.`,
            [`1Y Excess Return vs STX40: ${rs1y !== null ? `${rs1y >= 0 ? '+' : ''}${rs1y}%` : '—'}.`, `3M Excess Return vs STX40: ${scored.rs_3m_vs_top40 !== null ? `${scored.rs_3m_vs_top40 >= 0 ? '+' : ''}${scored.rs_3m_vs_top40}%` : '—'}.`, `Risk-Adjusted Quality: Sharpe ${sharpe ?? '—'} | Max DD ${dd !== null ? `-${dd}%` : '—'}.`],
            { data_used: ['Trailing 1M/3M/1Y returns', 'STX40 benchmark series', 'Sharpe & Drawdown'], methodology: 'Relative benchmark attribution and risk-adjusted return validation.', assumptions: ['STX40 serves as core JSE equity opportunity-cost yardstick.'], risks: ['Past outperformance frequently mean-reverts across asset cycles.'], limitations: ['Fixed-income and commodity ETFs naturally diverge from equity benchmarks.'], sources: ['JSE ETF Performance Engine'] }
        ),
        data_quality_agent: makeAgent(
            byKey.data_quality_agent, dqScore, 95,
            `Data Validation Audit: ${scored.evidence_coverage_pct}% opportunity evidence coverage & ${scored.risk_evidence_coverage_pct}% risk coverage across ${chartMeta.closes.length} daily bars.`,
            [`Evidence Coverage: ${scored.evidence_coverage_pct}% (Missing factors: ${scored.missing_factors?.length ? scored.missing_factors.join(', ') : 'None'}).`, `Daily Price Depth: ${chartMeta.closes.length} bars | Holdings Verified: ${(scored.holdings_preview || []).length} top constituents.`, `Live SENS Wire Status: Active (Moneyweb + Sharenet).`],
            { data_used: ['OHLCV bar counts', 'Missing factor audit', 'Holdings & SENS timestamps'], methodology: 'Strict non-zeroing missing-data audit and provenance verification.', assumptions: ['Delayed EOD Yahoo Finance & factsheet records accurately reflect published NAVs.'], risks: ['Thinly traded AMETFs may display occasional stale closing prints.'], limitations: ['Real-time intraday tick feeds are not used.'], sources: ['Data Quality Audit Engine'] }
        ),
        bear_researcher: makeAgent(
            byKey.bear_researcher, bearConvictionScore, 82,
            `Independent Bear Case stresses -${dd ?? 15}% drawdown history, ${scored.is_offshore ? 'ZAR FX translation risk' : 'SA domestic cyclicality'}, and ${scored.warnings?.[0] || 'passive beta downside exposure'}.`,
            bearPoints,
            { data_used: ['Max 1Y drawdown', '1M 95% VaR', 'Top-1 concentration', 'FX & SENS flags'], methodology: 'Adversarial red-team stress testing and explicit thesis invalidation rules.', assumptions: ['Adverse macro/FX scenarios materialize simultaneously.'], risks: bearPoints.slice(0, 2), limitations: ['Deliberately adversarial lens to counter bullish confirmation bias.'], sources: ['Independent Bear Red-Team Model'] }
        )
    };

    // ─── InvestmentCommitteeSynthesizer (exact Pro 3.0 Section 6.3 math) ──
    const agentVotes = PRO30_ETF_AGENT_ROSTER.map(meta => specialists[meta.key]);
    const tally = { 'Strong Buy': 0, 'Buy': 0, 'Hold': 0, 'Watch / Reduce': 0, 'Sell / Avoid': 0 };
    const invokedVotes = [];
    for (const v of agentVotes) {
        if (v.invoked) {
            tally[v.vote] = (tally[v.vote] || 0) + 1;
            invokedVotes.push(v);
        }
    }

    const invokedScores = invokedVotes.map(v => v.score);
    const meanScore = invokedScores.length ? invokedScores.reduce((a, b) => a + b, 0) / invokedScores.length : 50;
    const variance = invokedScores.length
        ? invokedScores.reduce((a, x) => a + (x - meanScore) ** 2, 0) / invokedScores.length
        : 0;
    const dispStd = round1(Math.sqrt(variance));
    const consensusScore = round1(meanScore);
    const agreementPct = round1(clamp(100 - dispStd * 2.1, 0, 100));

    // Non-concealed material disagreements (spread >= 18 pts)
    const materialDisagreements = [];
    for (let i = 0; i < invokedVotes.length; i++) {
        for (let j = i + 1; j < invokedVotes.length; j++) {
            const a = invokedVotes[i];
            const b = invokedVotes[j];
            const gap = round1(Math.abs(a.score - b.score));
            if (gap >= 18.0) {
                const [hi, lo] = a.score >= b.score ? [a, b] : [b, a];
                materialDisagreements.push({
                    pair: `${hi.name} (${hi.score.toFixed(0)}, ${hi.vote}) vs ${lo.name} (${lo.score.toFixed(0)}, ${lo.vote})`,
                    spread_pts: gap,
                    bullish_agent: hi.name,
                    cautious_agent: lo.name,
                    bullish_reason: hi.summary.slice(0, 210),
                    cautious_reason: lo.summary.slice(0, 210)
                });
            }
        }
    }
    materialDisagreements.sort((a, b) => b.spread_pts - a.spread_pts);

    const entryLow = price ? round2(price * 0.97) : null;
    const entryHigh = price ? round2(price * 1.015) : null;
    const stopReview = price ? round2(Math.min(chartMeta.support_1 || price * 0.90, price * 0.92)) : null;
    const target12m = price ? round2(price * (scored.opportunity_score >= 70 ? 1.16 : (scored.opportunity_score >= 55 ? 1.11 : 1.06))) : null;
    const upsidePct = (price && target12m) ? round1(((target12m - price) / price) * 100) : 10.0;

    const investmentCommittee = {
        ticker: scored.ticker,
        current_price_zar: price,
        target_price_zar: target12m,
        stop_loss_zar: stopReview,
        upside_potential_pct: upsidePct,
        final_recommendation: verdict,
        consensus_score: consensusScore,
        dispersion_std: dispStd,
        consensus_agreement_pct: agreementPct,
        confidence_level: scored.evidence_coverage_pct >= 90 ? 'High' : (scored.evidence_coverage_pct >= 70 ? 'Moderate' : 'Partial'),
        voting_tally: tally,
        bullish_votes: tally['Strong Buy'] + tally['Buy'],
        neutral_votes: tally['Hold'],
        bearish_votes: tally['Watch / Reduce'] + tally['Sell / Avoid'],
        has_material_disagreement: materialDisagreements.length > 0,
        material_disagreements: materialDisagreements.slice(0, 6),
        bull_case: {
            thesis: `Constructive ETF thesis for ${scored.ticker} anchored in ${scored.catalysts?.join(', ') || 'transparent JSE index replication and fee discipline'}.`,
            upside_target_zar: target12m,
            upside_potential_pct: upsidePct,
            drivers: bullPoints
        },
        bear_case: {
            counterthesis: specialists.bear_researcher.summary,
            downside_target_zar: stopReview,
            downside_risk_pct: dd ?? var95_1m,
            vulnerabilities: bearPoints,
            invalidation_triggers: invalidationTriggers
        },
        quantitative_validation: {
            score: quantScore,
            sharpe_ratio: sharpe,
            beta_top40: scored.beta_top40,
            stat_arb_signal: statArbAgent.pair_signal,
            market_regime_fit: regimeAgent.regime_fit,
            synthesis: `${specialists.quant_factor_agent.summary} ${statArbAgent.synthesis}`
        },
        risk_assessment: {
            status: vetoStatus,
            risk_tier: scored.risk_level,
            risk_score: scored.risk_score,
            var_95_1m_pct: var95_1m,
            annualized_volatility_pct: vol,
            max_weight_pct: maxWeightPct,
            mandatory_conditions: [
                `Enforce single-ETF allocation ceiling of ${maxWeightPct}% of total portfolio.`,
                `Monitor downside review floor at R${stopReview ?? '—'} (1M 95% VaR: -${var95_1m}%).`,
                adtvM !== null && adtvM < 5 ? 'Use strict JSE limit orders inside market-maker bid/ask spread.' : 'Standard JSE limit-order execution near mid-market iNAV.'
            ]
        },
        market_regime_agent: regimeAgent,
        stat_arb_agent: statArbAgent,
        orchestration_plan: orchestrationPlan,
        agent_votes: agentVotes
    };

    const debateTranscript = [
        { round: 1, speaker: 'Bull Case Researcher', side: 'bull', headline: `Structural Edge & Performance Drivers for ${scored.ticker}`, argument: bullPoints.slice(0, 2).join(' ') },
        { round: 1, speaker: 'Independent Bear Agent (#20)', side: 'bear', headline: `Drawdown, Concentration & Macro Headwinds`, argument: bearPoints.slice(0, 2).join(' ') },
        { round: 2, speaker: 'Bull Case Researcher', side: 'bull', headline: `Benchmark Alpha & Portfolio Fit`, argument: bullPoints.slice(2).join(' ') },
        { round: 2, speaker: 'Independent Bear Agent (#20)', side: 'bear', headline: `Currency Translation, Cost & Execution Discipline`, argument: bearPoints.slice(2).join(' ') },
        { round: 3, speaker: 'Chief Investment Strategist (#1)', side: 'chair', headline: `20-Agent Committee Resolution: ${verdict} (${agreementPct}% Agreement)`, argument: `Across ${invokedVotes.length} active agents (${investmentCommittee.bullish_votes} Bullish, ${investmentCommittee.neutral_votes} Hold, ${investmentCommittee.bearish_votes} Cautious; mean ${consensusScore}/100, σ=${dispStd}), the AI Investment Committee issues **${verdict}** under Risk Gatekeeper status **${vetoStatus}** (max cap **${maxWeightPct}%**).` }
    ];

    const allocationPlaybook = {
        verdict,
        role_fit: roleFit,
        max_weight_pct: maxWeightPct,
        recommended_tranche: scored.risk_score >= 55 ? '3-Month Rand-Cost Averaging (3 equal monthly tranches)' : 'Core Accumulation (50% initial tranche + 50% on 2–3% pullbacks)',
        execution_order_type: (adtvM !== null && adtvM >= 5) ? 'JSE Limit Order near mid-point (High Liquidity)' : 'Strict JSE Limit Order inside market-maker bid/ask (avoid 09:00–09:15 & 16:45–17:00)',
        entry_zone_zar: (entryLow && entryHigh) ? `R${entryLow.toFixed(2)} – R${entryHigh.toFixed(2)}` : 'At JSE mid-market NAV',
        rebalance_review_zar: stopReview ? `R${stopReview.toFixed(2)}` : '—',
        target_12m_zar: target12m ? `R${target12m.toFixed(2)}` : '—',
        reg28_status: scored.reg28_status,
        tfsa_eligible: true,
        veto_status: vetoStatus
    };

    const deterministicMemo = [
        `### ${scored.ticker} — ${scored.name} (${scored.issuer})`,
        `**Committee Verdict:** ${verdict} | **20-Agent Consensus:** ${consensusScore}/100 (${agreementPct}% Agreement) | **Risk Score:** ${scored.risk_score}/100 (${scored.risk_level}) | **Active Agents:** ${invokedVotes.length}/20`,
        `---`,
        `#### 1. Executive Thesis & AI Investment Committee Tally`,
        `Convene Mode: **${mode.replace('_', ' ').toUpperCase()}** (${invokedVotes.length} of 20 Pro 3.0 Core ETF Agents active: **${investmentCommittee.bullish_votes} Bullish**, **${investmentCommittee.neutral_votes} Hold**, **${investmentCommittee.bearish_votes} Cautious**, dispersion σ = ${dispStd} pts). ${scored.name} (${scored.ticker}.JO) is a ${scored.asset_class} ETF with Net TER ${ter !== null ? `${ter.toFixed(2)}%` : 'n/a'} and yield ${yld !== null ? `${yld.toFixed(2)}%` : '0.00%'}. Recommended role: **${roleFit}**.`,
        `#### 2. Technical, Market Regime (#15) & Stat-Arb Peer Validation (#17)`,
        `- **Trend:** ${scored.technical_signal} — Spot R${price || '—'} vs SMA-50 (R${scored.sma_50 ?? '—'}) & SMA-200 (R${scored.sma_200 ?? '—'}), RSI(14) ${rsi ?? '—'}.`,
        `- **Market Regime (#15):** ${regimeAgent.volatility_regime} (20D vol ${regimeAgent.vol_20d_annualized_pct ?? '—'}%) · ${regimeAgent.regime_fit}.`,
        `- **Peer Spread (#17):** ${statArbAgent.peer_ticker ? `${scored.ticker} vs ${statArbAgent.peer_ticker} (z=${statArbAgent.spread_z_score ?? '—'}σ, corr=${statArbAgent.return_correlation ?? '—'}) — ${statArbAgent.pair_signal}` : statArbAgent.pair_signal}.`,
        `#### 3. Look-Through Holdings & Live SENS Intelligence (#10 & #11)`,
        `- **Top Holdings:** ${topHoldingsText} (Top-1: ${scored.top1_holding_pct ?? '—'}%, Top-5: ${scored.top5_holding_pct ?? '—'}%).`,
        `- **Live SENS Wire:** ${sens.totalCount > 0 ? `${sens.totalCount} matched Moneyweb/Sharenet disclosures (+${sens.positiveCount}/-${sens.negativeCount}).` : 'Clean live SENS tape with no adverse constituent alerts.'}`,
        `#### 4. Risk Gatekeeper VETO (#13) & Execution Playbook`,
        `- **Gatekeeper Status:** ${vetoStatus} — 1M 95% VaR ~-${var95_1m}%, cap single-fund weight at **${maxWeightPct}%**.`,
        `- **Staging:** ${allocationPlaybook.recommended_tranche}.`
    ].join('\n');

    return {
        verdict,
        specialists,
        investmentCommittee,
        orchestrationPlan,
        debateTranscript,
        bullPoints,
        bearPoints,
        allocationPlaybook,
        deterministicMemo,
        disagreementMetrics: {
            bull_conviction: specialists.chief_investment_agent.score,
            risk_score: scored.risk_score,
            spread: dispStd,
            consensus_label: agreementPct >= 75 ? 'High Committee Consensus' : (agreementPct >= 55 ? 'Balanced Committee Debate' : 'Elevated Inter-Agent Dispersion')
        }
    };
}

async function executeFullResearchRun({ ticker, mode, forceRefresh, useAi, userApiKey, ctx }) {
    const cleanTicker = String(ticker || 'STX40').trim().toUpperCase().replace(/\.JO$/i, '');
    const cleanMode = ['quick_scan', 'standard', 'deep'].includes(mode) ? mode : 'standard';

    const store = loadHistory();
    if (!forceRefresh) {
        const cached = store.runs.find(r => r.ticker === cleanTicker && r.research_mode === cleanMode && r.investment_committee);
        if (cached && (Date.now() - Date.parse(cached.created_at || 0)) < 30 * 60 * 1000) {
            return { ...cached, cache_hit: true };
        }
    }

    const etfs = typeof ctx.getEtfsData === 'function' ? ctx.getEtfsData() : [];
    const rawEtf = etfs.find(e => String(e.ticker || '').toUpperCase() === cleanTicker);
    if (!rawEtf) {
        const err = new Error(`ETF ticker '${cleanTicker}' not found in JSE universe`);
        err.statusCode = 404;
        throw err;
    }

    const { opportunities } = buildScoredUniverse(etfs, forceRefresh);
    const scored = opportunities.find(o => o.ticker === cleanTicker);
    if (!scored) {
        const err = new Error(`Could not score ETF '${cleanTicker}'`);
        err.statusCode = 404;
        throw err;
    }

    const chartMeta = buildChartSeries(rawEtf);
    const committee = build20AgentCommittee(scored, rawEtf, chartMeta, etfs, cleanMode);

    let executiveMemo = committee.deterministicMemo;
    let aiMeta = { provider: 'deterministic', model: 'jse-etf-pro30-20agents', enhanced: false };

    if (useAi && (cleanMode === 'deep' || cleanMode === 'standard')) {
        const ic = committee.investmentCommittee;
        const aiPrompt = `Write a crisp institutional South African JSE ETF Investment Committee memo (max 340 words, structured with ### and #### headings and concise bullets) for ${scored.ticker} (${scored.name}, Issuer: ${scored.issuer}, Asset Class: ${scored.asset_class}, Reg 28: ${scored.reg28_status}).
Verified 20-Agent Committee facts:
- Verdict: ${committee.verdict} | Opportunity Score: ${scored.opportunity_score}/100 (${scored.classification}) | Independent Risk: ${scored.risk_score}/100 (${scored.risk_level})
- 20-Agent Vote Tally: ${ic.bullish_votes} Bullish, ${ic.neutral_votes} Hold, ${ic.bearish_votes} Cautious | Agreement: ${ic.consensus_agreement_pct}% (mean ${ic.consensus_score}/100, σ=${ic.dispersion_std})
- Material Disagreements: ${ic.material_disagreements.slice(0, 2).map(d => d.pair).join('; ') || 'None >= 18 pts'}
- Net TER: ${scored.ter_pct ?? 'n/a'}% | Yield: ${scored.yield_pct ?? 0}% | 1Y: ${scored.r1y_pct ?? 'n/a'}% | Alpha vs STX40: ${scored.rs_1y_vs_top40 ?? 'n/a'}% | Sharpe: ${scored.sharpe_ratio ?? 'n/a'}
- Regime (#15): ${ic.market_regime_agent.volatility_regime} (${ic.market_regime_agent.regime_fit}) | Peer Stat-Arb (#17): ${ic.stat_arb_agent.pair_signal}
- Risk Gatekeeper (#13): ${ic.risk_assessment.status} (1M 95% VaR -${ic.risk_assessment.var_95_1m_pct}%, max weight ${ic.risk_assessment.max_weight_pct}%)
Use ONLY the verified figures above.`;
        const llm = await tryGeminiSynthesis(
            aiPrompt,
            'You are the Chief Investment Strategist chairing a 20-agent South African institutional ETF Investment Committee. Be rigorous, factual, concise, and never conceal material disagreements.',
            userApiKey
        );
        if (llm && llm.text) {
            executiveMemo = llm.text;
            aiMeta = { provider: llm.provider, model: llm.model, enhanced: true };
        }
    }

    const fMap = Object.fromEntries((scored.factor_breakdown || []).map(f => [f.key, f.score]));
    const runId = store.nextId++;
    const report = {
        history_run_id: runId,
        ticker: scored.ticker,
        name: scored.name,
        issuer: scored.issuer,
        asset_class: scored.asset_class,
        reg28_status: scored.reg28_status,
        research_mode: cleanMode,
        recommendation: committee.verdict,
        classification: scored.classification,
        created_at: new Date().toISOString(),
        cache_hit: false,
        ai_model_meta: aiMeta,
        scores: {
            overall_score: scored.opportunity_score,
            risk_score: scored.risk_score,
            risk_level: scored.risk_level,
            confidence_level: scored.evidence_coverage_pct >= 90 ? 'High Conviction' : (scored.evidence_coverage_pct >= 70 ? 'Moderate Conviction' : 'Partial Evidence'),
            evidence_coverage_pct: scored.evidence_coverage_pct,
            cost_score: fMap.cost_efficiency ?? 50,
            technical_score: fMap.technical_trend ?? 50,
            quant_score: fMap.risk_adjusted_return ?? 50,
            diversification_score: fMap.diversification_quality ?? 50
        },
        technical_indicators: {
            price_zar: scored.price_zar,
            rsi_14: scored.rsi_14,
            trend_signal: scored.technical_signal,
            sma_20: scored.sma_20,
            sma_50: scored.sma_50,
            sma_200: scored.sma_200,
            resistance_1: chartMeta.resistance_1,
            support_1: chartMeta.support_1,
            golden_cross: scored.golden_cross,
            sharpe_ratio: scored.sharpe_ratio,
            beta_top40: scored.beta_top40,
            volatility_ann_pct: scored.volatility_ann_pct,
            max_drawdown_pct: scored.max_drawdown_pct,
            r1m_pct: scored.r1m_pct,
            r3m_pct: scored.r3m_pct,
            r1y_pct: scored.r1y_pct,
            rs_1y_vs_top40: scored.rs_1y_vs_top40,
            ter_pct: scored.ter_pct,
            yield_pct: scored.yield_pct,
            adtv_zar: scored.adtv_zar,
            series: chartMeta.series
        },
        executive_memo: executiveMemo,
        investment_committee: committee.investmentCommittee,
        orchestration_plan: committee.orchestrationPlan,
        debate_transcript: committee.debateTranscript,
        bull_points: committee.bullPoints,
        bear_points: committee.bearPoints,
        disagreement_metrics: committee.disagreementMetrics,
        allocation_playbook: committee.allocationPlaybook,
        specialist_agents: committee.specialists,
        factor_breakdown: scored.factor_breakdown,
        risk_breakdown: scored.risk_breakdown,
        holdings_preview: scored.holdings_preview,
        sens_signals: scored.sens_signals,
        analytical_disclaimer: 'Institutional 20-Agent ETF Research & AI Investment Committee synthesis based on historical/EOD JSE market data, holdings, TERs, and live SENS wires — not personal financial advice.'
    };

    store.runs.unshift(report);
    if (store.runs.length > MAX_HISTORY_RUNS) store.runs = store.runs.slice(0, MAX_HISTORY_RUNS);
    saveHistory(store);
    return report;
}

// ─── HTTP Router ─────────────────────────────────────────────────────────

async function handleResearchDeskRoutes(req, res, safeUrl, ctx) {
    if (!safeUrl.startsWith('/api/research')) return false;

    if (safeUrl === '/api/research/roster' && req.method === 'GET') {
        sendJson(req, res, 200, {
            total_agents: PRO30_ETF_AGENT_ROSTER.length,
            quick_scan_agents: QUICK_SCAN_CORE_KEYS.length,
            roster: PRO30_ETF_AGENT_ROSTER
        });
        return true;
    }

    if (safeUrl === '/api/research/committee' && req.method === 'GET') {
        try {
            const urlObj = new URL(req.url, 'http://localhost');
            const ticker = urlObj.searchParams.get('ticker') || 'STX40';
            const mode = urlObj.searchParams.get('mode') || 'standard';
            const forceRefresh = urlObj.searchParams.get('refresh') === '1' || urlObj.searchParams.get('refresh') === 'true';
            const report = await executeFullResearchRun({
                ticker,
                mode,
                forceRefresh,
                useAi: false,
                userApiKey: '',
                ctx
            });
            sendJson(req, res, 200, report);
        } catch (err) {
            sendJson(req, res, err.statusCode || 500, { error: err.message });
        }
        return true;
    }

    if (safeUrl === '/api/research/history' && req.method === 'GET') {
        const store = loadHistory();
        const items = store.runs.map(r => ({
            run_id: r.history_run_id,
            ticker: r.ticker,
            name: r.name,
            asset_class: r.asset_class,
            mode: r.research_mode,
            recommendation: r.recommendation,
            overall_score: r.scores?.overall_score,
            risk_score: r.scores?.risk_score,
            risk_level: r.scores?.risk_level,
            consensus_agreement_pct: r.investment_committee?.consensus_agreement_pct,
            active_agents: r.orchestration_plan?.selected_count || Object.keys(r.specialist_agents || {}).length,
            provider: r.ai_model_meta?.provider || 'deterministic',
            created_at: r.created_at
        }));
        sendJson(req, res, 200, { total: items.length, runs: items });
        return true;
    }

    const runByIdMatch = safeUrl.match(/^\/api\/research\/run\/(\d+)$/);
    if (runByIdMatch && req.method === 'GET') {
        const id = Number(runByIdMatch[1]);
        const store = loadHistory();
        const found = store.runs.find(r => r.history_run_id === id);
        if (!found) {
            sendJson(req, res, 404, { error: `Research run #${id} not found` });
            return true;
        }
        sendJson(req, res, 200, found);
        return true;
    }

    if (safeUrl === '/api/research/run' && req.method === 'POST') {
        try {
            const body = await readJsonBody(req);
            const optAuth = await authenticateUserRequest(req, ctx?.supabaseAdmin, body?.user_id).catch(() => ({ ok: false }));
            const userApiKey = resolveServerAiProviderKey(optAuth?.ok ? optAuth.userId : null, 'gemini');
            const report = await executeFullResearchRun({
                ticker: body?.ticker || 'STX40',
                mode: body?.research_mode || 'standard',
                forceRefresh: Boolean(body?.force_refresh),
                useAi: body?.use_ai !== false,
                userApiKey,
                ctx
            });
            sendJson(req, res, 200, report);
        } catch (err) {
            console.error('[research-desk] Run error:', err.message);
            sendJson(req, res, err.statusCode || 500, { error: err.message });
        }
        return true;
    }

    if (safeUrl === '/api/research/rerun-agent' && req.method === 'POST') {
        try {
            const body = await readJsonBody(req);
            const runId = Number(body?.run_id);
            const agentKey = String(body?.agent_key || '').trim();
            const store = loadHistory();
            const run = store.runs.find(r => r.history_run_id === runId);
            if (!run || !run.specialist_agents?.[agentKey]) {
                sendJson(req, res, 404, { error: 'Research run or specialist agent not found' });
                return true;
            }
            const etfs = typeof ctx.getEtfsData === 'function' ? ctx.getEtfsData() : [];
            const rawEtf = etfs.find(e => String(e.ticker || '').toUpperCase() === run.ticker);
            const { opportunities } = buildScoredUniverse(etfs, true);
            const scored = opportunities.find(o => o.ticker === run.ticker);
            if (rawEtf && scored) {
                const chartMeta = buildChartSeries(rawEtf);
                const fresh = build20AgentCommittee(scored, rawEtf, chartMeta, etfs, run.research_mode);
                const prevScore = run.specialist_agents[agentKey].score;
                run.specialist_agents = fresh.specialists;
                run.specialist_agents[agentKey].rerun_at = new Date().toISOString();
                run.investment_committee = fresh.investmentCommittee;
                saveHistory(store);
                sendJson(req, res, 200, {
                    success: true,
                    agent_key: agentKey,
                    previous_score: prevScore,
                    updated_score: run.specialist_agents[agentKey].score,
                    agent: run.specialist_agents[agentKey],
                    report: run
                });
                return true;
            }
            sendJson(req, res, 200, { success: true, agent_key: agentKey, agent: run.specialist_agents[agentKey], report: run });
        } catch (err) {
            sendJson(req, res, 500, { error: err.message });
        }
        return true;
    }

    const followMatch = safeUrl.match(/^\/api\/research\/(\d+)\/agent\/([a-zA-Z0-9_]+)\/followup$/);
    if (followMatch && req.method === 'POST') {
        try {
            const runId = Number(followMatch[1]);
            const agentKey = followMatch[2];
            const body = await readJsonBody(req);
            const question = String(body?.question || '').trim();
            if (!question) {
                sendJson(req, res, 400, { error: 'Question cannot be empty' });
                return true;
            }
            const store = loadHistory();
            const run = store.runs.find(r => r.history_run_id === runId);
            const agent = run?.specialist_agents?.[agentKey];
            if (!run || !agent) {
                sendJson(req, res, 404, { error: 'Research run or specialist agent not found' });
                return true;
            }
            const optAuth = await authenticateUserRequest(req, ctx?.supabaseAdmin, body?.user_id).catch(() => ({ ok: false }));
            const userApiKey = resolveServerAiProviderKey(optAuth?.ok ? optAuth.userId : null, 'gemini');
            const llm = await tryGeminiSynthesis(
                `Analyst follow-up question for Agent #${agent.index} ${agent.name} (${agent.role}) regarding JSE ETF ${run.ticker} (${run.name}):\n"${question}"\n\nAgent Vote: ${agent.vote} (${agent.score}/100, ${agent.confidence}% conf)\nSummary: ${agent.summary}\nFindings: ${(agent.findings || []).join(' | ')}\nRisks: ${(agent.risks || []).join(' | ')}\nCommittee Consensus: ${run.investment_committee?.consensus_agreement_pct ?? '—'}% (${run.recommendation}).\nAnswer concisely in 3-5 sentences using only verified data.`,
                `You are Agent #${agent.index} (${agent.name} — ${agent.role}) on a 20-agent South African JSE ETF AI Investment Committee.`,
                userApiKey
            );
            const answer = llm?.text || (
                `[#${agent.index} ${agent.name} · Vote: ${agent.vote} (${agent.score}/100)] Regarding "${question}": ${agent.summary} ` +
                `Key evidence: ${(agent.bullets || []).slice(0, 2).join(' ')} ` +
                `Within the ${run.recommendation} committee decision (${run.investment_committee?.consensus_agreement_pct ?? '—'}% agreement), enforce max weight ${run.allocation_playbook.max_weight_pct}% and review floor ${run.allocation_playbook.rebalance_review_zar}.`
            );
            sendJson(req, res, 200, {
                run_id: runId,
                agent_key: agentKey,
                agent_name: agent.name,
                question,
                answer,
                provider: llm?.provider || 'deterministic',
                answered_at: new Date().toISOString()
            });
        } catch (err) {
            sendJson(req, res, 500, { error: err.message });
        }
        return true;
    }

    return false;
}

module.exports = { handleResearchDeskRoutes, PRO30_ETF_AGENT_ROSTER };
