/**
 * server/routes/workspace.js
 * Authenticated User Personal Workspace & Account API (/api/user/*).
 * Enforces JWT verification (with local dev fallback) and strict user_id ownership scoping.
 */

const { sendJson, readJsonBody, parseQueryParams } = require('../lib/http');
const { authenticateUserRequest, ensureDbUserExists } = require('../lib/auth');
const { assertResourceOwnership, getUserRole, getClientIp } = require('../lib/enterpriseSecurity');
const {
    isEncryptedValue,
    encryptPortfolioPayload,
    decryptPortfolioRow,
    encryptTransactionPayload,
    decryptTransactionRow,
    encryptCashLedgerPayload,
    decryptCashLedgerRow
} = require('../lib/vaultCrypto');
const {
    getAiUsageReport,
    consumeAiCredits,
    getPopiaConsents,
    recordPopiaConsent,
    saveOnboardingProfile,
    exportPopiaUserData,
    erasePopiaUserData
} = require('../lib/commercialStore');

async function resolveCommercialUser(req, supabaseAdmin, fallbackUserId) {
    const authHeader = (req && req.headers && req.headers['authorization']) || '';
    if (/^Bearer\s+/i.test(authHeader)) {
        const auth = await authenticateUserRequest(req, supabaseAdmin, fallbackUserId);
        if (!auth.ok) return auth;
        // Block cross-user IDOR attempts when caller specifies a different user_id alongside a verified JWT
        if (fallbackUserId && String(fallbackUserId).trim() && String(fallbackUserId).trim() !== String(auth.userId)) {
            const ownCheck = assertResourceOwnership({
                authenticatedUserId: auth.userId,
                actorRole: getUserRole(auth.userId),
                resourceOwnerId: fallbackUserId,
                resourceType: 'account_record',
                ip: getClientIp(req)
            });
            if (!ownCheck.ok) return ownCheck;
        }
        return auth;
    }
    if (process.env.NODE_ENV === 'production' && process.env.ALLOW_LOCAL_DEV_AUTH !== 'true') {
        return { ok: false, status: 401, error: 'Authorization Bearer token required in production.' };
    }
    const uid = String(fallbackUserId || req.headers['x-user-id'] || 'guest_sandbox').trim() || 'guest_sandbox';
    return { ok: true, userId: uid, email: `${uid}@jse-etf.local`, source: 'commercial_sandbox' };
}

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
                const legacyHoldings = (hRes.data || []).filter(h => h.portfolio_id === p.portfolio_id);
                return decryptPortfolioRow(userId, p, legacyHoldings);
            });
            const syncedAt = new Date().toISOString();

            sendJson(req, res, 200, { portfolios, syncedAt, lastUpdatedAt: syncedAt, encryption: 'AES-256-GCM' });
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

            // Encrypt portfolio_name, description, allocations, and holdings via AES-256-GCM
            const { row: portfolioData } = encryptPortfolioPayload(userId, payload);

            const { data: pSaved, error: pErr } = await supabaseAdmin.from('user_portfolios').upsert(portfolioData).select();
            if (pErr) throw pErr;
            const savedP = pSaved[0];
            const portfolioId = savedP.portfolio_id;

            // Remove any legacy plaintext rows in portfolio_holdings so tickers & weights never sit unencrypted
            if (payload.allocations && typeof payload.allocations === 'object') {
                await supabaseAdmin.from('portfolio_holdings').delete().eq('portfolio_id', portfolioId).eq('user_id', userId);
            }

            const decryptedPortfolio = decryptPortfolioRow(userId, savedP, []);
            sendJson(req, res, 200, { success: true, portfolio: decryptedPortfolio, encryption: 'AES-256-GCM' });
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

            const decryptedPortfolios = (portRes.data || []).map(p => {
                const legacyHoldings = (holdRes.data || []).filter(h => h.portfolio_id === p.portfolio_id);
                return decryptPortfolioRow(userId, p, legacyHoldings);
            });
            const decryptedHoldings = decryptedPortfolios.flatMap(p => p.holdings || []);
            const decryptedTxs = (txRes.data || []).map(tx => decryptTransactionRow(userId, tx));
            const decryptedCash = (ledgerRes.data || []).map(c => decryptCashLedgerRow(userId, c));

            sendJson(req, res, 200, {
                exported_at: new Date().toISOString(),
                encryption: 'AES-256-GCM',
                profile: profileRes.data || null,
                portfolios: decryptedPortfolios,
                holdings: decryptedHoldings,
                transactions: decryptedTxs,
                cash_ledger: decryptedCash,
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
                const { row: encPortfolioRow } = encryptPortfolioPayload(userId, {
                    portfolio_name: pName,
                    description: 'Imported from Guest Session',
                    strategy: 'custom',
                    is_default: true,
                    allocations: guestData.allocations
                });
                const { data: pData, error: pErr } = await supabaseAdmin.from('user_portfolios').insert(encPortfolioRow).select();

                if (!pErr && pData && pData[0]) {
                    createdPortfolio = decryptPortfolioRow(userId, pData[0], []);
                }
            }

            if (guestData && Array.isArray(guestData.transactions) && guestData.transactions.length > 0) {
                const txRows = guestData.transactions.map(tx => encryptTransactionPayload(userId, {
                    ...tx,
                    portfolio_id: createdPortfolio ? createdPortfolio.portfolio_id : null,
                    notes: tx.notes || 'Imported from guest session'
                }).row);
                await supabaseAdmin.from('user_transactions').insert(txRows);
            }

            if (guestData && Array.isArray(guestData.cashLedger) && guestData.cashLedger.length > 0) {
                const cashRows = guestData.cashLedger.map(c => encryptCashLedgerPayload(userId, {
                    ...c,
                    portfolio_id: createdPortfolio ? createdPortfolio.portfolio_id : null,
                    description: c.description || 'Imported from guest session'
                }).row);
                await supabaseAdmin.from('user_cash_ledger').insert(cashRows);
            }

            sendJson(req, res, 200, { success: true, migrated: true, encryption: 'AES-256-GCM', portfolio: createdPortfolio });
        } catch (err) {
            console.error('[migrate-guest] Error:', err.message);
            sendJson(req, res, err.statusCode || 500, { error: err.message });
        }
        return true;
    }

    // 9. One-Click Vault Encryption Migration (encrypts any legacy unencrypted rows in-place)
    if (safeUrl === '/api/user/encrypt-vault' && req.method === 'POST') {
        try {
            const body = await readJsonBody(req);
            const auth = await authenticateUserRequest(req, supabaseAdmin, body.user_id);
            if (!auth.ok) {
                sendJson(req, res, auth.status, { error: auth.error });
                return true;
            }
            const userId = auth.userId;

            const [pRes, hRes, txRes, cashRes] = await Promise.all([
                supabaseAdmin.from('user_portfolios').select('*').eq('user_id', userId),
                supabaseAdmin.from('portfolio_holdings').select('*').eq('user_id', userId),
                supabaseAdmin.from('user_transactions').select('*').eq('user_id', userId),
                supabaseAdmin.from('user_cash_ledger').select('*').eq('user_id', userId)
            ]);

            let encryptedPortfolios = 0;
            let encryptedTransactions = 0;
            let encryptedCash = 0;

            for (const p of (pRes.data || [])) {
                const legacyHoldings = (hRes.data || []).filter(h => h.portfolio_id === p.portfolio_id);
                if (!isEncryptedValue(p.portfolio_name) || !isEncryptedValue(p.description) || legacyHoldings.length > 0) {
                    const dec = decryptPortfolioRow(userId, p, legacyHoldings);
                    const { row } = encryptPortfolioPayload(userId, dec);
                    await supabaseAdmin.from('user_portfolios').update({
                        portfolio_name: row.portfolio_name,
                        description: row.description,
                        updated_at: row.updated_at
                    }).eq('portfolio_id', p.portfolio_id).eq('user_id', userId);
                    if (legacyHoldings.length > 0) {
                        await supabaseAdmin.from('portfolio_holdings').delete().eq('portfolio_id', p.portfolio_id).eq('user_id', userId);
                    }
                    encryptedPortfolios += 1;
                }
            }

            for (const tx of (txRes.data || [])) {
                if (!isEncryptedValue(tx.notes)) {
                    const { row } = encryptTransactionPayload(userId, tx);
                    await supabaseAdmin.from('user_transactions').update({
                        ticker: row.ticker,
                        transaction_type: row.transaction_type,
                        quantity: row.quantity,
                        price: row.price,
                        brokerage_fees: row.brokerage_fees,
                        notes: row.notes
                    }).eq('transaction_id', tx.transaction_id).eq('user_id', userId);
                    encryptedTransactions += 1;
                }
            }

            for (const c of (cashRes.data || [])) {
                if (!isEncryptedValue(c.description)) {
                    const { row } = encryptCashLedgerPayload(userId, c);
                    await supabaseAdmin.from('user_cash_ledger').update({
                        entry_type: row.entry_type,
                        amount: row.amount,
                        description: row.description
                    }).eq('ledger_id', c.ledger_id).eq('user_id', userId);
                    encryptedCash += 1;
                }
            }

            sendJson(req, res, 200, {
                success: true,
                encryption: 'AES-256-GCM',
                migrated: {
                    portfolios: encryptedPortfolios,
                    transactions: encryptedTransactions,
                    cash_ledger: encryptedCash
                }
            });
        } catch (err) {
            console.error('[user-encrypt-vault] Error:', err.message);
            sendJson(req, res, err.statusCode || 500, { error: err.message });
        }
        return true;
    }

    // 10. Phase 5 — AI Credits & Cost Analytics (/api/user/ai-usage, /api/user/ai-credits/consume)
    if (safeUrl === '/api/user/ai-usage' && req.method === 'GET') {
        const query = parseQueryParams(req.url);
        const auth = await resolveCommercialUser(req, supabaseAdmin, query.user_id);
        if (!auth.ok) {
            sendJson(req, res, auth.status, { error: auth.error });
            return true;
        }
        sendJson(req, res, 200, getAiUsageReport(auth.userId));
        return true;
    }

    if (safeUrl === '/api/user/ai-credits/consume' && req.method === 'POST') {
        try {
            const body = await readJsonBody(req);
            const auth = await resolveCommercialUser(req, supabaseAdmin, body.user_id);
            if (!auth.ok) {
                sendJson(req, res, auth.status, { error: auth.error });
                return true;
            }
            const result = consumeAiCredits({
                userId: auth.userId,
                action: body.action || 'etf_ask_ai',
                credits: body.credits,
                estimatedCostUsd: body.estimated_cost_usd || 0,
                ticker: body.ticker || null,
                provider: body.provider || 'deterministic_etf_engine',
                enforce: body.enforce
            });
            sendJson(req, res, 200, result);
        } catch (err) {
            sendJson(req, res, err.statusCode || 400, { error: err.message });
        }
        return true;
    }

    // 11. Phase 5 — POPIA Consents, Onboarding, Right of Access Export & Section 24 Erasure
    if (safeUrl === '/api/user/popia/consents' && req.method === 'GET') {
        const query = parseQueryParams(req.url);
        const auth = await resolveCommercialUser(req, supabaseAdmin, query.user_id);
        if (!auth.ok) {
            sendJson(req, res, auth.status, { error: auth.error });
            return true;
        }
        sendJson(req, res, 200, getPopiaConsents(auth.userId));
        return true;
    }

    if (safeUrl === '/api/user/popia/consents' && req.method === 'POST') {
        try {
            const body = await readJsonBody(req);
            const auth = await resolveCommercialUser(req, supabaseAdmin, body.user_id);
            if (!auth.ok) {
                sendJson(req, res, auth.status, { error: auth.error });
                return true;
            }
            const ip = (req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '').toString().split(',')[0].trim();
            const record = recordPopiaConsent({
                userId: auth.userId,
                consentType: body.consent_type,
                granted: Boolean(body.granted),
                version: body.version || '2026.1',
                ipAddress: ip
            });
            sendJson(req, res, 200, record);
        } catch (err) {
            sendJson(req, res, err.statusCode || 400, { error: err.message });
        }
        return true;
    }

    if (safeUrl === '/api/user/onboarding' && req.method === 'POST') {
        try {
            const body = await readJsonBody(req);
            const auth = await resolveCommercialUser(req, supabaseAdmin, body.user_id);
            if (!auth.ok) {
                sendJson(req, res, auth.status, { error: auth.error });
                return true;
            }
            const saved = saveOnboardingProfile(auth.userId, body);
            if (body.popia_accepted) {
                recordPopiaConsent({ userId: auth.userId, consentType: 'privacy_popia', granted: true });
                recordPopiaConsent({ userId: auth.userId, consentType: 'terms_and_research_disclaimer', granted: true });
            }
            sendJson(req, res, 200, { status: 'saved', onboarding: saved });
        } catch (err) {
            sendJson(req, res, err.statusCode || 400, { error: err.message });
        }
        return true;
    }

    if (safeUrl === '/api/user/popia/export-data' && req.method === 'GET') {
        const query = parseQueryParams(req.url);
        const auth = await resolveCommercialUser(req, supabaseAdmin, query.user_id);
        if (!auth.ok) {
            sendJson(req, res, auth.status, { error: auth.error });
            return true;
        }
        sendJson(req, res, 200, exportPopiaUserData(auth.userId, auth.email));
        return true;
    }

    if (safeUrl === '/api/user/popia/erase' && req.method === 'POST') {
        try {
            const body = await readJsonBody(req);
            const auth = await resolveCommercialUser(req, supabaseAdmin, body.user_id);
            if (!auth.ok) {
                sendJson(req, res, auth.status, { error: auth.error });
                return true;
            }
            sendJson(req, res, 200, erasePopiaUserData(auth.userId, Boolean(body.confirm)));
        } catch (err) {
            sendJson(req, res, err.statusCode || 400, { error: err.message });
        }
        return true;
    }

    return false;
}

module.exports = { handleWorkspaceRoutes };
