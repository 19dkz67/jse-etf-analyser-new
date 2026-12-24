/**
 * server/lib/etfHoldingsSync.js
 * Server-side ETF Constituent Holdings Refresh & Metadata Persistence Engine.
 *
 * Responsibilities:
 * 1. Fetches fresh constituent holdings from Supabase `etf_holdings` (paginated),
 *    with automatic fallback & enrichment from `local_historical_holdings.json`,
 *    `etf_database_holdings.json`, and `data.js`.
 * 2. Tracks and persists accurate last-updated timestamps (`lastUpdatedAt`,
 *    `lastUpdatedDate`, `holdingsAsOfDate`, counts, and source) in
 *    `cached_etf_holdings_meta.json` (with safe in-memory fallback on read-only
 *    serverless filesystems like Vercel).
 * 3. Exposes `getHoldingsStatus()`, `fetchFreshHoldings()`, and `refreshEtfHoldings()`
 *    for both the Node HTTP server (`server/routes/etfProxy.js`), Vercel serverless
 *    (`api/etf-holdings.js`), and the background scheduler (`daily_updater.js`).
 */

const fs = require('fs');
const path = require('path');

const ROOT_DIR = path.resolve(__dirname, '..', '..');
const HOLDINGS_META_FILE = path.join(ROOT_DIR, 'cached_etf_holdings_meta.json');

let _memMeta = null;
let _memHoldings = null;
let _inFlightRefresh = null;

function formatSastDate(dateObj = new Date()) {
    try {
        const parts = new Intl.DateTimeFormat('en-CA', {
            timeZone: 'Africa/Johannesburg',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit'
        }).formatToParts(dateObj);
        const y = parts.find(p => p.type === 'year')?.value;
        const m = parts.find(p => p.type === 'month')?.value;
        const d = parts.find(p => p.type === 'day')?.value;
        if (y && m && d) return `${y}-${m}-${d}`;
    } catch (_) {}
    return dateObj.toISOString().slice(0, 10);
}

function extractIsoDate(val) {
    if (!val) return null;
    const str = String(val).trim();
    const match = str.match(/(\d{4}-\d{2}-\d{2})/);
    if (match) return match[1];
    const d = new Date(str);
    if (!isNaN(d.getTime())) return d.toISOString().slice(0, 10);
    return null;
}

const MONTH_END_MAP = {
    jan: ['01', '31'], feb: ['02', '28'], mar: ['03', '31'], apr: ['04', '30'],
    may: ['05', '31'], jun: ['06', '30'], jul: ['07', '31'], aug: ['08', '31'],
    sep: ['09', '30'], oct: ['10', '31'], nov: ['11', '30'], dec: ['12', '31']
};

