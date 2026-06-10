// Utility to synchronize only ETF Metadata and Top 10 Holdings in the Supabase Database.
// This preserves live price history in 'etf_price_history' while ensuring holdings are up to date.

require('dotenv').config();
const { createClient } = require('@supabase/supabase-js');
const path = require('path');

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_KEY;

if (!supabaseUrl || !supabaseKey || supabaseUrl.includes("your-project-id")) {
    console.error("❌ Error: SUPABASE_URL or SUPABASE_KEY are not configured in your .env file!");
    process.exit(1);
}

async function syncHoldings() {
    console.log("🚀 Starting ETF holdings synchronization with Supabase:", supabaseUrl);
    const supabase = createClient(supabaseUrl, supabaseKey);

    // Load dynamic ETF registry from data.js
    const dataPath = path.join(__dirname, 'data.js');
    console.log("📂 Loading JSE dataset from:", dataPath);
    const JSE_DATA = require(dataPath);
    const { etfs } = JSE_DATA;

    if (!etfs || etfs.length === 0) {
        console.error("❌ Error: No JSE ETFs found in data.js!");
        process.exit(1);
    }

    console.log(`📦 Found ${etfs.length} JSE ETFs. Beginning metadata & holdings synchronization...`);

    let metadataSuccess = 0;
    let holdingsSuccess = 0;

    for (let i = 0; i < etfs.length; i++) {
        const etf = etfs[i];
        
        // 1. Sync ETF Metadata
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
            continue;
        }
        metadataSuccess++;

        // 2. Sync ETF Holdings (Top 10)
        if (etf.holdings && etf.holdings.length > 0) {
            const holdingsRecords = etf.holdings.map(h => ({
                etf_ticker: etf.ticker,
                holding_name: h.name,
                weight: h.weight
            }));

            // Clear old holdings for this specific ETF
            const { error: deleteError } = await supabase
                .from('etf_holdings')
                .delete()
                .eq('etf_ticker', etf.ticker);

            if (deleteError) {
                console.error(`   ❌ Failed to clear old holdings for ${etf.ticker}:`, deleteError.message);
                continue;
            }

            // Insert new updated holdings
            const { error: holdingsError } = await supabase
                .from('etf_holdings')
                .insert(holdingsRecords);

            if (holdingsError) {
                console.error(`   ❌ Failed to insert new holdings for ${etf.ticker}:`, holdingsError.message);
            } else {
                holdingsSuccess += holdingsRecords.length;
            }
        }
    }

    console.log(`\n🎉 Sync complete!`);
    console.log(`   ✅ Metadata entries synced: ${metadataSuccess}/${etfs.length}`);
    console.log(`   ✅ Holdings records written: ${holdingsSuccess}`);
}

syncHoldings().catch(err => {
    console.error("❌ Sync failed with error:", err);
});
