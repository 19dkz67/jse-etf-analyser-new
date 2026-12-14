/**
 * server/lib/jseEtfCatalogSync.js
 * Automated South African JSE ETF & AMETF Catalog Discovery & Sync Engine
 *
 * Keeps the JSE-listed South African ETF & AMETF universe continuously up to date by:
 * 1. Querying the live JSE ETP universe via TradingView RSA Scanner (excluding ETNs/structured notes).
 * 2. Cross-enriching TER & Fund Size (AUM) from JSECalculator's live SA ETF table when reachable.
 * 3. Verifying newly discovered tickers and suspected delistings against Yahoo Finance `.JO`.
 * 4. Persisting the synced active/delisted catalog atomically to `cached_jse_etf_catalog.json`.
 * 5. Upserting newly listed JSE ETFs/AMETFs into the Supabase `etfs` table automatically.
 *
 * Exposes:
 * - syncJseEtfCatalog({ supabaseAdmin, existingEtfs, force, verifyYahoo })
 * - ensureFreshJseCatalog({ supabaseAdmin, existingEtfs, maxAgeHours })
 * - loadCatalogCache()
 * - getCatalogStatus()
 * - mergeActiveJseCatalog(baseEtfs, options)
 * - isExcludedEtnRecord(record)
 * - inferEtfMetadataFromLiveListing(record)
 */

const fs = require('fs');
const path = require('path');

const ROOT_DIR = path.resolve(__dirname, '..', '..');
const CATALOG_CACHE_FILE = path.join(ROOT_DIR, 'cached_jse_etf_catalog.json');

const TRADINGVIEW_RSA_SCAN_URL = 'https://scanner.tradingview.com/rsa/scan';
const JSECALCULATOR_ETFS_URL = 'https://jsecalculator.co.za/etfs/';
const HTTP_HEADERS = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'
};

// Known corporate-action delistings / amalgamations & non-ETF unit trusts on the JSE
const KNOWN_INACTIVE_OR_NON_ETF = {
    STXID: { status: 'delisted', reason: 'Amalgamated into Satrix SA Inc AMETF (STXSAI) on 2026-07-28', successor: 'STXSAI' },
    RWESG: { status: 'delisted', reason: 'Amalgamated into Reitway Global Property MF Prescient ETF (RWGPR) on 2026-07-31', successor: 'RWGPR' },
    SAIA2: { status: 'non_etf',  reason: 'Satrix ALSI Index Fund Class A2 is an unlisted unit trust, not a JSE ETF', successor: 'STX40' }
};

let _memCache = null;
let _inFlightSync = null;
let _lastSyncAttemptMs = 0;

// ─── ATOMIC FILE PERSISTENCE ─────────────────────────────────────────────────

function loadCatalogCache() {
    if (_memCache) return _memCache;
    try {
        if (fs.existsSync(CATALOG_CACHE_FILE)) {
            const raw = fs.readFileSync(CATALOG_CACHE_FILE, 'utf8');
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed === 'object') {
                _memCache = parsed;
                return _memCache;
            }
        }
    } catch (err) {
        console.warn('[jse-catalog] Could not load cached catalog:', err.message);
    }
    return {
        version: 1,
        lastSyncedAt: null,
        sources: [],
        activeTickers: [],
        discoveredEtfs: {},
        enrichments: {},
        inactiveTickers: { ...KNOWN_INACTIVE_OR_NON_ETF },
        lastDiff: { added: [], updated: [], flaggedInactive: [], totalActive: 0 }
    };
}

function saveCatalogCache(cacheObj) {
    _memCache = cacheObj;
    try {
        const tmp = `${CATALOG_CACHE_FILE}.${process.pid}.${Date.now()}.tmp`;
        fs.writeFileSync(tmp, JSON.stringify(cacheObj, null, 2), 'utf8');
        try {
            fs.renameSync(tmp, CATALOG_CACHE_FILE);
        } catch (_) {
            fs.copyFileSync(tmp, CATALOG_CACHE_FILE);
            try { fs.unlinkSync(tmp); } catch (__) {}
        }
    } catch (err) {
        console.warn('[jse-catalog] Could not write catalog cache:', err.message);
    }
}

