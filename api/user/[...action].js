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
        // 1. User Profile
        if (action === 'profile') {
            if (req.method === 'GET') {
                const userId = getDbUserId(query.user_id);
                await ensureDbUserExists(userId);
                const { data, error } = await supabaseAdmin.from('profiles').select('*').eq('id', userId).maybeSingle();
                if (error && error.code !== 'PGRST116') throw error;
                sendJson(req, res, 200, { profile: data || null });
                return;
            }
            if (req.method === 'POST') {
                const profile = await parseBody(req);
                profile.id = getDbUserId(profile.id || profile.user_id);
                await ensureDbUserExists(profile.id);
                profile.updated_at = new Date().toISOString();
                const { data, error } = await supabaseAdmin.from('profiles').upsert(profile).select();
                if (error) throw error;
                sendJson(req, res, 200, { success: true, profile: data ? data[0] : profile });
                return;
            }
        }

        // 2. User Portfolios & Holdings
        if (action === 'portfolios') {
            if (req.method === 'GET') {
                const userId = getDbUserId(query.user_id);
                await ensureDbUserExists(userId);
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
                return;
            }
            if (req.method === 'POST') {
                const payload = await parseBody(req);
                const userId = getDbUserId(payload.user_id);
                await ensureDbUserExists(userId);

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
                    await supabaseAdmin.from('portfolio_holdings').delete().eq('portfolio_id', portfolioId);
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
                        await supabaseAdmin.from('portfolio_holdings').insert(holdingRows);
                    }
                }
                sendJson(req, res, 200, { success: true, portfolio: savedP });
                return;
            }
        }

        // Delete Portfolio
        if (action === 'portfolios/delete' && req.method === 'POST') {
            const { portfolio_id } = await parseBody(req);
            await supabaseAdmin.from('portfolio_holdings').delete().eq('portfolio_id', portfolio_id);
            const { error } = await supabaseAdmin.from('user_portfolios').delete().eq('portfolio_id', portfolio_id);
            if (error) throw error;
            sendJson(req, res, 200, { success: true });
            return;
        }

        // 3. User Watchlists
        if (action === 'watchlists') {
            if (req.method === 'GET') {
                const userId = getDbUserId(query.user_id);
                await ensureDbUserExists(userId);
                const { data, error } = await supabaseAdmin.from('user_watchlists').select('*').eq('user_id', userId).order('created_at', { ascending: true });
                if (error) throw error;
                sendJson(req, res, 200, { watchlists: data || [] });
                return;
            }
            if (req.method === 'POST') {
                const payload = await parseBody(req);
                const userId = getDbUserId(payload.user_id);
                await ensureDbUserExists(userId);
                const item = {
                    user_id: userId,
                    ticker: payload.ticker,
                    watchlist_name: payload.watchlist_name || 'Default Watchlist',
                    notes: payload.notes || ''
                };
                const { data, error } = await supabaseAdmin.from('user_watchlists').upsert(item).select();
                if (error) throw error;
                sendJson(req, res, 200, { success: true, item: data ? data[0] : item });
                return;
            }
            if (req.method === 'DELETE') {
                const payload = await parseBody(req);
                const userId = getDbUserId(payload.user_id || query.user_id);
                const ticker = payload.ticker || query.ticker;
                const { error } = await supabaseAdmin.from('user_watchlists').delete().eq('user_id', userId).eq('ticker', ticker);
                if (error) throw error;
                sendJson(req, res, 200, { success: true });
                return;
            }
        }

        // 4. Saved Analyses
        if (action === 'saved-analyses') {
            if (req.method === 'GET') {
                const userId = getDbUserId(query.user_id);
                await ensureDbUserExists(userId);
                const { data, error } = await supabaseAdmin.from('user_saved_analyses').select('*').eq('user_id', userId).order('created_at', { ascending: false });
                if (error) throw error;
                sendJson(req, res, 200, { analyses: data || [] });
                return;
            }
            if (req.method === 'POST') {
                const payload = await parseBody(req);
                const userId = getDbUserId(payload.user_id);
                await ensureDbUserExists(userId);
                const record = {
                    user_id: userId,
                    analysis_name: payload.analysis_name || 'My Analysis',
                    analysis_type: payload.analysis_type || 'custom',
                    config: payload.config || {},
                    results_summary: payload.results_summary || {},
                    updated_at: new Date().toISOString()
                };
                if (payload.analysis_id && payload.analysis_id.length === 36) record.analysis_id = payload.analysis_id;
                const { data, error } = await supabaseAdmin.from('user_saved_analyses').upsert(record).select();
                if (error) throw error;
                sendJson(req, res, 200, { success: true, analysis: data ? data[0] : record });
                return;
            }
        }

        if (action === 'saved-analyses/delete' && req.method === 'POST') {
            const { analysis_id } = await parseBody(req);
            const { error } = await supabaseAdmin.from('user_saved_analyses').delete().eq('analysis_id', analysis_id);
            if (error) throw error;
            sendJson(req, res, 200, { success: true });
            return;
        }

        // 5. User Preferences
        if (action === 'preferences') {
            if (req.method === 'GET') {
                const userId = getDbUserId(query.user_id);
                await ensureDbUserExists(userId);
                const { data, error } = await supabaseAdmin.from('user_preferences').select('*').eq('user_id', userId).maybeSingle();
                if (error && error.code !== 'PGRST116') throw error;
                sendJson(req, res, 200, { preferences: data ? data.preferences : {} });
                return;
            }
            if (req.method === 'POST') {
                const payload = await parseBody(req);
                const userId = getDbUserId(payload.user_id);
                await ensureDbUserExists(userId);
                const record = {
                    user_id: userId,
                    preferences: payload.preferences || {},
                    updated_at: new Date().toISOString()
                };
                const { error } = await supabaseAdmin.from('user_preferences').upsert(record, { onConflict: 'user_id' });
                if (error) throw error;
                sendJson(req, res, 200, { success: true });
                return;
            }
        }

        // 6. Migrate Guest Data
        if (action === 'migrate-guest' && req.method === 'POST') {
            const payload = await parseBody(req);
            const userId = getDbUserId(payload.user_id);
            await ensureDbUserExists(userId);
            const guestData = payload.guest_data || {};

            let createdPortfolio = null;
            if (guestData && guestData.allocations && Object.keys(guestData.allocations).length > 0) {
                const pData = {
                    user_id: userId,
                    portfolio_name: guestData.portfolio_name || 'Guest Portfolio',
                    strategy: 'custom',
                    risk_profile: 'Balanced',
                    is_default: true,
                    updated_at: new Date().toISOString()
                };
                const { data: pSaved } = await supabaseAdmin.from('user_portfolios').insert(pData).select();
                if (pSaved && pSaved[0]) {
                    createdPortfolio = pSaved[0];
                    const hRows = Object.entries(guestData.allocations)
                        .filter(([_, w]) => Number(w) > 0)
                        .map(([ticker, w]) => ({
                            portfolio_id: createdPortfolio.portfolio_id,
                            user_id: userId,
                            ticker,
                            allocation: Number(w),
                            target_weight: Number(w),
                            updated_at: new Date().toISOString()
                        }));
                    if (hRows.length > 0) await supabaseAdmin.from('portfolio_holdings').insert(hRows);
                }
            }

            if (guestData && Array.isArray(guestData.watchlist) && guestData.watchlist.length > 0) {
                const wRows = guestData.watchlist.map(ticker => ({
                    user_id: userId,
                    ticker,
                    watchlist_name: 'Guest Watchlist'
                }));
                await supabaseAdmin.from('user_watchlists').upsert(wRows, { onConflict: 'user_id,ticker' });
            }

            sendJson(req, res, 200, { success: true, migrated: true, portfolio: createdPortfolio });
            return;
        }

        sendJson(req, res, 404, { error: `Endpoint /api/user/${action} not found` });
    } catch (err) {
        console.error(`[api/user/${action}] Error:`, err.message);
        sendJson(req, res, 500, { error: err.message });
    }
};
