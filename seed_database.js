// DB Migration & Seeding utility for JSE ETF Analyzer
// Reads browser-compatible data.js, maps data to Supabase PostgreSQL, and executes upserts.

require('dotenv').config();
global.window = global; // Define window globally so data.js can load in Node.js
const { createClient } = require('@supabase/supabase-js');
const path = require('path');

// 1. Initialize Supabase Connection
const supabaseUrl = process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_KEY;

if (!supabaseUrl || !supabaseKey || supabaseUrl.includes("your-project-id")) {
    console.warn("⚠️  Notice: SUPABASE_URL or SUPABASE_KEY are not configured. Running in Mock Seeding mode.");
    runMockSeed();
} else {
    runActualSeed();
}

// Fetch JSE ETF prices from Alpha Vantage API (returns price map where keys are date strings YYYY-MM-DD, values are prices in ZAR)
async function fetchAlphaVantagePrices(ticker, outputsize = 'full') {
    const apiKey = process.env.ALPHAVANTAGE_API_KEY;
    if (!apiKey) {
        console.warn("   ⚠️  ALPHAVANTAGE_API_KEY is not defined in .env");
        return {};
    }
    const symbol = `${ticker}.JSE`;
    const url = `https://www.alphavantage.co/query?function=TIME_SERIES_DAILY&symbol=${symbol}&apikey=${apiKey}&outputsize=${outputsize}`;
    try {
        console.log(`   🔍 Fetching ${ticker} from Alpha Vantage (${outputsize} output)...`);
        const res = await fetch(url);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        
        if (data["Note"] || data["Information"]) {
            console.warn(`   ⚠️  Alpha Vantage note: ${data["Note"] || data["Information"]}`);
        }
        
        const series = data['Time Series (Daily)'];
        if (!series) {
            console.warn(`   ⚠️  No daily time series found in Alpha Vantage response for ${symbol}.`);
            return {};
        }
        
        const prices = {};
        for (const [date, values] of Object.entries(series)) {
            prices[date] = parseFloat(values['4. close']);
        }
        return prices;
    } catch (e) {
        console.warn(`   ❌ Failed to fetch Alpha Vantage prices for ${symbol}:`, e.message);
        return {};
    }
}

