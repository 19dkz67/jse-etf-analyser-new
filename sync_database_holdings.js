const { createClient } = require('@supabase/supabase-js');
const fs = require('fs');
const path = require('path');

// Load environment variables
require('dotenv').config();

const SUPABASE_URL = process.env.SUPABASE_URL || "https://swkwxeobnxgfhmvjwcmm.supabase.co";
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_KEY;

if (!SUPABASE_KEY) {
    console.error("❌ SUPABASE_KEY is missing from environment.");
    process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);

// Import data.js
const { etfs } = require('./data.js');

async function syncHoldings() {
    console.log(`📦 Loaded ${etfs.length} ETFs from data.js. Synching holdings table...`);

    // 1. Delete all existing records in etf_holdings to refresh
    console.log("🧹 Deleting existing holdings from DB...");
    const { error: delErr } = await supabase
        .from('etf_holdings')
        .delete()
        .neq('etf_ticker', ''); // Delete all rows

    if (delErr) {
        console.error("❌ Failed to clear etf_holdings:", delErr.message);
        process.exit(1);
    }
    console.log("✅ Successfully cleared etf_holdings.");

    // 2. Prepare bulk insert list
    const holdingsToInsert = [];
    etfs.forEach(etf => {
        if (etf.holdings && etf.holdings.length > 0) {
            etf.holdings.forEach(h => {
                holdingsToInsert.push({
                    etf_ticker: etf.ticker,
                    holding_name: h.name,
                    weight: h.weight
                });
            });
        }
    });

    console.log(`🚀 Bulk inserting ${holdingsToInsert.length} holdings records...`);

    // 3. Batch insert in chunks of 500
    const chunkSize = 500;
    for (let i = 0; i < holdingsToInsert.length; i += chunkSize) {
        const chunk = holdingsToInsert.slice(i, i + chunkSize);
        const { error: insErr } = await supabase
            .from('etf_holdings')
            .insert(chunk);

        if (insErr) {
            console.error(`❌ Failed to insert holdings chunk starting at index ${i}:`, insErr.message);
            process.exit(1);
        } else {
            console.log(`   [success] Inserted chunk of ${chunk.length} records (${i + chunk.length}/${holdingsToInsert.length})`);
        }
    }

    console.log("🎉 ETF holdings synchronization completed successfully!");
}

syncHoldings();
