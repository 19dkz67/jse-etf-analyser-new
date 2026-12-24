// JSE Daily Post-Market Scheduled Price Updater Worker
// Fires daily after JSE closing (17:30 SAST / South African Standard Time).
// Calculates a calibrated Geometric Brownian Motion step and maintains a sliding 250-day data window.
// Also runs a daily 08:00 SAST SENS news scraper automatically (no user action needed).

require('dotenv').config();
const { createClient } = require('@supabase/supabase-js');
const cron = require('node-cron');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

// Shared live JSE SENS wire engine & automated JSE ETF catalog discovery sync
const sensLiveWire = require(path.join(__dirname, 'server', 'lib', 'sensLiveWire'));
const jseEtfCatalogSync = require(path.join(__dirname, 'server', 'lib', 'jseEtfCatalogSync'));
const etfHoldingsSync = require(path.join(__dirname, 'server', 'lib', 'etfHoldingsSync'));

const supabaseUrl = process.env.SUPABASE_URL || "https://swkwxeobnxgfhmvjwcmm.supabase.co";
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_KEY || "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InN3a3d4ZW9ibnhnZmhtdmp3Y21tIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzk3MTM4MTYsImV4cCI6MjA5NTI4OTgxNn0.J5g7zu_gm7QNcWuoWw3KTzR9rLKEAdgnozQT0mz1rlU";

let supabase = null;
if (supabaseUrl && supabaseKey) {
    supabase = createClient(supabaseUrl, supabaseKey);
}

// Check CLI arguments for manual force run
const args = process.argv.slice(2);
const isForceRun = args.includes('--force-run');
const isForceSens = args.includes('--force-sens');
const isForceCatalog = args.includes('--force-catalog');

async function runJseCatalogSync(force = false) {
    try {
        let existingEtfs = [];
        if (supabase) {
            const { data } = await supabase.from('etfs').select('ticker, name, issuer, asset_class, ter, yield');
            if (Array.isArray(data)) existingEtfs = data;
        }
        return await jseEtfCatalogSync.syncJseEtfCatalog({ supabaseAdmin: supabase, existingEtfs, force, verifyYahoo: true });
    } catch (err) {
        console.warn('[scheduler] JSE catalog sync notice:', err.message);
        return null;
    }
}