// ─── CLASSIFICATION & FILTERING HELPERS ──────────────────────────────────────

/**
 * Distinguishes single-stock / currency / structured Exchange Traded Notes (ETNs)
 * from genuine JSE-listed ETFs and Actively Managed ETFs (AMETFs).
 */
function isExcludedEtnRecord(rec) {
    const tk = String(rec?.ticker || '').toUpperCase().trim();
    const desc = String(rec?.description || rec?.name || '').toLowerCase();
    if (!tk) return true;
    // FNB / FirstRand single-stock ETNs end in ETNC or ETNQ
    if (/ETN[CQ]?$/i.test(tk)) return true;
    // Explicit ETN / Structured note keywords
    if (/\betn\b|exchange traded note|structured instrument|underlying tracker|note portfolio|\bubs ag\b|firstrand bank ltd\b|firstrand bank limited/i.test(desc)) {
        return true;
    }
    // Known JSE Currency & Commodity ETNs (not CISCA ETFs)
    if (['NEWEUR', 'NEWGBP', 'NEWUSD', 'NEWPLT', 'FNBGEG', 'FNBGSE'].includes(tk)) {
        return true;
    }
    return false;
}

function cleanListingName(rawName, ticker) {
    let name = String(rawName || ticker || '').trim();
    name = name
        .replace(/\s*\(\s*\)\s*$/g, '')
        .replace(/\s+Units\s+A\s+ZAR$/i, '')
        .replace(/\s+Units\s+ZAR$/i, '')
        .replace(/\s+AccumZAR$/i, '')
        .replace(/Actively Managed ETF/gi, 'AMETF')
        .replace(/\s+/g, ' ')
        .trim();
    return name || ticker;
}

function inferIssuer(ticker, desc) {
    const tk = String(ticker || '').toUpperCase();
    const d = String(desc || '').toLowerCase();
    if (d.includes('ninety one') || tk.startsWith('91')) return 'Ninety One';
    if (d.includes('alexander forbes') || tk.startsWith('AFX')) return 'Alexander Forbes';
    if (d.includes('satrix') || tk.startsWith('STX')) return 'Satrix';
    if (d.includes('sygnia') || tk.startsWith('SYG')) return 'Sygnia';
    if (d.includes('1nvest') || tk.startsWith('ETF')) return '1nvest';
    if (d.includes('10x') || d.includes('coreshares') || tk.startsWith('10X') || tk.startsWith('CS') || tk.startsWith('CTOP')) return '10X';
    if (d.includes('fnb') || tk.startsWith('FNB')) return 'FNB';
    if (d.includes('27four') || tk.startsWith('27')) return '27four';
    if (d.includes('allan gray') || tk.startsWith('AG')) return 'Allan Gray';
    if (d.includes('anchor') || tk.startsWith('AWW')) return 'Anchor';
    if (d.includes('benguela') || tk.startsWith('BGF')) return 'Benguela';
    if (d.includes('mitonoptimal') || tk.startsWith('MITON')) return 'MitonOptimal';
    if (d.includes('oribi') || tk.startsWith('ORBT')) return 'Oribi';
    if (d.includes('pwm') || tk.startsWith('PWM')) return 'PWM';
    if (d.includes('squirrel') || tk.startsWith('SQRL')) return 'EasyETFs';
    if (d.includes('easyetfs') || tk.startsWith('EASY')) return 'EasyETFs';
    if (d.includes('reitway') || tk.startsWith('RW')) return 'Reitway';
    if (d.includes('absa') || d.includes('newgold') || d.includes('newfunds') || tk.startsWith('GLD') || tk.startsWith('NF')) return 'Absa';
    if (d.includes('prescient')) return 'Prescient';
    if (d.includes('stanlib')) return 'Stanlib';
    if (d.includes('ashburton')) return 'Ashburton';
    return 'JSE';
}

