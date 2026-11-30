/**
 * server/routes/marketData.js
 * Market telemetry, FX (ECB/Yahoo/FRED), SARB cycle, Gold/Silver, SA CPI,
 * JSE/Global indices, SENS feed, Alpha Vantage OHLCV, and Yahoo Finance cache.
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { sendJson, readJsonBody } = require('../lib/http');
const sensLiveWire = require('../lib/sensLiveWire');

const ROOT_DIR = path.resolve(__dirname, '../..');
const routeCache = {};
let _getEtfsData = () => [];
function getEtfsData() { return _getEtfsData(); }

// ============================================================================
// YAHOO FINANCE LIVE MARKET DATA & VOLUME PERSISTENCE ENGINE
// Dual-Anchor Pricing Model:
//   - Today's Price (T):       ~15-minute delayed live Yahoo quote (regularMarketPrice)
//   - All Returns (T-1):       Strictly anchored on settled EOD close <= (current SAST date - 1)
// ============================================================================

const YAHOO_DATA_CACHE_FILE = path.join(ROOT_DIR, 'cached_yahoo_market_data.json');
const yahooMarketDataCache = new Map();

function getSastTodayIso(nowDate = new Date()) {
    // Format YYYY-MM-DD in Africa/Johannesburg (SAST, UTC+2)
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Africa/Johannesburg',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
    }).formatToParts(nowDate);
    const y = parts.find(p => p.type === 'year')?.value;
    const m = parts.find(p => p.type === 'month')?.value;
    const d = parts.find(p => p.type === 'day')?.value;
    return `${y}-${m}-${d}`;
}

function getReturnsCutoffDateIso(nowDate = new Date()) {
    // Strictly current date minus 1 calendar day (T-1) in SAST
    const todayIso = getSastTodayIso(nowDate);
    const [y, m, d] = todayIso.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    dt.setUTCDate(dt.getUTCDate() - 1);
    return dt.toISOString().split('T')[0];
}

function shiftIsoDateYears(isoDate, deltaYears) {
    if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return null;
    const [y, m, d] = isoDate.split('-').map(Number);
    const dt = new Date(Date.UTC(y + deltaYears, m - 1, d));
    return dt.toISOString().split('T')[0];
}

function isoDateDiffDays(aIso, bIso) {
    if (!aIso || !bIso) return Infinity;
    const a = Date.parse(`${aIso}T00:00:00Z`);
    const b = Date.parse(`${bIso}T00:00:00Z`);
    if (!Number.isFinite(a) || !Number.isFinite(b)) return Infinity;
    return Math.round((a - b) / 86400000);
}

/**
 * Finds the index of the settled close on or immediately before targetIso.
 * If the series starts slightly after targetIso (e.g. weekend/holiday edge on a 5Y chart),
 * allows up to `allowAfterDays` calendar days after targetIso so a 5-year chart starting
 * on Monday 2021-11-29 still matches a 5Y lookback from Friday 2026-11-27.
 */
function findDateBaselineIndex(eodDates, targetIso, maxBeforeDays = 25, allowAfterDays = 10) {
    if (!Array.isArray(eodDates) || eodDates.length === 0 || !targetIso) return -1;
    let lastLeIdx = -1;
    for (let i = 0; i < eodDates.length; i++) {
        const dt = eodDates[i];
        if (dt && dt <= targetIso) {
            lastLeIdx = i;
        } else if (dt && dt > targetIso) {
            break;
        }
    }
    if (lastLeIdx !== -1) {
        const gap = isoDateDiffDays(targetIso, eodDates[lastLeIdx]);
        if (gap >= 0 && gap <= maxBeforeDays) return lastLeIdx;
    }
    // Check first bar slightly after targetIso (e.g. 5Y window starting right after a weekend)
    const firstAfterIdx = eodDates.findIndex(dt => dt && dt > targetIso);
    if (firstAfterIdx !== -1) {
        const afterGap = isoDateDiffDays(eodDates[firstAfterIdx], targetIso);
        if (afterGap >= 0 && afterGap <= allowAfterDays) return firstAfterIdx;
    }
    return -1;
}

function computeTrailingReturnsFromTMinus1(eodHistory, eodDates) {
    if (!Array.isArray(eodHistory) || eodHistory.length === 0) {
        return {
            eodClosePrice: null,
            returnsAnchorDate: null,
            ytdBaselineDate: null,
            ytdBaselinePrice: null,
            r30: null, r90: null, r180: null, r250: null, r750: null, r1250: null, ytdReturn: null
        };
    }
    const anchorPrice = eodHistory[eodHistory.length - 1];
    const hasDates = Array.isArray(eodDates) && eodDates.length === eodHistory.length;
    const returnsAnchorDate = hasDates
        ? eodDates[eodDates.length - 1]
        : getReturnsCutoffDateIso();

    const pct = (base) => (base && base > 0) ? parseFloat((((anchorPrice - base) / base) * 100).toFixed(2)) : null;

    const d30 = eodHistory.length >= 21 ? eodHistory[eodHistory.length - 21] : eodHistory[0];
    const d90 = eodHistory.length >= 63 ? eodHistory[eodHistory.length - 63] : (eodHistory.length >= 21 ? eodHistory[0] : null);
    const d180 = eodHistory.length >= 126 ? eodHistory[eodHistory.length - 126] : null;

    const lookupYearsBackPrice = (years, fallbackBars) => {
        if (hasDates && returnsAnchorDate) {
            const targetIso = shiftIsoDateYears(returnsAnchorDate, -years);
            const idx = findDateBaselineIndex(eodDates, targetIso, 20, 10);
            if (idx !== -1 && idx < eodHistory.length - 1) return eodHistory[idx];
            return null;
        }
        if (eodHistory.length >= fallbackBars) return eodHistory[eodHistory.length - fallbackBars];
        return null;
    };

    const d250 = lookupYearsBackPrice(1, 250);
    const d750 = lookupYearsBackPrice(3, 750);
    const d1250 = lookupYearsBackPrice(5, 1250);

    const r30 = pct(d30);
    const r90 = pct(d90);
    const r180 = pct(d180);
    const r250 = pct(d250);
    const r750 = pct(d750);
    const r1250 = pct(d1250);

    // Standard financial Calendar YTD anchored on T-1 close:
    // Baseline MUST be the last settled trading close of the PRIOR calendar year (<= YYYY-1-12-31).
    // Only if a fund launched in the very first week of the current year (<= YYYY-01-07) do we fall back
    // to its first trading close. Funds listed mid-year return null (not a full-year YTD figure).
    const anchorYear = returnsAnchorDate ? Number(String(returnsAnchorDate).slice(0, 4)) : new Date().getFullYear();
    const priorYearEndIso = `${anchorYear - 1}-12-31`;
    let ytdBaselineIdx = -1;
    if (hasDates) {
        ytdBaselineIdx = findDateBaselineIndex(eodDates, priorYearEndIso, 31, 7);
    }
    let ytdReturn = null;
    let ytdBaselineDate = null;
    let ytdBaselinePrice = null;
    if (ytdBaselineIdx !== -1 && ytdBaselineIdx < eodHistory.length - 1) {
        ytdBaselinePrice = eodHistory[ytdBaselineIdx];
        ytdBaselineDate = hasDates ? eodDates[ytdBaselineIdx] : null;
        ytdReturn = pct(ytdBaselinePrice);
    } else if (!hasDates && eodHistory[0] > 0) {
        ytdBaselinePrice = eodHistory[0];
        ytdReturn = pct(ytdBaselinePrice);
    }

    return {
        eodClosePrice: anchorPrice,
        returnsAnchorDate,
        ytdBaselineDate,
        ytdBaselinePrice,
        r30, r90, r180, r250, r750, r1250, ytdReturn
    };
}

function normalizeCachedEntryToTMinus1(entry) {
    if (!entry || !Array.isArray(entry.history) || !Array.isArray(entry.historyDates)) return entry;
    const cutoffDate = getReturnsCutoffDateIso();
    const todayIso = getSastTodayIso();
    const rawH = entry.history;
    const rawD = entry.historyDates;
    const rawV = Array.isArray(entry.historyVolumes) ? entry.historyVolumes : [];

    // Preserve today's ~15m delayed live price before slicing history to T-1
    const livePrice = entry.intradayPrice || entry.latestPrice || rawH[rawH.length - 1];

    const eodH = [];
    const eodD = [];
    const eodV = [];
    for (let i = 0; i < rawH.length; i++) {
        const dt = rawD[i];
        if (!dt || dt <= cutoffDate) {
            eodH.push(rawH[i]);
            eodD.push(dt);
            eodV.push(rawV[i] ?? 0);
        }
    }
    const finalH = eodH.length > 0 ? eodH : rawH;
    const finalD = eodD.length > 0 ? eodD : rawD;
    const finalV = eodV.length > 0 ? eodV : rawV;

    const ret = computeTrailingReturnsFromTMinus1(finalH, finalD);
    const eodClose = ret.eodClosePrice || livePrice;
    const intradayChangeZar = (livePrice && eodClose) ? parseFloat((livePrice - eodClose).toFixed(2)) : 0;
    const intradayChangePct = (livePrice && eodClose > 0) ? parseFloat((((livePrice - eodClose) / eodClose) * 100).toFixed(2)) : 0;

    return {
        ...entry,
        latestPrice: livePrice,
        intradayPrice: livePrice,
        eodClosePrice: eodClose,
        intradayChangeZar,
        intradayChangePct,
        priceAsOfDate: entry.priceAsOfDate || todayIso,
        priceDelayMinutes: 15,
        returnsAnchorDate: ret.returnsAnchorDate,
        returnsCutoffDate: cutoffDate,
        ytdBaselineDate: ret.ytdBaselineDate,
        ytdBaselinePrice: ret.ytdBaselinePrice,
        ytdReturn: ret.ytdReturn,
        r30: ret.r30,
        r90: ret.r90,
        r180: ret.r180,
        r250: ret.r250,
        r750: ret.r750,
        r1250: ret.r1250,
        dataPoints: finalH.length,
        history: finalH,
        historyDates: finalD,
        historyVolumes: finalV
    };
}

// Load cache from disk if available (normalizing any today-bar out of T-1 returns immediately)
try {
    if (fs.existsSync(YAHOO_DATA_CACHE_FILE)) {
        const fileContent = JSON.parse(fs.readFileSync(YAHOO_DATA_CACHE_FILE, 'utf8'));
        Object.entries(fileContent).forEach(([k, v]) => yahooMarketDataCache.set(k, normalizeCachedEntryToTMinus1(v)));
        console.log(`[yahoo-market] Loaded ${yahooMarketDataCache.size} cached Yahoo ETF records (returns anchored <= T-1: ${getReturnsCutoffDateIso()}).`);
    }
} catch (e) {
    console.warn('[yahoo-market] Disk cache load error:', e.message);
}

let _yahooCacheSaveTimer = null;
let _yahooCacheSaveInFlight = false;
let _yahooCacheSavePending = false;
async function flushYahooMarketCacheToDisk() {
    if (_yahooCacheSaveInFlight) {
        _yahooCacheSavePending = true;
        return;
    }
    _yahooCacheSaveInFlight = true;
    try {
        const obj = Object.fromEntries(yahooMarketDataCache.entries());
        const serialized = JSON.stringify(obj, null, 2);
        const tmpFile = `${YAHOO_DATA_CACHE_FILE}.${process.pid}.tmp`;
        await fs.promises.writeFile(tmpFile, serialized, 'utf8');
        try {
            await fs.promises.rename(tmpFile, YAHOO_DATA_CACHE_FILE);
        } catch (renameErr) {
            if (renameErr && (renameErr.code === 'EPERM' || renameErr.code === 'EBUSY' || renameErr.code === 'EACCES')) {
                await fs.promises.writeFile(YAHOO_DATA_CACHE_FILE, serialized, 'utf8');
                await fs.promises.unlink(tmpFile).catch(() => {});
            } else {
                await fs.promises.unlink(tmpFile).catch(() => {});
                throw renameErr;
            }
        }
    } catch (e) {
        console.warn('[yahoo-market] Disk cache save error:', e.message);
    } finally {
        _yahooCacheSaveInFlight = false;
        if (_yahooCacheSavePending) {
            _yahooCacheSavePending = false;
            saveYahooMarketCacheToDisk();
        }
    }
}
function saveYahooMarketCacheToDisk() {
    if (_yahooCacheSaveTimer) clearTimeout(_yahooCacheSaveTimer);
    _yahooCacheSaveTimer = setTimeout(() => {
        _yahooCacheSaveTimer = null;
        flushYahooMarketCacheToDisk();
    }, 600);
}

function normalizeYahooPrice(p, refPrice = 50.0) {
    if (!p || isNaN(p) || p <= 0) return null;
    const candidates = [1, 100, 10000, 1000000];
    let bestDivisor = 1;
    let minDiff = Infinity;
    for (const d of candidates) {
        const candidatePrice = p / d;
        if (candidatePrice >= 0.5 && candidatePrice <= 5000) {
            const diff = Math.abs(Math.log10(candidatePrice / refPrice));
            if (diff < minDiff) {
                minDiff = diff;
                bestDivisor = d;
            }
        }
    }
    return parseFloat((p / bestDivisor).toFixed(2));
}

function deriveYahooZarAnchor(rawCloses, metaCurrency, rawMetaPrice, fallbackRefPrice = 50.0) {
    const isCents = String(metaCurrency || '').toUpperCase() === 'ZAC';
    if (Number.isFinite(rawMetaPrice) && rawMetaPrice > 0) {
        const candidate = isCents ? rawMetaPrice / 100 : rawMetaPrice;
        if (candidate >= 0.5 && candidate <= 5000) return candidate;
    }
    const recent = rawCloses.filter(v => Number.isFinite(v) && v > 0).slice(-20);
    if (recent.length > 0) {
        const sorted = recent.slice().sort((a, b) => a - b);
        const med = sorted[Math.floor(sorted.length / 2)];
        const candidate = isCents ? med / 100 : med;
        if (candidate >= 0.5 && candidate <= 5000) return candidate;
    }
    return fallbackRefPrice;
}

function filterSeriesOutliers(prices) {
    if (!Array.isArray(prices) || prices.length < 5) return prices;
    const result = prices.slice();
    for (let i = 0; i < result.length; i++) {
        const start = Math.max(0, i - 2);
        const end = Math.min(result.length - 1, i + 2);
        const slice = result.slice(start, end + 1).slice().sort((a, b) => a - b);
        const median = slice[Math.floor(slice.length / 2)];
        if (median > 0 && (result[i] > median * 2.5 || result[i] < median / 2.5)) {
            result[i] = null;
        }
    }
    for (let i = 0; i < result.length; i++) {
        if (result[i] === null) {
            let prev = null, next = null;
            for (let j = i - 1; j >= 0; j--) { if (result[j] !== null) { prev = { idx: j, val: result[j] }; break; } }
            for (let j = i + 1; j < result.length; j++) { if (result[j] !== null) { next = { idx: j, val: result[j] }; break; } }
            if (prev && next) {
                result[i] = parseFloat((prev.val + (next.val - prev.val) * (i - prev.idx) / (next.idx - prev.idx)).toFixed(2));
            } else if (prev) {
                result[i] = prev.val;
            } else if (next) {
                result[i] = next.val;
            }
        }
    }
    return result;
}