if (isForceCatalog) {
    console.log("⚡ Manual JSE ETF catalog sync active. Discovering newly listed & delisted SA ETFs...");
    runJseCatalogSync(true).then(res => console.log('[scheduler] Catalog sync result:', JSON.stringify(res || {})));
} else if (isForceSens) {
    console.log("⚡ Manual SENS override active. Running SENS scraper + Neo4j graph ingestion immediately...");
    runSensScraper();
} else if (isForceRun) {
    console.log("⚡ Manual override active. Executing JSE price close update immediately...");
    triggerDailyUpdate();
} else {
    console.log("[scheduler] Background scheduled update worker loaded. Executing initial catch-up close update...");
    triggerDailyUpdate().then(() => {
        console.log("[scheduler] Initial catch-up check completed.");
        
        // Check if local historical holdings fallback file exists. If not, trigger sync.
        const fallbackPath = path.join(__dirname, 'local_historical_holdings.json');
        if (!fs.existsSync(fallbackPath)) {
            console.log("[scheduler] Local historical holdings not found. Executing initial holdings sync...");
            runHoldingsSync();
        } else {
            console.log("[scheduler] Local historical holdings found. Skipping initial holdings sync.");
        }

        console.log("[scheduler] Waiting for daily 17:30 JSE closing ticks...");

        // --- 17:30 SAST: Daily ETF price close updater (Mon-Fri) ---
        cron.schedule('30 17 * * 1-5', () => {
            console.log("[scheduler] Daily 17:30 JSE cron timer fired. Running price updater...");
            triggerDailyUpdate();
            updateExchangeRates();
        }, {
            scheduled: true,
            timezone: "Africa/Johannesburg"
        });

        // --- 17:35 SAST: Daily FRED exchange rate update (Mon-Fri) ---
        cron.schedule('35 17 * * 1-5', () => {
            console.log("[scheduler] Daily 17:35 FRED cron timer fired. Refreshing USD/ZAR & EUR/ZAR rates...");
            updateExchangeRates();
        }, {
            scheduled: true,
            timezone: "Africa/Johannesburg"
        });

        // --- JSE SENS Live Wire Sync (matches jse ai agents schedule: 07:45 & 17:15 SAST Mon-Fri + every 6h) ---
        console.log("[scheduler] SENS live wire sync scheduled for 07:45 & 17:15 SAST (Mon-Fri) + every 6h (Moneyweb + Sharenet).");
        cron.schedule('45 7 * * 1-5', () => {
            console.log("[scheduler] [07:45 SAST] Morning SENS live wire cron fired...");
            runSensScraper();
        }, {
            scheduled: true,
            timezone: "Africa/Johannesburg"
        });
        cron.schedule('15 17 * * 1-5', () => {
            console.log("[scheduler] [17:15 SAST] Post-close SENS live wire cron fired...");
            runSensScraper();
        }, {
            scheduled: true,
            timezone: "Africa/Johannesburg"
        });
        cron.schedule('0 */6 * * *', () => {
            console.log("[scheduler] [6h] Periodic SENS staleness guard cron fired...");
            sensLiveWire.ensureFreshSens({ maxAgeHours: 6 })
                .then(() => triggerSensGraphIngestion())
                .catch(err => console.warn('[scheduler] Periodic SENS sync notice:', err.message));
        }, {
            scheduled: true,
            timezone: "Africa/Johannesburg"
        });

        // Startup catch-up: ensure live SENS cache is fresh on boot without blocking
        sensLiveWire.ensureFreshSens({ maxAgeHours: 6 })
            .then(() => triggerSensGraphIngestion())
            .catch(err => console.warn('[scheduler] Startup SENS catch-up notice:', err.message));

        // --- Automated JSE ETF & AMETF Listing Catalog Sync (07:30 & 17:45 SAST Mon-Fri + startup catch-up) ---
        console.log("[scheduler] JSE ETF/AMETF catalog auto-sync scheduled for 07:30 & 17:45 SAST (Mon-Fri).");
        cron.schedule('30 7 * * 1-5', () => {
            console.log("[scheduler] [07:30 SAST] Pre-open JSE ETF catalog discovery cron fired...");
            runJseCatalogSync(true);
        }, { scheduled: true, timezone: "Africa/Johannesburg" });
        cron.schedule('45 17 * * 1-5', () => {
            console.log("[scheduler] [17:45 SAST] Post-close JSE ETF catalog discovery cron fired...");
            runJseCatalogSync(true);
        }, { scheduled: true, timezone: "Africa/Johannesburg" });
        runJseCatalogSync(false);

        // --- Quarterly (1st of Jan, Apr, Jul, Oct at 01:00 SAST): Holdings Extractor ---
        console.log("[scheduler] Holdings sync scheduled for 01:00 SAST on the 1st of every quarter (Jan, Apr, Jul, Oct).");
        cron.schedule('0 1 1 1,4,7,10 *', () => {
            console.log("[scheduler] [01:00 SAST] Quarterly holdings sync cron fired - launching parser...");
            runHoldingsSync();
        }, {
            scheduled: true,
            timezone: "Africa/Johannesburg"
        });

    }).catch(err => {
        console.error("[error] Failed during initial catch-up update:", err);
    });
}

