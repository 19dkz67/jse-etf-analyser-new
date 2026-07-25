require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { createClient } = require('@supabase/supabase-js');

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_KEY;

if (!supabaseUrl || !supabaseKey) {
    console.error("❌ Error: SUPABASE_URL or SUPABASE_KEY is missing from .env!");
    process.exit(1);
}

const supabase = createClient(supabaseUrl, supabaseKey);

async function syncHoldings() {
    const jsonPath = path.join("C:", "Users", "DKZ", ".gemini", "antigravity-ide", "brain", "6ef00721-1931-4c2b-a6c2-c060ee904378", "quarterly_extracted_data.json");
    console.log("Loading extracted JSON data from:", jsonPath);
    
    if (!fs.existsSync(jsonPath)) {
        console.error("❌ Error: quarterly_extracted_data.json not found! Please run the Python scraper first.");
        process.exit(1);
    }
    
    const rawData = fs.readFileSync(jsonPath, 'utf8');
    const parsedData = JSON.parse(rawData);
    console.log(`Loaded ${parsedData.length} parsed ETF factsheet records.`);
    
    // Create local backup file in the root directory for local client-side fallback
    const fallbackPath = path.join(__dirname, 'local_historical_holdings.json');
    fs.writeFileSync(fallbackPath, JSON.stringify(parsedData, null, 2), 'utf8');
    console.log(`✅ Saved local fallback JSON file to ${fallbackPath}`);
    
    let factsheetUpdates = 0;
    let holdingsUpdates = 0;
    let tableExists = true;
    
    // Verify if etf_historical_holdings table exists
    const { error: testError } = await supabase.from('etf_historical_holdings').select('*').limit(1);
    if (testError && (testError.code === 'PGRST205' || testError.message.includes("Could not find the table"))) {
        console.warn("⚠️ Warning: Table 'etf_historical_holdings' does not exist in Supabase yet. Skipping remote historical holdings upserts.");
        tableExists = false;
    }
    
    for (const record of parsedData) {
        const { ticker, factsheet_url, quarter_date, holdings } = record;
        
        console.log(`\nSyncing ${ticker}...`);
        
        // 1. Update factsheet_url in 'etfs' table
        const { error: updateError } = await supabase
            .from('etfs')
            .update({ factsheet_url })
            .eq('ticker', ticker);
            
        if (updateError) {
            console.error(`   ❌ Failed to update factsheet_url for ${ticker}:`, updateError.message);
        } else {
            console.log(`   ✅ factsheet_url updated successfully: ${factsheet_url}`);
            factsheetUpdates++;
        }
        
        // 2. Insert holdings into 'etf_historical_holdings'
        if (tableExists && holdings && holdings.length > 0) {
            // Delete existing records to avoid duplicates for the same ticker and date
            await supabase
                .from('etf_historical_holdings')
                .delete()
                .eq('etf_ticker', ticker)
                .eq('quarter_date', quarter_date);
                
            const insertRecords = holdings.map(h => ({
                etf_ticker: ticker,
                holding_name: h.name,
                weight: h.weight,
                quarter_date: quarter_date
            }));
            
            const { error: insertError } = await supabase
                .from('etf_historical_holdings')
                .insert(insertRecords);
                
            if (insertError) {
                console.error(`   ❌ Failed to insert historical holdings for ${ticker}:`, insertError.message);
            } else {
                console.log(`   ✅ Inserted ${holdings.length} historical holdings for ${quarter_date}`);
                holdingsUpdates += holdings.length;
            }
        }
    }
    
    console.log(`\n🏁 Synchronization Complete.`);
    console.log(`   - Updated factsheet links for ${factsheetUpdates} ETFs.`);
    if (tableExists) {
        console.log(`   - Inserted/updated ${holdingsUpdates} historical holding records in database.`);
    } else {
        console.log(`   - Remote historical holdings skipped (tables not migrated). Local fallback file contains all data.`);
    }
}

syncHoldings();
