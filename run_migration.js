require('dotenv').config();
const { createClient } = require('@supabase/supabase-js');

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_KEY;

if (!supabaseUrl || !supabaseKey) {
    console.error("❌ Error: SUPABASE_URL or SUPABASE_KEY is missing from .env!");
    process.exit(1);
}

const supabase = createClient(supabaseUrl, supabaseKey);

async function verifySchema() {
    console.log("Checking Supabase connection: ", supabaseUrl);
    
    // 1. Check if public.etfs table has factsheet_url column
    console.log("\n1. Verifying 'etfs' table columns...");
    const { data: etfsData, error: etfsError } = await supabase
        .from('etfs')
        .select('*')
        .limit(1);
        
    if (etfsError) {
        console.error("❌ Failed to query 'etfs' table:", etfsError.message);
    } else if (etfsData.length === 0) {
        console.log("⚠️ 'etfs' table is empty. Cannot verify factsheet_url presence via SELECT.");
    } else {
        const columns = Object.keys(etfsData[0]);
        if (columns.includes('factsheet_url')) {
            console.log("✅ Column 'factsheet_url' exists in 'etfs' table.");
        } else {
            console.error("❌ Column 'factsheet_url' NOT found in 'etfs' table. Please run the SQL migration.");
        }
    }
    
    // 2. Check if public.etf_historical_holdings table exists
    console.log("\n2. Verifying 'etf_historical_holdings' table...");
    const { data: histData, error: histError } = await supabase
        .from('etf_historical_holdings')
        .select('*')
        .limit(1);
        
    if (histError) {
        if (histError.code === 'PGRST205' || histError.message.includes("Could not find the table")) {
            console.error("❌ Table 'etf_historical_holdings' does NOT exist. Please run the SQL migration.");
        } else {
            console.error("❌ Error querying 'etf_historical_holdings':", histError.message);
        }
    } else {
        console.log("✅ Table 'etf_historical_holdings' exists.");
        if (histData.length > 0) {
            console.log("   Columns present:", Object.keys(histData[0]).join(', '));
        } else {
            console.log("   Table exists but is currently empty.");
        }
    }
}

verifySchema();