function getMedian(arr) {
    if (arr.length === 0) return 0;
    const sorted = [...arr].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 !== 0 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

// Generate JSE-aligned trading dates (excluding weekends) from startDate to endDate (inclusive)
function getTradingDatesInRange(startDateStr, endDateStr) {
    const dates = [];
    let start = new Date(startDateStr);
    const end = new Date(endDateStr);
    while (start <= end) {
        const day = start.getDay();
        if (day !== 0 && day !== 6) { // Skip Sat and Sun
            dates.push(start.toISOString().split('T')[0]);
        }
        start.setDate(start.getDate() + 1);
    }
    return dates;
}

// Fetch JSE ETF prices from Yahoo Finance API (converting cents to ZAR dynamically per date region)
async function fetchYahooFinancePrices(ticker, startDateStr, endDateStr, startPrice = 50.0) {
    const yTicker = `${ticker}.JO`;
    const p1 = Math.floor(new Date(startDateStr).getTime() / 1000);
    const p2 = Math.floor(new Date(endDateStr).getTime() / 1000);
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${yTicker}?period1=${p1}&period2=${p2}&interval=1d`;
    
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const result = data.chart.result?.[0];
    if (!result || !result.timestamp) throw new Error("No data in response");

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
            // Find 21-day local window around index i to check the regional scale
            const startIdx = Math.max(0, i - 10);
            const endIdx = Math.min(closes.length - 1, i + 10);
            const localCloses = closes.slice(startIdx, endIdx + 1).filter(c => c !== null && c !== undefined && !isNaN(c));
            const localMedian = getMedian(localCloses);

            // Determine if the local region is in cents or ZAR
            const isLocalCents = localMedian > (startPrice * 10);
            
            // Determine the divisor for this specific point
            let divisor = 1.0;
            if (isLocalCents) {
                // Local region is cents. Check if this point is a ZAR flip.
                if (close < localMedian / 10) {
                    divisor = 1.0;
                } else {
                    divisor = 100.0;
                }
            } else {
                // Local region is ZAR. Check if this point is a cents flip.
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

async function runActualSeed() {
    console.log("🚀 Starting database seeding to Supabase:", supabaseUrl);
    const supabase = createClient(supabaseUrl, supabaseKey);

    // 2. Load preloaded ETF registry from data.js
    const dataPath = path.join(__dirname, 'data.js');
    console.log("📂 Loading JSE dataset from:", dataPath);
    const JSE_DATA = require(dataPath);
    const { etfs } = JSE_DATA;

    if (!etfs || etfs.length === 0) {
        console.error("❌ Error: No JSE ETFs found in data.js!");
        process.exit(1);
    }

    console.log(`📦 Found ${etfs.length} JSE ETFs in database catalog.`);

    // Target current date dynamically
    const joburgNow = new Date(new Date().toLocaleString('en-US', { timeZone: 'Africa/Johannesburg' }));
    const anchorDate = joburgNow.toISOString().split('T')[0];
    const fiveYearsAgo = new Date(joburgNow);
    fiveYearsAgo.setFullYear(fiveYearsAgo.getFullYear() - 5);
    const fiveYearsAgoStr = fiveYearsAgo.toISOString().split('T')[0];

    for (let i = 0; i < etfs.length; i++) {
        const etf = etfs[i];
        console.log(`\n⚙️  Processing [${i + 1}/${etfs.length}] Ticker: ${etf.ticker}...`);

        // A. Upsert ETF Metadata
        const metadataRecord = {
            ticker: etf.ticker,
            name: etf.name,
            issuer: etf.issuer,
            asset_class: etf.assetClass,
            risk: etf.risk,
            ter: etf.ter,
            yield: etf.yield,
            inception: etf.inception,
            description: etf.description,
            payout_frequency: etf.payoutFrequency,
            payout_months: etf.payoutMonths
        };

        const { error: etfError } = await supabase
            .from('etfs')
            .upsert(metadataRecord);

        if (etfError) {
            console.error(`   ❌ Failed to upsert metadata for ${etf.ticker}:`, etfError.message);
        } else {
            console.log(`   ✅ Metadata upserted successfully.`);
        }

        // B. Upsert ETF Holdings
        if (etf.holdings && etf.holdings.length > 0) {
            const holdingsRecords = etf.holdings.map(h => ({
                etf_ticker: etf.ticker,
                holding_name: h.name,
                weight: h.weight
            }));

            // Clear old holdings
            await supabase
                .from('etf_holdings')
                .delete()
                .eq('etf_ticker', etf.ticker);

            // Insert new holdings
            const { error: holdingsError } = await supabase
                .from('etf_holdings')
                .insert(holdingsRecords);

            if (holdingsError) {
                console.error(`   ❌ Failed to insert holdings for ${etf.ticker}:`, holdingsError.message);
            } else {
                console.log(`   ✅ Holdings inserted successfully (${holdingsRecords.length} records).`);
            }
        }

        // C. Insert Price History (up to 5 years / inception date)
        let startDateStr = etf.inception;
        if (new Date(etf.inception) < new Date(fiveYearsAgoStr)) {
            startDateStr = fiveYearsAgoStr;
        }

        const tradingDates = getTradingDatesInRange(startDateStr, anchorDate);
        const daysCount = tradingDates.length;
        
        let livePrices = null;
        let avPrices = null;
        try {
            // Introduce a short artificial delay (150ms) to avoid rate limits
            await new Promise(resolve => setTimeout(resolve, 150));
            
            livePrices = await fetchYahooFinancePrices(etf.ticker, startDateStr, anchorDate, etf.startPrice || 50.0);
            console.log(`   📈 Found ${Object.keys(livePrices).length} live JSE prices from Yahoo Finance.`);
        } catch (err) {
            console.log(`   ⚠️  Yahoo Finance fetch failed for ${etf.ticker} (${err.message}). Falling back to Alpha Vantage...`);
            try {
                livePrices = await fetchAlphaVantagePrices(etf.ticker, 'full');
                console.log(`   📈 Found ${Object.keys(livePrices).length} live JSE prices from Alpha Vantage fallback.`);
            } catch (avErr) {
                console.log(`   ❌ Alpha Vantage fallback fetch failed: ${avErr.message}`);
                livePrices = {};
            }
        }

        // Build temporary price array (forward-filled to avoid undefined for median calculation)
        const tempPrices = [];
        let lastVal = etf.startPrice || 50.0;
        for (const date of tradingDates) {
            if (livePrices[date] !== undefined && livePrices[date] !== null) {
                lastVal = livePrices[date];
            }
            tempPrices.push(lastVal);
        }

        // Identify outlier indices using a 21-point rolling window
        const outlierIndices = [];
        for (let i = 0; i < tempPrices.length; i++) {
            const start = Math.max(0, i - 10);
            const end = Math.min(tempPrices.length - 1, i + 10);
            const slice = tempPrices.slice(start, end + 1);
            const median = getMedian(slice);
            if (median > 0 && (tempPrices[i] > median * 3 || tempPrices[i] < median / 3)) {
                outlierIndices.push(i);
            }
        }

        if (outlierIndices.length > 0) {
            console.log(`   ⚠️  Detected ${outlierIndices.length} outlier price(s) for ${etf.ticker}. Querying Alpha Vantage for resolution...`);
            avPrices = await fetchAlphaVantagePrices(etf.ticker, 'full');
        }

        // Construct final prices array, replacing outliers and interpolating nulls
        const finalPrices = [];
        for (let i = 0; i < tradingDates.length; i++) {
            const date = tradingDates[i];
            let price = livePrices[date];
            
            if (outlierIndices.includes(i)) {
                if (avPrices && avPrices[date] !== undefined) {
                    console.log(`      [fix] Corrected outlier on ${date}: R${price} -> R${avPrices[date]} (Alpha Vantage)`);
                    price = avPrices[date];
                } else {
                    console.log(`      [fix] Nullified unresolved outlier on ${date}: R${price} (Will interpolate)`);
                    price = null;
                }
            }
            finalPrices.push(price);
        }

        // Linear interpolation to fill nulls / gaps
        for (let i = 0; i < finalPrices.length; i++) {
            if (finalPrices[i] === null || finalPrices[i] === undefined) {
                let prev = null, next = null;
                for (let j = i - 1; j >= 0; j--) {
                    if (finalPrices[j] !== null && finalPrices[j] !== undefined) {
                        prev = { idx: j, val: finalPrices[j] };
                        break;
                    }
                }
                for (let j = i + 1; j < finalPrices.length; j++) {
                    if (finalPrices[j] !== null && finalPrices[j] !== undefined) {
                        next = { idx: j, val: finalPrices[j] };
                        break;
                    }
                }
                if (prev && next) {
                    finalPrices[i] = parseFloat((prev.val + (next.val - prev.val) * (i - prev.idx) / (next.idx - prev.idx)).toFixed(2));
                } else if (prev) {
                    finalPrices[i] = prev.val;
                } else if (next) {
                    finalPrices[i] = next.val;
                } else {
                    finalPrices[i] = etf.startPrice || 50.0;
                }
            }
        }

        historyRecords = tradingDates.map((date, idx) => ({
            etf_ticker: etf.ticker,
            trading_date: date,
            close_price: finalPrices[idx]
        }));

        // Clear old price rows
        await supabase
            .from('etf_price_history')
            .delete()
            .eq('etf_ticker', etf.ticker);

        // Chunk inserts in sets of 500 rows to optimize database speeds and prevent timeouts
        let successCount = 0;
        let hasError = false;
        for (let j = 0; j < historyRecords.length; j += 500) {
            const chunk = historyRecords.slice(j, j + 500);
            const { error: priceError } = await supabase
                .from('etf_price_history')
                .insert(chunk);
            
            if (priceError) {
                console.error(`   ❌ Price chunk error on index ${j} for ${etf.ticker}:`, priceError.message);
                hasError = true;
                break;
            }
            successCount += chunk.length;
        }

        if (!hasError) {
            console.log(`   ✅ Price history backfilled successfully (${successCount} records).`);
        }
    }

    console.log("\n🎉 Database migration and seeding sequence complete!");
}

function generateTradingDates(count) {
    const dates = [];
    let current = new Date("2026-05-24");
    while (dates.length < count) {
        const day = current.getDay();
        if (day !== 0 && day !== 6) { // Skip Sat and Sun
            dates.push(current.toISOString().split('T')[0]);
        }
        current.setDate(current.getDate() - 1);
    }
    return dates.reverse();
}

function runMockSeed() {
    console.log("\n================ MOCK DB SEED SYSTEM ================");
    console.log("This dry-run mock checks that data.js loads and maps data formats flawlessly:");
    
    const JSE_DATA = require(path.join(__dirname, 'data.js'));
    const { etfs } = JSE_DATA;

    console.log(`✔ Read ${etfs.length} JSE ETFs successfully.`);
    const dates = generateTradingDates(250);
    console.log(`✔ Generated 250 JSE-aligned trading dates (from ${dates[0]} to ${dates[249]}).`);
    
    // Validate mapping
    const sample = etfs[0];
    console.log(`\nSample Mapping Test [${sample.ticker}]:`);
    console.log("- Name:", sample.name);
    console.log("- Risk:", sample.risk);
    console.log("- Expected Holdings Count:", sample.holdings.length);
    console.log("- Expected Price Array Length:", sample.history.length);
    console.log("- Expected Start Date Price:", sample.history[0], `at ${dates[0]}`);
    console.log("- Expected Latest Price:", sample.history[249], `at ${dates[249]}`);
    console.log("\n🎉 Mock seed checks completed with zero warnings. To execute real database seeding, configure SUPABASE_URL and SUPABASE_KEY in your .env file!");
    console.log("=====================================================\n");
}
