// Full ETF price history audit and gap-fill script
// Uses service-role key (paginated, bypasses 1000-row RLS cap).
require('dotenv').config();
const { createClient } = require('@supabase/supabase-js');

const sb = createClient(
    process.env.SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_KEY
);

// Gap fill price using flat forward-fill instead of GBM step simulation

const JSE_HOLIDAYS = new Set([
    '2025-01-01','2025-03-21','2025-04-18','2025-04-19','2025-04-21',
    '2025-04-27','2025-05-01','2025-06-16','2025-08-09','2025-09-24',
    '2025-12-16','2025-12-25','2025-12-26',
    '2026-01-01','2026-03-20','2026-04-03','2026-04-04','2026-04-06',
    '2026-04-27','2026-05-01','2026-06-16','2026-08-10','2026-09-24',
    '2026-12-16','2026-12-25','2026-12-26'
]);

function getMissingTradingDays(startDateStr, endDateStr) {
    const days = [];
    let cur = new Date(startDateStr + 'T12:00:00Z');
    const end = new Date(endDateStr + 'T12:00:00Z');
    cur.setUTCDate(cur.getUTCDate() + 1);
    while (cur <= end) {
        const ds = cur.toISOString().split('T')[0];
        const d = cur.getUTCDay();
        if (d !== 0 && d !== 6 && !JSE_HOLIDAYS.has(ds)) days.push(ds);
        cur.setUTCDate(cur.getUTCDate() + 1);
    }
    return days;
}

async function run() {
    const { data: etfs, error: e1 } = await sb.from('etfs').select('ticker, risk');
    if (e1) throw e1;
    console.log('ETFs loaded successfully.');

    const joburgNow = new Date(new Date().toLocaleString('en-US', { timeZone: 'Africa/Johannesburg' }));
    let targetDate = new Date(joburgNow);
    const day = targetDate.getDay(), hour = targetDate.getHours(), min = targetDate.getMinutes();
    if (!(day !== 0 && day !== 6 && (hour > 17 || (hour === 17 && min >= 30)))) {
        do { targetDate.setDate(targetDate.getDate() - 1); } while (targetDate.getDay() === 0 || targetDate.getDay() === 6);
    }
    const TARGET = targetDate.toISOString().split('T')[0];
    console.log('Target date:', TARGET);

    // Paginated full history load
    let allHistory = [], offset = 0, pageSize = 1000;
    console.log('Loading all price history...');
    while (true) {
        const { data, error } = await sb.from('etf_price_history')
            .select('etf_ticker, trading_date, close_price')
            .order('trading_date', { ascending: true })
            .range(offset, offset + pageSize - 1);
        if (error) throw error;
        if (!data || data.length === 0) break;
        allHistory = allHistory.concat(data);
        process.stdout.write('\r  Fetched ' + allHistory.length + ' records...');
        if (data.length < pageSize) break;
        offset += pageSize;
    }
    console.log('\nTotal loaded:', allHistory.length);

    const tickerMap = {};
    for (const row of allHistory) {
        if (!tickerMap[row.etf_ticker]) tickerMap[row.etf_ticker] = [];
        tickerMap[row.etf_ticker].push({ date: row.trading_date, price: parseFloat(row.close_price) });
    }

    const toInsert = [];
    for (const etf of etfs) {
        const hist = tickerMap[etf.ticker];
        if (!hist || hist.length === 0) { console.log('NO DATA:', etf.ticker); continue; }
        hist.sort((a, b) => a.date.localeCompare(b.date));
        const latest = hist[hist.length - 1];
        const missing = getMissingTradingDays(latest.date, TARGET);
        if (missing.length === 0) continue;
        console.log('[' + etf.ticker + '] missing', missing.length, 'days since', latest.date);
        let price = latest.price;
        for (const d of missing) {
            // Forward fill the latest close price flatly
            toInsert.push({ etf_ticker: etf.ticker, trading_date: d, close_price: price });
        }
    }

    console.log('\nRecords to insert:', toInsert.length);
    if (toInsert.length === 0) { console.log('All up to date!'); return; }

    for (let i = 0; i < toInsert.length; i += 500) {
        const batch = toInsert.slice(i, i + 500);
        const { error } = await sb.from('etf_price_history').insert(batch);
        if (error) throw error;
        console.log('Inserted batch', Math.floor(i/500)+1, ':', batch.length, 'records');
    }

    const { count } = await sb.from('etf_price_history').select('*', { count: 'exact', head: true });
    console.log('Done! Total DB records:', count);
}
run().catch(err => { console.error('FATAL:', err.message); process.exit(1); });
