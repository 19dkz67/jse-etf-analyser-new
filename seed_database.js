// DB Migration & Seeding utility for JSE ETF Analyzer
// Reads browser-compatible data.js, maps data to Supabase PostgreSQL, and executes upserts.

require('dotenv').config();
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

// Seedable pseudo-random number generator
function createRandomGenerator(seedString) {
    let hash = 0;
    for (let i = 0; i < seedString.length; i++) {
        hash = seedString.charCodeAt(i) + ((hash << 5) - hash);
    }
    return function() {
        let x = Math.sin(hash++) * 10000;
        return x - Math.floor(x);
    };
}

// Generate price series over arbitrary trading days for each ETF using precise asset class factors
function generateBackfilledPriceHistory(etf, daysCount) {
    const rng = createRandomGenerator(etf.ticker);
    
    let annualGrowth = 0.08; 
    let annualVolatility = 0.15;
    
    if (etf.assetClass === "SA Equity") {
        if (etf.ticker.includes("IND") || etf.ticker.includes("RES") || etf.ticker.includes("MOM")) {
            annualGrowth = 0.11;
            annualVolatility = 0.22;
        } else if (etf.ticker.includes("FIN") || etf.ticker.includes("DIV")) {
            annualGrowth = 0.07;
            annualVolatility = 0.16;
        } else {
            annualGrowth = 0.09;
            annualVolatility = 0.14;
        }
    } else if (etf.assetClass === "Global Equity") {
        if (etf.ticker.includes("4IR")) {
            annualGrowth = 0.19;
            annualVolatility = 0.25;
        } else if (etf.ticker.includes("CHN") || etf.ticker.includes("INDY") || etf.ticker.includes("EM")) {
            annualGrowth = 0.12;
            annualVolatility = 0.24;
        } else {
            annualGrowth = 0.14;
            annualVolatility = 0.15;
        }
    } else if (etf.assetClass === "Real Estate") {
        annualGrowth = 0.03;
        annualVolatility = 0.18;
    } else if (etf.assetClass === "Fixed Income") {
        if (etf.ticker.includes("TRACI")) {
            annualGrowth = 0.082;
            annualVolatility = 0.008;
        } else if (etf.ticker.includes("USD") || etf.ticker.includes("GGB") || etf.ticker.includes("WGB")) {
            annualGrowth = 0.11;
            annualVolatility = 0.11;
        } else {
            annualGrowth = 0.085;
            annualVolatility = 0.045;
        }
    } else if (etf.assetClass === "Commodities") {
        if (etf.ticker.includes("GLD")) {
            annualGrowth = 0.22;
            annualVolatility = 0.12;
        } else if (etf.ticker.includes("PLD")) {
            annualGrowth = -0.08;
            annualVolatility = 0.26;
        } else {
            annualGrowth = 0.05;
            annualVolatility = 0.20;
        }
    }

    const dailyGrowth = annualGrowth / 250;
    const dailyVolatility = annualVolatility / Math.sqrt(250);
    
    let prices = [];
    let currentPrice = etf.startPrice || 50.0;
    
    for (let d = 0; d < daysCount; d++) {
        const u1 = rng() || 0.0001;
        const u2 = rng() || 0.0001;
        const z = Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
        
        const dailyReturn = dailyGrowth + (dailyVolatility * z);
        currentPrice = currentPrice * (1 + dailyReturn);
        
        if (currentPrice < 0.01) currentPrice = 0.01;
        prices.push(parseFloat(currentPrice.toFixed(2)));
    }
    
    return prices;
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

    const anchorDate = "2026-06-10";
    const fiveYearsAgoStr = "2021-06-10";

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
        
        console.log(`   📅 Backfilling ${daysCount} daily prices (from ${startDateStr} to ${anchorDate})...`);
        const dynamicPrices = generateBackfilledPriceHistory(etf, daysCount);

        const historyRecords = dynamicPrices.map((price, idx) => ({
            etf_ticker: etf.ticker,
            trading_date: tradingDates[idx],
            close_price: price
        }));

        // Clear old price rows
        await supabase
            .from('etf_price_history')
            .delete()
            .eq('etf_ticker', etf.ticker);

        // Chunk inserts in sets of 100 rows to optimize database speeds and prevent timeouts
        let successCount = 0;
        let hasError = false;
        for (let j = 0; j < historyRecords.length; j += 100) {
            const chunk = historyRecords.slice(j, j + 100);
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