async function fetchYahooEtfChart(ticker) {
    const rawTicker = (ticker || '').trim().toUpperCase();
    const yTicker = `${rawTicker}.JO`;
    const yUrl = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yTicker)}?range=5y&interval=1d`;

    const yRes = await fetch(yUrl, {
        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
        signal: AbortSignal.timeout(10000)
    });
    if (!yRes.ok) throw new Error(`Yahoo Finance HTTP ${yRes.status}`);
    const data = await yRes.json();
    const result = data.chart?.result?.[0];
    if (!result || !result.timestamp) throw new Error("No chart data returned from Yahoo");

    const timestamps = result.timestamp;
    const quote = result.indicators?.quote?.[0] || {};
    const rawCloses = quote.close || [];
    const rawVolumes = quote.volume || [];

    const allEtfs = getEtfsData();
    const refEtf = allEtfs.find(e => (e.ticker || '').toUpperCase() === rawTicker);
    const fallbackRefPrice = refEtf?.startPrice || refEtf?.price || 50.0;
    const rawMetaPrice = Number(result.meta?.regularMarketPrice);
    const anchorZar = deriveYahooZarAnchor(rawCloses, result.meta?.currency, rawMetaPrice, fallbackRefPrice);

    const validPoints = [];
    for (let i = 0; i < rawCloses.length; i++) {
        const c = rawCloses[i];
        if (c != null && !isNaN(c) && c > 0) {
            validPoints.push({
                price: c,
                volume: Math.round(Number(rawVolumes[i]) || 0),
                date: getSastTodayIso(new Date(timestamps[i] * 1000))
            });
        }
    }
    if (validPoints.length === 0) throw new Error("Zero valid price points");

    const todayIso = getSastTodayIso();
    const cutoffDate = getReturnsCutoffDateIso();

    // Normalize all bars consistently against the ticker's canonical ZAR anchor, then guard outliers
    const rawNormalized = validPoints.map(p => normalizeYahooPrice(p.price, anchorZar) || p.price);
    const cleanedNormalized = filterSeriesOutliers(rawNormalized);

    const fullHistory = [];
    const fullDates = [];
    const fullVolumes = [];
    const eodHistory = [];
    const eodDates = [];
    const eodVolumes = [];

    for (let i = 0; i < validPoints.length; i++) {
        const p = validPoints[i];
        const normalized = cleanedNormalized[i];
        // Deduplicate same calendar date (keep latest value)
        if (fullDates.length > 0 && fullDates[fullDates.length - 1] === p.date) {
            fullHistory[fullHistory.length - 1] = normalized;
            fullVolumes[fullVolumes.length - 1] = p.volume;
        } else {
            fullHistory.push(normalized);
            fullDates.push(p.date);
            fullVolumes.push(p.volume);
        }

        // Strictly T-1 (current date - 1) settled EOD bars for ALL return calculations
        if (p.date <= cutoffDate) {
            if (eodDates.length > 0 && eodDates[eodDates.length - 1] === p.date) {
                eodHistory[eodHistory.length - 1] = normalized;
                eodVolumes[eodVolumes.length - 1] = p.volume;
            } else {
                eodHistory.push(normalized);
                eodDates.push(p.date);
                eodVolumes.push(p.volume);
            }
        }
    }

    // Today's ~15-minute delayed live price (regularMarketPrice from Yahoo meta, else latest bar)
    const metaNormalizedPrice = (Number.isFinite(rawMetaPrice) && rawMetaPrice > 0)
        ? normalizeYahooPrice(rawMetaPrice, anchorZar)
        : null;
    const regularMarketTimeIso = result.meta?.regularMarketTime
        ? new Date(result.meta.regularMarketTime * 1000).toISOString()
        : new Date().toISOString();
    const metaDateIso = result.meta?.regularMarketTime
        ? getSastTodayIso(new Date(result.meta.regularMarketTime * 1000))
        : null;
    const metaVolume = Math.round(Number(result.meta?.regularMarketVolume) || 0);

    // Yahoo occasionally leaves quote.close[last] as null for the most recent completed JSE session
    // (e.g. Friday's close when queried on Saturday) while exposing the settled close in meta.regularMarketPrice.
    // Backfill into T-1 EOD series ONLY when metaDateIso <= cutoffDate (strictly <= current date - 1).
    if (metaNormalizedPrice && metaDateIso && metaDateIso <= cutoffDate) {
        const lastEodDate = eodDates.length > 0 ? eodDates[eodDates.length - 1] : null;
        if (!lastEodDate || metaDateIso > lastEodDate) {
            eodHistory.push(metaNormalizedPrice);
            eodDates.push(metaDateIso);
            eodVolumes.push(metaVolume);
        }
        const lastFullDate = fullDates.length > 0 ? fullDates[fullDates.length - 1] : null;
        if (!lastFullDate || metaDateIso > lastFullDate) {
            fullHistory.push(metaNormalizedPrice);
            fullDates.push(metaDateIso);
            fullVolumes.push(metaVolume);
        }
    }

    const history = eodHistory.length > 0 ? eodHistory : fullHistory;
    const historyDates = eodDates.length > 0 ? eodDates : fullDates;
    const historyVolumes = eodVolumes.length > 0 ? eodVolumes : fullVolumes;

    const latestPrice = metaNormalizedPrice || fullHistory[fullHistory.length - 1];

    let latestVolume = fullVolumes[fullVolumes.length - 1];
    if ((!latestVolume || latestVolume <= 0) && metaVolume > 0) {
        latestVolume = metaVolume;
    }
    if (!latestVolume || latestVolume < 0) latestVolume = 0;

    const turnoverZar = Math.round(latestPrice * latestVolume);

    // Compute ALL trailing & calendar returns strictly on T-1 settled EOD history
    const ret = computeTrailingReturnsFromTMinus1(history, historyDates);
    const eodClosePrice = ret.eodClosePrice || latestPrice;
    const intradayChangeZar = parseFloat((latestPrice - eodClosePrice).toFixed(2));
    const intradayChangePct = eodClosePrice > 0
        ? parseFloat((((latestPrice - eodClosePrice) / eodClosePrice) * 100).toFixed(2))
        : 0;

    const entry = {
        ticker: rawTicker,
        name: refEtf?.name || result.meta?.longName || result.meta?.shortName || rawTicker,
        currency: 'ZAR',
        latestPrice,
        intradayPrice: latestPrice,
        eodClosePrice,
        intradayChangeZar,
        intradayChangePct,
        priceAsOfDate: todayIso,
        priceTimestamp: regularMarketTimeIso,
        priceDelayMinutes: 15,
        returnsAnchorDate: ret.returnsAnchorDate,
        returnsCutoffDate: cutoffDate,
        ytdBaselineDate: ret.ytdBaselineDate,
        ytdBaselinePrice: ret.ytdBaselinePrice,
        latestVolume,
        turnoverZar,
        ytdReturn: ret.ytdReturn,
        r30: ret.r30,
        r90: ret.r90,
        r180: ret.r180,
        r250: ret.r250,
        r750: ret.r750,
        r1250: ret.r1250,
        dataPoints: history.length,
        history,
        historyDates,
        historyVolumes,
        fetchedAt: Date.now(),
        source: 'YahooFinance (~15m Delayed Live Price · T-1 EOD Returns)'
    };

    yahooMarketDataCache.set(rawTicker, entry);
    saveYahooMarketCacheToDisk();
    return entry;
}

let isFetchingUniverse = false;
async function refreshAllYahooData() {
    if (isFetchingUniverse) return;
    isFetchingUniverse = true;
    const allEtfs = getEtfsData();
    const priority = ["STX40", "GLD", "SYG500", "STXNDQ", "SYGEMF", "IVYAI", "SYG4IR", "ADXWWE", "FNBWDM", "FNBWGB", "STXRES", "STXIND", "STXFIN", "STXGVI", "NFTRCI", "CSP500", "STX500", "SYGEU", "ETFRHO", "STXRAF", "FNBEMG", "STXID", "STXDIV", "STXTRA", "STXWDM", "STXEMG", "GLOBAL", "ETFPLD", "STXILB"];
    
    // Sort priority tickers first
    const sortedTickers = [...allEtfs].sort((a, b) => {
        const idxA = priority.indexOf(a.ticker);
        const idxB = priority.indexOf(b.ticker);
        if (idxA !== -1 && idxB !== -1) return idxA - idxB;
        if (idxA !== -1) return -1;
        if (idxB !== -1) return 1;
        return 0;
    });

    console.log("[yahoo-market] Starting background Yahoo Finance refresh for ETF universe...");
    let updatedCount = 0;

    for (let i = 0; i < sortedTickers.length; i++) {
        const t = sortedTickers[i].ticker;
        try {
            await fetchYahooEtfChart(t);
            updatedCount++;
            if (updatedCount % 10 === 0 || i < 5) {
                console.log(`[yahoo-market] Refreshed Yahoo market data (latest: ${t})...`);
            }
            await new Promise(r => setTimeout(r, 120));
        } catch (err) {}
    }
    console.log("[yahoo-market] Yahoo Finance sync complete! Successfully cached ETF records.");
    isFetchingUniverse = false;
}

async function handleMarketDataRoutes(req, res, safeUrl, ctx) {
    const { supabaseAdmin } = ctx;
    if (ctx.getEtfsData) _getEtfsData = ctx.getEtfsData;
    const __dirname = ROOT_DIR;

    // Handle dynamic api configuration endpoint
    if (safeUrl === '/api/config') {

        res.writeHead(200, {
            'Content-Type': 'application/json',
            'Access-Control-Allow-Origin': '*'
        });
        res.end(JSON.stringify({
            SUPABASE_URL: process.env.SUPABASE_URL || "https://swkwxeobnxgfhmvjwcmm.supabase.co",
            SUPABASE_KEY: process.env.SUPABASE_KEY || "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InN3a3d4ZW9ibnhnZmhtdmp3Y21tIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzk3MTM4MTYsImV4cCI6MjA5NTI4OTgxNn0.J5g7zu_gm7QNcWuoWw3KTzR9rLKEAdgnozQT0mz1rlU",
            hasOpenaiKey: !!process.env.OPENAI_API_KEY,
            hasExaKey: !!process.env.EXA_API_KEY,
            hasGeminiKey: !!(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY)
        }));
        return true;
    }

    // --- SARB INTEREST RATE CYCLE ENDPOINT ---
    // Primary source: ECB Statistical Data Warehouse (SDW) — IRS/M.ZA.L.L40.CI.0.ZAR.N
    //   South Africa 3-month interbank offered rate, monthly. Free, no API key.
    //   ECB publishes this monthly from BIS/national sources; same data as FRED IR3TIB01ZAM156N.
    // Fallback: FRED IR3TIB01ZAM156N if ECB is unreachable.
    // Cached for 24 hours (monthly data, no intraday updates needed).
    if (safeUrl === '/api/sarb-cycle' && req.method === 'GET') {
        const now = Date.now();
        if (routeCache._sarbCache && routeCache._sarbCacheAt && (now - routeCache._sarbCacheAt) < 24 * 60 * 60 * 1000) {
            sendJson(req, res, 200, routeCache._sarbCache);
            return true;
        }

        /**
         * Parse SARB rate observations from ECB SDMX-JSON into [{date, rate}] sorted ascending.
         * ECB IRS series returns monthly interbank rate as % per annum.
         */
        async function fetchSarbFromEcb() {
            const startPeriod = new Date();
            startPeriod.setFullYear(startPeriod.getFullYear() - 2);
            const start = startPeriod.toISOString().slice(0, 7); // YYYY-MM
            const url = `https://data-api.ecb.europa.eu/service/data/IRS/M.ZA.L.L40.CI.0.ZAR.N?startPeriod=${start}&format=jsondata`;
            const r = await fetch(url, {
                headers: { 'Accept': 'application/json', 'User-Agent': 'JSE-ETF-Analyzer/1.0' },
                signal: AbortSignal.timeout(10000)
            });
            if (!r.ok) throw new Error(`ECB IRS HTTP ${r.status}`);
            const json = await r.json();
            // Parse SDMX-JSON
            const structure = json.structure || json.data?.structure;
            const datasets  = json.dataSets || json.data?.dataSets;
            if (!datasets || !datasets[0]) throw new Error('ECB IRS: no dataSets');
            const obs = datasets[0].series?.['0:0:0:0:0:0:0:0']?.observations
                     || datasets[0].series?.['0:0:0:0:0:0:0']?.observations
                     || Object.values(datasets[0].series || {})[0]?.observations
                     || {};
            const timeDims = structure?.dimensions?.observation || [];
            const timeDim  = timeDims.find(d => d.id === 'TIME_PERIOD');
            if (!timeDim) throw new Error('ECB IRS: no TIME_PERIOD dimension');
            const dates = timeDim.values.map(v => v.id);
            const rates = Object.entries(obs)
                .map(([idx, vals]) => ({ date: dates[+idx], rate: vals[0] }))
                .filter(r => r.date && typeof r.rate === 'number' && !isNaN(r.rate))
                .sort((a, b) => a.date.localeCompare(b.date));
            if (rates.length === 0) throw new Error('ECB IRS: empty series');
            return rates;
        }

        let rates = null;
        let source = 'ECB-Frankfurt:IRS/M.ZA.L.L40.CI.0.ZAR.N';

        try {
            rates = await fetchSarbFromEcb();
            console.log(`[sarb-cycle] Fetched from ECB Frankfurt: ${rates.length} monthly observations`);
        } catch (ecbErr) {
            console.warn('[sarb-cycle] ECB fetch failed, trying FRED fallback:', ecbErr.message);
            try {
                const fredUrl = 'https://fred.stlouisfed.org/graph/fredgraph.csv?id=IR3TIB01ZAM156N';
                const fredRes = await fetch(fredUrl, { headers: { 'User-Agent': 'JSE-ETF-Analyzer/1.0' }, signal: AbortSignal.timeout(8000) });
                if (!fredRes.ok) throw new Error(`FRED HTTP ${fredRes.status}`);
                const csv = await fredRes.text();
                const lines = csv.split('\n').slice(1).filter(l => l.trim());
                rates = lines.map(l => {
                    const parts = l.split(',');
                    if (parts.length < 2) return null;
                    const rateVal = parseFloat(parts[1].trim());
                    return { date: parts[0].trim(), rate: rateVal };
                }).filter(r => r !== null && !isNaN(r.rate));
                source = 'FRED:IR3TIB01ZAM156N';
                console.log(`[sarb-cycle] FRED fallback: ${rates.length} monthly observations`);
            } catch (fredErr) {
                console.warn('[sarb-cycle] FRED fallback also failed:', fredErr.message);
            }
        }

        if (rates && rates.length > 0) {
            const recent = rates.slice(-6);
            const oldest = recent[0]?.rate ?? 0;
            const newest = recent[recent.length - 1]?.rate ?? 0;
            const delta  = newest - oldest;
            let cuts = 0, hikes = 0;
            for (let i = 1; i < recent.length; i++) {
                const d = recent[i].rate - recent[i-1].rate;
                if (d < -0.01) cuts++;
                else if (d > 0.01) hikes++;
            }
            let cycle, cycleName;
            if (cuts >= 2 && cuts > hikes)       { cycle = -1; cycleName = 'Easing'; }
            else if (hikes >= 2 && hikes > cuts)  { cycle =  1; cycleName = 'Tightening'; }
            else                                   { cycle =  0; cycleName = 'Neutral'; }
            const result = {
                cycle, cycleName,
                repoRate: parseFloat(newest.toFixed(2)),
                lastDate: recent[recent.length - 1]?.date,
                trend: { cuts, hikes, delta: parseFloat(delta.toFixed(2)) },
                source
            };
            routeCache._sarbCache = result;
            routeCache._sarbCacheAt = now;
            console.log(`[sarb-cycle] ${source}: ${cycleName} (${newest}%, ${cuts} cuts / ${hikes} hikes in 6m)`);
            sendJson(req, res, 200, result);
        } else {
            // Hardcoded fallback: SARB cut 3× → easing cycle
            const fallback = {
                cycle: -1, cycleName: 'Easing', repoRate: 7.5,
                lastDate: '2025-03-01',
                trend: { cuts: 3, hikes: 0, delta: -0.75 },
                source: 'fallback'
            };
            routeCache._sarbCache = fallback;
            routeCache._sarbCacheAt = now;
            sendJson(req, res, 200, fallback);
        }
        return true;
    }

    // --- ZAR/USD AND ZAR/EUR EXCHANGE RATE CYCLE ENDPOINTS ---
    // Primary source: ECB Frankfurt Statistical Data Warehouse (SDW) — publishes daily reference
    // rates at ~16:00 CET, same-day for South Africa. No API key required.
    // ECB only publishes EUR-denominated cross rates. Series used:
    //   EXR/D.ZAR.EUR.SP00.A — ZAR per 1 EUR (direct)
    //   EXR/D.USD.EUR.SP00.A — USD per 1 EUR (used to derive ZAR/USD = ZAR/EUR ÷ USD/EUR and EUR/USD)
    // Fallback: FRED St. Louis Fed (1–2 day lag) if ECB is unreachable.
    // Results are cached server-side for 1 hour for fast intraday updates.
    if ((safeUrl === '/api/exchange-rate' || safeUrl === '/api/exchange-rate-eur' || safeUrl === '/api/eurusd-price') && req.method === 'GET') {
        const parsedUrl = new URL(req.url, 'http://localhost');
        const currParam = (parsedUrl.searchParams.get('currency') || '').toUpperCase().trim();
        const isEurUsd = safeUrl === '/api/eurusd-price' || currParam === 'EURUSD' || currParam === 'EUR/USD';
        const isEur = !isEurUsd && (safeUrl === '/api/exchange-rate-eur' || currParam === 'EUR' || currParam === 'EURZAR');
        const isGbp = !isEurUsd && !isEur && (currParam === 'GBP' || currParam === 'GBPZAR' || currParam === 'GBP/ZAR');
        const now = Date.now();
        const FX_CACHE_TTL = 60 * 60 * 1000; // 1 hour — intraday refresh ensures up-to-date quotes

        /**
         * Parse ECB SDW SDMX-JSON response into [{date, rate}] array sorted ascending.
         * ECB returns ZAR per 1 foreign currency unit (e.g. ZAR/EUR or ZAR/USD).
         */
        function parseEcbSdmxJson(json) {
            const structure = json.structure || json.data?.structure;
            const datasets  = json.dataSets || json.data?.dataSets;
            if (!datasets || !datasets[0]) throw new Error('ECB: no dataSets');
            const obs = datasets[0].series?.['0:0:0:0:0']?.observations || {};
            const timeDims = structure?.dimensions?.observation || [];
            const timeDim  = timeDims.find(d => d.id === 'TIME_PERIOD');
            if (!timeDim) throw new Error('ECB: no TIME_PERIOD dimension');
            const dates = timeDim.values.map(v => v.id);  // ISO date strings
            return Object.entries(obs)
                .map(([idx, vals]) => ({ date: dates[+idx], rate: vals[0] }))
                .filter(r => r.date && typeof r.rate === 'number' && !isNaN(r.rate))
                .sort((a, b) => a.date.localeCompare(b.date));
        }

        /**
         * Fetch a single ECB series and return [{date, rate}] sorted ascending.
         * Uses startPeriod 5 years ago to get enough history for trend calculations.
         */
        async function fetchEcbSeries(ecbSeries) {
            const startPeriod = new Date();
            startPeriod.setFullYear(startPeriod.getFullYear() - 5);
            const start = startPeriod.toISOString().slice(0, 10);
            const url = `https://data-api.ecb.europa.eu/service/data/EXR/${ecbSeries}?startPeriod=${start}&format=jsondata`;
            const r = await fetch(url, {
                headers: { 'Accept': 'application/json', 'User-Agent': 'JSE-ETF-Analyzer/1.0' },
                signal: AbortSignal.timeout(10000)
            });
            if (!r.ok) throw new Error(`ECB HTTP ${r.status} for ${ecbSeries}`);
            const json = await r.json();
            return parseEcbSdmxJson(json);
        }

        // --- EUR/USD SPOT ENDPOINT ---
        if (isEurUsd) {
            if (routeCache._fxEurUsdCache && routeCache._fxEurUsdCacheAt && (now - routeCache._fxEurUsdCacheAt) < FX_CACHE_TTL) {
                sendJson(req, res, 200, routeCache._fxEurUsdCache);
                return true;
            }
            let eurUsdResult = null;
            try {
                const yRes = await fetch(
                    'https://query1.finance.yahoo.com/v8/finance/chart/EURUSD%3DX?range=3y&interval=1d',
                    { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' }, signal: AbortSignal.timeout(8000) }
                );
                if (!yRes.ok) throw new Error(`Yahoo Finance EURUSD=X HTTP ${yRes.status}`);
                const json = await yRes.json();
                const result = json.chart.result[0];
                const meta = result.meta || {};
                const timestamps = result.timestamp || [];
                const closes = result.indicators?.quote?.[0]?.close || [];

                const history3y = [];
                for (let i = 0; i < timestamps.length; i++) {
                    if (closes[i] !== null && closes[i] !== undefined && !isNaN(closes[i])) {
                        history3y.push({
                            date: new Date(timestamps[i] * 1000).toISOString().split('T')[0],
                            rate: parseFloat(closes[i].toFixed(4))
                        });
                    }
                }
                if (history3y.length === 0) throw new Error('Yahoo EURUSD=X: no history points');

                const spotRate = parseFloat((meta.regularMarketPrice || history3y[history3y.length - 1].rate).toFixed(4));
                const lastDate = meta.regularMarketTime
                    ? new Date(meta.regularMarketTime * 1000).toISOString().split('T')[0]
                    : history3y[history3y.length - 1].date;

                const history12m = history3y.slice(-250);
                const oldest1y = history12m[0]?.rate ?? 1.08;
                const delta1y = spotRate - oldest1y;
                const pctChange1y = (delta1y / oldest1y) * 100;

                const oldest3y = history3y[0]?.rate ?? 1.05;
                const delta3y = spotRate - oldest3y;
                const pctChange3y = (delta3y / oldest3y) * 100;

                eurUsdResult = {
                    currency: 'EUR',
                    baseCurrency: 'USD',
                    pair: 'EUR/USD',
                    rate: spotRate,
                    lastDate,
                    trend: { delta: parseFloat(delta1y.toFixed(4)), pctChange: parseFloat(pctChange1y.toFixed(2)) },
                    trend3y: { delta: parseFloat(delta3y.toFixed(4)), pctChange: parseFloat(pctChange3y.toFixed(2)) },
                    history12m,
                    history3y,
                    source: 'Yahoo:EURUSD=X'
                };
                console.log(`[exchange-rate] Yahoo Finance EUR/USD: ${spotRate} (${lastDate}), 1Y: ${pctChange1y.toFixed(1)}%, 3Y: ${pctChange3y.toFixed(1)}%`);
            } catch (yErr) {
                console.warn('[exchange-rate] Yahoo EURUSD failed, trying ECB fallback:', yErr.message);
                try {
                    const usdEurRates = await fetchEcbSeries('D.USD.EUR.SP00.A');
                    if (usdEurRates.length === 0) throw new Error('ECB: empty series');
                    const latestDateStr = usdEurRates[usdEurRates.length - 1].date;
                    const yearAgo = new Date(latestDateStr);
                    yearAgo.setFullYear(yearAgo.getFullYear() - 1);
                    const threeYearAgo = new Date(latestDateStr);
                    threeYearAgo.setFullYear(threeYearAgo.getFullYear() - 3);

                    const daily1y = usdEurRates.filter(r => new Date(r.date) >= yearAgo);
                    const daily3y = usdEurRates.filter(r => new Date(r.date) >= threeYearAgo);
                    const oldest = daily1y[0]?.rate ?? 1.08;
                    const newest = daily1y[daily1y.length - 1]?.rate ?? 1.1280;
                    const delta = newest - oldest;
                    const pctChange = (delta / oldest) * 100;
                    eurUsdResult = {
                        currency: 'EUR',
                        baseCurrency: 'USD',
                        pair: 'EUR/USD',
                        rate: parseFloat(newest.toFixed(4)),
                        lastDate: latestDateStr,
                        trend: { delta: parseFloat(delta.toFixed(4)), pctChange: parseFloat(pctChange.toFixed(2)) },
                        history12m: daily1y,
                        history3y: daily3y,
                        source: 'ECB-Frankfurt:EXR/D.USD.EUR.SP00.A'
                    };
                } catch (ecbErr) {
                    console.warn('[exchange-rate] ECB EURUSD fallback failed, using hardcoded:', ecbErr.message);
                    const fallback3y = [
                        { date: "2023-11-04", rate: 1.0720 },
                        { date: "2024-05-15", rate: 1.0880 },
                        { date: "2024-11-04", rate: 1.0920 },
                        { date: "2025-05-15", rate: 1.1080 },
                        { date: "2025-11-04", rate: 1.1210 },
                        { date: new Date().toISOString().split('T')[0], rate: 1.1231 }
                    ];
                    eurUsdResult = {
                        currency: 'EUR',
                        baseCurrency: 'USD',
                        pair: 'EUR/USD',
                        rate: 1.1231,
                        lastDate: new Date().toISOString().split('T')[0],
                        trend: { delta: 0.0420, pctChange: 3.87 },
                        history12m: fallback3y.slice(-3),
                        history3y: fallback3y,
                        source: 'fallback'
                    };
                }
            }
            routeCache._fxEurUsdCache = eurUsdResult;
            routeCache._fxEurUsdCacheAt = now;
            sendJson(req, res, 200, eurUsdResult);
            return true;
        }

        // --- GBP/ZAR SPOT ENDPOINT ---
        if (isGbp) {
            if (routeCache._fxGbpCache && routeCache._fxGbpCacheAt && (now - routeCache._fxGbpCacheAt) < FX_CACHE_TTL) {
                sendJson(req, res, 200, routeCache._fxGbpCache);
                return true;
            }
            let gbpResult = null;
            try {
                const yRes = await fetch(
                    'https://query1.finance.yahoo.com/v8/finance/chart/GBPZAR%3DX?range=3y&interval=1d',
                    { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' }, signal: AbortSignal.timeout(8000) }
                );
                if (!yRes.ok) throw new Error(`Yahoo Finance GBPZAR=X HTTP ${yRes.status}`);
                const json = await yRes.json();
                const result = json.chart.result[0];
                const meta = result.meta || {};
                const timestamps = result.timestamp || [];
                const closes = result.indicators?.quote?.[0]?.close || [];

                const history3y = [];
                for (let i = 0; i < timestamps.length; i++) {
                    if (closes[i] !== null && closes[i] !== undefined && !isNaN(closes[i])) {
                        history3y.push({
                            date: new Date(timestamps[i] * 1000).toISOString().split('T')[0],
                            rate: parseFloat(closes[i].toFixed(4))
                        });
                    }
                }
                if (history3y.length === 0) throw new Error('Yahoo GBPZAR=X: no history points');

                const spotRate = parseFloat((meta.regularMarketPrice || history3y[history3y.length - 1].rate).toFixed(4));
                const lastDate = meta.regularMarketTime
                    ? new Date(meta.regularMarketTime * 1000).toISOString().split('T')[0]
                    : history3y[history3y.length - 1].date;

                const history12m = history3y.slice(-250);
                const oldest1y = history12m[0]?.rate ?? 22.50;
                const delta1y = spotRate - oldest1y;
                const pctChange1y = (delta1y / oldest1y) * 100;

                const oldest3y = history3y[0]?.rate ?? 21.00;
                const delta3y = spotRate - oldest3y;
                const pctChange3y = (delta3y / oldest3y) * 100;

                gbpResult = {
                    currency: 'GBP',
                    baseCurrency: 'ZAR',
                    pair: 'GBP/ZAR',
                    rate: spotRate,
                    lastDate,
                    trend1y: { delta: parseFloat(delta1y.toFixed(4)), pctChange: parseFloat(pctChange1y.toFixed(2)) },
                    trend3y: { delta: parseFloat(delta3y.toFixed(4)), pctChange: parseFloat(pctChange3y.toFixed(2)) },
                    history12m,
                    history3y,
                    source: 'Yahoo:GBPZAR=X'
                };
                console.log(`[exchange-rate] Yahoo Finance GBP/ZAR: ${spotRate} (${lastDate}), 1Y: ${pctChange1y.toFixed(1)}%, 3Y: ${pctChange3y.toFixed(1)}%`);
            } catch (gbpErr) {
                console.warn('[exchange-rate] Yahoo GBPZAR failed, using calculated fallback:', gbpErr.message);
                const usdZar = (routeCache._fxCache && routeCache._fxCache.rate) ? routeCache._fxCache.rate : 16.5391;
                const calcRate = parseFloat((usdZar * 1.3415).toFixed(4));
                const fallback3y = [
                    { date: "2023-11-04", rate: 21.8500 },
                    { date: "2024-05-15", rate: 22.4200 },
                    { date: "2024-11-04", rate: 22.9500 },
                    { date: "2025-05-15", rate: 22.7500 },
                    { date: "2025-11-04", rate: 22.4000 },
                    { date: new Date().toISOString().split('T')[0], rate: calcRate }
                ];
                gbpResult = {
                    currency: 'GBP',
                    baseCurrency: 'ZAR',
                    pair: 'GBP/ZAR',
                    rate: calcRate,
                    lastDate: new Date().toISOString().split('T')[0],
                    trend1y: { delta: -0.22, pctChange: -0.98 },
                    trend3y: { delta: 0.35, pctChange: 1.60 },
                    history12m: fallback3y.slice(-3),
                    history3y: fallback3y,
                    source: 'fallback:USDZAR*1.3415'
                };
            }
            routeCache._fxGbpCache = gbpResult;
            routeCache._fxGbpCacheAt = now;
            sendJson(req, res, 200, gbpResult);
            return true;
        }

        if (isEur) {
            if (routeCache._fxEurCache && routeCache._fxEurCacheAt && (now - routeCache._fxEurCacheAt) < FX_CACHE_TTL) {
                sendJson(req, res, 200, routeCache._fxEurCache);
                return true;
            }
            try {
                // ECB D.ZAR.EUR.SP00.A = ZAR units per 1 EUR (direct ZAR/EUR rate)
                const eurZarRates = await fetchEcbSeries('D.ZAR.EUR.SP00.A');
                if (eurZarRates.length === 0) throw new Error('ECB: empty EUR/ZAR series');

                const latestDateStr  = eurZarRates[eurZarRates.length - 1].date;
                const latestDateObj  = new Date(latestDateStr);

                const fiveYearAgoObj = new Date(latestDateObj);
                fiveYearAgoObj.setFullYear(fiveYearAgoObj.getFullYear() - 5);

                const threeYearAgoObj = new Date(latestDateObj);
                threeYearAgoObj.setFullYear(threeYearAgoObj.getFullYear() - 3);

                const oneYearAgoObj  = new Date(latestDateObj);
                oneYearAgoObj.setFullYear(oneYearAgoObj.getFullYear() - 1);

                const history5y  = eurZarRates.filter(r => new Date(r.date) >= fiveYearAgoObj)
                    .map(r => ({ date: r.date, rate: parseFloat(r.rate.toFixed(4)) }));
                const history3y  = eurZarRates.filter(r => new Date(r.date) >= threeYearAgoObj)
                    .map(r => ({ date: r.date, rate: parseFloat(r.rate.toFixed(4)) }));
                const history12m = eurZarRates.filter(r => new Date(r.date) >= oneYearAgoObj)
                    .map(r => ({ date: r.date, rate: parseFloat(r.rate.toFixed(4)) }));

                const newest    = history5y[history5y.length - 1]?.rate ?? 18.70;
                const oldest5y  = history5y[0]?.rate ?? 16.80;
                const delta5y   = newest - oldest5y;
                const pctChange5y = (delta5y / oldest5y) * 100;

                const oldest3y  = history3y[0]?.rate ?? 17.50;
                const delta3y   = newest - oldest3y;
                const pctChange3y = (delta3y / oldest3y) * 100;

                const oldest1y  = history12m[0]?.rate ?? 19.50;
                const delta1y   = newest - oldest1y;
                const pctChange1y = (delta1y / oldest1y) * 100;

                let cycle, cycleName;
                if (pctChange5y > 1.5)       { cycle = 1;  cycleName = 'Weakening'; }
                else if (pctChange5y < -1.5) { cycle = -1; cycleName = 'Strengthening'; }
                else                          { cycle = 0;  cycleName = 'Stable'; }

                const result = {
                    currency: 'EUR',
                    baseCurrency: 'ZAR',
                    cycle,
                    cycleName,
                    rate: parseFloat(newest.toFixed(4)),
                    lastDate: latestDateStr,
                    trend5y:  { delta: parseFloat(delta5y.toFixed(4)),  pctChange: parseFloat(pctChange5y.toFixed(2)) },
                    trend3y:  { delta: parseFloat(delta3y.toFixed(4)),  pctChange: parseFloat(pctChange3y.toFixed(2)) },
                    trend1y:  { delta: parseFloat(delta1y.toFixed(4)),  pctChange: parseFloat(pctChange1y.toFixed(2)) },
                    history5y,
                    history3y,
                    history12m,
                    source: 'ECB-Frankfurt:EXR/D.ZAR.EUR.SP00.A'
                };
                routeCache._fxEurCache    = result;
                routeCache._fxEurCacheAt  = now;
                console.log(`[exchange-rate-eur] Fetched from ECB Frankfurt: ZAR/EUR ${newest.toFixed(4)} (${latestDateStr}), 5Y delta: ${pctChange5y.toFixed(1)}%, ${history5y.length} obs`);
                sendJson(req, res, 200, result);
                return true;
            } catch (ecbErr) {
                console.warn('[exchange-rate-eur] ECB fetch failed, trying FRED fallback:', ecbErr.message);
                try {
                    const [res1, res2] = await Promise.all([
                        fetch('https://fred.stlouisfed.org/graph/fredgraph.csv?id=DEXSFUS', { headers: { 'User-Agent': 'JSE-ETF-Analyzer/1.0' }, signal: AbortSignal.timeout(8000) }),
                        fetch('https://fred.stlouisfed.org/graph/fredgraph.csv?id=DEXUSEU', { headers: { 'User-Agent': 'JSE-ETF-Analyzer/1.0' }, signal: AbortSignal.timeout(8000) })
                    ]);
                    if (!res1.ok || !res2.ok) throw new Error(`FRED HTTP ${res1.status}/${res2.status}`);
                    const [csv1, csv2] = await Promise.all([res1.text(), res2.text()]);
                    const parseCsv = (csv) => {
                        const map = new Map();
                        csv.split('\n').slice(1).forEach(l => {
                            const p = l.split(',');
                            if (p.length >= 2) { const v = parseFloat(p[1].trim()); if (!isNaN(v)) map.set(p[0].trim(), v); }
                        });
                        return map;
                    };
                    const mapUsdZar = parseCsv(csv1);
                    const mapUsdEur = parseCsv(csv2);
                    const eurZarRates = [];
                    mapUsdZar.forEach((zarVal, dateStr) => {
                        if (mapUsdEur.has(dateStr)) eurZarRates.push({ date: dateStr, rate: parseFloat((zarVal * mapUsdEur.get(dateStr)).toFixed(4)) });
                    });
                    if (eurZarRates.length === 0) throw new Error('No aligned EUR/ZAR data');
                    eurZarRates.sort((a, b) => a.date.localeCompare(b.date));
                    const latestDateStr = eurZarRates[eurZarRates.length - 1].date;
                    const latestDateObj = new Date(latestDateStr);
                    const fiveYearAgoObj = new Date(latestDateObj); fiveYearAgoObj.setFullYear(fiveYearAgoObj.getFullYear() - 5);
                    const oneYearAgoObj  = new Date(latestDateObj); oneYearAgoObj.setFullYear(oneYearAgoObj.getFullYear() - 1);
                    const history5y  = eurZarRates.filter(r => new Date(r.date) >= fiveYearAgoObj);
                    const history12m = eurZarRates.filter(r => new Date(r.date) >= oneYearAgoObj);
                    const newest    = history5y[history5y.length - 1]?.rate ?? 18.70;
                    const oldest5y  = history5y[0]?.rate ?? 16.80;
                    const delta5y   = newest - oldest5y;
                    const pctChange5y = (delta5y / oldest5y) * 100;
                    const oldest1y  = history12m[0]?.rate ?? 19.50;
                    const delta1y   = newest - oldest1y;
                    const pctChange1y = (delta1y / oldest1y) * 100;
                    let cycle, cycleName;
                    if (pctChange5y > 1.5) { cycle = 1; cycleName = 'Weakening'; }
                    else if (pctChange5y < -1.5) { cycle = -1; cycleName = 'Strengthening'; }
                    else { cycle = 0; cycleName = 'Stable'; }
                    const result = {
                        currency: 'EUR', baseCurrency: 'ZAR', cycle, cycleName,
                        rate: parseFloat(newest.toFixed(4)), lastDate: latestDateStr,
                        trend5y:  { delta: parseFloat(delta5y.toFixed(4)),  pctChange: parseFloat(pctChange5y.toFixed(2)) },
                        trend1y:  { delta: parseFloat(delta1y.toFixed(4)),  pctChange: parseFloat(pctChange1y.toFixed(2)) },
                        history5y, history12m, source: 'FRED:DEXSFUS*DEXUSEU'
                    };
                    routeCache._fxEurCache = result; routeCache._fxEurCacheAt = now;
                    console.log(`[exchange-rate-eur] FRED fallback ZAR/EUR: ${newest.toFixed(4)} (${latestDateStr})`);
                    sendJson(req, res, 200, result);
                    return true;
                } catch (fredErr) {
                    console.warn('[exchange-rate-eur] FRED fallback also failed, using hardcoded:', fredErr.message);
                    const fallbackEur = {
                        currency: 'EUR', baseCurrency: 'ZAR', cycle: 1, cycleName: 'Weakening',
                        rate: 18.7377, lastDate: '2026-10-02',
                        trend5y: { delta: 1.9283, pctChange: 11.47 },
                        trend1y: { delta: -0.7623, pctChange: -3.91 },
                        history5y: [
                            { date: "2021-08-11", rate: 16.8094 }, { date: "2022-02-15", rate: 17.1500 },
                            { date: "2022-08-15", rate: 16.9500 }, { date: "2023-02-15", rate: 19.1200 },
                            { date: "2023-08-15", rate: 20.6500 }, { date: "2024-02-15", rate: 20.4000 },
                            { date: "2024-08-15", rate: 19.8500 }, { date: "2025-02-15", rate: 19.3000 },
                            { date: "2025-08-15", rate: 19.5000 }, { date: "2026-02-15", rate: 18.8500 },
                            { date: "2026-08-07", rate: 18.6958 }, { date: "2026-10-02", rate: 18.7377 }
                        ],
                        history12m: [{ date: "2025-10-02", rate: 19.5000 }, { date: "2026-10-02", rate: 18.7377 }],
                        source: 'fallback'
                    };
                    routeCache._fxEurCache = fallbackEur; routeCache._fxEurCacheAt = now;
                    sendJson(req, res, 200, fallbackEur);
                    return true;
                }
            }
        }

        // --- ZAR/USD — 3-TIER LIVE PIPELINE ---
        // Tier 1 (PRIMARY):  Yahoo Finance USDZAR=X  — free, intraday, no API key
        //                    Provides live spot + 1Y daily history in one call.
        // Tier 2 (SECONDARY): ECB Frankfurt cross-rate ZAR/EUR ÷ USD/EUR
        //                    Official daily reference fix at ~16:00 CET. No key required.
        // Tier 3 (FALLBACK): FRED DEXSFUS — accepted 1-2 day lag last resort.
        if (routeCache._fxCache && routeCache._fxCacheAt && (now - routeCache._fxCacheAt) < FX_CACHE_TTL) {
            sendJson(req, res, 200, routeCache._fxCache);
            return true;
        }

        /**
         * Fetch USDZAR=X from Yahoo Finance v8 chart API.
         * Returns { spotRate, lastDate, history1y: [{date, rate}], history3y: [{date, rate}] }.
         */
        async function fetchUsdZarFromYahoo() {
            const yRes = await fetch(
                'https://query1.finance.yahoo.com/v8/finance/chart/USDZAR%3DX?range=3y&interval=1d',
                { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' }, signal: AbortSignal.timeout(10000) }
            );
            if (!yRes.ok) throw new Error(`Yahoo Finance USDZAR=X HTTP ${yRes.status}`);
            const json = await yRes.json();
            const result = json.chart.result[0];
            const meta = result.meta || {};
            const timestamps = result.timestamp || [];
            const closes = result.indicators?.quote?.[0]?.close || [];

            // Build daily history
            const allPoints = [];
            for (let i = 0; i < timestamps.length; i++) {
                if (closes[i] !== null && closes[i] !== undefined && !isNaN(closes[i])) {
                    allPoints.push({
                        date: new Date(timestamps[i] * 1000).toISOString().split('T')[0],
                        rate: parseFloat(closes[i].toFixed(4))
                    });
                }
            }
            if (allPoints.length === 0) throw new Error('Yahoo USDZAR=X: no history points');

            // Use regularMarketPrice for live intraday spot (more current than last close)
            const spotRate = parseFloat((meta.regularMarketPrice || allPoints[allPoints.length - 1].rate).toFixed(4));
            const lastDate = meta.regularMarketTime
                ? new Date(meta.regularMarketTime * 1000).toISOString().split('T')[0]
                : allPoints[allPoints.length - 1].date;

            allPoints[allPoints.length - 1] = { date: lastDate, rate: spotRate };
            const history1y = allPoints.slice(-250);
            const history3y = allPoints.slice(-750);

            return { spotRate, lastDate, history1y, history3y };
        }

        // ── Tier 1: Yahoo Finance ────────────────────────────────────────────
        let fxResult = null;
        try {
            const { spotRate, lastDate, history1y, history3y } = await fetchUsdZarFromYahoo();

            const oldest  = history1y[0]?.rate ?? 17.5;
            const delta   = spotRate - oldest;
            const pctChange = (delta / oldest) * 100;
            let cycle, cycleName;
            if (pctChange > 1.5)       { cycle = 1;  cycleName = 'Weakening'; }
            else if (pctChange < -1.5) { cycle = -1; cycleName = 'Strengthening'; }
            else                        { cycle = 0;  cycleName = 'Stable'; }

            // Patch the last history point with the live spot so charts reflect intraday moves
            const history12m = [...history1y];
            history12m[history12m.length - 1] = { date: lastDate, rate: spotRate };

            fxResult = {
                cycle, cycleName,
                rate: spotRate,
                lastDate,
                trend: { delta: parseFloat(delta.toFixed(4)), pctChange: parseFloat(pctChange.toFixed(2)) },
                history12m,
                history3y,
                source: 'Yahoo:USDZAR=X'
            };
            console.log(`[exchange-rate] Yahoo Finance ZAR/USD: ${spotRate} (${lastDate}), 1Y: ${pctChange.toFixed(1)}%, ${history12m.length} obs`);

        } catch (yahooErr) {
            console.warn('[exchange-rate] Yahoo Finance failed, trying ECB cross-rate:', yahooErr.message);

            // ── Tier 2: ECB Frankfurt cross-rate ────────────────────────────
            try {
                const [zarEurRates, usdEurRates] = await Promise.all([
                    fetchEcbSeries('D.ZAR.EUR.SP00.A'),
                    fetchEcbSeries('D.USD.EUR.SP00.A'),
                ]);
                if (zarEurRates.length === 0 || usdEurRates.length === 0) throw new Error('ECB: empty series');
                const usdEurMap = {};
                for (const r of usdEurRates) usdEurMap[r.date] = r.rate;
                const crossRates = zarEurRates
                    .filter(r => usdEurMap[r.date] && usdEurMap[r.date] > 0)
                    .map(r => ({ date: r.date, rate: parseFloat((r.rate / usdEurMap[r.date]).toFixed(4)) }));
                if (crossRates.length === 0) throw new Error('ECB: no overlapping dates');

                const latestDateStr = crossRates[crossRates.length - 1].date;
                const yearAgo = new Date(latestDateStr);
                yearAgo.setFullYear(yearAgo.getFullYear() - 1);
                const daily1y   = crossRates.filter(r => new Date(r.date) >= yearAgo);
                const oldest    = daily1y[0]?.rate ?? 17.5;
                const newest    = daily1y[daily1y.length - 1]?.rate ?? 16.4;
                const delta     = newest - oldest;
                const pctChange = (delta / oldest) * 100;
                let cycle, cycleName;
                if (pctChange > 1.5)       { cycle = 1;  cycleName = 'Weakening'; }
                else if (pctChange < -1.5) { cycle = -1; cycleName = 'Strengthening'; }
                else                        { cycle = 0;  cycleName = 'Stable'; }

                fxResult = {
                    cycle, cycleName,
                    rate: parseFloat(newest.toFixed(4)),
                    lastDate: latestDateStr,
                    trend: { delta: parseFloat(delta.toFixed(4)), pctChange: parseFloat(pctChange.toFixed(2)) },
                    history12m: daily1y,
                    source: 'ECB-Frankfurt:EXR/D.ZAR.EUR.SP00.A÷D.USD.EUR.SP00.A'
                };
                console.log(`[exchange-rate] ECB Frankfurt ZAR/USD cross: ${newest.toFixed(4)} (${latestDateStr})`);

            } catch (ecbErr) {
                console.warn('[exchange-rate] ECB also failed, trying FRED fallback:', ecbErr.message);

                // ── Tier 3: FRED fallback ────────────────────────────────────
                try {
                    const fxRes = await fetch('https://fred.stlouisfed.org/graph/fredgraph.csv?id=DEXSFUS', {
                        headers: { 'User-Agent': 'JSE-ETF-Analyzer/1.0' },
                        signal: AbortSignal.timeout(8000)
                    });
                    if (!fxRes.ok) throw new Error(`FRED HTTP ${fxRes.status}`);
                    const csv = await fxRes.text();
                    const lines = csv.split('\n').slice(1).filter(l => l.trim());
                    const rates = lines.map(l => {
                        const parts = l.split(',');
                        if (parts.length < 2) return null;
                        const fxVal = parseFloat(parts[1].trim());
                        return { date: parts[0].trim(), rate: fxVal };
                    }).filter(r => r !== null && !isNaN(r.rate));

                    const latestDateStr = rates[rates.length - 1]?.date;
                    const yearAgo = new Date(latestDateStr || new Date());
                    yearAgo.setFullYear(yearAgo.getFullYear() - 1);
                    const daily1y   = rates.filter(r => new Date(r.date) >= yearAgo);
                    const oldest    = daily1y[0]?.rate ?? 17.5;
                    const newest    = daily1y[daily1y.length - 1]?.rate ?? 16.4;
                    const delta     = newest - oldest;
                    const pctChange = (delta / oldest) * 100;
                    let cycle, cycleName;
                    if (pctChange > 1.5) { cycle = 1; cycleName = 'Weakening'; }
                    else if (pctChange < -1.5) { cycle = -1; cycleName = 'Strengthening'; }
                    else { cycle = 0; cycleName = 'Stable'; }

                    fxResult = {
                        cycle, cycleName,
                        rate: parseFloat(newest.toFixed(4)), lastDate: latestDateStr,
                        trend: { delta: parseFloat(delta.toFixed(4)), pctChange: parseFloat(pctChange.toFixed(2)) },
                        history12m: daily1y.map(r => ({ date: r.date, rate: parseFloat(r.rate.toFixed(4)) })),
                        source: 'FRED:DEXSFUS'
                    };
                    console.log(`[exchange-rate] FRED fallback ZAR/USD: ${newest.toFixed(4)} (${latestDateStr})`);

                } catch (fredErr) {
                    console.warn('[exchange-rate] All sources failed, using hardcoded:', fredErr.message);
                }
            }
        }

        if (fxResult) {
            routeCache._fxCache = fxResult;
            routeCache._fxCacheAt = now;
            sendJson(req, res, 200, fxResult);
        } else {
            // ── Final hardcoded safety net ───────────────────────────────────
            const fallback = {
                cycle: -1, cycleName: 'Strengthening',
                rate: 16.6203, lastDate: new Date().toISOString().split('T')[0],
                trend: { delta: -1.23, pctChange: -6.89 },
                history12m: [
                    { date: "2025-10-01", rate: 17.85 }, { date: "2026-01-01", rate: 17.20 },
                    { date: "2026-04-01", rate: 16.80 }, { date: "2026-07-01", rate: 16.50 },
                    { date: new Date().toISOString().split('T')[0], rate: 16.6203 }
                ],
                source: 'fallback'
            };
            routeCache._fxCache = fallback; routeCache._fxCacheAt = now;
            sendJson(req, res, 200, fallback);
        }
        return true;
    }

    // --- YAHOO FINANCE LIVE QUOTES & VOLUME ENDPOINT ---
    // Fetches real-time / EOD prices, exact trading volumes, and performance from Yahoo Finance for JSE ETFs (.JO).
    if (safeUrl === '/api/yahoo-quotes' && req.method === 'GET') {
        const parsedUrl = new URL(req.url, 'http://localhost');
        const tickerParam = parsedUrl.searchParams.get('tickers');
        let tickers = tickerParam ? tickerParam.split(',').map(t => t.trim().toUpperCase()).filter(Boolean) : [];
        if (tickers.length === 0) {
            tickers = getEtfsData().map(e => e.ticker);
        }

        const now = Date.now();
        if (!routeCache._yahooQuotesCache) routeCache._yahooQuotesCache = new Map();
        const cache = routeCache._yahooQuotesCache;
        const CACHE_TTL = 60 * 1000;

        const results = {};
        for (const t of tickers) {
            const cached = cache.get(t);
            if (cached && (now - cached.time < CACHE_TTL)) {
                results[t] = cached.data;
            }
        }

        sendJson(req, res, 200, {
            success: true,
            count: Object.keys(results).length,
            quotes: results
        });
        return true;
    }

    // --- YAHOO FINANCE HISTORICAL CHART & YTD ENDPOINT ---
    // Fetches daily price & volume history for an ETF, computes exact calendar YTD return and historical volume.
    if (safeUrl === '/api/yahoo-chart' && req.method === 'GET') {
        const parsedUrl = new URL(req.url, 'http://localhost');
        const rawTicker = (parsedUrl.searchParams.get('ticker') || 'STX40').trim().toUpperCase();
        try {
            const entry = await fetchYahooEtfChart(rawTicker);
            sendJson(req, res, 200, {
                success: true,
                ...entry
            });
            return true;
        } catch (err) {
            console.warn(`[yahoo-chart] Error for ${rawTicker}:`, err.message);
            sendJson(req, res, 500, { error: err.message, ticker: rawTicker });
            return true;
        }
    }

    // --- YAHOO FINANCE FULL UNIVERSE MARKET DATA ENDPOINT ---
    // Returns actual prices, exact daily trading volumes, and actual calendar YTD returns
    // for all JSE ETFs loaded from Yahoo Finance.
    if (safeUrl === '/api/yahoo-market-data' && req.method === 'GET') {
        const parsedUrl = new URL(req.url, 'http://localhost');
        const singleTicker = parsedUrl.searchParams.get('ticker')?.trim().toUpperCase();

        if (singleTicker) {
            try {
                let entry = yahooMarketDataCache.get(singleTicker);
                if (!entry || parsedUrl.searchParams.get('refresh') === 'true') {
                    entry = await fetchYahooEtfChart(singleTicker);
                }
                sendJson(req, res, 200, { success: true, ticker: singleTicker, data: entry });
                return true;
            } catch (err) {
                sendJson(req, res, 500, { error: err.message, ticker: singleTicker });
                return true;
            }
        }

        if (parsedUrl.searchParams.get('refresh') === 'true' || parsedUrl.searchParams.get('refresh') === 'all') {
            refreshAllYahooData().catch(err => console.warn('[yahoo-market] On-demand refresh error:', err.message));
        }

        // Return all currently cached Yahoo Finance records (always normalized to T-1 returns)
        const allData = {};
        for (const [t, data] of yahooMarketDataCache.entries()) {
            allData[t] = normalizeCachedEntryToTMinus1(data);
        }

        sendJson(req, res, 200, {
            success: true,
            count: Object.keys(allData).length,
            priceDelayMinutes: 15,
            priceAsOfDate: getSastTodayIso(),
            returnsCutoffDate: getReturnsCutoffDateIso(),
            refreshing: isFetchingUniverse,
            timestamp: new Date().toISOString(),
            data: allData
        });
        return true;
    }

    // --- MONTHLY ETF VALUE TRADED & CAPITAL FLOWS ENDPOINT ---
    // Computes and aggregates exact month-by-month value traded (turnover),
    // market shares, MoM rank velocity, and flow themes across the JSE ETF universe.
    if (safeUrl === '/api/etf-monthly-turnover' && req.method === 'GET') {
        const parsedUrl = new URL(req.url, 'http://localhost');
        const reqMonth = parsedUrl.searchParams.get('month'); // e.g. "2026-09"
        const assetClass = parsedUrl.searchParams.get('assetClass'); // optional filter

        const allEtfs = getEtfsData();
        const etfMap = new Map();
        allEtfs.forEach(e => etfMap.set((e.ticker || '').toUpperCase(), e));

        const marketData = {};
        for (const [t, data] of yahooMarketDataCache.entries()) {
            marketData[t] = data;
        }

        // Extract all unique year-months from historyDates
        const monthsSet = new Set();
        for (const info of Object.values(marketData)) {
            (info.historyDates || []).forEach(d => {
                if (d && d.length >= 7) monthsSet.add(d.slice(0, 7));
            });
        }
        const sortedMonths = Array.from(monthsSet).sort();

        const monthlyReports = {};

        sortedMonths.forEach(ym => {
            let totalMarketTurnover = 0;
            let totalMarketVolume = 0;
            const etfTurnovers = [];

            for (const [ticker, info] of Object.entries(marketData)) {
                const dates = info.historyDates || [];
                const prices = info.history || [];
                const volumes = info.historyVolumes || [];
                
                let monthVal = 0;
                let monthVol = 0;
                let days = 0;
                const monthPrices = [];

                for (let i = 0; i < dates.length; i++) {
                    if (dates[i] && dates[i].startsWith(ym)) {
                        const p = prices[i] || 0;
                        const v = volumes[i] || 0;
                        monthVal += (p * v);
                        monthVol += v;
                        days++;
                        monthPrices.push(p);
                    }
                }

                if (monthVal > 0) {
                    totalMarketTurnover += monthVal;
                    totalMarketVolume += monthVol;
                    const meta = etfMap.get(ticker.toUpperCase()) || {};
                    const startP = monthPrices.length ? monthPrices[0] : 0;
                    const endP = monthPrices.length ? monthPrices[monthPrices.length - 1] : 0;
                    const monthRet = startP > 0 ? ((endP - startP) / startP * 100) : 0;

                    etfTurnovers.push({
                        ticker,
                        name: info.name || meta.name || ticker,
                        issuer: meta.issuer || "JSE",
                        assetClass: meta.assetClass || "Global Equity",
                        valueTraded: Math.round(monthVal),
                        volume: monthVol,
                        tradingDays: days,
                        adtvZar: days > 0 ? Math.round(monthVal / days) : 0,
                        startPrice: startP,
                        endPrice: endP,
                        monthlyReturn: parseFloat(monthRet.toFixed(2))
                    });
                }
            }

            etfTurnovers.sort((a, b) => b.valueTraded - a.valueTraded);

            monthlyReports[ym] = {
                month: ym,
                totalMarketTurnover: Math.round(totalMarketTurnover),
                totalMarketVolume,
                activeFundsCount: etfTurnovers.length,
                rankings: etfTurnovers
            };
        });

        // Compute Month-over-Month (MoM) rank deltas and flow themes
        const monthKeys = Object.keys(monthlyReports).sort();
        for (let i = 0; i < monthKeys.length; i++) {
            const curMonthKey = monthKeys[i];
            const prevMonthKey = i > 0 ? monthKeys[i - 1] : null;
            const curReport = monthlyReports[curMonthKey];
            const prevReport = prevMonthKey ? monthlyReports[prevMonthKey] : null;

            const prevRankMap = {};
            if (prevReport) {
                prevReport.rankings.forEach((item, idx) => {
                    prevRankMap[item.ticker] = idx + 1;
                });
            }

            curReport.rankings.forEach((item, idx) => {
                const curRank = idx + 1;
                item.rank = curRank;
                item.marketSharePct = curReport.totalMarketTurnover > 0 
                    ? parseFloat(((item.valueTraded / curReport.totalMarketTurnover) * 100).toFixed(1))
                    : 0;

                if (!prevReport) {
                    item.rankDelta = "STABLE";
                    item.rankDeltaValue = 0;
                } else {
                    const prevRank = prevRankMap[item.ticker];
                    if (!prevRank) {
                        item.rankDelta = "NEW";
                        item.rankDeltaValue = 999;
                    } else if (prevRank === curRank) {
                        item.rankDelta = "STABLE";
                        item.rankDeltaValue = 0;
                    } else if (prevRank > curRank) {
                        item.rankDelta = "UP";
                        item.rankDeltaValue = prevRank - curRank;
                    } else {
                        item.rankDelta = "DOWN";
                        item.rankDeltaValue = curRank - prevRank;
                    }
                }

                // Automated Flow Sentiment Tag based on asset class & price performance
                if (item.ticker === "GLD" || item.ticker === "ETFGLD" || item.ticker === "ETFPLT") {
                    item.flowTheme = "Safe-Haven Bullion Flow";
                    item.themeColor = "#f59e0b";
                } else if (item.ticker === "STX40" || item.ticker === "FNBT40" || item.ticker === "CTOP50") {
                    item.flowTheme = "Core JSE Index Allocation";
                    item.themeColor = "#00f2fe";
                } else if (item.ticker === "STXEMG" || item.ticker === "FNBEMG") {
                    item.flowTheme = item.monthlyReturn > 5 ? "China & EM Policy Stimulus" : "Emerging Market Flow";
                    item.themeColor = "#10b981";
                } else if (item.ticker.includes("BND") || item.ticker.includes("GBD") || item.ticker.includes("GVI") || item.ticker.includes("WGB")) {
                    item.flowTheme = "Global Fixed Income Duration";
                    item.themeColor = "#38bdf8";
                } else if (item.ticker === "STXNDQ" || item.ticker.includes("4IR") || item.ticker.includes("AI")) {
                    item.flowTheme = "Secular Tech & AI Beta";
                    item.themeColor = "#c084fc";
                } else if (item.assetClass === "Commodities") {
                    item.flowTheme = "Commodity Supercycle Flow";
                    item.themeColor = "#f59e0b";
                } else if (item.assetClass === "Global Equity") {
                    item.flowTheme = "Hard Currency Offshore Flow";
                    item.themeColor = "#34d399";
                } else {
                    item.flowTheme = "Institutional Tactical Flow";
                    item.themeColor = "#94a3b8";
                }
            });

            const top10Turnover = curReport.rankings.slice(0, 10).reduce((s, r) => s + r.valueTraded, 0);
            curReport.top10Turnover = top10Turnover;
            curReport.top10ConcentrationPct = curReport.totalMarketTurnover > 0
                ? parseFloat(((top10Turnover / curReport.totalMarketTurnover) * 100).toFixed(1))
                : 0;
        }

        const availableMonths = Object.keys(monthlyReports).sort().reverse();
        const currentYm = new Date().toISOString().slice(0, 7);
        const defaultMonth = (monthlyReports[currentYm] && monthlyReports[currentYm].activeFundsCount > 0)
            ? currentYm
            : (availableMonths.find(m => monthlyReports[m] && monthlyReports[m].activeFundsCount >= 10) || availableMonths[0] || currentYm);
        const selectedMonth = (reqMonth && monthlyReports[reqMonth]) ? reqMonth : defaultMonth;
        const monthReport = monthlyReports[selectedMonth];

        if (!monthReport) {
            sendJson(req, res, 404, { success: false, error: "No data available for month" });
            return true;
        }

        let rankings = monthReport.rankings;
        if (assetClass && assetClass !== "all") {
            rankings = rankings.filter(r => r.assetClass === assetClass);
        }

        sendJson(req, res, 200, {
            success: true,
            availableMonths,
            selectedMonth,
            totalMarketTurnover: monthReport.totalMarketTurnover,
            totalMarketVolume: monthReport.totalMarketVolume,
            top10Turnover: monthReport.top10Turnover,
            top10ConcentrationPct: monthReport.top10ConcentrationPct,
            activeFundsCount: monthReport.activeFundsCount,
            top10: rankings.slice(0, 10),
            allRankings: rankings
        });
        return true;
    }

    // --- PLATINUM (PL=F) & BRENT CRUDE (BZ=F) COMMODITY PRICE ENDPOINT ---
    if (safeUrl === '/api/commodity-price' && req.method === 'GET') {
        const parsedUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
        const symKey = (parsedUrl.searchParams.get('symbol') || 'PLATINUM').toUpperCase();
        const specMap = {
            PLATINUM: { yahoo: 'PL=F', code: 'XPT', unit: 'oz', fallbackRate: 985.0, fallbackHist: [
                { date: '2023-11-03', rate: 910.0 }, { date: '2024-05-15', rate: 1045.0 },
                { date: '2024-11-03', rate: 980.0 }, { date: '2025-05-01', rate: 1015.0 },
                { date: '2025-11-03', rate: 965.0 }, { date: '2026-05-01', rate: 1030.0 },
                { date: '2026-11-03', rate: 985.0 }
            ]},
            BRENT: { yahoo: 'BZ=F', code: 'BRENT', unit: 'bbl', fallbackRate: 74.5, fallbackHist: [
                { date: '2023-11-03', rate: 84.8 }, { date: '2024-05-15', rate: 82.6 },
                { date: '2024-11-03', rate: 73.1 }, { date: '2025-05-01', rate: 76.4 },
                { date: '2025-11-03', rate: 72.8 }, { date: '2026-05-01', rate: 78.2 },
                { date: '2026-11-03', rate: 74.5 }
            ]}
        };
        const spec = specMap[symKey] || specMap.PLATINUM;
        const cacheKey = `_commCache_${spec.code}`;
        const cacheAtKey = `_commCacheAt_${spec.code}`;
        const now = Date.now();
        if (routeCache[cacheKey] && routeCache[cacheAtKey] && (now - routeCache[cacheAtKey]) < 60 * 60 * 1000) {
            sendJson(req, res, 200, routeCache[cacheKey]);
            return true;
        }
        try {
            const yRes = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(spec.yahoo)}?range=3y&interval=1d`, {
                headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
                signal: AbortSignal.timeout(8000)
            });
            if (!yRes.ok) throw new Error(`Yahoo Finance ${spec.yahoo} HTTP ${yRes.status}`);
            const json = await yRes.json();
            const result = json.chart.result[0];
            const meta = result.meta || {};
            const timestamps = result.timestamp || [];
            const closes = result.indicators?.quote?.[0]?.close || [];
            const allPoints = [];
            for (let i = 0; i < timestamps.length; i++) {
                if (closes[i] !== null && closes[i] !== undefined && !isNaN(closes[i]) && closes[i] > 0) {
                    const dateStr = new Date(timestamps[i] * 1000).toISOString().split('T')[0];
                    allPoints.push({ date: dateStr, rate: parseFloat(closes[i].toFixed(2)) });
                }
            }
            if (allPoints.length === 0) throw new Error(`No ${spec.code} history points`);
            const spotRate = parseFloat((meta.regularMarketPrice || allPoints[allPoints.length - 1].rate).toFixed(2));
            const lastDate = meta.regularMarketTime
                ? new Date(meta.regularMarketTime * 1000).toISOString().split('T')[0]
                : allPoints[allPoints.length - 1].date;
            allPoints[allPoints.length - 1] = { date: lastDate, rate: spotRate };
            const history3y = allPoints.slice(-750);
            const history12m = allPoints.slice(-250);
            const oldest12m = history12m[0].rate;
            const oldest3y = history3y[0].rate;
            const resData = {
                currency: spec.code,
                baseCurrency: 'USD',
                unit: spec.unit,
                rate: spotRate,
                lastDate,
                trend: { delta: parseFloat((spotRate - oldest12m).toFixed(2)), pctChange: parseFloat((((spotRate - oldest12m) / oldest12m) * 100).toFixed(2)) },
                trend3y: { delta: parseFloat((spotRate - oldest3y).toFixed(2)), pctChange: parseFloat((((spotRate - oldest3y) / oldest3y) * 100).toFixed(2)) },
                history12m,
                history3y,
                source: `Market:${spec.yahoo}`
            };
            routeCache[cacheKey] = resData;
            routeCache[cacheAtKey] = now;
            console.log(`[commodity-price] Fetched Daily ${spec.code} (current: $${spotRate.toFixed(2)}/${spec.unit}, points: ${allPoints.length})`);
            sendJson(req, res, 200, resData);
            return true;
        } catch (err) {
            console.warn(`[commodity-price] ${spec.code} fetch failed, returning fallback:`, err.message);
            const fallback = {
                currency: spec.code,
                baseCurrency: 'USD',
                unit: spec.unit,
                rate: spec.fallbackRate,
                lastDate: new Date().toISOString().slice(0, 10),
                trend: { delta: 0, pctChange: 0 },
                trend3y: { delta: 0, pctChange: 0 },
                history12m: spec.fallbackHist.slice(-3),
                history3y: spec.fallbackHist,
                source: 'fallback'
            };
            routeCache[cacheKey] = fallback;
            routeCache[cacheAtKey] = now;
            sendJson(req, res, 200, fallback);
            return true;
        }
    }

    // --- SILVER (XAG/USD) SPOT PRICE ENDPOINT ---
    if ((safeUrl === '/api/silver-price' || (safeUrl === '/api/exchange-rate' && req.url.includes('currency=XAG'))) && req.method === 'GET') {
        const now = Date.now();
        if (routeCache._silverCache && routeCache._silverCacheAt && (now - routeCache._silverCacheAt) < 60 * 60 * 1000) {
            sendJson(req, res, 200, routeCache._silverCache);
            return true;
        }
        try {
            const yRes = await fetch('https://query1.finance.yahoo.com/v8/finance/chart/SI=F?range=3y&interval=1d', {
                headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
                signal: AbortSignal.timeout(8000)
            });
            if (!yRes.ok) throw new Error(`Yahoo Finance SI=F HTTP ${yRes.status}`);
            const json = await yRes.json();
            const result = json.chart.result[0];
            const meta = result.meta || {};
            const timestamps = result.timestamp || [];
            const closes = result.indicators?.quote?.[0]?.close || [];

            const allPoints = [];
            for (let i = 0; i < timestamps.length; i++) {
                if (closes[i] !== null && closes[i] !== undefined && !isNaN(closes[i]) && closes[i] > 0) {
                    const rateVal = closes[i];
                    const dateStr = new Date(timestamps[i] * 1000).toISOString().split('T')[0];
                    allPoints.push({ date: dateStr, rate: parseFloat(rateVal.toFixed(2)) });
                }
            }

            if (allPoints.length === 0) throw new Error("No Silver price history points");

            const spotRate = parseFloat((meta.regularMarketPrice || allPoints[allPoints.length - 1].rate).toFixed(2));
            const lastDate = meta.regularMarketTime
                ? new Date(meta.regularMarketTime * 1000).toISOString().split('T')[0]
                : allPoints[allPoints.length - 1].date;

            const newest = spotRate;
            allPoints[allPoints.length - 1] = { date: lastDate, rate: spotRate };

            const history3y = allPoints.slice(-750);
            const history12m = allPoints.slice(-250);

            const oldest12m = history12m[0].rate;
            const delta12m = newest - oldest12m;
            const pctChange12m = (delta12m / oldest12m) * 100;

            const oldest3y = history3y[0].rate;
            const delta3y = newest - oldest3y;
            const pctChange3y = (delta3y / oldest3y) * 100;

            const resData = {
                currency: 'XAG',
                baseCurrency: 'USD',
                rate: newest,
                lastDate,
                trend: { delta: parseFloat(delta12m.toFixed(2)), pctChange: parseFloat(pctChange12m.toFixed(2)) },
                trend3y: { delta: parseFloat(delta3y.toFixed(2)), pctChange: parseFloat(pctChange3y.toFixed(2)) },
                history12m,
                history3y,
                source: 'Market:SI=F'
            };
            routeCache._silverCache = resData;
            routeCache._silverCacheAt = now;
            console.log(`[silver-price] Fetched Daily Silver XAG/USD (current: $${newest.toFixed(2)}/oz, 1y: ${pctChange12m.toFixed(1)}%, 3y: ${pctChange3y.toFixed(1)}%, points: ${allPoints.length})`);
            sendJson(req, res, 200, resData);
            return true;
        } catch (err) {
            console.warn('[silver-price] Market fetch failed, returning fallback:', err.message);
            const fallbackHistory3y = [
                { date: "2023-11-03", rate: 22.80 },
                { date: "2024-05-15", rate: 29.50 },
                { date: "2024-11-03", rate: 32.50 },
                { date: "2025-05-01", rate: 38.80 },
                { date: "2025-11-03", rate: 47.89 },
                { date: "2026-05-01", rate: 58.60 },
                { date: "2026-11-03", rate: 49.88 }
            ];
            const fallback = {
                currency: 'XAG',
                baseCurrency: 'USD',
                rate: 49.88,
                lastDate: '2026-11-03',
                trend: { delta: 1.99, pctChange: 4.16 },
                trend3y: { delta: 27.08, pctChange: 118.77 },
                history12m: fallbackHistory3y.slice(-3),
                history3y: fallbackHistory3y,
                source: 'fallback'
            };
            routeCache._silverCache = fallback;
            routeCache._silverCacheAt = now;
            sendJson(req, res, 200, fallback);
            return true;
        }
    }

    // --- GOLD (XAU/USD) SPOT PRICE ENDPOINT ---
    if ((safeUrl === '/api/gold-price' || (safeUrl === '/api/exchange-rate' && req.url.includes('currency=XAU'))) && req.method === 'GET') {
        const now = Date.now();
        if (routeCache._goldCache && routeCache._goldCacheAt && (now - routeCache._goldCacheAt) < 60 * 60 * 1000) {
            sendJson(req, res, 200, routeCache._goldCache);
            return true;
        }
        try {
            const yRes = await fetch('https://query1.finance.yahoo.com/v8/finance/chart/GC=F?range=3y&interval=1d', {
                headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
                signal: AbortSignal.timeout(8000)
            });
            if (!yRes.ok) throw new Error(`Yahoo Finance GC=F HTTP ${yRes.status}`);
            const json = await yRes.json();
            const result = json.chart.result[0];
            const meta = result.meta || {};
            const timestamps = result.timestamp || [];
            const closes = result.indicators?.quote?.[0]?.close || [];

            const allPoints = [];
            for (let i = 0; i < timestamps.length; i++) {
                if (closes[i] !== null && closes[i] !== undefined && !isNaN(closes[i])) {
                    const dateStr = new Date(timestamps[i] * 1000).toISOString().split('T')[0];
                    allPoints.push({ date: dateStr, rate: parseFloat(closes[i].toFixed(2)) });
                }
            }

            if (allPoints.length === 0) throw new Error("No Gold price history points");

            const spotRate = parseFloat((meta.regularMarketPrice || allPoints[allPoints.length - 1].rate).toFixed(2));
            const lastDate = meta.regularMarketTime
                ? new Date(meta.regularMarketTime * 1000).toISOString().split('T')[0]
                : allPoints[allPoints.length - 1].date;

            const newest = spotRate;
            allPoints[allPoints.length - 1] = { date: lastDate, rate: spotRate };

            const history3y = allPoints.slice(-750);
            const history12m = allPoints.slice(-250);

            const oldest12m = history12m[0].rate;
            const delta12m = newest - oldest12m;
            const pctChange12m = (delta12m / oldest12m) * 100;

            const oldest3y = history3y[0].rate;
            const delta3y = newest - oldest3y;
            const pctChange3y = (delta3y / oldest3y) * 100;

            const resData = {
                currency: 'XAU',
                baseCurrency: 'USD',
                rate: newest,
                lastDate,
                trend: { delta: parseFloat(delta12m.toFixed(2)), pctChange: parseFloat(pctChange12m.toFixed(2)) },
                trend3y: { delta: parseFloat(delta3y.toFixed(2)), pctChange: parseFloat(pctChange3y.toFixed(2)) },
                history12m,
                history3y,
                source: 'Market:GC=F'
            };
            routeCache._goldCache = resData;
            routeCache._goldCacheAt = now;
            console.log(`[gold-price] Fetched Daily Gold XAU/USD (current: $${newest.toFixed(2)}/oz, 1y: ${pctChange12m.toFixed(1)}%, 3y: ${pctChange3y.toFixed(1)}%, points: ${allPoints.length})`);
            sendJson(req, res, 200, resData);
            return true;
        } catch (err) {
            console.warn('[gold-price] Market fetch failed, returning fallback:', err.message);
            const fallbackHistory3y = [
                { date: "2023-11-03", rate: 1985.20 },
                { date: "2024-05-15", rate: 2360.50 },
                { date: "2024-11-03", rate: 2735.00 },
                { date: "2025-05-01", rate: 3350.00 },
                { date: "2025-11-03", rate: 4014.00 },
                { date: "2026-05-01", rate: 4644.50 },
                { date: "2026-11-03", rate: 3944.40 }
            ];
            const fallback = {
                currency: 'XAU',
                baseCurrency: 'USD',
                rate: 3944.40,
                lastDate: '2026-11-03',
                trend: { delta: -69.60, pctChange: -1.73 },
                trend3y: { delta: 1959.20, pctChange: 98.69 },
                history12m: fallbackHistory3y.slice(-3),
                history3y: fallbackHistory3y,
                source: 'fallback'
            };
            routeCache._goldCache = fallback;
            routeCache._goldCacheAt = now;
            sendJson(req, res, 200, fallback);
            return true;
        }
    }

    // --- SOUTH AFRICA CPI INFLATION RATE ENDPOINT ---
    // Primary source: OECD SDMX REST API — prices/CPI/ZAF, annual growth rate %, monthly.
    //   Free public endpoint, no API key required. Published monthly in sync with Stats SA.
    // Fallback: FRED CPALTT01ZAM659N (same underlying data, 1-2 day lag).
    // Cached for 24 hours (monthly release, no intraday updates).
    if (safeUrl === '/api/sa-cpi' && req.method === 'GET') {
        const now = Date.now();
        if (routeCache._cpiCache && routeCache._cpiCacheAt && (now - routeCache._cpiCacheAt) < 24 * 60 * 60 * 1000) {
            sendJson(req, res, 200, routeCache._cpiCache);
            return true;
        }

        /**
         * Build [{date, rate}] CPI series from raw observations array.
         * rate = annual CPI growth % (e.g. 4.40 means 4.40% YoY).
         */
        function buildCpiResult(rates) {
            const recent    = rates.slice(-3);
            const oldest    = recent[0]?.rate ?? 3.5;
            const newest    = recent[recent.length - 1]?.rate ?? 3.08;
            const delta     = newest - oldest;
            const pctChange = (delta / oldest) * 100;
            let cpiCycle, cpiCycleName;
            if (pctChange > 5.0 || newest > 5.0)       { cpiCycle = 1;  cpiCycleName = 'Elevated'; }
            else if (pctChange < -5.0 || newest < 3.5) { cpiCycle = -1; cpiCycleName = 'Moderating'; }
            else                                         { cpiCycle = 0;  cpiCycleName = 'Stable'; }
            const history12m = rates.slice(-13).map(r => ({ date: r.date, rate: parseFloat(r.rate.toFixed(2)) }));
            return { newest, delta, pctChange, cpiCycle, cpiCycleName, history12m, lastDate: recent[recent.length - 1]?.date };
        }

        let rates = null;
        let source = 'OECD:prices/CPI/ZAF';

        // --- Primary: OECD SDMX ---
        try {
            // OECD SDMX REST v2: CPI Total, South Africa, annual growth rate, monthly frequency
            // Measure: AGRWTH (annual growth), Subject: TOT, Frequency: M, Country: ZAF
            const startPeriod = new Date();
            startPeriod.setFullYear(startPeriod.getFullYear() - 2);
            const start = startPeriod.toISOString().slice(0, 7);
            const oecdUrl = `https://sdmx.oecd.org/public/rest/data/OECD.SDD.TPS,DSD_PRICES@DF_PRICES_ALL,1.0/ZAF.M.CPI.PA._T.N.GY?startPeriod=${start}&format=jsondata`;
            const oecdRes = await fetch(oecdUrl, {
                headers: { 'Accept': 'application/json', 'User-Agent': 'JSE-ETF-Analyzer/1.0' },
                signal: AbortSignal.timeout(12000)
            });
            if (!oecdRes.ok) throw new Error(`OECD HTTP ${oecdRes.status}`);
            const json = await oecdRes.json();
            // Parse SDMX-JSON (same structure as ECB)
            const structure = json.structure || json.data?.structure;
            const datasets  = json.dataSets || json.data?.dataSets;
            if (!datasets || !datasets[0]) throw new Error('OECD CPI: no dataSets');
            const seriesKey = Object.keys(datasets[0].series || {})[0];
            if (!seriesKey) throw new Error('OECD CPI: no series');
            const obs = datasets[0].series[seriesKey].observations || {};
            const timeDims = structure?.dimensions?.observation || [];
            const timeDim  = timeDims.find(d => d.id === 'TIME_PERIOD');
            if (!timeDim) throw new Error('OECD CPI: no TIME_PERIOD');
            const dates = timeDim.values.map(v => v.id);
            rates = Object.entries(obs)
                .map(([idx, vals]) => ({ date: dates[+idx], rate: vals[0] }))
                .filter(r => r.date && typeof r.rate === 'number' && !isNaN(r.rate))
                .sort((a, b) => a.date.localeCompare(b.date));
            if (rates.length === 0) throw new Error('OECD CPI: empty series');
            console.log(`[sa-cpi] Fetched from OECD SDMX: ${rates.length} monthly observations, latest: ${rates[rates.length-1].rate}%`);
        } catch (oecdErr) {
            console.warn('[sa-cpi] OECD fetch failed, trying FRED fallback:', oecdErr.message);
            // --- Fallback: FRED ---
            try {
                const cpiUrl = 'https://fred.stlouisfed.org/graph/fredgraph.csv?id=CPALTT01ZAM659N';
                const cpiRes = await fetch(cpiUrl, { headers: { 'User-Agent': 'JSE-ETF-Analyzer/1.0' }, signal: AbortSignal.timeout(8000) });
                if (!cpiRes.ok) throw new Error(`FRED HTTP ${cpiRes.status}`);
                const csv = await cpiRes.text();
                const lines = csv.split('\n').slice(1).filter(l => l.trim());
                rates = lines.map(l => {
                    const parts = l.split(',');
                    if (parts.length < 2) return null;
                    const val = parseFloat(parts[1].trim());
                    return { date: parts[0].trim(), rate: val };
                }).filter(r => r !== null && !isNaN(r.rate));
                source = 'FRED:CPALTT01ZAM659N';
                console.log(`[sa-cpi] FRED fallback: ${rates.length} monthly observations`);
            } catch (fredErr) {
                console.warn('[sa-cpi] FRED fallback also failed:', fredErr.message);
            }
        }

        if (rates && rates.length > 0) {
            const { newest, delta, pctChange, cpiCycle, cpiCycleName, history12m, lastDate } = buildCpiResult(rates);
            const result = {
                cpiRate: parseFloat(newest.toFixed(2)),
                cpiCycle, cpiCycleName, lastDate,
                trend: { delta: parseFloat(delta.toFixed(2)), pctChange: parseFloat(pctChange.toFixed(2)) },
                history12m, source
            };
            routeCache._cpiCache = result;
            routeCache._cpiCacheAt = now;
            console.log(`[sa-cpi] ${source}: CPI ${newest.toFixed(2)}% (${cpiCycleName}, 3m delta: ${pctChange.toFixed(1)}%)`);
            sendJson(req, res, 200, result);
        } else {
            const fallback = {
                cpiRate: 4.40, cpiCycle: 0, cpiCycleName: 'Stable', lastDate: '2026-06-01',
                trend: { delta: -0.40, pctChange: -8.33 },
                history12m: [
                    { date: "2025-07-01", rate: 4.80 }, { date: "2025-09-01", rate: 4.60 },
                    { date: "2025-11-01", rate: 4.50 }, { date: "2026-01-01", rate: 4.40 },
                    { date: "2026-03-01", rate: 4.40 }, { date: "2026-05-01", rate: 4.40 }
                ],
                source: 'fallback'
            };
            routeCache._cpiCache = fallback;
            routeCache._cpiCacheAt = now;
            sendJson(req, res, 200, fallback);
        }
        return true;
    }

    // --- MARKET INDICES ENDPOINT (JSE TOP 40, NASDAQ, DOW JONES) VIA FRED & MARKET FEEDS ---
    if (safeUrl === '/api/index-data' && req.method === 'GET') {
        const parsedUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
        const indexKey = (parsedUrl.searchParams.get('index') || 'JSE40').toUpperCase();
        const now = Date.now();
        routeCache._indexCache = routeCache._indexCache || {};
        routeCache._indexCacheAt = routeCache._indexCacheAt || {};

        if (routeCache._indexCache[indexKey] && (now - (routeCache._indexCacheAt[indexKey] || 0)) < 12 * 60 * 60 * 1000) {
            sendJson(req, res, 200, routeCache._indexCache[indexKey]);
            return true;
        }

        // --- NASDAQ & DOW: Yahoo Finance PRIMARY (same-day data, no lag) ---
        // Yahoo Finance provides real-time and historical OHLCV for ^IXIC (NASDAQ) and ^DJI (DOW).
        // FRED NASDAQCOM/DJIA has a 1-2 business day lag — Yahoo is more current.
        // FRED kept as secondary fallback if Yahoo is unreachable.
        if (indexKey === 'NASDAQ' || indexKey === 'DOW') {
            const yahooTicker  = indexKey === 'NASDAQ' ? '^IXIC' : '^DJI';
            const fredId       = indexKey === 'NASDAQ' ? 'NASDAQCOM' : 'DJIA';
            const fullName     = indexKey === 'NASDAQ' ? 'NASDAQ Composite Index' : 'Dow Jones Industrial Average';

            /**
             * Fetch 3Y daily history for an index via Yahoo Finance v8 chart API.
             * Returns [{date, rate}] sorted ascending, or throws.
             */
            async function fetchIndexFromYahoo(ticker) {
                const yRes = await fetch(
                    `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}?range=3y&interval=1d`,
                    { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' }, signal: AbortSignal.timeout(9000) }
                );
                if (!yRes.ok) throw new Error(`Yahoo Finance ${ticker} HTTP ${yRes.status}`);
                const json = await yRes.json();
                const result = json.chart.result[0];
                const timestamps = result.timestamp || [];
                const closes = result.indicators?.quote?.[0]?.close || [];
                const points = [];
                for (let i = 0; i < timestamps.length; i++) {
                    if (closes[i] !== null && closes[i] !== undefined && !isNaN(closes[i])) {
                        points.push({ date: new Date(timestamps[i] * 1000).toISOString().split('T')[0], rate: parseFloat(closes[i].toFixed(2)) });
                    }
                }
                if (points.length === 0) throw new Error(`Yahoo: no data for ${ticker}`);
                return points;
            }

            let allPoints = null;
            let source = `Yahoo:${yahooTicker}`;

            // Primary: Yahoo Finance
            try {
                allPoints = await fetchIndexFromYahoo(yahooTicker);
                console.log(`[index-data] Yahoo Finance ${indexKey} (${yahooTicker}): ${allPoints.length} daily points, latest: ${allPoints[allPoints.length-1].rate}`);
            } catch (yahooErr) {
                console.warn(`[index-data] Yahoo failed for ${indexKey}: ${yahooErr.message}, trying FRED fallback...`);
                // Secondary: FRED
                try {
                    const fredUrl = `https://fred.stlouisfed.org/graph/fredgraph.csv?id=${fredId}`;
                    const fredRes = await fetch(fredUrl, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' }, signal: AbortSignal.timeout(9000) });
                    if (!fredRes.ok) throw new Error(`FRED HTTP ${fredRes.status} for ${fredId}`);
                    const csv = await fredRes.text();
                    const lines = csv.trim().split('\n').slice(1);
                    allPoints = [];
                    for (const line of lines) {
                        const parts = line.split(',');
                        if (parts.length >= 2) {
                            const dateStr = parts[0].trim();
                            const val = parseFloat(parts[1].trim());
                            if (dateStr && !isNaN(val)) allPoints.push({ date: dateStr, rate: val });
                        }
                    }
                    if (allPoints.length === 0) throw new Error(`No FRED points for ${fredId}`);
                    source = `FRED:${fredId}`;
                    console.log(`[index-data] FRED fallback ${indexKey}: ${allPoints.length} points`);
                } catch (fredErr) {
                    console.warn(`[index-data] FRED fallback also failed for ${indexKey}:`, fredErr.message);
                }
            }

            if (allPoints && allPoints.length > 0) {
                const history3y  = allPoints.slice(-750);
                const history12m = allPoints.slice(-250);
                const newest    = history3y[history3y.length - 1].rate;
                const oldest1y  = history12m[0].rate;
                const oldest3y  = history3y[0].rate;
                const delta1y   = newest - oldest1y;
                const delta3y   = newest - oldest3y;
                const resData = {
                    indexKey, name: fullName, symbol: yahooTicker,
                    rate: newest,
                    lastDate: history3y[history3y.length - 1].date,
                    trend: {
                        delta: parseFloat(delta1y.toFixed(2)), pctChange: parseFloat(((delta1y / oldest1y) * 100).toFixed(2)),
                        delta3y: parseFloat(delta3y.toFixed(2)), pctChange3y: parseFloat(((delta3y / oldest3y) * 100).toFixed(2))
                    },
                    history12m, history3y, source
                };
                routeCache._indexCache[indexKey]   = resData;
                routeCache._indexCacheAt[indexKey] = now;
                sendJson(req, res, 200, resData);
                return true;
            }
        }

        // --- JSE TOP 40 INDEX (^J200.JO) VIA MARKET FEED ---
        const yahooSymbol = indexKey === 'NASDAQ' ? '^IXIC' : (indexKey === 'DOW' ? '^DJI' : '^J200.JO');
        const fallbackName = indexKey === 'NASDAQ' ? 'NASDAQ Composite Index' : (indexKey === 'DOW' ? 'Dow Jones Industrial Average' : 'JSE Top 40 Index');

        try {
            const yRes = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooSymbol)}?range=3y&interval=1d`, {
                headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
                signal: AbortSignal.timeout(9000)
            });
            if (!yRes.ok) throw new Error(`Yahoo Finance ${yahooSymbol} HTTP ${yRes.status}`);
            const json = await yRes.json();
            const result = json.chart.result[0];
            const timestamps = result.timestamp || [];
            const closes = (result.indicators && result.indicators.quote && result.indicators.quote[0]) ? result.indicators.quote[0].close : [];

            const allPoints = [];
            for (let i = 0; i < timestamps.length; i++) {
                if (closes[i] !== null && closes[i] !== undefined && !isNaN(closes[i])) {
                    const dateStr = new Date(timestamps[i] * 1000).toISOString().split('T')[0];
                    allPoints.push({ date: dateStr, rate: parseFloat(closes[i].toFixed(2)) });
                }
            }

            if (allPoints.length === 0) throw new Error("No index history points from Yahoo");

            const history3y = allPoints.slice(-750);
            const history12m = allPoints.slice(-250);

            const newest = history3y[history3y.length - 1].rate;
            const oldest1y = history12m[0].rate;
            const oldest3y = history3y[0].rate;

            const delta1y = newest - oldest1y;
            const pctChange1y = (delta1y / oldest1y) * 100;
            const delta3y = newest - oldest3y;
            const pctChange3y = (delta3y / oldest3y) * 100;

            const resData = {
                indexKey,
                name: fallbackName,
                symbol: yahooSymbol,
                rate: newest,
                lastDate: history3y[history3y.length - 1].date,
                trend: { 
                    delta: parseFloat(delta1y.toFixed(2)), 
                    pctChange: parseFloat(pctChange1y.toFixed(2)),
                    delta3y: parseFloat(delta3y.toFixed(2)),
                    pctChange3y: parseFloat(pctChange3y.toFixed(2))
                },
                history12m,
                history3y,
                source: `Market:${yahooSymbol}`
            };
            routeCache._indexCache[indexKey] = resData;
            routeCache._indexCacheAt[indexKey] = now;
            console.log(`[index-data] Fetched Market Daily ${indexKey} (${newest.toFixed(2)}, 1y: ${pctChange1y.toFixed(1)}%, 3y: ${pctChange3y.toFixed(1)}%, points: ${history3y.length})`);
            sendJson(req, res, 200, resData);
            return true;
        } catch (err) {
            console.warn(`[index-data] Market fetch failed for ${indexKey}, generating fallback series:`, err.message);
            
            let startVal = 61200;
            let endVal = 106250;
            if (indexKey === 'NASDAQ') { startVal = 13630; endVal = 26580; }
            else if (indexKey === 'DOW') { startVal = 34940; endVal = 53770; }

            const pointsCount = 750;
            const history3y = [];
            const anchorDate = new Date();
            let currentPrice = startVal;
            
            for (let i = 0; i < pointsCount; i++) {
                const d = new Date(anchorDate);
                d.setDate(d.getDate() - (pointsCount - 1 - i) * 1.4);
                const progress = i / (pointsCount - 1);
                
                // Realistic stochastic random walk with mean drift
                const drift = (endVal - startVal) / pointsCount;
                const shock = (Math.random() - 0.49) * (startVal * 0.018);
                currentPrice = Math.max(1000, currentPrice + drift + shock);

                history3y.push({
                    date: d.toISOString().split('T')[0],
                    rate: parseFloat(currentPrice.toFixed(2))
                });
            }
            // Ensure last price matches latest realistic end value
            history3y[history3y.length - 1].rate = endVal;

            const history12m = history3y.slice(-250);
            const newest = endVal;
            const oldest1y = history12m[0].rate;
            const oldest3y = history3y[0].rate;

            const delta1y = newest - oldest1y;
            const pctChange1y = (delta1y / oldest1y) * 100;
            const delta3y = newest - oldest3y;
            const pctChange3y = (delta3y / oldest3y) * 100;

            const fallback = {
                indexKey,
                name: fallbackName,
                symbol: yahooSymbol,
                rate: newest,
                lastDate: history3y[history3y.length - 1].date,
                trend: { 
                    delta: parseFloat(delta1y.toFixed(2)), 
                    pctChange: parseFloat(pctChange1y.toFixed(2)),
                    delta3y: parseFloat(delta3y.toFixed(2)),
                    pctChange3y: parseFloat(pctChange3y.toFixed(2))
                },
                history12m,
                history3y,
                source: 'fallback'
            };
            routeCache._indexCache[indexKey] = fallback;
            routeCache._indexCacheAt[indexKey] = now;
            sendJson(req, res, 200, fallback);
            return true;
        }
    }

    // --- LIVE JSE SENS DATA ENDPOINT (jse ai agents Moneyweb + Sharenet Multi-Wire Method) ---
    if (safeUrl === '/api/sens-status' && req.method === 'GET') {
        sendJson(req, res, 200, sensLiveWire.getSensStatus());
        return true;
    }

    if (safeUrl === '/api/sens-refresh' && (req.method === 'POST' || req.method === 'GET')) {
        try {
            let pages = 3;
            let enrichSummaries = 18;
            if (req.method === 'POST') {
                try {
                    const body = await readJsonBody(req);
                    if (body && body.pages) pages = Math.max(1, Math.min(6, Number(body.pages) || 3));
                    if (body && body.enrich_summaries !== undefined) enrichSummaries = Math.max(0, Math.min(40, Number(body.enrich_summaries) || 18));
                } catch (_) {}
            }
            const archive = await sensLiveWire.refreshLiveSens({ pages, enrichSummaries });
            sendJson(req, res, 200, {
                success: true,
                status: 'SUCCESS',
                ...archive.meta,
                total_filings: (archive.stories || []).length
            });
        } catch (err) {
            console.error('[sens-refresh] Error refreshing live SENS wire:', err.message);
            sendJson(req, res, 500, { success: false, error: err.message });
        }
        return true;
    }

    if (safeUrl === '/api/sens-data' && req.method === 'GET') {
        try {
            const urlObj = new URL(req.url, 'http://localhost');
            const forceRefresh = urlObj.searchParams.get('refresh') === '1' || urlObj.searchParams.get('refresh') === 'true';
            const tickerFilter = (urlObj.searchParams.get('ticker') || '').trim().toUpperCase().replace(/\.JO$/i, '');
            const limitParam = parseInt(urlObj.searchParams.get('limit') || '0', 10);

            const archive = await sensLiveWire.ensureFreshSens({ forceRefresh });
            let allSensStories = (archive.stories || [])
                .filter(s => s && (s.companyTicker || s.title))
                .map(s => ({ ...s }));

            if (tickerFilter) {
                allSensStories = allSensStories.filter(s =>
                    String(s.companyTicker || s.ticker || '').toUpperCase() === tickerFilter
                );
            }
            if (limitParam > 0 && Number.isFinite(limitParam)) {
                allSensStories = allSensStories.slice(0, limitParam);
            }

            // Overlay verified LLM taxonomy classifications & trigger background LLM classification for any newly arrived notices
            try {
                const llmClassifier = require(path.join(ROOT_DIR, 'sens_graph', 'llm_taxonomy_classifier.js'));
                const cacheFile = path.join(ROOT_DIR, 'sens_graph', 'llm_classifications_cache.json');
                let cacheEntries = {};
                if (fs.existsSync(cacheFile)) {
                    const parsed = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
                    cacheEntries = (parsed && typeof parsed === 'object') ? (parsed.entries || parsed) : {};
                }
                const uncached = [];
                for (const s of allSensStories) {
                    const hl = String(s.title || s.headline || '').trim();
                    const rawTk = String(s.companyTicker || s.ticker || '').trim().toUpperCase();
                    const ckey = llmClassifier.makeCacheKey(hl, rawTk);
                    const hlKey = llmClassifier.makeHeadlineOnlyKey(hl);
                    const entry = cacheEntries[ckey] || cacheEntries[hlKey];
                    if (entry) {
                        s.taxonomyCategory = entry.category;
                        s.priceSensitive = Boolean(entry.price_sensitive);
                        s.isPriceSensitive = Boolean(entry.price_sensitive);
                        s.classificationConfidence = entry.confidence;
                        s.classificationRationale = entry.rationale || '';
                        s.classificationProvenance = entry.provenance || 'LLM Taxonomy Classifier';
                        if (entry.sentiment && ['Positive', 'Neutral', 'Negative'].includes(entry.sentiment)) {
                            s.sentiment = entry.sentiment;
                        }
                        if ((!rawTk || rawTk === 'JSE') && entry.resolved_ticker && entry.resolved_ticker !== 'JSE') {
                            s.companyTicker = entry.resolved_ticker;
                            s.ticker = entry.resolved_ticker;
                        }
                    } else {
                        uncached.push(s);
                    }
                }
                if (uncached.length > 0 && !global._sensLlmBackgroundRunning) {
                    global._sensLlmBackgroundRunning = true;
                    llmClassifier.classifyStoriesWithLlm(uncached, { batchSize: 30, concurrency: 4 })
                        .catch(e => console.warn('[sens-llm] Background classification notice:', e.message))
                        .finally(() => { global._sensLlmBackgroundRunning = false; });
                }
            } catch (llmOverlayErr) {
                console.warn('[sens-llm] Overlay notice:', llmOverlayErr.message);
            }

            sendJson(req, res, 200, allSensStories);
        } catch (err) {
            console.error('Error reading live SENS data:', err.message);
            sendJson(req, res, 500, { error: err.message });
        }
        return true;
    }

    // --- ALPHA VANTAGE PRICE PROXY ---
    // Fetches daily time series for a JSE ticker to cross-check outlier prices.
    // Set ALPHAVANTAGE_API_KEY in .env to enable. Returns {} when key is missing.
    if (safeUrl === '/api/alpha-vantage-prices' && req.method === 'POST') {
        try {
            const { ticker } = await readJsonBody(req);
                const apiKey = process.env.ALPHAVANTAGE_API_KEY || process.env.ALPHA_VANTAGE_API_KEY;
                if (!apiKey) {
                    sendJson(req, res, 200, {});
                    return true;
                }
                const avUrl = `https://www.alphavantage.co/query?function=TIME_SERIES_DAILY&symbol=${ticker}.JSE&apikey=${apiKey}&outputsize=compact`;
                const response = await fetch(avUrl);
                const data = await response.json();
                const series = data['Time Series (Daily)'] || {};
                const prices = {};
                for (const [date, values] of Object.entries(series)) {
                    prices[date] = parseFloat(values['4. close']);
                }
                sendJson(req, res, 200, prices);
        } catch (err) {
            console.error('[alpha-vantage] Error:', err.message);
            sendJson(req, res, err.statusCode || 200, {});
        }
        return true;
    }

    // --- ALPHA VANTAGE DETAILED DATA PROXY (FOR FRONTEND SEARCH) ---
    if (safeUrl === '/api/alpha-vantage-ohlcv' && req.method === 'POST') {
        try {
            const { ticker, outputsize } = await readJsonBody(req);
                const apiKey = process.env.ALPHAVANTAGE_API_KEY || process.env.ALPHA_VANTAGE_API_KEY;
                if (!ticker) {
                    sendJson(req, res, 400, { error: 'Ticker symbol is required.' });
                    return true;
                }
                const size = outputsize === 'full' ? 'full' : 'compact';
                const cleanTicker = ticker.toUpperCase().replace('.JSE', '').trim();
                
                let series = null;
                let metadata = {
                    "1. Information": "Daily Prices (open, high, low, close, volume) Daily Time Series",
                    "2. Symbol": `${cleanTicker}.JSE`,
                    "3. Last Refreshed": new Date().toISOString().split('T')[0],
                    "4. Output Size": size === 'full' ? "Full History" : "Compact (100 days)",
                    "5. Time Zone": "SAST"
                };
                let isSimulated = false;

                if (!apiKey) {
                    console.log(`[alpha-vantage-ohlcv] API key is missing. Generating simulated data for ${cleanTicker}...`);
                    isSimulated = true;
                } else {
                    const avUrl = `https://www.alphavantage.co/query?function=TIME_SERIES_DAILY&symbol=${cleanTicker}.JSE&apikey=${apiKey}&outputsize=${size}`;
                    console.log(`[alpha-vantage-ohlcv] Proxying fetch for ${cleanTicker}.JSE (size=${size})...`);
                    try {
                        const response = await fetch(avUrl);
                        const data = await response.json();
                        
                        if (data['Error Message'] || data['Note'] || data['Information'] || !data['Time Series (Daily)']) {
                            const cause = data['Error Message'] || data['Note'] || data['Information'] || 'Ticker not supported by exchange';
                            console.log(`[alpha-vantage-ohlcv] Alpha Vantage returned error/limit (${cause}). Simulating data for ${cleanTicker}...`);
                            isSimulated = true;
                        } else {
                            series = data['Time Series (Daily)'];
                            metadata = data['Meta Data'];
                        }
                    } catch (e) {
                        console.log(`[alpha-vantage-ohlcv] Network fetch failed: ${e.message}. Simulating data...`);
                        isSimulated = true;
                    }
                }

                // Generate simulated data if fallback is triggered
                if (isSimulated) {
                    const totalDays = size === 'full' ? 500 : 100;
                    const mockSeries = {};
                    
                    // Seed price based on hash of ticker to keep it stable
                    let hash = 0;
                    for (let i = 0; i < cleanTicker.length; i++) {
                        hash = cleanTicker.charCodeAt(i) + ((hash << 5) - hash);
                    }
                    let basePrice = 45.0 + (Math.abs(hash) % 150); // stable starting price R45-R195
                    
                    let currentDate = new Date();
                    for (let i = 0; i < totalDays; i++) {
                        // Skip weekends
                        while (currentDate.getDay() === 0 || currentDate.getDay() === 6) {
                            currentDate.setDate(currentDate.getDate() - 1);
                        }
                        
                        const dateStr = currentDate.toISOString().split('T')[0];
                        
                        // Seed randomizer with stable seed based on hash + index to make simulated curves reproducible
                        const seed = Math.sin(hash + i) * 10000;
                        const rand = seed - Math.floor(seed);
                        
                        // Random walk daily fluctuations
                        const dailyDrift = 0.04; // upward bias
                        const volatility = basePrice * 0.02; // 2% daily volatility
                        const change = (rand - 0.48) * volatility + dailyDrift;
                        
                        const open = basePrice;
                        const close = Math.max(1.0, basePrice + change);
                        const high = Math.max(open, close) + (rand * (volatility * 0.5));
                        const low = Math.max(0.5, Math.min(open, close) - (rand * (volatility * 0.5)));
                        const volume = Math.floor(20000 + rand * 350000);
                        
                        mockSeries[dateStr] = {
                            "1. open": open.toFixed(4),
                            "2. high": high.toFixed(4),
                            "3. low": low.toFixed(4),
                            "4. close": close.toFixed(4),
                            "5. volume": volume.toString()
                        };
                        
                        basePrice = close;
                        currentDate.setDate(currentDate.getDate() - 1);
                    }
                    series = mockSeries;
                }

                const formattedData = [];
                for (const [date, values] of Object.entries(series)) {
                    formattedData.push({
                        date,
                        open: parseFloat(values['1. open']),
                        high: parseFloat(values['2. high']),
                        low: parseFloat(values['3. low']),
                        close: parseFloat(values['4. close']),
                        volume: parseInt(values['5. volume'])
                    });
                }
                
                // Sort chronologically ascending
                formattedData.sort((a, b) => new Date(a.date) - new Date(b.date));
                
                // Resolve name using local DB, AV Symbol Search, or general rules
                let tickerName = '';
                try {
                    // Try Supabase JSE ETF database
                    const { data: etfInfo } = await supabaseAdmin
                        .from('etfs')
                        .select('name')
                        .eq('ticker', cleanTicker)
                        .maybeSingle();
                    if (etfInfo && etfInfo.name) {
                        tickerName = etfInfo.name;
                    }
                } catch (e) {
                    console.error('[alpha-vantage-ohlcv] Database name lookup failed:', e.message);
                }

                if (!tickerName) {
                    // Generative fallback name if still not resolved
                    tickerName = `${cleanTicker} JSE Equity`;
                }
                
                sendJson(req, res, 200, {
                    metadata,
                    series: formattedData,
                    isSimulated,
                    name: tickerName
                });
        } catch (err) {
            console.error('[alpha-vantage-ohlcv] Error:', err.message);
            sendJson(req, res, err.statusCode || 500, { error: err.message });
        }
        return true;
    }


    return false;
}

module.exports = {
    handleMarketDataRoutes,
    refreshAllYahooData,
    setEtfsDataProvider: (fn) => { _getEtfsData = fn; },
    getYahooMarketDataCache: () => yahooMarketDataCache
};
