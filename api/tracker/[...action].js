const { supabaseAdmin, setCors, sendJson, parseBody, getDbUserId, ensureDbUserExists } = require('../_lib/supabase');

function parseQueryParams(reqUrl) {
    const query = {};
    const qIdx = reqUrl.indexOf('?');
    if (qIdx !== -1) {
        const qStr = reqUrl.substring(qIdx + 1);
        const pairs = qStr.split('&');
        for (const pair of pairs) {
            const [k, v] = pair.split('=');
            if (k) query[decodeURIComponent(k)] = decodeURIComponent(v || '');
        }
    }
    return query;
}

module.exports = async (req, res) => {
    setCors(res);
    if (req.method === 'OPTIONS') {
        res.status(200).end();
        return;
    }

    const actionArr = req.query.action || [];
    const action = Array.isArray(actionArr) ? actionArr.join('/') : String(actionArr);
    const query = parseQueryParams(req.url);

    try {
        if (action === 'data' && req.method === 'GET') {
            const userId = getDbUserId(query.user_id);
            await ensureDbUserExists(userId);
            const [txRes, ledgerRes] = await Promise.all([
                supabaseAdmin.from('user_transactions').select('*').eq('user_id', userId).order('trade_date', { ascending: true }),
                supabaseAdmin.from('user_cash_ledger').select('*').eq('user_id', userId).order('entry_date', { ascending: true })
            ]);
            if (txRes.error) throw txRes.error;
            if (ledgerRes.error) throw ledgerRes.error;
            sendJson(req, res, 200, {
                transactions: txRes.data || [],
                cashLedger: ledgerRes.data || []
            });
            return;
        }

        if (action === 'transaction' && req.method === 'POST') {
            const tx = await parseBody(req);
            tx.user_id = getDbUserId(tx.user_id);
            await ensureDbUserExists(tx.user_id);
            if (!tx.transaction_id || tx.transaction_id.length !== 36) delete tx.transaction_id;
            const { data, error } = await supabaseAdmin.from('user_transactions').insert(tx).select();
            if (error) throw error;
            sendJson(req, res, 200, { success: true, data });
            return;
        }

        if (action === 'transaction/delete' && req.method === 'POST') {
            const { transaction_id } = await parseBody(req);
            const { error } = await supabaseAdmin.from('user_transactions').delete().eq('transaction_id', transaction_id);
            if (error) throw error;
            sendJson(req, res, 200, { success: true });
            return;
        }

        if (action === 'cash' && req.method === 'POST') {
            const entry = await parseBody(req);
            entry.user_id = getDbUserId(entry.user_id);
            await ensureDbUserExists(entry.user_id);
            if (!entry.ledger_id || entry.ledger_id.length !== 36) delete entry.ledger_id;
            const { data, error } = await supabaseAdmin.from('user_cash_ledger').insert(entry).select();
            if (error) throw error;
            sendJson(req, res, 200, { success: true, data });
            return;
        }

        if (action === 'cash/delete' && req.method === 'POST') {
            const { ledger_id } = await parseBody(req);
            const { error } = await supabaseAdmin.from('user_cash_ledger').delete().eq('ledger_id', ledger_id);
            if (error) throw error;
            sendJson(req, res, 200, { success: true });
            return;
        }

        sendJson(req, res, 404, { error: `Endpoint /api/tracker/${action} not found` });
    } catch (err) {
        console.error(`[api/tracker/${action}] Error:`, err.message);
        sendJson(req, res, 500, { error: err.message });
    }
};
