/**
 * server/routes/tracker.js
 * Authenticated Portfolio Tracker API (/api/tracker/*).
 * Enforces JWT verification (with local dev fallback) and strict user_id row scoping.
 */

const { sendJson, readJsonBody, parseQueryParams } = require('../lib/http');
const { authenticateUserRequest, ensureDbUserExists } = require('../lib/auth');

async function handleTrackerRoutes(req, res, safeUrl, ctx) {
    if (!safeUrl.startsWith('/api/tracker/')) return false;

    const { supabaseAdmin } = ctx;

    // GET /api/tracker/data
    if (safeUrl === '/api/tracker/data' && req.method === 'GET') {
        const query = parseQueryParams(req.url);
        const auth = await authenticateUserRequest(req, supabaseAdmin, query.user_id);
        if (!auth.ok) {
            sendJson(req, res, auth.status, { error: auth.error });
            return true;
        }
        const userId = auth.userId;
        if (auth.source === 'local_dev') await ensureDbUserExists(supabaseAdmin, userId);

        try {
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
        } catch (err) {
            sendJson(req, res, 500, { error: err.message });
        }
        return true;
    }

    // POST /api/tracker/transaction
    if (safeUrl === '/api/tracker/transaction' && req.method === 'POST') {
        try {
            const tx = await readJsonBody(req);
            const auth = await authenticateUserRequest(req, supabaseAdmin, tx.user_id);
            if (!auth.ok) {
                sendJson(req, res, auth.status, { error: auth.error });
                return true;
            }
            tx.user_id = auth.userId;
            if (auth.source === 'local_dev') await ensureDbUserExists(supabaseAdmin, tx.user_id);
            if (!tx.transaction_id || tx.transaction_id.length !== 36) {
                delete tx.transaction_id;
            }
            const { data, error } = await supabaseAdmin.from('user_transactions').insert(tx).select();
            if (error) throw error;
            sendJson(req, res, 200, { success: true, data });
        } catch (err) {
            console.error('[proxy-insert-tx] Error:', err.message);
            sendJson(req, res, err.statusCode || 500, { error: err.message });
        }
        return true;
    }

    // POST /api/tracker/transaction/delete
    if (safeUrl === '/api/tracker/transaction/delete' && req.method === 'POST') {
        try {
            const { transaction_id, user_id } = await readJsonBody(req);
            const auth = await authenticateUserRequest(req, supabaseAdmin, user_id);
            if (!auth.ok) {
                sendJson(req, res, auth.status, { error: auth.error });
                return true;
            }
            if (!transaction_id) {
                sendJson(req, res, 400, { error: 'transaction_id is required.' });
                return true;
            }
            const { error } = await supabaseAdmin
                .from('user_transactions')
                .delete()
                .eq('transaction_id', transaction_id)
                .eq('user_id', auth.userId);
            if (error) throw error;
            sendJson(req, res, 200, { success: true });
        } catch (err) {
            sendJson(req, res, err.statusCode || 500, { error: err.message });
        }
        return true;
    }

    // POST /api/tracker/cash
    if (safeUrl === '/api/tracker/cash' && req.method === 'POST') {
        try {
            const entry = await readJsonBody(req);
            const auth = await authenticateUserRequest(req, supabaseAdmin, entry.user_id);
            if (!auth.ok) {
                sendJson(req, res, auth.status, { error: auth.error });
                return true;
            }
            entry.user_id = auth.userId;
            if (auth.source === 'local_dev') await ensureDbUserExists(supabaseAdmin, entry.user_id);
            if (!entry.ledger_id || entry.ledger_id.length !== 36) {
                delete entry.ledger_id;
            }
            const { data, error } = await supabaseAdmin.from('user_cash_ledger').insert(entry).select();
            if (error) throw error;
            sendJson(req, res, 200, { success: true, data });
        } catch (err) {
            console.error('[proxy-insert-cash] Error:', err.message);
            sendJson(req, res, err.statusCode || 500, { error: err.message });
        }
        return true;
    }

    // POST /api/tracker/cash/delete
    if (safeUrl === '/api/tracker/cash/delete' && req.method === 'POST') {
        try {
            const { ledger_id, user_id } = await readJsonBody(req);
            const auth = await authenticateUserRequest(req, supabaseAdmin, user_id);
            if (!auth.ok) {
                sendJson(req, res, auth.status, { error: auth.error });
                return true;
            }
            if (!ledger_id) {
                sendJson(req, res, 400, { error: 'ledger_id is required.' });
                return true;
            }
            const { error } = await supabaseAdmin
                .from('user_cash_ledger')
                .delete()
                .eq('ledger_id', ledger_id)
                .eq('user_id', auth.userId);
            if (error) throw error;
            sendJson(req, res, 200, { success: true });
        } catch (err) {
            sendJson(req, res, err.statusCode || 500, { error: err.message });
        }
        return true;
    }

    return false;
}

module.exports = { handleTrackerRoutes };
