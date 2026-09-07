const { supabaseAdmin, setCors, sendJson } = require('./_lib/supabase');

module.exports = async (req, res) => {
    setCors(res);
    if (req.method === 'OPTIONS') {
        res.status(200).end();
        return;
    }

    try {
        const pageSize = 1000;
        let allHoldings = [];
        let offset = 0;
        while (true) {
            const { data, error } = await supabaseAdmin
                .from('etf_holdings')
                .select('*')
                .order('etf_ticker', { ascending: true })
                .range(offset, offset + pageSize - 1);
            if (error) throw error;
            if (!data || data.length === 0) break;
            allHoldings = allHoldings.concat(data);
            if (data.length < pageSize) break;
            offset += pageSize;
        }
        sendJson(req, res, 200, allHoldings);
    } catch (err) {
        console.error('[api/etf-holdings] Error:', err.message);
        sendJson(req, res, 500, { error: err.message });
    }
};