function inferAssetClassAndRisk(ticker, desc) {
    const tk = String(ticker || '').toUpperCase();
    const d = String(desc || '').toLowerCase();

    if (/gold|platinum|palladium|rhodium|silver|commodit|bullion/i.test(d) || /GLD|PLT|PLD|RHO/.test(tk)) {
        return { assetClass: 'Commodities', risk: 'Medium', payoutFreq: 'None', payoutMonths: 'N/A' };
    }
    if (/bond|income|interest|fixed|money market|cash|govi|ilb|traci|yield|credit|debt/i.test(d) || /GVI|ILB|BND|TRA|INC|EXI/.test(tk)) {
        return { assetClass: 'Fixed Income', risk: 'Low', payoutFreq: 'Quarterly', payoutMonths: 'Mar, Jun, Sep, Dec' };
    }
    if (/property|reit|real estate/i.test(d) || /PRO|PROP|REIT|RW/.test(tk)) {
        return { assetClass: 'Real Estate', risk: 'Medium', payoutFreq: 'Quarterly', payoutMonths: 'Mar, Jun, Sep, Dec' };
    }
    if (/global|worldwide|world|international|s&p 500|nasdaq|msci|us |usa|europe|uk |japan|china|emerging|ai revolution|offshore/i.test(d) || /GEQ|WDM|500|NDQ|EMG|GLP|FLX|WW|AI/.test(tk)) {
        const isBalanced = /balanced|flexible|multi-asset/i.test(d);
        return { assetClass: 'Global Equity', risk: isBalanced ? 'Medium' : 'High', payoutFreq: 'Semi-Annual', payoutMonths: 'Jun, Dec' };
    }
    if (/balanced|protected|multi-asset/i.test(d)) {
        return { assetClass: 'SA Equity', risk: 'Medium', payoutFreq: 'Quarterly', payoutMonths: 'Mar, Jun, Sep, Dec' };
    }
    return { assetClass: 'SA Equity', risk: 'High', payoutFreq: 'Quarterly', payoutMonths: 'Mar, Jun, Sep, Dec' };
}

/**
 * Converts a live TradingView / JSE listing record into a normalized ETF catalog entry
 * matching both `data.js` and the Supabase `etfs` schema.
 */
