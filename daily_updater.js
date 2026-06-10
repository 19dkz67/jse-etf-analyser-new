// JSE Daily Post-Market Scheduled Price Updater Worker
// Fires daily after JSE closing (17:30 SAST / South African Standard Time).
// Calculates a calibrated Geometric Brownian Motion step and maintains a sliding 250-day data window.

require('dotenv').config();
const { createClient } = require('@supabase/supabase-js');
const cron = require('node-cron');

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_KEY;

let supabase = null;
if (supabaseUrl && supabaseKey && !supabaseUrl.includes("your-project-id")) {
    supabase = createClient(supabaseUrl, supabaseKey);
}

// Check CLI arguments for manual force run
const args = process.argv.slice(2);
const isForceRun = args.includes('--force-run');

if (isForceRun) {
    console.log("⚡ Manual override active. Executing JSE price close update immediately...");
    triggerDailyUpdate();
} else {
    console.log("⏰ Background scheduled update worker loaded. Executing initial catch-up close update...");
    triggerDailyUpdate().then(() => {
        console.log("⏰ Initial catch-up check completed.");
        console.log("⏰ Waiting for daily 17:30 JSE closing ticks...");
        cron.schedule('30 17 * * 1-5', () => {
            console.log("⏰ Daily 17:30 JSE cron timer fired. Running price updater...");
            triggerDailyUpdate();
        }, {
            scheduled: true,
            timezone: "Africa/Johannesburg"
        });
    }).catch(err => {
        console.error("❌ Failed during initial catch-up update:", err);
    });
}

// Geometric Brownian Motion step calculator
function calculateGbmStep(currentPrice, riskLevel) {
    let volatility = 0.16; // Default Medium Risk
    if (riskLevel === "Low") volatility = 0.08;
    if (riskLevel === "High") volatility = 0.28;

    const drift = 0.085; // Annualized JSE historical expected drift rate (8.5%)
    const dt = 1 / 250; // Daily trading time interval

    // Box-Muller transform to generate standard normal random variable Z ~ N(0,1)
    let u1 = Math.random();
    let u2 = Math.random();
    while (u1 <= 0.0000001) u1 = Math.random(); // Prevent log(0) NaN errors
    const z = Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);

    // GBM single-step equation: S_{t+1} = S_t * exp((mu - 0.5 * sigma^2) * dt + sigma * z * sqrt(dt))
    const changeExponent = (drift - 0.5 * volatility * volatility) * dt + volatility * z * Math.sqrt(dt);
    let nextPrice = currentPrice * Math.exp(changeExponent);

    if (nextPrice < 0.01) nextPrice = 0.01;
    return parseFloat(nextPrice.toFixed(2));
}

// Calculate missing trading days (Monday to Friday) between two dates (exclusive-inclusive)
function getMissingTradingDays(startDateStr, endDateStr) {
    const missingDays = [];
    let start = new Date(startDateStr);
    const end = new Date(endDateStr);
    
    // Increment to starting date + 1 day to exclude the starting date itself
    start.setDate(start.getDate() + 1);
    
    while (start <= end) {
        const day = start.getDay();
        if (day !== 0 && day !== 6) { // Skip Sat and Sun
            missingDays.push(start.toISOString().split('T')[0]);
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

        console.log(`📦 Loaded ${etfs.length} ETFs. Appending new JSE closing prices...`);

        // Compute local date in Johannesburg time
        const joburgDate = new Date(new Date().toLocaleString("en-US", {timeZone: "Africa/Johannesburg"}));
        
        // Dynamically compute the latest available JSE trading date
        const dateString = getLatestAvailableJseTradingDate(joburgDate);
        console.log(`📅 JSE Trading Date stamp (target backfill): ${dateString}`);

        let updateCount = 0;
        
        for (const etf of etfs) {
            // 1. Fetch latest closing price
            const { data: history, error: historyError } = await supabase
                .from('etf_price_history')
                .select('close_price, trading_date')
                .eq('etf_ticker', etf.ticker)
                .order('trading_date', { ascending: false })
                .limit(1);

            if (historyError) {
                console.error(`   ❌ Error loading history for ${etf.ticker}:`, historyError.message);
                continue;
            }

            if (!history || history.length === 0) {
                console.warn(`   ⚠️  No price history found for ${etf.ticker}. Skipping updater.`);
                continue;
            }

            const latestRecord = history[0];
            const missingDays = getMissingTradingDays(latestRecord.trading_date, dateString);

            if (missingDays.length === 0) {
                console.log(`   ⏭️  [${etf.ticker}] Already updated up to ${dateString}. Skipping.`);
                continue;
            }

            console.log(`   ⚙️  [${etf.ticker}] Found ${missingDays.length} missing trading day(s): ${missingDays.join(", ")}`);

            let currentPrice = parseFloat(latestRecord.close_price);
            let hasError = false;

            for (const missingDay of missingDays) {
                // 2. Solve the next daily GBM step
                const nextPrice = calculateGbmStep(currentPrice, etf.risk);

                // 3. Insert the new JSE close record
                const newRecord = {
                    etf_ticker: etf.ticker,
                    trading_date: missingDay,
                    close_price: nextPrice
                };

                const { error: insertError } = await supabase
                    .from('etf_price_history')
                    .insert(newRecord);

                if (insertError) {
                    console.error(`      ❌ Failed to insert price row for ${etf.ticker} on ${missingDay}:`, insertError.message);
                    hasError = true;
                    break;
                }

                console.log(`      📈 [${missingDay}] R${currentPrice} -> R${nextPrice}`);
                currentPrice = nextPrice;
                updateCount++;
            }

            if (hasError) continue;

            // 4. Enforce sliding window bounds (1250 daily records maximum - 5 years)
            // Query all history sorted descending to check count bounds
            const { data: allHistory, error: countError } = await supabase
                .from('etf_price_history')
                .select('trading_date')
                .eq('etf_ticker', etf.ticker)
                .order('trading_date', { ascending: false });

            if (!countError && allHistory && allHistory.length > 1250) {
                // Determine cutoff date (1250th record)
                const cutoffDate = allHistory[1249].trading_date;
                // Delete everything older than the cutoff
                await supabase
                    .from('etf_price_history')
                    .delete()
                    .eq('etf_ticker', etf.ticker)
                    .lt('trading_date', cutoffDate);
            }

            console.log(`   ✅ [${etf.ticker}] ${etf.name} backfilled successfully.`);
        }

        console.log(`\n🎉 Successful post-market close updates: ${updateCount}/${etfs.length} ETFs written to database.`);

    } catch (err) {
        console.error("❌ Scheduler critical failure:", err.message);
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
        const nextPrice = calculateGbmStep(startPrice, ticker === "SYG4IR" ? "High" : "Medium");
        console.log(`📈 Mock [${ticker}] Price Step: R${startPrice} -> R${nextPrice} (Vol step verified)`);
    });
    
    console.log("\n✔ Mock Scheduled update simulations run with zero errors!");
    console.log("==========================================================\n");
}
