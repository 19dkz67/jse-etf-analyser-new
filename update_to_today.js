// Update ETF price database to the current date (Monday 29-Jun-2026)
require('dotenv').config();
const { createClient } = require('@supabase/supabase-js');

const sb = createClient(
    process.env.SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_KEY
);

// Flat forward fill to update prices instead of simulated GBM step

async function run() {
    const targetDate = '2026-06-29';
    console.log(`🎯 Targeting current date: ${targetDate}`);

    // Load active ETFs
    const { data: etfs, error: e1 } = await sb.from('etfs').select('ticker, risk');
    if (e1) throw e1;
    console.log(`📦 Loaded ${etfs.length} ETFs.`);

    // Load the latest record for each ETF
    console.log('🔎 Checking latest price history records...');
    const recordsToInsert = [];
    let skippedCount = 0;

    for (const etf of etfs) {
        // Fetch the absolute latest price record for this ETF
        const { data, error } = await sb.from('etf_price_history')
            .select('trading_date, close_price')
            .eq('etf_ticker', etf.ticker)
            .order('trading_date', { ascending: false })
            .limit(1);

        if (error) {
            console.error(`❌ Error fetching history for ${etf.ticker}:`, error.message);
            continue;
        }

        if (!data || data.length === 0) {
            console.log(`⚠️  No price history at all for ${etf.ticker}. Skipping.`);
            continue;
        }

        const latestRecord = data[0];
        if (latestRecord.trading_date >= targetDate) {
            skippedCount++;
            continue;
        }

        // Forward fill flat price for today (2026-06-29) from the latest price
        const currentPrice = parseFloat(latestRecord.close_price);
        
        recordsToInsert.push({
            etf_ticker: etf.ticker,
            trading_date: targetDate,
            close_price: currentPrice
        });
    }

    console.log(`⏭️  Skipped ${skippedCount}/${etfs.length} already up-to-date ETFs.`);

    if (recordsToInsert.length === 0) {
        console.log('🎉 All ETFs are already up to date for 2026-06-29.');
        return;
    }

    console.log(`📈 Inserting ${recordsToInsert.length} price records for ${targetDate}...`);
    const batchSize = 100;
    for (let i = 0; i < recordsToInsert.length; i += batchSize) {
        const batch = recordsToInsert.slice(i, i + batchSize);
        const { error } = await sb.from('etf_price_history')
            .upsert(batch, { onConflict: 'etf_ticker,trading_date', ignoreDuplicates: true });
        if (error) {
            console.error(`❌ Upsert failed at index ${i}:`, error.message);
            throw error;
        }
        console.log(`   ✅ Upserted batch (${i + batch.length}/${recordsToInsert.length})`);
    }

    console.log('🎉 Database successfully updated to the current date!');
}

run().catch(err => { console.error('FATAL:', err.message); process.exit(1); });