function inferEtfMetadataFromLiveListing(rec, enrichment = null) {
    const ticker = String(rec.ticker || '').toUpperCase().trim();
    const rawDesc = String(rec.description || rec.name || ticker);
    const name = cleanListingName(rawDesc, ticker);
    const issuer = inferIssuer(ticker, rawDesc);
    const { assetClass, risk, payoutFreq, payoutMonths } = inferAssetClassAndRisk(ticker, rawDesc);
    const isAmetf = /actively managed|\bametf\b/i.test(rawDesc);

    // TradingView JSE close prices are quoted in ZAc (South African cents) -> convert to ZAR
    const rawClose = Number(rec.close);
    const priceZar = Number.isFinite(rawClose) && rawClose > 0 ? Number((rawClose / 100).toFixed(2)) : null;

    // Expense ratio (TER)
    const rawTer = enrichment?.ter ?? (Number.isFinite(Number(rec.ter)) && Number(rec.ter) > 0 ? Number(rec.ter) : null);
    const ter = rawTer !== null
        ? Number((rawTer <= 0.05 ? rawTer * 100 : rawTer).toFixed(2))
        : (isAmetf ? 0.65 : (assetClass === 'Fixed Income' ? 0.25 : 0.35));

    // Dividend yield
    const rawYield = Number.isFinite(Number(rec.dividendYield)) && Number(rec.dividendYield) >= 0 ? Number(rec.dividendYield) : null;
    const yieldPct = rawYield !== null
        ? Number(rawYield.toFixed(2))
        : (assetClass === 'Fixed Income' ? 8.2 : (assetClass === 'Commodities' ? 0.0 : (assetClass === 'Global Equity' ? 1.2 : 3.0)));

    // AUM in ZAR Millions
    const aumZarMillions = enrichment?.aumZarMillions ?? (
        Number.isFinite(Number(rec.aum)) && Number(rec.aum) > 0
            ? Number((Number(rec.aum) / 1e6).toFixed(1))
            : null
    );

    const volume = Number.isFinite(Number(rec.volume)) ? Math.round(Number(rec.volume)) : 0;
    const dailyVolumeZar = (priceZar && volume > 0) ? Math.round(priceZar * volume) : 0;

    return {
        ticker,
        name,
        issuer,
        assetClass,
        asset_class: assetClass,
        risk,
        ter,
        yield: yieldPct,
        dividend_yield: yieldPct,
        price: priceZar,
        latestPrice: priceZar,
        volume,
        dailyVolumeZar,
        aumZarMillions,
        aum: aumZarMillions,
        inception: rec.inceptionDate || new Date().toISOString().slice(0, 10),
        payoutFrequency: payoutFreq,
        payout_frequency: payoutFreq,
        payoutMonths,
        payout_months: payoutMonths,
        description: `${name} (${ticker}) — ${isAmetf ? 'Actively Managed ETF (AMETF)' : 'Exchange Traded Fund (ETF)'} listed on the Johannesburg Stock Exchange (JSE), managed by ${issuer}. Auto-synced from live JSE market listings.`,
        listing_status: 'active',
        autoDiscovered: true,
        discoveredAt: new Date().toISOString(),
        dataSource: 'JSE Live Catalog Sync (TradingView JSE + Yahoo Finance .JO)'
    };
}

// ─── LIVE SOURCE FETCHERS ────────────────────────────────────────────────────

async function fetchTradingViewJseEtfs() {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 15000);
    try {
        const res = await fetch(TRADINGVIEW_RSA_SCAN_URL, {
            method: 'POST',
            headers: { ...HTTP_HEADERS, 'Content-Type': 'application/json' },
            body: JSON.stringify({
                filter: [{ left: 'type', operation: 'equal', right: 'fund' }],
                options: { lang: 'en' },
                markets: ['rsa'],
                symbols: { query: { types: ['fund'] }, tickers: [] },
                columns: [
                    'name', 'description', 'type', 'subtype', 'close', 'volume',
                    'expense_ratio', 'aum', 'dividend_yield_recent',
                    'Perf.1M', 'Perf.3M', 'Perf.6M', 'Perf.YTD', 'Perf.Y', 'Perf.3Y', 'Perf.5Y', 'exchange'
                ],
                sort: { sortBy: 'name', sortOrder: 'asc' },
                range: [0, 500]
            }),
            signal: ctrl.signal
        });
        clearTimeout(timer);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = await res.json();
        const rows = Array.isArray(json?.data) ? json.data : [];

        const activeEtfs = [];
        for (const row of rows) {
            const d = Array.isArray(row?.d) ? row.d : [];
            const [name, description, type, subtype, close, volume, ter, aum, dividendYield, p1m, p3m, p6m, pytd, p1y, p3y, p5y, exchange] = d;
            if (exchange !== 'JSE') continue;
            const rec = {
                ticker: String(name || '').toUpperCase().trim(),
                description: String(description || ''),
                type,
                subtype,
                close,
                volume,
                ter,
                aum,
                dividendYield,
                r30: p1m,
                r90: p3m,
                r180: p6m,
                rYtd: pytd,
                r250: p1y,
                r750: p3y,
                r1250: p5y
            };
            if (!isExcludedEtnRecord(rec)) {
                activeEtfs.push(rec);
            }
        }
        return activeEtfs;
    } catch (err) {
        clearTimeout(timer);
        console.warn('[jse-catalog] TradingView JSE fetch failed:', err.message);
        return [];
    }
}