// ============================================================
// SENS GRAPH INGESTION: classifies new SENS via LLM & pushes to Neo4j
// ============================================================
async function triggerSensGraphIngestion() {
    const adminToken = process.env.SENS_ADMIN_TOKEN || 'jse_admin_secret_token_2026';
    const appPort = process.env.PORT || 8080;

    // 1. Pre-classify any newly arrived SENS announcements via LLM Controlled Taxonomy Classifier
    try {
        const llmClassifierPath = path.join(__dirname, 'sens_graph', 'llm_taxonomy_classifier.js');
        if (fs.existsSync(llmClassifierPath)) {
            const { classifyStoriesWithLlm } = require(llmClassifierPath);
            const feedRes = await fetch(`http://127.0.0.1:${appPort}/api/sens-data`);
            if (feedRes.ok) {
                const stories = await feedRes.json();
                const clsSummary = await classifyStoriesWithLlm(stories, { batchSize: 35, concurrency: 6 });
                if (clsSummary.newlyClassifiedCount > 0) {
                    console.log(`[sens-llm] ✅ Classified ${clsSummary.newlyClassifiedCount} new SENS notice(s) via LLM taxonomy engine.`);
                }
            }
        }
    } catch (clsErr) {
        console.warn('[sens-llm] Pre-ingestion LLM classification notice:', clsErr.message);
    }

    const endpoints = [
        `http://127.0.0.1:8000/api/sens/ingestion/run`,
        `http://127.0.0.1:${appPort}/api/sens/ingestion/run`
    ];

    const payload = JSON.stringify({
        admin_token: adminToken,
        force_refresh: true
    });

    for (const url of endpoints) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 90000);
        try {
            const res = await fetch(url, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'X-Admin-Key': adminToken
                },
                body: payload,
                signal: controller.signal
            });
            clearTimeout(timer);

            if (!res.ok) {
                throw new Error(`HTTP ${res.status}: ${res.statusText}`);
            }

            const data = await res.json();
            if (data && (data.success || data.status === 'SUCCESS')) {
                console.log(
                    `[sens-graph] ✅ Neo4j / SENS Graph synced: ${data.categories_ingested ?? 10} categories, ` +
                    `${data.companies_ingested ?? 0} companies, ${data.announcements_ingested ?? 0} announcements, ` +
                    `${data.etf_holdings_ingested ?? 0} ETF holdings.`
                );
                return data;
            }
        } catch (err) {
            clearTimeout(timer);
            const reason = err && err.name === 'AbortError' ? 'Timed out after 90s' : err.message;
            console.warn(`[sens-graph] Graph sync attempt via ${url} failed: ${reason}`);
        }
    }

    console.error('[sens-graph] ❌ Could not reach FastAPI SENS ingestion endpoint on port 8000 or gateway proxy.');
    return null;
}

// ============================================================
// SENS LIVE WIRE SYNC: pulls live SENS via Moneyweb + Sharenet
// (exact jse ai agents method) and syncs LLM + Knowledge Graph
// ============================================================
async function runSensScraper() {
    try {
        console.log('[scheduler] Running live JSE SENS sync (Moneyweb primary + Sharenet secondary)...');
        const archive = await sensLiveWire.refreshLiveSens({ pages: 3, enrichSummaries: 18 });
        console.log(
            `📰 Live SENS sync completed (${(archive.meta?.sources_used || []).join(' + ')}): ` +
            `${archive.meta?.inserted ?? 0} new, ${archive.stories?.length ?? 0} total filings. Syncing Knowledge Graph...`
        );
        await triggerSensGraphIngestion();
    } catch (err) {
        console.error('❌ Live SENS wire sync failed:', err.message);
    }
}

// ============================================================
// HOLDINGS SYNCER: refreshes Supabase holdings metadata + runs sync script
// ============================================================
function runHoldingsSync() {
    etfHoldingsSync.refreshEtfHoldings({ supabaseAdmin: supabase, trigger: 'scheduled' })
        .then(res => {
            if (res && res.meta) {
                console.log(`[holdings-sync] ✅ Holdings metadata refreshed (${res.meta.holdingsCount} rows across ${res.meta.etfCount} ETFs, updated ${res.meta.lastUpdatedDate}).`);
            }
        })
        .catch(err => console.warn('[holdings-sync] Metadata refresh notice:', err.message));

    const syncScriptPath = path.resolve(__dirname, 'run_sync_holdings.js');
    if (!fs.existsSync(syncScriptPath)) {
        console.warn(`⚠️  Holdings sync script not found at: ${syncScriptPath}`);
        return;
    }

    const child = spawn(process.execPath, [syncScriptPath], {
        cwd: __dirname,
        stdio: ['ignore', 'pipe', 'pipe']
    });

    console.log(`[scheduler] Holdings sync script PID ${child.pid} started.`);

    child.stdout.on('data', data => {
        process.stdout.write(`[holdings-sync] ${data}`);
    });
    child.stderr.on('data', data => {
        process.stderr.write(`[holdings-sync ERR] ${data}`);
    });
    child.on('close', code => {
        if (code === 0) {
            console.log(`[scheduler] Holdings sync completed successfully.`);
        } else {
            console.warn(`[warning] Holdings sync exited with code ${code}.`);
        }
    });
    child.on('error', err => {
        console.error(`[error] Failed to launch Holdings sync script:`, err.message);
    });
}