function resolveFactsheetReportingDate(rec) {
    const urlStr = String(rec?.factsheet_url || '');
    const urlMatch = urlStr.match(/(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[-_]?(\d{4})/i);
    if (urlMatch) {
        const mKey = urlMatch[1].toLowerCase().slice(0, 3);
        const yr = parseInt(urlMatch[2], 10);
        const pair = MONTH_END_MAP[mKey];
        if (pair && yr >= 2015 && yr <= 2100) {
            let day = pair[1];
            if (mKey === 'feb' && ((yr % 4 === 0 && yr % 100 !== 0) || yr % 400 === 0)) day = '29';
            return `${yr}-${pair[0]}-${day}`;
        }
    }
    return extractIsoDate(rec?.quarter_date || rec?.as_of_date || rec?.updated_at);
}

function loadLocalFactsheetMap(baseDir = ROOT_DIR) {
    const map = {};
    try {
        const histPath = path.join(baseDir, 'local_historical_holdings.json');
        if (fs.existsSync(histPath)) {
            const parsed = JSON.parse(fs.readFileSync(histPath, 'utf8'));
            if (Array.isArray(parsed)) {
                for (const rec of parsed) {
                    const tk = String(rec?.ticker || '').trim().toUpperCase();
                    if (!tk) continue;
                    const asOfDate = resolveFactsheetReportingDate(rec);
                    if (asOfDate || rec?.factsheet_url) {
                        map[tk] = {
                            asOfDate: asOfDate || null,
                            factsheetUrl: rec?.factsheet_url || null
                        };
                    }
                }
            }
        }
    } catch (_) {}
    return map;
}

function getLatestLocalFactsheetDate(baseDir = ROOT_DIR) {
    let maxDate = null;
    const map = loadLocalFactsheetMap(baseDir);
    for (const info of Object.values(map)) {
        if (info?.asOfDate && (!maxDate || info.asOfDate > maxDate)) {
            maxDate = info.asOfDate;
        }
    }
    return maxDate;
}

function loadLocalFallbackHoldings(baseDir = ROOT_DIR) {
    const rows = [];
    const seen = new Set();

    const addRow = (ticker, name, weight, asOfDate = null) => {
        const tk = String(ticker || '').trim().toUpperCase();
        const hn = String(name || '').trim();
        const w = parseFloat(weight);
        if (!tk || !hn || !Number.isFinite(w) || w <= 0) return;
        const key = `${tk}::${hn.toLowerCase()}`;
        if (seen.has(key)) return;
        seen.add(key);
        const row = { etf_ticker: tk, holding_name: hn, weight: w };
        if (asOfDate) row.as_of_date = asOfDate;
        rows.push(row);
    };

    // 1. Primary local JSON dump (etf_database_holdings.json)
    try {
        const dbJsonPath = path.join(baseDir, 'etf_database_holdings.json');
        if (fs.existsSync(dbJsonPath)) {
            const parsed = JSON.parse(fs.readFileSync(dbJsonPath, 'utf8'));
            if (Array.isArray(parsed)) {
                for (const item of parsed) {
                    const tk = item?.ticker || item?.etf_ticker;
                    if (Array.isArray(item?.holdings)) {
                        for (const h of item.holdings) {
                            addRow(tk, h?.name || h?.holding_name, h?.weight, item?.as_of_date || item?.quarter_date || null);
                        }
                    } else if (item?.holding_name) {
                        addRow(tk, item.holding_name, item.weight, item.as_of_date || item.quarter_date || null);
                    }
                }
            }
        }
    } catch (err) {
        console.warn('[etf-holdings-sync] Notice reading etf_database_holdings.json:', err.message);
    }

    // 2. Quarterly factsheet extracts (local_historical_holdings.json)
    try {
        const histPath = path.join(baseDir, 'local_historical_holdings.json');
        if (fs.existsSync(histPath)) {
            const parsed = JSON.parse(fs.readFileSync(histPath, 'utf8'));
            if (Array.isArray(parsed)) {
                for (const item of parsed) {
                    if (!item?.ticker || !Array.isArray(item.holdings)) continue;
                    // Skip parser noise rows (TER / Transaction Costs)
                    const validHoldings = item.holdings.filter(h =>
                        h?.name &&
                        !/^(total expense|transaction costs|total investment charge|securities lending|1 year total)/i.test(String(h.name).trim()) &&
                        Number(h.weight) > 0
                    );
                    for (const h of validHoldings) {
                        addRow(item.ticker, h.name, h.weight, item.quarter_date || null);
                    }
                }
            }
        }
    } catch (err) {
        console.warn('[etf-holdings-sync] Notice reading local_historical_holdings.json:', err.message);
    }

    rows.sort((a, b) => a.etf_ticker.localeCompare(b.etf_ticker) || b.weight - a.weight);
    return rows;
}

function loadHoldingsMeta(baseDir = ROOT_DIR) {
    if (_memMeta) return { ..._memMeta };
    const metaFile = path.join(baseDir, 'cached_etf_holdings_meta.json');
    try {
        if (fs.existsSync(metaFile)) {
            const parsed = JSON.parse(fs.readFileSync(metaFile, 'utf8'));
            if (parsed && typeof parsed === 'object') {
                _memMeta = parsed;
                return { ..._memMeta };
            }
        }
    } catch (err) {
        console.warn('[etf-holdings-sync] Could not read holdings meta cache:', err.message);
    }

    const fallbackAsOf = getLatestLocalFactsheetDate(baseDir) || formatSastDate();
    return {
        version: 1,
        lastUpdatedAt: null,
        lastUpdatedDate: fallbackAsOf,
        holdingsAsOfDate: fallbackAsOf,
        holdingsCount: 0,
        etfCount: 0,
        source: 'Supabase etf_holdings + Local Factsheet Registry',
        lastTrigger: 'initial'
    };
}

function saveHoldingsMeta(metaObj, baseDir = ROOT_DIR) {
    _memMeta = { ...metaObj };
    const metaFile = path.join(baseDir, 'cached_etf_holdings_meta.json');
    try {
        const tmp = `${metaFile}.${process.pid}.${Date.now()}.tmp`;
        fs.writeFileSync(tmp, JSON.stringify(_memMeta, null, 2), 'utf8');
        try {
            fs.renameSync(tmp, metaFile);
        } catch (_) {
            fs.copyFileSync(tmp, metaFile);
            try { fs.unlinkSync(tmp); } catch (__) {}
        }
    } catch (err) {
        // Read-only filesystem (e.g. Vercel serverless) — keep in-memory cache cleanly
        console.warn('[etf-holdings-sync] Meta disk persist skipped:', err.message);
    }
    return { ..._memMeta };
}

function getHoldingsStatus(baseDir = ROOT_DIR) {
    const meta = loadHoldingsMeta(baseDir);
    return {
        ...meta,
        inFlight: Boolean(_inFlightRefresh)
    };
}

async function fetchSupabaseHoldings(supabaseAdmin) {
    if (!supabaseAdmin) return [];
    const pageSize = 1000;
    let allHoldings = [];
    let offset = 0;
    while (true) {
        const { data, error } = await supabaseAdmin
            .from('etf_holdings')
            .select('*')
            .order('etf_ticker', { ascending: true })
            .range(offset, offset + pageSize - 1);
        if (error) throw error;
        if (!data || data.length === 0) break;
        allHoldings = allHoldings.concat(data);
        if (data.length < pageSize) break;
        offset += pageSize;
    }
    return allHoldings;
}

function buildMetaFromHoldings(holdings, { baseDir = ROOT_DIR, source, trigger, now = new Date() } = {}) {
    const tickers = new Set();
    let maxRowDate = null;
    const factsheetMap = loadLocalFactsheetMap(baseDir);
    const perTickerDates = {};

    for (const [tk, info] of Object.entries(factsheetMap)) {
        if (info?.asOfDate) {
            perTickerDates[tk] = info.asOfDate;
            if (!maxRowDate || info.asOfDate > maxRowDate) maxRowDate = info.asOfDate;
        }
    }

    for (const h of holdings) {
        const tk = h?.etf_ticker ? String(h.etf_ticker).trim().toUpperCase() : '';
        if (tk) tickers.add(tk);
        const d = extractIsoDate(h?.updated_at || h?.as_of_date || h?.quarter_date || h?.created_at);
        if (d) {
            if (!maxRowDate || d > maxRowDate) maxRowDate = d;
            if (tk && (!perTickerDates[tk] || d > perTickerDates[tk])) {
                perTickerDates[tk] = d;
            }
        }
    }

    const nowIso = now.toISOString();
    const todaySast = formatSastDate(now);
    const localFactsheetDate = getLatestLocalFactsheetDate(baseDir);
    const holdingsAsOfDate = maxRowDate || localFactsheetDate || todaySast;

    return {
        version: 1,
        lastUpdatedAt: nowIso,
        lastUpdatedDate: todaySast,
        holdingsAsOfDate,
        holdingsCount: holdings.length,
        etfCount: tickers.size,
        factsheetDatedCount: Object.keys(perTickerDates).length,
        perTickerDates,
        source: source || 'Supabase etf_holdings',
        lastTrigger: trigger || 'fetch'
    };
}

/**
 * Fetches ETF holdings (from Supabase when available, falling back to local files)
 * and keeps metadata fresh.
 */
async function fetchFreshHoldings({ supabaseAdmin, baseDir = ROOT_DIR, force = false, trigger = 'fetch' } = {}) {
    if (!force && Array.isArray(_memHoldings) && _memHoldings.length > 0 && _memMeta?.lastUpdatedAt) {
        return {
            holdings: _memHoldings,
            meta: { ..._memMeta }
        };
    }

    let holdings = [];
    let source = 'Supabase etf_holdings';

    if (supabaseAdmin) {
        try {
            holdings = await fetchSupabaseHoldings(supabaseAdmin);
        } catch (err) {
            console.warn('[etf-holdings-sync] Supabase fetch failed, falling back to local registry:', err.message);
        }
    }

    if (!holdings || holdings.length === 0) {
        holdings = loadLocalFallbackHoldings(baseDir);
        source = 'Local Factsheet & Holdings Registry';
    } else {
        // Supplement any tickers present in local fallback that aren't in Supabase yet
        const supabaseTickers = new Set(holdings.map(h => String(h?.etf_ticker || '').trim().toUpperCase()));
        const localRows = loadLocalFallbackHoldings(baseDir);
        const extras = localRows.filter(r => !supabaseTickers.has(r.etf_ticker));
        if (extras.length > 0) {
            holdings = holdings.concat(extras);
            source = 'Supabase etf_holdings + Local Factsheet Registry';
        }
    }

    // Enrich rows with per-ticker factsheet as_of_date when missing
    const factsheetMap = loadLocalFactsheetMap(baseDir);
    holdings = holdings.map(row => {
        if (!row) return row;
        if (row.as_of_date || row.quarter_date) return row;
        const tk = String(row.etf_ticker || '').trim().toUpperCase();
        const fInfo = factsheetMap[tk];
        if (fInfo?.asOfDate) {
            return { ...row, as_of_date: fInfo.asOfDate };
        }
        return row;
    });

    _memHoldings = holdings;
    const prevMeta = loadHoldingsMeta(baseDir);

    // On passive GET fetch, preserve previous lastUpdatedAt if already recorded unless force=true
    const shouldStampNow = force || !prevMeta.lastUpdatedAt;
    const computedMeta = buildMetaFromHoldings(holdings, { baseDir, source, trigger });
    const finalMeta = shouldStampNow
        ? saveHoldingsMeta(computedMeta, baseDir)
        : saveHoldingsMeta({
            ...prevMeta,
            holdingsCount: computedMeta.holdingsCount,
            etfCount: computedMeta.etfCount,
            factsheetDatedCount: computedMeta.factsheetDatedCount,
            perTickerDates: computedMeta.perTickerDates,
            holdingsAsOfDate: computedMeta.holdingsAsOfDate || prevMeta.holdingsAsOfDate,
            source: computedMeta.source
        }, baseDir);

    return {
        holdings,
        meta: finalMeta
    };
}

/**
 * Explicit holdings refresh operation (deduplicated if already running).
 */
async function refreshEtfHoldings({ supabaseAdmin, baseDir = ROOT_DIR, trigger = 'manual' } = {}) {
    if (_inFlightRefresh) return _inFlightRefresh;

    _inFlightRefresh = (async () => {
        try {
            const { holdings, meta } = await fetchFreshHoldings({
                supabaseAdmin,
                baseDir,
                force: true,
                trigger
            });
            return {
                success: true,
                holdings,
                meta
            };
        } finally {
            _inFlightRefresh = null;
        }
    })();

    return _inFlightRefresh;
}

function resetHoldingsMemoryCache() {
    _memMeta = null;
    _memHoldings = null;
    _inFlightRefresh = null;
}

module.exports = {
    HOLDINGS_META_FILE,
    formatSastDate,
    loadHoldingsMeta,
    saveHoldingsMeta,
    getHoldingsStatus,
    loadLocalFactsheetMap,
    loadLocalFallbackHoldings,
    fetchFreshHoldings,
    refreshEtfHoldings,
    resetHoldingsMemoryCache
};