async function fetchJseCalculatorEnrichments() {
    const map = {};
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 10000);
    try {
        const res = await fetch(JSECALCULATOR_ETFS_URL, { headers: HTTP_HEADERS, signal: ctrl.signal });
        clearTimeout(timer);
        if (!res.ok) return map;
        const html = await res.text();
        const rows = html.match(/<tr[\s\S]*?<\/tr>/gi) || [];
        for (const r of rows) {
            const tds = [...r.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map(m =>
                m[1].replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&ndash;/g, '-').replace(/\s+/g, ' ').trim()
            );
            if (tds.length < 7) continue;
            const paren = tds[0].match(/\(([A-Z0-9]{2,10})\)\s*$/);
            if (!paren) continue;
            const ticker = paren[1].toUpperCase();
            // Parse size e.g. R2.8bn or R757m
            let aumZarMillions = null;
            const bnMatch = tds[5].match(/R\s*([\d.,]+)\s*bn/i);
            const mMatch = tds[5].match(/R\s*([\d.,]+)\s*m/i);
            if (bnMatch) aumZarMillions = Number((parseFloat(bnMatch[1].replace(',', '.')) * 1000).toFixed(1));
            else if (mMatch) aumZarMillions = Number(parseFloat(mMatch[1].replace(',', '.')).toFixed(1));
            // Parse fee e.g. 0,25%
            let ter = null;
            const feeMatch = tds[6].match(/([\d.,]+)\s*%/);
            if (feeMatch) ter = Number(parseFloat(feeMatch[1].replace(',', '.')).toFixed(2));
            map[ticker] = { aumZarMillions, ter };
        }
    } catch (_) {
        clearTimeout(timer);
    }
    return map;
}