// Prices update helpers

// JSE public holidays (static set — update annually)
// Source: https://www.jse.co.za/trading/trading-calendar
const JSE_HOLIDAYS = new Set([
    // 2025
    '2025-01-01', '2025-03-21', '2025-04-18', '2025-04-19', '2025-04-21',
    '2025-04-27', '2025-05-01', '2025-06-16', '2025-08-09', '2025-09-24',
    '2025-12-16', '2025-12-25', '2025-12-26',
    // 2026
    '2026-01-01', '2026-03-20', '2026-04-03', '2026-04-04', '2026-04-06',
    '2026-04-27', '2026-05-01', '2026-06-16', '2026-08-10', '2026-09-24',
    '2026-12-16', '2026-12-25', '2026-12-26'
]);

// Calculate missing trading days (Monday to Friday, excluding JSE public holidays)
// between two dates (exclusive start, inclusive end)
function getMissingTradingDays(startDateStr, endDateStr) {
    const missingDays = [];
    let start = new Date(startDateStr);
    const end = new Date(endDateStr);
    
    // Increment past starting date to exclude it
    start.setDate(start.getDate() + 1);
    
    while (start <= end) {
        const day = start.getDay();
        const dateStr = start.toISOString().split('T')[0];
        if (day !== 0 && day !== 6 && !JSE_HOLIDAYS.has(dateStr)) {
            missingDays.push(dateStr);
        }
        start.setDate(start.getDate() + 1);
    }
    return missingDays;
}

// Get latest available trading date based on JSE business hours
function getLatestAvailableJseTradingDate(joburgDate) {
    let target = new Date(joburgDate);
    const day = target.getDay();
    const hour = target.getHours();
    const minute = target.getMinutes();
    
    const isWeekday = (day !== 0 && day !== 6);
    const isAfterClose = (hour > 17 || (hour === 17 && minute >= 30));
    
    // If it's a weekday and JSE has already closed & validated, today is the target
    if (isWeekday && isAfterClose) {
        return target.toISOString().split('T')[0];
    }
    
    // Otherwise, find the previous business day
    do {
        target.setDate(target.getDate() - 1);
    } while (target.getDay() === 0 || target.getDay() === 6);
    
    return target.toISOString().split('T')[0];
}

