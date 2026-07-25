const { createClient } = require('@supabase/supabase-js');
const readline = require('readline');
require('dotenv').config();

const url = process.env.SUPABASE_URL || "https://swkwxeobnxgfhmvjwcmm.supabase.co";
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!key) {
    console.error("❌ Error: SUPABASE_SERVICE_ROLE_KEY environment variable is not defined in your .env file!");
    process.exit(1);
}

const supabase = createClient(url, key);

// Function to calculate median of an array
function getMedian(arr) {
    if (arr.length === 0) return 0;
    const sorted = [...arr].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 !== 0 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

// Interactive prompt helper
function askQuestion(query) {
    const rl = readline.createInterface({
        input: process.stdin,
        output: process.stdout,
    });
    return new Promise(resolve => rl.question(query, ans => {
        rl.close();
        resolve(ans.trim().toLowerCase());
    }));
}

async function run() {
    console.log("📥 Fetching historical prices from database...");
    let allRows = [];
    let limit = 1000;
    let offset = 0;

    while (true) {
        const { data, error } = await supabase
            .from('etf_price_history')
            .select('etf_ticker, trading_date, close_price')
            .order('trading_date', { ascending: true })
            .order('etf_ticker', { ascending: true })
            .range(offset, offset + limit - 1);

        if (error) {
            console.error("❌ Error fetching price history from database:", error.message);
            return;
        }

        if (!data || data.length === 0) {
            break;
        }

        allRows = allRows.concat(data);
        if (data.length < limit) {
            break;
        }
        offset += limit;
    }

    console.log(`✅ Loaded ${allRows.length} price records.`);

    // Group rows by ETF ticker
    const groups = {};
    allRows.forEach(row => {
        if (!groups[row.etf_ticker]) {
            groups[row.etf_ticker] = [];
        }
        groups[row.etf_ticker].push({
            date: row.trading_date,
            price: parseFloat(row.close_price)
        });
    });

    const anomalies = [];
    const windowSize = 21;
    const halfWindow = Math.floor(windowSize / 2);

    console.log("🔍 Sweeping for scale anomalies (global median check)...");

    for (const ticker in groups) {
        const history = groups[ticker];
        const allPrices = history.map(h => h.price).filter(p => p > 0);
        const globalMedian = getMedian(allPrices);
        
        if (globalMedian <= 0) continue;

        for (let i = 0; i < history.length; i++) {
            const currentPrice = history[i].price;
            if (currentPrice <= 0) continue;

            const ratio = currentPrice / globalMedian;
            let proposedFix = null;
            let proposedPrice = null;
            let multiplier = null;

            // Factor of 100 too large (e.g. ratio around 100)
            if (ratio >= 50 && ratio <= 200) {
                multiplier = 0.01;
                proposedFix = "Divide by 100 (cents -> ZAR)";
            }
            // Factor of 10 too large (e.g. ratio around 10)
            else if (ratio >= 5 && ratio <= 20) {
                multiplier = 0.1;
                proposedFix = "Divide by 10";
            }
            // Factor of 100 too small (e.g. ratio around 0.01)
            else if (ratio >= 0.005 && ratio <= 0.02) {
                multiplier = 100.0;
                proposedFix = "Multiply by 100 (ZAR -> cents)";
            }
            // Factor of 10 too small (e.g. ratio around 0.1)
            else if (ratio >= 0.05 && ratio <= 0.2) {
                multiplier = 10.0;
                proposedFix = "Multiply by 10";
            }

            if (proposedFix) {
                proposedPrice = parseFloat((currentPrice * multiplier).toFixed(2));
                anomalies.push({
                    ticker,
                    date: history[i].date,
                    price: currentPrice,
                    median: parseFloat(globalMedian.toFixed(2)),
                    ratio: parseFloat(ratio.toFixed(2)),
                    proposedFix,
                    proposedPrice
                });
            }
        }
    }

    if (anomalies.length === 0) {
        console.log("✨ Perfect! No price anomalies found in the database. All prices look clean!");
        return;
    }

    console.log(`\n⚠️ Detected ${anomalies.length} price anomalies:`);
    console.log("--------------------------------------------------------------------------------------------------");
    console.log(String("Ticker").padEnd(10) + " | " + String("Date").padEnd(12) + " | " + String("Price").padEnd(10) + " | " + String("Expected").padEnd(10) + " | " + String("Fix Proposed").padEnd(35) + " | " + String("New Price"));
    console.log("--------------------------------------------------------------------------------------------------");
    
    // Display the first 50 anomalies and summarize the rest if too many
    const displayLimit = 50;
    anomalies.slice(0, displayLimit).forEach(a => {
        console.log(
            a.ticker.padEnd(10) + " | " +
            a.date.padEnd(12) + " | " +
            String(a.price).padEnd(10) + " | " +
            String(a.median).padEnd(10) + " | " +
            a.proposedFix.padEnd(35) + " | " +
            String(a.proposedPrice)
        );
    });

    if (anomalies.length > displayLimit) {
        console.log(`... and ${anomalies.length - displayLimit} more anomalies.`);
    }
    console.log("--------------------------------------------------------------------------------------------------\n");

    const answer = await askQuestion("👉 Do you want to apply these fixes?\n[y]es to apply all, [i]nteractive to review one by one, [n]o/exit to abort: ");

    if (answer === 'y' || answer === 'yes') {
        console.log(`\n🚀 Applying all ${anomalies.length} fixes to the database...`);
        for (let i = 0; i < anomalies.length; i++) {
            const a = anomalies[i];
            const { error } = await supabase
                .from('etf_price_history')
                .update({ close_price: a.proposedPrice })
                .eq('etf_ticker', a.ticker)
                .eq('trading_date', a.date);

            if (error) {
                console.error(`❌ Failed to fix ${a.ticker} on ${a.date}:`, error.message);
            } else {
                console.log(`[${i + 1}/${anomalies.length}] Fixed ${a.ticker} on ${a.date}: R${a.price} ➡️ R${a.proposedPrice}`);
            }
        }
        console.log("🎉 All fixes completed successfully!");
    } else if (answer === 'i' || answer === 'interactive') {
        console.log("\n🔍 Entering interactive mode...");
        for (let i = 0; i < anomalies.length; i++) {
            const a = anomalies[i];
            console.log(`\n[${i + 1}/${anomalies.length}] Ticker: ${a.ticker} | Date: ${a.date} | Current: R${a.price} | expected: R${a.median} | Fix: ${a.proposedFix} ➡️ R${a.proposedPrice}`);
            const choice = await askQuestion("Apply this fix? (y/n/exit): ");
            if (choice === 'y' || choice === 'yes') {
                const { error } = await supabase
                    .from('etf_price_history')
                    .update({ close_price: a.proposedPrice })
                    .eq('etf_ticker', a.ticker)
                    .eq('trading_date', a.date);

                if (error) {
                    console.error("❌ Failed:", error.message);
                } else {
                    console.log(`✅ Applied!`);
                }
            } else if (choice === 'exit') {
                console.log("👋 Aborted interactive mode.");
                break;
            } else {
                console.log("⏭️ Skipped.");
            }
        }
    } else {
        console.log("❌ Execution aborted. No changes were made to the database.");
    }
}

run();