async function verifyYahooJseTicker(ticker) {
    const tk = String(ticker || '').toUpperCase().trim();
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 7000);
    try {
        const res = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(tk)}.JO?range=1mo&interval=1d`, {
            headers: HTTP_HEADERS,
            signal: ctrl.signal
        });
        clearTimeout(timer);
        if (!res.ok) return { active: false, status: res.status };
        const json = await res.json();
        const result = json?.chart?.result?.[0];
        const meta = result?.meta;
        if (!meta) return { active: false, status: 404 };
        const firstTradeEpoch = Number(meta.firstTradeDate);
        const inceptionDate = Number.isFinite(firstTradeEpoch) && firstTradeEpoch > 0
            ? new Date(firstTradeEpoch * 1000).toISOString().slice(0, 10)
            : null;
        return {
            active: true,
            exchange: meta.exchangeName || 'JNB',
            currency: meta.currency || 'ZAc',
            regularMarketPrice: meta.regularMarketPrice,
            shortName: meta.shortName || meta.longName || null,
            inceptionDate
        };
    } catch (err) {
        clearTimeout(timer);
        return { active: null, error: err.message }; // network error -> inconclusive
    }
}

// ─── MAIN SYNC ORCHESTRATOR ──────────────────────────────────────────────────

/**
 * Runs a full live JSE ETF & AMETF catalog discovery and sync.
 */
async function syncJseEtfCatalog({ supabaseAdmin = null, existingEtfs = [], force = false, verifyYahoo = true } = {}) {
    if (_inFlightSync) return _inFlightSync;

    const existingCache = loadCatalogCache();
    const nowMs = Date.now();
    if (!force && existingCache.lastSyncedAt && (nowMs - Date.parse(existingCache.lastSyncedAt)) < 15 * 60 * 1000) {
        return { skipped: true, reason: 'recently_synced', status: getCatalogStatus() };
    }

    _lastSyncAttemptMs = nowMs;
    _inFlightSync = (async () => {
        const sourcesUsed = [];
        const [tvEtfs, jseCalcMap] = await Promise.all([
            fetchTradingViewJseEtfs(),
            fetchJseCalculatorEnrichments()
        ]);

        if (tvEtfs.length > 0) sourcesUsed.push('TradingView JSE Live Listings');
        if (Object.keys(jseCalcMap).length > 0) sourcesUsed.push('JSECalculator SA ETF Survey');

        if (tvEtfs.length === 0) {
            return {
                success: false,
                error: 'No live JSE ETF listings returned from upstream sources',
                status: getCatalogStatus()
            };
        }

        const existingMap = new Map();
        (existingEtfs || []).forEach(e => {
            if (e && e.ticker) existingMap.set(String(e.ticker).toUpperCase(), e);
        });

        const discoveredEtfs = { ...(existingCache.discoveredEtfs || {}) };
        const enrichments = { ...(existingCache.enrichments || {}) };
        const inactiveTickers = { ...KNOWN_INACTIVE_OR_NON_ETF, ...(existingCache.inactiveTickers || {}) };

        const liveSet = new Set();
        const added = [];
        const updated = [];

        for (const rec of tvEtfs) {
            const tk = rec.ticker;
            liveSet.add(tk);

            // If previously flagged inactive but now trading live on JSE, restore it
            if (inactiveTickers[tk] && !KNOWN_INACTIVE_OR_NON_ETF[tk]) {
                delete inactiveTickers[tk];
            }

            const jc = jseCalcMap[tk] || null;
            const livePriceZar = Number.isFinite(Number(rec.close)) && Number(rec.close) > 0
                ? Number((Number(rec.close) / 100).toFixed(2))
                : null;
            const liveAumM = jc?.aumZarMillions ?? (Number.isFinite(Number(rec.aum)) && Number(rec.aum) > 0 ? Number((Number(rec.aum) / 1e6).toFixed(1)) : null);
            const liveTer = jc?.ter ?? (Number.isFinite(Number(rec.ter)) && Number(rec.ter) > 0 ? Number(rec.ter) : null);

            enrichments[tk] = {
                ...(enrichments[tk] || {}),
                price: livePriceZar ?? enrichments[tk]?.price ?? null,
                volume: Number.isFinite(Number(rec.volume)) ? Math.round(Number(rec.volume)) : (enrichments[tk]?.volume ?? 0),
                aumZarMillions: liveAumM ?? enrichments[tk]?.aumZarMillions ?? null,
                ter: liveTer ?? enrichments[tk]?.ter ?? null,
                r30: Number.isFinite(Number(rec.r30)) ? Number(Number(rec.r30).toFixed(2)) : (enrichments[tk]?.r30 ?? null),
                r90: Number.isFinite(Number(rec.r90)) ? Number(Number(rec.r90).toFixed(2)) : (enrichments[tk]?.r90 ?? null),
                r180: Number.isFinite(Number(rec.r180)) ? Number(Number(rec.r180).toFixed(2)) : (enrichments[tk]?.r180 ?? null),
                rYtd: Number.isFinite(Number(rec.rYtd)) ? Number(Number(rec.rYtd).toFixed(2)) : (enrichments[tk]?.rYtd ?? null),
                r250: Number.isFinite(Number(rec.r250)) ? Number(Number(rec.r250).toFixed(2)) : (enrichments[tk]?.r250 ?? null),
                updatedAt: new Date().toISOString()
            };

            if (!existingMap.has(tk)) {
                let yahooMeta = null;
                if (verifyYahoo) {
                    yahooMeta = await verifyYahooJseTicker(tk);
                }
                const entry = inferEtfMetadataFromLiveListing(
                    { ...rec, inceptionDate: yahooMeta?.inceptionDate || null },
                    jc
                );
                discoveredEtfs[tk] = entry;
                added.push(tk);
            } else {
                updated.push(tk);
            }
        }

        // Check existing tickers missing from live JSE list for confirmed delisting via Yahoo .JO
        const flaggedInactive = [];
        for (const [tk] of existingMap.entries()) {
            if (liveSet.has(tk)) continue;
            if (KNOWN_INACTIVE_OR_NON_ETF[tk]) {
                inactiveTickers[tk] = KNOWN_INACTIVE_OR_NON_ETF[tk];
                flaggedInactive.push(tk);
                continue;
            }
            if (verifyYahoo) {
                const check = await verifyYahooJseTicker(tk);
                if (check.active === false) {
                    inactiveTickers[tk] = {
                        status: 'delisted',
                        reason: 'Absent from live JSE listings and returned 404/delisted on Yahoo Finance .JO',
                        detectedAt: new Date().toISOString()
                    };
                    flaggedInactive.push(tk);
                }
            }
        }

        // Upsert newly discovered ETFs into Supabase `etfs` table when admin client is available
        let supabaseUpserted = 0;
        if (supabaseAdmin && added.length > 0) {
            try {
                const rowsToUpsert = added.map(tk => {
                    const e = discoveredEtfs[tk];
                    return {
                        ticker: e.ticker,
                        name: e.name,
                        issuer: e.issuer,
                        asset_class: e.assetClass,
                        risk: e.risk,
                        ter: e.ter,
                        yield: e.yield,
                        inception: e.inception,
                        description: e.description,
                        payout_frequency: e.payoutFrequency,
                        payout_months: e.payoutMonths
                    };
                });
                const { error } = await supabaseAdmin.from('etfs').upsert(rowsToUpsert, { onConflict: 'ticker' });
                if (error) {
                    console.warn('[jse-catalog] Supabase upsert notice:', error.message);
                } else {
                    supabaseUpserted = rowsToUpsert.length;
                }
            } catch (dbErr) {
                console.warn('[jse-catalog] Supabase upsert error:', dbErr.message);
            }
        }

        const syncedAt = new Date().toISOString();
        const nextCache = {
            version: 1,
            lastSyncedAt: syncedAt,
            sources: sourcesUsed,
            activeTickers: Array.from(liveSet).sort(),
            discoveredEtfs,
            enrichments,
            inactiveTickers,
            lastDiff: {
                added,
                updatedCount: updated.length,
                flaggedInactive,
                supabaseUpserted,
                totalActive: liveSet.size
            }
        };
        saveCatalogCache(nextCache);

        console.log(
            `[jse-catalog] ✅ Synced JSE ETF universe: ${liveSet.size} active JSE ETFs/AMETFs ` +
            `(+${added.length} newly discovered, ${flaggedInactive.length} delisted/non-ETF flagged, ${supabaseUpserted} upserted to Supabase).`
        );

        return {
            success: true,
            lastSyncedAt: syncedAt,
            sources: sourcesUsed,
            added,
            flaggedInactive,
            supabaseUpserted,
            totalActive: liveSet.size
        };
    })().finally(() => {
        _inFlightSync = null;
    });

    return _inFlightSync;
}

/**
 * Automatic staleness guard — syncs automatically if cache is missing or older than maxAgeHours.
 */
async function ensureFreshJseCatalog({ supabaseAdmin = null, existingEtfs = [], maxAgeHours = 24 } = {}) {
    const cache = loadCatalogCache();
    const ageMs = cache.lastSyncedAt ? (Date.now() - Date.parse(cache.lastSyncedAt)) : Infinity;
    if (ageMs >= maxAgeHours * 3600 * 1000 || Object.keys(cache.discoveredEtfs || {}).length === 0) {
        return syncJseEtfCatalog({ supabaseAdmin, existingEtfs, force: true, verifyYahoo: true });
    }
    return { skipped: true, reason: 'fresh', status: getCatalogStatus() };
}

/**
 * Merges base ETF catalog (Supabase or data.js) with auto-discovered JSE ETFs,
 * applies live AUM/TER/price enrichments, and filters out confirmed delisted/non-ETF tickers
 * unless `includeInactive: true` is requested.
 */
function mergeActiveJseCatalog(baseEtfs = [], { includeInactive = false } = {}) {
    const cache = loadCatalogCache();
    const discovered = cache.discoveredEtfs || {};
    const enrichments = cache.enrichments || {};
    const inactive = { ...KNOWN_INACTIVE_OR_NON_ETF, ...(cache.inactiveTickers || {}) };

    const byTicker = new Map();

    // 1. Seed with existing base ETFs
    (baseEtfs || []).forEach(raw => {
        if (!raw || !raw.ticker) return;
        const tk = String(raw.ticker).toUpperCase().trim();
        const inactiveMeta = inactive[tk];
        if (inactiveMeta && !includeInactive) return;

        const enr = enrichments[tk];
        const merged = {
            ...raw,
            ticker: tk,
            name: String(raw.name || tk).replace(/\s*\(\s*\)\s*$/g, '').trim(),
            listing_status: inactiveMeta ? inactiveMeta.status : 'active'
        };
        if (enr) {
            if ((!merged.price || merged.price <= 0) && enr.price > 0) {
                merged.price = enr.price;
                merged.latestPrice = enr.price;
            }
            if ((!merged.aumZarMillions && !merged.aum) && enr.aumZarMillions > 0) {
                merged.aumZarMillions = enr.aumZarMillions;
                merged.aum = enr.aumZarMillions;
            }
            if ((!merged.ter || Number(merged.ter) <= 0) && enr.ter > 0) {
                merged.ter = enr.ter;
            }
            if ((!merged.volume || merged.volume <= 0) && enr.volume > 0) {
                merged.volume = enr.volume;
            }
            if ((merged.r250 === undefined || merged.r250 === null) && enr.r250 !== null && enr.r250 !== undefined) {
                merged.r250 = enr.r250;
            }
            if ((merged.rYtd === undefined || merged.rYtd === null) && enr.rYtd !== null && enr.rYtd !== undefined) {
                merged.rYtd = enr.rYtd;
            }
        }
        byTicker.set(tk, merged);
    });

    // 2. Append any newly discovered active JSE ETFs/AMETFs not yet in base list
    Object.values(discovered).forEach(item => {
        if (!item || !item.ticker) return;
        const tk = String(item.ticker).toUpperCase().trim();
        if (inactive[tk] && !includeInactive) return;
        if (!byTicker.has(tk)) {
            byTicker.set(tk, { ...item, ticker: tk, listing_status: 'active' });
        }
    });

    return Array.from(byTicker.values()).sort((a, b) => a.ticker.localeCompare(b.ticker));
}

function getCatalogStatus() {
    const cache = loadCatalogCache();
    const inactiveMap = { ...KNOWN_INACTIVE_OR_NON_ETF, ...(cache.inactiveTickers || {}) };
    return {
        lastSyncedAt: cache.lastSyncedAt,
        sources: cache.sources || [],
        activeCount: Array.isArray(cache.activeTickers) ? cache.activeTickers.length : 0,
        newlyDiscoveredCount: Object.keys(cache.discoveredEtfs || {}).length,
        newlyDiscoveredTickers: Object.keys(cache.discoveredEtfs || {}).sort(),
        inactiveCount: Object.keys(inactiveMap).length,
        inactiveTickers: inactiveMap,
        lastDiff: cache.lastDiff || { added: [], flaggedInactive: [], totalActive: 0 }
    };
}

module.exports = {
    CATALOG_CACHE_FILE,
    KNOWN_INACTIVE_OR_NON_ETF,
    isExcludedEtnRecord,
    inferEtfMetadataFromLiveListing,
    loadCatalogCache,
    saveCatalogCache,
    syncJseEtfCatalog,
    ensureFreshJseCatalog,
    mergeActiveJseCatalog,
    getCatalogStatus
};
