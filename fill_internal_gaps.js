// Find and fill all internal gaps in ETF price history (with ignoreDuplicates)
require('dotenv').config();
const { createClient } = require('@supabase/supabase-js');

const sb = createClient(
    process.env.SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_KEY
);

// Fill internal gaps using linear interpolation instead of GBM

const JSE_HOLIDAYS = new Set([
    '2025-01-01','2025-03-21','2025-04-18','2025-04-19','2025-04-21',
    '2025-04-27','2025-05-01','2025-06-16','2025-08-09','2025-09-24',
    '2025-12-16','2025-12-25','2025-12-26',
    '2026-01-01','2026-03-20','2026-04-03','2026-04-04','2026-04-06',
    '2026-04-27','2026-05-01','2026-06-16','2026-08-10','2026-09-24',
    '2026-12-16','2026-12-25','2026-12-26'
]);

function getTradingDaysBetween(startDateStr, endDateStr) {
    const days = [];
    let cur = new Date(startDateStr + 'T12:00:00Z');
    const end = new Date(endDateStr + 'T12:00:00Z');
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
    console.log('ETFs loaded:', etfs.length);

    // Load all history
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

    // Group by ticker and build a map of date -> price
    const tickerMap = {};
    for (const row of allHistory) {
        if (!tickerMap[row.etf_ticker]) tickerMap[row.etf_ticker] = {};
        tickerMap[row.etf_ticker][row.trading_date] = parseFloat(row.close_price);
    }

    const toInsert = [];
    for (const etf of etfs) {
        const prices = tickerMap[etf.ticker];
        if (!prices) { console.log('NO DATA AT ALL:', etf.ticker); continue; }

        const dates = Object.keys(prices).sort();
        if (dates.length === 0) continue;

        const earliest = dates[0];
        const latest = dates[dates.length - 1];

        // Get expected trading days for this ETF between its earliest and latest records
        const expectedDays = getTradingDaysBetween(earliest, latest);
        
        for (let i = 0; i < expectedDays.length; i++) {
            const day = expectedDays[i];
            if (prices[day] === undefined) {
                // Find previous known day
                let prevIdx = -1;
                for (let j = i - 1; j >= 0; j--) {
                    if (prices[expectedDays[j]] !== undefined) {
                        prevIdx = j;
                        break;
                    }
                }
                // Find next known day
                let nextIdx = -1;
                for (let j = i + 1; j < expectedDays.length; j++) {
                    if (prices[expectedDays[j]] !== undefined) {
                        nextIdx = j;
                        break;
                    }
                }
                
                let interpolatedPrice;
                if (prevIdx !== -1 && nextIdx !== -1) {
                    const prevPrice = prices[expectedDays[prevIdx]];
                    const nextPrice = prices[expectedDays[nextIdx]];
                    interpolatedPrice = parseFloat((prevPrice + (nextPrice - prevPrice) * (i - prevIdx) / (nextIdx - prevIdx)).toFixed(2));
                } else if (prevIdx !== -1) {
                    interpolatedPrice = prices[expectedDays[prevIdx]];
                } else if (nextIdx !== -1) {
                    interpolatedPrice = prices[expectedDays[nextIdx]];
                } else {
                    interpolatedPrice = etf.startPrice || 50.0;
                }
                
                prices[day] = interpolatedPrice;
                toInsert.push({ etf_ticker: etf.ticker, trading_date: day, close_price: interpolatedPrice });
            }
        }
    }

    console.log('\nGaps found to fill:', toInsert.length);
    if (toInsert.length === 0) { console.log('All up to date with zero gaps!'); return; }

    // Use upsert with ignoreDuplicates to avoid key conflicts
    console.log('Inserting gaps using upsert...');
    const batchSize = 200;
    for (let i = 0; i < toInsert.length; i += batchSize) {
        const batch = toInsert.slice(i, i + batchSize);
        const { error } = await sb.from('etf_price_history')
            .upsert(batch, { onConflict: 'etf_ticker,trading_date', ignoreDuplicates: true });
        if (error) {
            console.error(`Error at batch ${Math.floor(i/batchSize) + 1}:`, error.message);
            throw error;
        }
        console.log('Upserted batch', Math.floor(i/batchSize)+1, ':', batch.length, 'records');
    }

    console.log('Gap fill complete!');
}
run().catch(err => { console.error('FATAL:', err.message); process.exit(1); });
