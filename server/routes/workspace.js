/**
 * server/routes/workspace.js
 * Authenticated User Personal Workspace & Account API (/api/user/*).
 * Enforces JWT verification (with local dev fallback) and strict user_id ownership scoping.
 */

const { sendJson, readJsonBody, parseQueryParams } = require('../lib/http');
const { authenticateUserRequest, ensureDbUserExists } = require('../lib/auth');

async function handleWorkspaceRoutes(req, res, safeUrl, ctx) {
    if (!safeUrl.startsWith('/api/user/')) return false;

    const { supabaseAdmin } = ctx;

    // 1. User Profile API
    if (safeUrl === '/api/user/profile' && req.method === 'GET') {
        const query = parseQueryParams(req.url);
        const auth = await authenticateUserRequest(req, supabaseAdmin, query.user_id);
        if (!auth.ok) {
            sendJson(req, res, auth.status, { error: auth.error });
            return true;
        }
        const userId = auth.userId;
        if (auth.source === 'local_dev') await ensureDbUserExists(supabaseAdmin, userId);

        try {
            const { data, error } = await supabaseAdmin.from('profiles').select('*').eq('id', userId).maybeSingle();
            if (error && error.code !== 'PGRST116') throw error;
            sendJson(req, res, 200, { profile: data || null });
        } catch (err) {
            sendJson(req, res, 500, { error: err.message });
        }
        return true;
    }

    if (safeUrl === '/api/user/profile' && req.method === 'POST') {
        try {
            const profile = await readJsonBody(req);
            const auth = await authenticateUserRequest(req, supabaseAdmin, profile.id || profile.user_id);
            if (!auth.ok) {
                sendJson(req, res, auth.status, { error: auth.error });
                return true;
            }
            profile.id = auth.userId;
            delete profile.user_id;
            if (auth.source === 'local_dev') await ensureDbUserExists(supabaseAdmin, profile.id);
            profile.updated_at = new Date().toISOString();

            const { data, error } = await supabaseAdmin.from('profiles').upsert(profile).select();
            if (error) throw error;
            sendJson(req, res, 200, { success: true, profile: data ? data[0] : profile });
        } catch (err) {
            console.error('[user-profile-save] Error:', err.message);
            sendJson(req, res, err.statusCode || 500, { error: err.message });
        }
        return true;
    }

    // 2. User Portfolios & Holdings API
    if (safeUrl === '/api/user/portfolios' && req.method === 'GET') {
        const query = parseQueryParams(req.url);
        const auth = await authenticateUserRequest(req, supabaseAdmin, query.user_id);
        if (!auth.ok) {
            sendJson(req, res, auth.status, { error: auth.error });
            return true;
        }
        const userId = auth.userId;
        if (auth.source === 'local_dev') await ensureDbUserExists(supabaseAdmin, userId);

        try {
            const [pRes, hRes] = await Promise.all([
                supabaseAdmin.from('user_portfolios').select('*').eq('user_id', userId).order('created_at', { ascending: true }),
                supabaseAdmin.from('portfolio_holdings').select('*').eq('user_id', userId)
            ]);

            const portfolios = (pRes.data || []).map(p => {
                const holdings = (hRes.data || []).filter(h => h.portfolio_id === p.portfolio_id);
                const allocations = {};
                holdings.forEach(h => { allocations[h.ticker] = parseFloat(h.allocation); });
                return { ...p, holdings, allocations };
            });

            sendJson(req, res, 200, { portfolios });
        } catch (err) {
            sendJson(req, res, 500, { error: err.message });
        }
        return true;
    }

    if (safeUrl === '/api/user/portfolios' && req.method === 'POST') {
        try {
            const payload = await readJsonBody(req);
            const auth = await authenticateUserRequest(req, supabaseAdmin, payload.user_id);
            if (!auth.ok) {
                sendJson(req, res, auth.status, { error: auth.error });
                return true;
            }
            const userId = auth.userId;
            if (auth.source === 'local_dev') await ensureDbUserExists(supabaseAdmin, userId);

            const portfolioData = {
                portfolio_name: payload.portfolio_name || 'My Portfolio',
                description: payload.description || '',
                strategy: payload.strategy || 'custom',
                risk_profile: payload.risk_profile || 'Balanced',
                is_default: !!payload.is_default,
                user_id: userId,
                updated_at: new Date().toISOString()
            };

            let portfolioId = payload.portfolio_id;
            if (portfolioId && portfolioId.length === 36) {
                portfolioData.portfolio_id = portfolioId;
            }

            const { data: pSaved, error: pErr } = await supabaseAdmin.from('user_portfolios').upsert(portfolioData).select();
            if (pErr) throw pErr;
            const savedP = pSaved[0];
            portfolioId = savedP.portfolio_id;

            if (payload.allocations && typeof payload.allocations === 'object') {
                await supabaseAdmin.from('portfolio_holdings').delete().eq('portfolio_id', portfolioId).eq('user_id', userId);

                const holdingRows = Object.entries(payload.allocations)
                    .filter(([_, w]) => Number(w) > 0)
                    .map(([ticker, w]) => ({
                        portfolio_id: portfolioId,
                        user_id: userId,
                        ticker,
                        allocation: Number(w),
                        target_weight: Number(w),
                        updated_at: new Date().toISOString()
                    }));

                if (holdingRows.length > 0) {
                    const { error: hErr } = await supabaseAdmin.from('portfolio_holdings').insert(holdingRows);
                    if (hErr) console.warn('[user-portfolios] Holdings save warning:', hErr.message);
                }
            }

            sendJson(req, res, 200, { success: true, portfolio: savedP });
        } catch (err) {
            console.error('[user-portfolio-save] Error:', err.message);
            sendJson(req, res, err.statusCode || 500, { error: err.message });
        }
        return true;
    }

    if (safeUrl === '/api/user/portfolios/delete' && req.method === 'POST') {
        try {
            const { portfolio_id, user_id } = await readJsonBody(req);
            const auth = await authenticateUserRequest(req, supabaseAdmin, user_id);
            if (!auth.ok) {
                sendJson(req, res, auth.status, { error: auth.error });
                return true;
            }
            const { error } = await supabaseAdmin
                .from('user_portfolios')
                .delete()
                .eq('portfolio_id', portfolio_id)
                .eq('user_id', auth.userId);
            if (error) throw error;
            sendJson(req, res, 200, { success: true });
        } catch (err) {
            sendJson(req, res, err.statusCode || 500, { error: err.message });
        }
        return true;
    }

    // 3. User Watchlists API
    if (safeUrl === '/api/user/watchlists' && req.method === 'GET') {
        const query = parseQueryParams(req.url);
        const auth = await authenticateUserRequest(req, supabaseAdmin, query.user_id);
        if (!auth.ok) {
            sendJson(req, res, auth.status, { error: auth.error });
            return true;
        }
        const userId = auth.userId;
        if (auth.source === 'local_dev') await ensureDbUserExists(supabaseAdmin, userId);

        try {
            const [wRes, iRes] = await Promise.all([
                supabaseAdmin.from('user_watchlists').select('*').eq('user_id', userId).order('created_at', { ascending: true }),
                supabaseAdmin.from('user_watchlist_items').select('*').eq('user_id', userId)
            ]);

            const watchlists = (wRes.data || []).map(w => {
                const items = (iRes.data || []).filter(item => item.watchlist_id === w.watchlist_id);
                return { ...w, items };
            });

            sendJson(req, res, 200, { watchlists });
        } catch (err) {
            sendJson(req, res, 500, { error: err.message });
        }
        return true;
    }

    if (safeUrl === '/api/user/watchlists' && req.method === 'POST') {
        try {
            const payload = await readJsonBody(req);
            const auth = await authenticateUserRequest(req, supabaseAdmin, payload.user_id);
            if (!auth.ok) {
                sendJson(req, res, auth.status, { error: auth.error });
                return true;
            }
            const userId = auth.userId;
            if (auth.source === 'local_dev') await ensureDbUserExists(supabaseAdmin, userId);

            if (payload.action === 'add_item') {
                let wId = payload.watchlist_id;
                if (!wId || wId === 'default-watchlist' || wId.length !== 36) {
                    const { data: existingWl } = await supabaseAdmin.from('user_watchlists').select('watchlist_id').eq('user_id', userId).limit(1);
                    if (existingWl && existingWl.length > 0) {
                        wId = existingWl[0].watchlist_id;
                    } else {
                        const { data: newWl } = await supabaseAdmin.from('user_watchlists').insert({ user_id: userId, name: 'My Watchlist' }).select();
                        if (newWl && newWl.length > 0) wId = newWl[0].watchlist_id;
                    }
                }
                const itemData = {
                    watchlist_id: wId,
                    user_id: userId,
                    ticker: payload.ticker,
                    notes: payload.notes || ''
                };
                const { data, error } = await supabaseAdmin.from('user_watchlist_items').upsert(itemData, { onConflict: 'watchlist_id,ticker' }).select();
                if (error) throw error;
                sendJson(req, res, 200, { success: true, item: data ? data[0] : itemData });
            } else if (payload.action === 'remove_item') {
                let query = supabaseAdmin.from('user_watchlist_items').delete().eq('ticker', payload.ticker).eq('user_id', userId);
                if (payload.watchlist_id && payload.watchlist_id.length === 36) {
                    query = query.eq('watchlist_id', payload.watchlist_id);
                }
                const { error } = await query;
                if (error) throw error;
                sendJson(req, res, 200, { success: true });
            } else {
                const wData = {
                    name: payload.name || 'My Watchlist',
                    description: payload.description || '',
                    user_id: userId,
                    updated_at: new Date().toISOString()
                };
                if (payload.watchlist_id && payload.watchlist_id.length === 36) {
                    wData.watchlist_id = payload.watchlist_id;
                }
                const { data, error } = await supabaseAdmin.from('user_watchlists').upsert(wData).select();
                if (error) throw error;
                sendJson(req, res, 200, { success: true, watchlist: data[0] });
            }
        } catch (err) {
            console.error('[user-watchlist] Error:', err.message);
            sendJson(req, res, err.statusCode || 500, { error: err.message });
        }
        return true;
    }

    // 4. Saved Analyses & Strategies API
    if (safeUrl === '/api/user/saved-analyses' && req.method === 'GET') {
        const query = parseQueryParams(req.url);
        const auth = await authenticateUserRequest(req, supabaseAdmin, query.user_id);
        if (!auth.ok) {
            sendJson(req, res, auth.status, { error: auth.error });
            return true;
        }
        const userId = auth.userId;
        if (auth.source === 'local_dev') await ensureDbUserExists(supabaseAdmin, userId);

        try {
            const { data, error } = await supabaseAdmin.from('user_saved_analyses').select('*').eq('user_id', userId).order('created_at', { ascending: false });
            if (error) throw error;
            sendJson(req, res, 200, { analyses: data || [] });
        } catch (err) {
            sendJson(req, res, 500, { error: err.message });
        }
        return true;
    }

    if (safeUrl === '/api/user/saved-analyses' && req.method === 'POST') {
        try {
            const payload = await readJsonBody(req);
            const auth = await authenticateUserRequest(req, supabaseAdmin, payload.user_id);
            if (!auth.ok) {
                sendJson(req, res, auth.status, { error: auth.error });
                return true;
            }
            const userId = auth.userId;
            if (auth.source === 'local_dev') await ensureDbUserExists(supabaseAdmin, userId);

            const item = {
                user_id: userId,
                analysis_type: payload.analysis_type || 'backtest',
                name: payload.name || 'Saved Strategy',
                description: payload.description || '',
                config: payload.config || {},
                results: payload.results || {},
                updated_at: new Date().toISOString()
            };
            if (payload.id && payload.id.length === 36) {
                item.id = payload.id;
            }

            const { data, error } = await supabaseAdmin.from('user_saved_analyses').upsert(item).select();
            if (error) throw error;
            sendJson(req, res, 200, { success: true, analysis: data[0] });
        } catch (err) {
            console.error('[user-analyses-save] Error:', err.message);
            sendJson(req, res, err.statusCode || 500, { error: err.message });
        }
        return true;
    }

    if (safeUrl === '/api/user/saved-analyses/delete' && req.method === 'POST') {
        try {
            const { id, user_id } = await readJsonBody(req);
            const auth = await authenticateUserRequest(req, supabaseAdmin, user_id);
            if (!auth.ok) {
                sendJson(req, res, auth.status, { error: auth.error });
                return true;
            }
            const { error } = await supabaseAdmin
                .from('user_saved_analyses')
                .delete()
                .eq('id', id)
                .eq('user_id', auth.userId);
            if (error) throw error;
            sendJson(req, res, 200, { success: true });
        } catch (err) {
            sendJson(req, res, err.statusCode || 500, { error: err.message });
        }
        return true;
    }

    // 5. User Preferences API
    if (safeUrl === '/api/user/preferences' && req.method === 'GET') {
        const query = parseQueryParams(req.url);
        const auth = await authenticateUserRequest(req, supabaseAdmin, query.user_id);
        if (!auth.ok) {
            sendJson(req, res, auth.status, { error: auth.error });
            return true;
        }
        const userId = auth.userId;
        if (auth.source === 'local_dev') await ensureDbUserExists(supabaseAdmin, userId);

        try {
            const { data, error } = await supabaseAdmin.from('user_preferences').select('*').eq('user_id', userId).maybeSingle();
            if (error && error.code !== 'PGRST116') throw error;
            sendJson(req, res, 200, { preferences: data || null });
        } catch (err) {
            sendJson(req, res, 500, { error: err.message });
        }
        return true;
    }

    if (safeUrl === '/api/user/preferences' && req.method === 'POST') {
        try {
            const prefs = await readJsonBody(req);
            const auth = await authenticateUserRequest(req, supabaseAdmin, prefs.user_id);
            if (!auth.ok) {
                sendJson(req, res, auth.status, { error: auth.error });
                return true;
            }
            prefs.user_id = auth.userId;
            if (auth.source === 'local_dev') await ensureDbUserExists(supabaseAdmin, prefs.user_id);
            prefs.updated_at = new Date().toISOString();

            const { data, error } = await supabaseAdmin.from('user_preferences').upsert(prefs).select();
            if (error) throw error;
            sendJson(req, res, 200, { success: true, preferences: data ? data[0] : prefs });
        } catch (err) {
            console.error('[user-preferences-save] Error:', err.message);
            sendJson(req, res, err.statusCode || 500, { error: err.message });
        }
        return true;
    }

    // 6. Data Export API
    if (safeUrl === '/api/user/export-data' && req.method === 'GET') {
        const query = parseQueryParams(req.url);
        const auth = await authenticateUserRequest(req, supabaseAdmin, query.user_id);
        if (!auth.ok) {
            sendJson(req, res, auth.status, { error: auth.error });
            return true;
        }
        const userId = auth.userId;
        if (auth.source === 'local_dev') await ensureDbUserExists(supabaseAdmin, userId);

        try {
            const [profileRes, portRes, holdRes, txRes, ledgerRes, watchRes, analysisRes] = await Promise.all([
                supabaseAdmin.from('profiles').select('*').eq('id', userId).maybeSingle(),
                supabaseAdmin.from('user_portfolios').select('*').eq('user_id', userId),
                supabaseAdmin.from('portfolio_holdings').select('*').eq('user_id', userId),
                supabaseAdmin.from('user_transactions').select('*').eq('user_id', userId).order('trade_date', { ascending: true }),
                supabaseAdmin.from('user_cash_ledger').select('*').eq('user_id', userId).order('entry_date', { ascending: true }),
                supabaseAdmin.from('user_watchlists').select('*').eq('user_id', userId),
                supabaseAdmin.from('user_saved_analyses').select('*').eq('user_id', userId)
            ]);

            sendJson(req, res, 200, {
                exported_at: new Date().toISOString(),
                profile: profileRes.data || null,
                portfolios: portRes.data || [],
                holdings: holdRes.data || [],
                transactions: txRes.data || [],
                cash_ledger: ledgerRes.data || [],
                watchlists: watchRes.data || [],
                saved_analyses: analysisRes.data || []
            });
        } catch (err) {
            sendJson(req, res, 500, { error: err.message });
        }
        return true;
    }

    // 7. Delete User Account API (strictly requires verified JWT for non-local accounts)
    if (safeUrl === '/api/user/delete-account' && req.method === 'POST') {
        try {
            const { user_id, confirm } = await readJsonBody(req);
            if (confirm !== 'DELETE') {
                sendJson(req, res, 400, { error: 'Confirmation required.' });
                return true;
            }
            const auth = await authenticateUserRequest(req, supabaseAdmin, user_id, { requireStrictForUuid: true });
            if (!auth.ok) {
                sendJson(req, res, auth.status, { error: auth.error });
                return true;
            }
            const userId = auth.userId;

            await Promise.all([
                supabaseAdmin.from('user_saved_analyses').delete().eq('user_id', userId),
                supabaseAdmin.from('user_watchlist_items').delete().eq('user_id', userId),
                supabaseAdmin.from('user_watchlists').delete().eq('user_id', userId),
                supabaseAdmin.from('user_cash_ledger').delete().eq('user_id', userId),
                supabaseAdmin.from('user_transactions').delete().eq('user_id', userId),
                supabaseAdmin.from('portfolio_holdings').delete().eq('user_id', userId),
                supabaseAdmin.from('user_portfolios').delete().eq('user_id', userId),
                supabaseAdmin.from('user_preferences').delete().eq('user_id', userId),
                supabaseAdmin.from('profiles').delete().eq('id', userId)
            ]);

            sendJson(req, res, 200, { success: true, message: 'Account and personal workspace data deleted.' });
        } catch (err) {
            console.error('[user-delete-account] Error:', err.message);
            sendJson(req, res, err.statusCode || 500, { error: err.message });
        }
        return true;
    }

    // 8. Migrate Guest Data to User Account API
    if (safeUrl === '/api/user/migrate-guest' && req.method === 'POST') {
        try {
            const { user_id, guestData } = await readJsonBody(req);
            const auth = await authenticateUserRequest(req, supabaseAdmin, user_id);
            if (!auth.ok) {
                sendJson(req, res, auth.status, { error: auth.error });
                return true;
            }
            const userId = auth.userId;
            if (auth.source === 'local_dev') await ensureDbUserExists(supabaseAdmin, userId);

            let createdPortfolio = null;

            if (guestData && guestData.allocations && Object.keys(guestData.allocations).length > 0) {
                const pName = guestData.portfolioName || 'My Custom Portfolio';
                const { data: pData, error: pErr } = await supabaseAdmin.from('user_portfolios').insert({
                    user_id: userId,
                    portfolio_name: pName,
                    description: 'Imported from Guest Session',
                    strategy: 'custom',
                    is_default: true
                }).select();

                if (!pErr && pData && pData[0]) {
                    createdPortfolio = pData[0];
                    const holdingRows = Object.entries(guestData.allocations)
                        .filter(([_, w]) => Number(w) > 0)
                        .map(([ticker, w]) => ({
                            portfolio_id: createdPortfolio.portfolio_id,
                            user_id: userId,
                            ticker,
                            allocation: Number(w),
                            target_weight: Number(w)
                        }));

                    if (holdingRows.length > 0) {
                        await supabaseAdmin.from('portfolio_holdings').insert(holdingRows);
                    }
                }
            }

            if (guestData && Array.isArray(guestData.transactions) && guestData.transactions.length > 0) {
                const txRows = guestData.transactions.map(tx => ({
                    user_id: userId,
                    portfolio_id: createdPortfolio ? createdPortfolio.portfolio_id : null,
                    ticker: tx.ticker,
                    trade_date: tx.trade_date || new Date().toISOString().split('T')[0],
                    transaction_type: tx.transaction_type || 'BUY',
                    quantity: Number(tx.quantity || 0),
                    price: Number(tx.price || 0),
                    brokerage_fees: Number(tx.brokerage_fees || 0),
                    notes: tx.notes || 'Imported from guest session'
                }));
                await supabaseAdmin.from('user_transactions').insert(txRows);
            }

            if (guestData && Array.isArray(guestData.cashLedger) && guestData.cashLedger.length > 0) {
                const cashRows = guestData.cashLedger.map(c => ({
                    user_id: userId,
                    portfolio_id: createdPortfolio ? createdPortfolio.portfolio_id : null,
                    entry_date: c.entry_date || new Date().toISOString().split('T')[0],
                    entry_type: c.entry_type || 'DEPOSIT',
                    amount: Number(c.amount || 0),
                    description: c.description || 'Imported from guest session'
                }));
                await supabaseAdmin.from('user_cash_ledger').insert(cashRows);
            }

            sendJson(req, res, 200, { success: true, migrated: true, portfolio: createdPortfolio });
        } catch (err) {
            console.error('[migrate-guest] Error:', err.message);
            sendJson(req, res, err.statusCode || 500, { error: err.message });
        }
        return true;
    }

    return false;
}

module.exports = { handleWorkspaceRoutes };