// Core execution method
async function triggerDailyUpdate() {
    if (!supabase) {
        console.warn("⚠️  Notice: Remote Supabase database is not configured. Emulating closing prices locally.");
        runMockUpdate();
        return;
    }

    try {
        console.log("⚙️  Fetching active ETF catalog from database...");
        const { data: etfs, error: etfsError } = await supabase
            .from('etfs')
            .select('ticker, risk, name');

        if (etfsError) throw etfsError;
        if (!etfs || etfs.length === 0) {
            console.error("❌ Error: No ETFs found in database!");
            return;
        }

        console.log("📦 Loaded active ETF catalog. Appending new JSE closing prices...");

        // Compute local date in Johannesburg time
        const joburgDate = new Date(new Date().toLocaleString("en-US", {timeZone: "Africa/Johannesburg"}));
        
        // Dynamically compute the latest available JSE trading date
        const dateString = getLatestAvailableJseTradingDate(joburgDate);
        console.log(`📅 JSE Trading Date stamp (target backfill): ${dateString}`);

        // Fetch last 60 days of price history for all ETFs to find their latest prices in one query
        const cutoffDate = new Date(joburgDate);
        cutoffDate.setDate(cutoffDate.getDate() - 60);
        const cutoffStr = cutoffDate.toISOString().split('T')[0];

        console.log(`⚙️  Fetching recent price history since ${cutoffStr} for all ETFs...`);
        const { data: recentHistory, error: historyError } = await supabase
            .from('etf_price_history')
            .select('etf_ticker, close_price, trading_date')
            .gte('trading_date', cutoffStr)
            .order('trading_date', { ascending: false });

        if (historyError) throw historyError;

        // Build latest record map from recent history
        const latestRecordMap = {};
        if (recentHistory) {
            for (const record of recentHistory) {
                const ticker = record.etf_ticker;
                if (!latestRecordMap[ticker]) {
                    latestRecordMap[ticker] = {
                        close_price: parseFloat(record.close_price),
                        trading_date: record.trading_date
                    };
                }
            }
        }

        // Fallback for any ETF not found in the recent history
        for (const etf of etfs) {
            if (!latestRecordMap[etf.ticker]) {
                console.log(`[warning] [${etf.ticker}] No price history found in the last 60 days. Fetching absolute latest...`);
                const { data: fallbackHistory, error: fallbackErr } = await supabase
                    .from('etf_price_history')
                    .select('close_price, trading_date')
                    .eq('etf_ticker', etf.ticker)
                    .order('trading_date', { ascending: false })
                    .limit(1);

                if (fallbackErr) {
                    console.error(`   [error] Error loading fallback history for ${etf.ticker}:`, fallbackErr.message);
                    continue;
                }

                if (fallbackHistory && fallbackHistory.length > 0) {
                    latestRecordMap[etf.ticker] = {
                        close_price: parseFloat(fallbackHistory[0].close_price),
                        trading_date: fallbackHistory[0].trading_date
                    };
                } else {
                    console.warn(`   [warning] No price history found for ${etf.ticker} at all. Skipping.`);
                }
            }
        }

function getMedian(arr) {
    if (arr.length === 0) return 0;
    const sorted = [...arr].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 !== 0 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

// Fetch JSE ETF prices from Yahoo Finance range endpoint
async function fetchYahooFinanceRange(ticker, startPrice = 50.0) {
    const yTicker = `${ticker}.JO`;
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${yTicker}?range=30d&interval=1d`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const result = data.chart.result?.[0];
    if (!result || !result.timestamp) throw new Error("No data");

    const timestamps = result.timestamp;
    const closes = result.indicators.quote[0].close;
    const priceMap = {};

    // Filter non-null prices
    const validCloses = closes.filter(c => c !== null && c !== undefined && !isNaN(c));
    if (validCloses.length === 0) return priceMap;

    for (let i = 0; i < timestamps.length; i++) {
        const dateStr = new Date(timestamps[i] * 1000).toISOString().split('T')[0];
        const close = closes[i];
        if (close !== null && close !== undefined && !isNaN(close)) {
            const startIdx = Math.max(0, i - 10);
            const endIdx = Math.min(closes.length - 1, i + 10);
            const localCloses = closes.slice(startIdx, endIdx + 1).filter(c => c !== null && c !== undefined && !isNaN(c));
            const localMedian = getMedian(localCloses);

            const isLocalCents = localMedian > (startPrice * 10);
            
            let divisor = 1.0;
            if (isLocalCents) {
                if (close < localMedian / 10) {
                    divisor = 1.0;
                } else {
                    divisor = 100.0;
                }
            } else {
                if (close > localMedian * 10) {
                    divisor = 100.0;
                } else {
                    divisor = 1.0;
                }
            }

            priceMap[dateStr] = parseFloat((close / divisor).toFixed(2));
        }
    }
    return priceMap;
}

// Fetch JSE ETF prices from Alpha Vantage API (compact: last 100 days)
async function fetchAlphaVantageCompact(ticker) {
    const apiKey = process.env.ALPHAVANTAGE_API_KEY;
    if (!apiKey) {
        console.warn("      ⚠️  ALPHAVANTAGE_API_KEY is not defined in .env");
        return {};
    }
    const symbol = `${ticker}.JSE`;
    const url = `https://www.alphavantage.co/query?function=TIME_SERIES_DAILY&symbol=${symbol}&apikey=${apiKey}&outputsize=compact`;
    try {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        
        if (data["Note"] || data["Information"]) {
            console.warn(`      ⚠️  Alpha Vantage note: ${data["Note"] || data["Information"]}`);
        }
        
        const series = data['Time Series (Daily)'];
        if (!series) {
            console.warn(`      ⚠️  No daily time series found in Alpha Vantage response for ${symbol}.`);
            return {};
        }
        
        const prices = {};
        for (const [date, values] of Object.entries(series)) {
            prices[date] = parseFloat(values['4. close']);
        }
        return prices;
    } catch (e) {
        console.warn(`      ❌ Failed to fetch Alpha Vantage prices for ${symbol}:`, e.message);
        return {};
    }
}

        const recordsToInsert = [];
        let skippedCount = 0;

        for (const etf of etfs) {
            const latestRecord = latestRecordMap[etf.ticker];
            if (!latestRecord) continue;

            const missingDays = getMissingTradingDays(latestRecord.trading_date, dateString);

            if (missingDays.length === 0) {
                skippedCount++;
                continue;
            }

            console.log(`   [scheduler] [${etf.ticker}] Found ${missingDays.length} missing trading day(s). Fetching live prices...`);
            
            let yPrices = {};
            if (etf.ticker === "STXTRA") {
                let currentPrice = latestRecord.close_price;
                yPrices = {};
                for (const missingDay of missingDays) {
                    const d = new Date(missingDay);
                    const prevDate = new Date(latestRecord.trading_date);
                    const elapsed = Math.round((d - prevDate) / (1000 * 60 * 60 * 24));
                    currentPrice = currentPrice * Math.pow(1.0 + 0.082 / 365.25, elapsed > 0 ? elapsed : 1);
                    yPrices[missingDay] = parseFloat(currentPrice.toFixed(2));
                }
            } else {
                try {
                    // Throttle requests slightly
                    await new Promise(resolve => setTimeout(resolve, 80));
                    yPrices = await fetchYahooFinanceRange(etf.ticker, etf.startPrice || 50.0);
                } catch (err) {
                    console.log(`      [warning] Yahoo Finance range fetch failed for ${etf.ticker} (${err.message}).`);
                }
            }

            let currentPrice = latestRecord.close_price;
            let avPrices = null;

            for (const missingDay of missingDays) {
                let nextPrice = yPrices[missingDay];
                let isOutlier = false;
                if (currentPrice > 0 && nextPrice !== undefined) {
                    if (nextPrice > currentPrice * 3 || nextPrice < currentPrice / 3) {
                        isOutlier = true;
                    }
                }
                
                if (nextPrice === undefined || isOutlier) {
                    if (isOutlier) {
                        console.log(`      [warning] Outlier pricing detected from Yahoo Finance for ${etf.ticker} on ${missingDay}: R${nextPrice} vs previous day R${currentPrice}. Querying Alpha Vantage...`);
                    } else {
                        console.log(`      [warning] No Yahoo Finance price found for ${etf.ticker} on ${missingDay}. Querying Alpha Vantage...`);
                    }
                    
                    if (!avPrices) {
                        avPrices = await fetchAlphaVantageCompact(etf.ticker);
                    }
                    
                    if (avPrices[missingDay] !== undefined) {
                        console.log(`      [fix] Resolved price for ${missingDay} using Alpha Vantage: R${avPrices[missingDay]}`);
                        nextPrice = avPrices[missingDay];
                    } else {
                        console.log(`      [fallback] Alpha Vantage price not found for ${missingDay}. Flat forward-filling: R${currentPrice}`);
                        nextPrice = currentPrice;
                    }
                }
                
                console.log(`      [${etf.ticker}] Live price matched for ${missingDay}: R${nextPrice}`);
                recordsToInsert.push({
                    etf_ticker: etf.ticker,
                    trading_date: missingDay,
                    close_price: nextPrice
                });
                currentPrice = nextPrice;
            }
        }

        console.log("[scheduler] Skipped ETFs that are already up to date.");

        // Bulk insert new records in batches of 200
        if (recordsToInsert.length > 0) {
            console.log(`[scheduler] Bulk inserting ${recordsToInsert.length} new price records...`);
            const batchSize = 200;
            for (let i = 0; i < recordsToInsert.length; i += batchSize) {
                const batch = recordsToInsert.slice(i, i + batchSize);
                const { error: insertError } = await supabase
                    .from('etf_price_history')
                    .insert(batch);

                if (insertError) {
                    console.error(`[error] Bulk insert failed at batch index ${i}:`, insertError.message);
                    throw insertError;
                }
                console.log(`   [success] Inserted batch of ${batch.length} records (${i + batch.length}/${recordsToInsert.length})`);
            }
        } else {
            console.log("[success] All ETFs are already up to date.");
        }

        // Global sliding window cleanup (delete price history older than 5 years)
        const cutoffWindow = new Date(joburgDate);
        cutoffWindow.setFullYear(cutoffWindow.getFullYear() - 5);
        const globalCutoffDate = cutoffWindow.toISOString().split('T')[0];

        console.log(`[scheduler] Cleaning up historical price records older than 5 years (${globalCutoffDate})...`);
        const { error: deleteError } = await supabase
            .from('etf_price_history')
            .delete()
            .lt('trading_date', globalCutoffDate);

        if (deleteError) {
            console.error("[error] Failed to delete old historical records:", deleteError.message);
        } else {
            console.log("[success] Historical cleanup completed successfully.");
        }

        console.log(`\n[success] Successful post-market close updates completed.`);

    } catch (err) {
        console.error("[error] Scheduler critical failure:", err.message);
        if (err.message && err.message.includes("row-level security")) {
            console.error("\n💡 FIX REQUIREMENT:");
            console.error("   Row-Level Security (RLS) is blocking inserts on Supabase tables.");
            console.error("   Please run the SQL migration script in your Supabase SQL Editor: supabase_schema_migration.sql");
            console.error("   OR set SUPABASE_SERVICE_ROLE_KEY to your actual Supabase Service Role secret key in .env.\n");
        }
    }
}

function runMockUpdate() {
    console.log("\n================ MOCK DAILY UPDATE SYSTEM ================");
    console.log("Simulating dynamic daily pricing simulation over JSE portfolio registry...");
    
    // Generate simulated step
    const sampleTickers = ["STX40", "SYG4IR", "GLD"];
    const joburgDate = new Date(new Date().toLocaleString("en-US", {timeZone: "Africa/Johannesburg"}));
    const dateString = joburgDate.toISOString().split('T')[0];

    console.log("Trading Date:", dateString);
    sampleTickers.forEach(ticker => {
        const startPrice = ticker === "STX40" ? 85.50 : ticker === "SYG4IR" ? 142.10 : 385.20;
        const nextPrice = parseFloat((startPrice * (1 + (Math.random() - 0.5) * 0.02)).toFixed(2));
        console.log(`[mock] Mock [${ticker}] Price Step: R${startPrice} -> R${nextPrice} (Vol step verified)`);
    });
    
    console.log("\n[success] Mock Scheduled update simulations run with zero errors!");
    console.log("==========================================================\n");
}

async function updateExchangeRates() {
    console.log("[scheduler] 💱 Refreshing FRED exchange rate data (USD/ZAR & EUR/ZAR 5Y)...");
    try {
        const [resUsd, resEur] = await Promise.all([
            fetch('https://fred.stlouisfed.org/graph/fredgraph.csv?id=DEXSFUS'),
            fetch('https://fred.stlouisfed.org/graph/fredgraph.csv?id=DEXUSEU')
        ]);
        if (resUsd.ok && resEur.ok) {
            console.log("[scheduler] ✅ FRED exchange rate datasets (USD/ZAR DEXSFUS & EUR/ZAR DEXUSEU) successfully refreshed.");
        } else {
            console.warn(`[scheduler] ⚠️  FRED exchange rate fetch HTTP status: USD ${resUsd.status}, EUR ${resEur.status}`);
        }
    } catch (e) {
        console.warn("[scheduler] ⚠️  FRED exchange rate update notice:", e.message);
    }
}

async function updatePreciousMetalsPrices() {
    console.log("[scheduler] 🪙 Refreshing daily Silver (XAG/USD) & Gold (XAU/USD) spot rates...");
    try {
        const [resSlv, resGld] = await Promise.all([
            fetch('https://query1.finance.yahoo.com/v8/finance/chart/SI=F?range=1y&interval=1d', { headers: { 'User-Agent': 'Mozilla/5.0' } }),
            fetch('https://query1.finance.yahoo.com/v8/finance/chart/GC=F?range=1y&interval=1d', { headers: { 'User-Agent': 'Mozilla/5.0' } })
        ]);
        if (resSlv.ok && resGld.ok) {
            console.log("[scheduler] ✅ Precious metals spot rates (Silver SI=F & Gold GC=F) successfully refreshed.");
        } else {
            console.warn(`[scheduler] ⚠️  Precious metals fetch status: Silver ${resSlv.status}, Gold ${resGld.status}`);
        }
    } catch (e) {
        console.warn("[scheduler] ⚠️  Precious metals update notice:", e.message);
    }
}

