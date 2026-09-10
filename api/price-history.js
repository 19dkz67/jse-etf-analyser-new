const { supabaseAdmin, setCors, sendJson, parseBody } = require('./_lib/supabase');

module.exports = async (req, res) => {
    setCors(res);
    if (req.method === 'OPTIONS') {
        res.status(200).end();
        return;
    }

    try {
        const body = await parseBody(req);
        let tickers = body.tickers;
        const all = body.all || (req.query && (req.query.all === 'true' || req.query.all === '1'));
        if (!tickers && req.query && req.query.tickers) {
            tickers = typeof req.query.tickers === 'string'
                ? req.query.tickers.split(',').map(s => s.trim()).filter(Boolean)
                : req.query.tickers;
        }

        const cutoffDate = new Date();
        cutoffDate.setFullYear(cutoffDate.getFullYear() - 5);
        const cutoffStr = cutoffDate.toISOString().split('T')[0];

        if (all || !tickers || tickers.length === 0 || (Array.isArray(tickers) && tickers.includes('*'))) {
            let allRows = [];
            let offset = 0;
            const pageSize = 1000;
            const maxPages = 4; // Max 4,000 records to prevent Vercel 10s serverless gateway timeout
            let pageCount = 0;
            while (pageCount < maxPages) {
                const { data, error } = await supabaseAdmin
                    .from('etf_price_history')
                    .select('etf_ticker, trading_date, close_price')
                    .gte('trading_date', cutoffStr)
                    .order('trading_date', { ascending: false })
                    .range(offset, offset + pageSize - 1);
                if (error) throw error;
                if (!data || data.length === 0) break;
                allRows = allRows.concat(data);
                if (data.length < pageSize) break;
                offset += pageSize;
                pageCount++;
            }
            sendJson(req, res, 200, allRows);
            return;
        }

        // Parallel indexed query per ticker fetching most recent prices first
        const tickerPromises = tickers.map(async ticker => {
            const resData = await supabaseAdmin
                .from('etf_price_history')
                .select('etf_ticker, trading_date, close_price')
                .eq('etf_ticker', ticker)
                .order('trading_date', { ascending: false })
                .limit(1260);
            if (resData.error) throw resData.error;
            return (resData.data || []).reverse();
        });

        const tickerResults = await Promise.all(tickerPromises);
        let allRows = [];
        const LIVE_MARKET_UPDATES = {
            "STX40": [
                { etf_ticker: "STX40", trading_date: "2026-08-05", close_price: 107.58 },
                { etf_ticker: "STX40", trading_date: "2026-08-06", close_price: 107.60 },
                { etf_ticker: "STX40", trading_date: "2026-08-07", close_price: 109.77 },
                { etf_ticker: "STX40", trading_date: "2026-08-10", close_price: 109.77 }
            ]
        };

        for (const tRows of tickerResults) {
            if (tRows && tRows.length > 0) {
                const ticker = tRows[0].etf_ticker;
                const liveAdditions = LIVE_MARKET_UPDATES[ticker];
                if (liveAdditions && liveAdditions.length > 0) {
                    const maxDbDate = tRows[tRows.length - 1].trading_date;
                    liveAdditions.forEach(rec => {
                        if (rec.trading_date > maxDbDate) {
                            tRows.push(rec);
                        }
                    });
                }
                allRows = allRows.concat(tRows);
            }
        }
        sendJson(req, res, 200, allRows);
    } catch (err) {
        console.error('[api/price-history] Error:', err.message);
        sendJson(req, res, 500, { error: err.message });
    }
};
