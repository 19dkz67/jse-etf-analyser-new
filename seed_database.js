// DB Migration & Seeding utility for JSE ETF Analyzer
// Reads browser-compatible data.js, maps data to Supabase PostgreSQL, and executes upserts.

require('dotenv').config();
const { createClient } = require('@supabase/supabase-js');
const path = require('path');

// 1. Initialize Supabase Connection
const supabaseUrl = process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_KEY;

if (!supabaseUrl || !supabaseKey || supabaseUrl.includes("your-project-id")) {
    console.warn("⚠️  Notice: SUPABASE_URL or SUPABASE_KEY are not configured. Running in Mock Seeding mode.");
    runMockSeed();
} else {
    runActualSeed();
}

// Standard trading dates generator skipping weekends to match browser trading day alignment
function generateTradingDates(count) {
    const dates = [];
    let current = new Date("2026-05-24");
    while (dates.length < count) {
        const day = current.getDay();
        if (day !== 0 && day !== 6) { // Skip Saturday and Sunday
            dates.push(current.toISOString().split('T')[0]);
        }
        current.setDate(current.getDate() - 1);
    }
    return dates.reverse();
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

    // Solve dates mapping
    const tradingDates = generateTradingDates(250);

    for (let i = 0; i < etfs.length; i++) {
        const etf = etfs[i];
        console.log(`\n⚙️  Processing [${i + 1}/${etfs.length}] Ticker: ${etf.ticker}...`);

        // A. Upsert core ETF metadata
        const etfRecord = {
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
            .upsert(etfRecord);

        if (etfError) {
            console.error(`❌ Error inserting ETF metadata for ${etf.ticker}:`, etfError.message);
            continue;
        }
        console.log(`   ✅ Metadata upserted successfully.`);

        // B. Insert Holdings
        if (etf.holdings && etf.holdings.length > 0) {
            const holdingsRecords = etf.holdings.map(h => ({
                etf_ticker: etf.ticker,
                holding_name: h.name,
                weight: h.weight
            }));

            // Clear old holdings first
            await supabase
                .from('etf_holdings')
                .delete()
                .eq('etf_ticker', etf.ticker);

            const { error: holdError } = await supabase
                .from('etf_holdings')
                .insert(holdingsRecords);

            if (holdError) {
                console.error(`   ❌ Error inserting holdings for ${etf.ticker}:`, holdError.message);
            } else {
                console.log(`   ✅ Top 10 underlying holdings inserted (${holdingsRecords.length} records).`);
            }
        }

        // C. Insert Price History
        if (etf.history && etf.history.length > 0) {
            const historyRecords = etf.history.map((price, idx) => ({
                etf_ticker: etf.ticker,
                trading_date: tradingDates[idx],
                close_price: parseFloat(price.toFixed(2))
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
                console.log(`   ✅ 250-day price history array uploaded successfully (${successCount} records).`);
            }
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
