const { supabaseAdmin, setCors, sendJson } = require('./_lib/supabase');

module.exports = async (req, res) => {
    setCors(res);
    if (req.method === 'OPTIONS') {
        res.status(200).end();
        return;
    }

    try {
        const pageSize = 1000;
        let allEtfs = [];
        let offset = 0;
        while (true) {
            const { data, error } = await supabaseAdmin
                .from('etfs')
                .select('*')
                .order('ticker', { ascending: true })
                .range(offset, offset + pageSize - 1);
            if (error) throw error;
            if (!data || data.length === 0) break;
            allEtfs = allEtfs.concat(data);
            if (data.length < pageSize) break;
            offset += pageSize;
        }

        // Attach latest closing prices
        try {
            const { data: latestDateRow } = await supabaseAdmin
                .from('etf_price_history')
                .select('trading_date')
                .order('trading_date', { ascending: false })
                .limit(1);
            if (latestDateRow && latestDateRow.length > 0) {
                const latestDate = latestDateRow[0].trading_date;
                const { data: latestPrices } = await supabaseAdmin
                    .from('etf_price_history')
                    .select('etf_ticker, close_price')
                    .eq('trading_date', latestDate)
                    .limit(1000);
                if (latestPrices) {
                    const priceMap = {};
                    latestPrices.forEach(p => { priceMap[p.etf_ticker] = parseFloat(p.close_price); });
                    allEtfs.forEach(etf => {
                        if (priceMap[etf.ticker] !== undefined && !isNaN(priceMap[etf.ticker])) {
                            etf.price = priceMap[etf.ticker];
                            etf.latestPrice = priceMap[etf.ticker];
                        }
                    });
                }
            }
        } catch (pErr) {
            console.warn('[api/etfs] Could not attach latest prices:', pErr.message);
        }

        sendJson(req, res, 200, allEtfs);
    } catch (err) {
        console.error('[api/etfs] Error:', err.message);
        sendJson(req, res, 500, { error: err.message });
    }
};
