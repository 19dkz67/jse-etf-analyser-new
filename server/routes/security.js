/**
 * server/routes/security.js
 * Enterprise Security, Authentication, RBAC, MFA, Sessions, Encrypted AI Key Vault,
 * Encrypted Preferences, Audit Trail, Export/Deletion & Backup/DR API (/api/security/*).
 */

const { sendJson, readJsonBody, parseQueryParams } = require('../lib/http');
const { authenticateUserRequest } = require('../lib/auth');
const {
    ROLES,
    ROLE_LABELS,
    ROLE_PERMISSIONS,
    DR_OBJECTIVES,
    registerAccount,
    verifyEmailToken,
    requestPasswordReset,
    confirmPasswordReset,
    authenticatePasswordLogin,
    enrollMfa,
    verifyMfaCode,
    disableMfa,
    getMfaStatus,
    createSession,
    validateSession,
    listUserSessions,
    revokeSession,
    revokeAllUserSessions,
    getUserRole,
    assignUserRole,
    saveEncryptedUserPreferences,
    getEncryptedUserPreferences,
    saveAiProviderKey,
    listAiProviderKeysMasked,
    revokeAiProviderKey,
    getAuditLogsForUser,
    getClientIp,
    exportSecurityUserArchive,
    purgeSecurityUserAccount,
    createEncryptedBackupSnapshot,
    verifyBackupSnapshot,
    restoreBackupSnapshot,
    listBackupSnapshots
} = require('../lib/enterpriseSecurity');

function extractSessionCookie(req) {
    const cookieHeader = (req && req.headers && req.headers.cookie) || '';
    const match = cookieHeader.match(/(?:^|;\s*)jse_sid=([^;]+)/);
    return match ? decodeURIComponent(match[1]) : (req.headers['x-session-id'] || null);
}

async function resolveSecurityActor(req, supabaseAdmin, fallbackUserId = null, options = {}) {
    // 1. Check valid server session cookie / header first
    const sid = extractSessionCookie(req);
    if (sid) {
        const sessRes = validateSession(sid);
        if (sessRes.ok) {
            return {
                ok: true,
                userId: sessRes.session.userId,
                email: sessRes.session.email,
                role: getUserRole(sessRes.session.userId),
                sessionId: sessRes.session.sessionId,
                mfaVerified: sessRes.session.mfaVerified,
                source: 'session'
            };
        }
    }
    // 2. Fallback to verified Supabase JWT / local dev auth
    const auth = await authenticateUserRequest(req, supabaseAdmin, fallbackUserId, options);
    if (!auth.ok) return auth;
    const role = getUserRole(auth.userId);
    return { ...auth, role };
}

async function handleSecurityRoutes(req, res, safeUrl, ctx = {}) {
    if (!safeUrl.startsWith('/api/security/')) return false;

    const { supabaseAdmin } = ctx;
    const ip = getClientIp(req);
    const userAgent = (req.headers && req.headers['user-agent']) || 'Unknown';

    // ─── 1. REGISTRATION, EMAIL VERIFICATION, LOGIN & PASSWORD RECOVERY ──────

    if (safeUrl === '/api/security/auth/register' && req.method === 'POST') {
        try {
            const body = await readJsonBody(req);
            const result = registerAccount({
                email: body.email,
                password: body.password,
                firstName: body.first_name || body.firstName,
                lastName: body.last_name || body.lastName,
                ip
            });
            sendJson(req, res, result.ok ? 201 : (result.status || 400), result);
        } catch (err) {
            sendJson(req, res, err.statusCode || 400, { error: err.message });
        }
        return true;
    }

    if (safeUrl === '/api/security/auth/verify-email' && req.method === 'POST') {
        try {
            const body = await readJsonBody(req);
            const result = verifyEmailToken({ email: body.email, token: body.token, ip });
            sendJson(req, res, result.ok ? 200 : (result.status || 400), result);
        } catch (err) {
            sendJson(req, res, err.statusCode || 400, { error: err.message });
        }
        return true;
    }

    if (safeUrl === '/api/security/auth/login' && req.method === 'POST') {
        try {
            const body = await readJsonBody(req);
            const result = authenticatePasswordLogin({
                email: body.email,
                password: body.password,
                totpCode: body.totp_code || body.totpCode || null,
                ip,
                userAgent
            });
            if (result.ok && result.session && typeof res.setHeader === 'function') {
                const secureFlag = process.env.NODE_ENV === 'production' ? '; Secure' : '';
                res.setHeader('Set-Cookie', `jse_sid=${encodeURIComponent(result.session.sessionId)}; HttpOnly; SameSite=Strict; Path=/${secureFlag}; Max-Age=86400`);
            }
            sendJson(req, res, result.ok ? 200 : (result.status || 401), result);
        } catch (err) {
            sendJson(req, res, err.statusCode || 400, { error: err.message });
        }
        return true;
    }

    if (safeUrl === '/api/security/auth/password-reset/request' && req.method === 'POST') {
        try {
            const body = await readJsonBody(req);
            const result = requestPasswordReset({ email: body.email, ip });
            sendJson(req, res, 200, result);
        } catch (err) {
            sendJson(req, res, err.statusCode || 400, { error: err.message });
        }
        return true;
    }

    if (safeUrl === '/api/security/auth/password-reset/confirm' && req.method === 'POST') {
        try {
            const body = await readJsonBody(req);
            const result = confirmPasswordReset({
                email: body.email,
                token: body.token,
                newPassword: body.new_password || body.newPassword,
                ip
            });
            sendJson(req, res, result.ok ? 200 : (result.status || 400), result);
        } catch (err) {
            sendJson(req, res, err.statusCode || 400, { error: err.message });
        }
        return true;
    }

    // ─── 2. SECURITY OVERVIEW & RBAC ROLES ───────────────────────────────────

    if (safeUrl === '/api/security/roles' && req.method === 'GET') {
        const query = parseQueryParams(req.url);
        const actor = await resolveSecurityActor(req, supabaseAdmin, query.user_id);
        const currentRole = actor.ok ? actor.role : ROLES.GUEST;
        sendJson(req, res, 200, {
            currentRole,
            currentRoleLabel: ROLE_LABELS[currentRole],
            permissions: ROLE_PERMISSIONS[currentRole] || [],
            availableRoles: Object.values(ROLES).map(r => ({
                id: r,
                label: ROLE_LABELS[r],
                permissions: ROLE_PERMISSIONS[r]
            }))
        });
        return true;
    }

    if (safeUrl === '/api/security/roles/assign' && req.method === 'POST') {
        try {
            const body = await readJsonBody(req);
            const actor = await resolveSecurityActor(req, supabaseAdmin, body.actor_user_id);
            if (!actor.ok) {
                sendJson(req, res, actor.status || 401, { error: actor.error });
                return true;
            }
            const result = assignUserRole({
                actorUserId: actor.userId,
                actorRole: actor.role,
                targetUserId: body.target_user_id || body.user_id,
                newRole: body.role,
                ip
            });
            sendJson(req, res, result.ok ? 200 : (result.status || 403), result);
        } catch (err) {
            sendJson(req, res, err.statusCode || 400, { error: err.message });
        }
        return true;
    }

    if (safeUrl === '/api/security/overview' && req.method === 'GET') {
        const query = parseQueryParams(req.url);
        const actor = await resolveSecurityActor(req, supabaseAdmin, query.user_id);
        if (!actor.ok) {
            sendJson(req, res, 200, {
                authenticated: false,
                role: ROLES.GUEST,
                roleLabel: ROLE_LABELS[ROLES.GUEST],
                permissions: ROLE_PERMISSIONS[ROLES.GUEST],
                mfa: { enabled: false, pending: false, remainingBackupCodes: 0 },
                sessions: [],
                aiKeys: listAiProviderKeysMasked(null),
                auditLogs: { entries: [], total: 0 },
                drObjectives: DR_OBJECTIVES
            });
            return true;
        }
        // Ensure at least one active session record exists for UI inspection
        let sessions = listUserSessions(actor.userId);
        if (sessions.length === 0) {
            createSession({ userId: actor.userId, email: actor.email, role: actor.role, mfaVerified: false, ip, userAgent });
            sessions = listUserSessions(actor.userId);
        }
        sendJson(req, res, 200, {
            authenticated: true,
            userId: actor.userId,
            email: actor.email || null,
            role: actor.role,
            roleLabel: ROLE_LABELS[actor.role],
            permissions: ROLE_PERMISSIONS[actor.role] || [],
            mfa: getMfaStatus(actor.userId),
            sessions,
            aiKeys: listAiProviderKeysMasked(actor.userId),
            preferences: getEncryptedUserPreferences(actor.userId),
            auditLogs: getAuditLogsForUser(actor.userId, actor.role, { limit: 30 }),
            drObjectives: DR_OBJECTIVES
        });
        return true;
    }

    // ─── 3. MULTI-FACTOR AUTHENTICATION (TOTP) ───────────────────────────────

    if (safeUrl === '/api/security/mfa/status' && req.method === 'GET') {
        const query = parseQueryParams(req.url);
        const actor = await resolveSecurityActor(req, supabaseAdmin, query.user_id);
        if (!actor.ok) {
            sendJson(req, res, actor.status || 401, { error: actor.error });
            return true;
        }
        sendJson(req, res, 200, getMfaStatus(actor.userId));
        return true;
    }

    if (safeUrl === '/api/security/mfa/enroll' && req.method === 'POST') {
        try {
            const body = await readJsonBody(req);
            const actor = await resolveSecurityActor(req, supabaseAdmin, body.user_id);
            if (!actor.ok) {
                sendJson(req, res, actor.status || 401, { error: actor.error });
                return true;
            }
            const result = enrollMfa(actor.userId, actor.email || body.email || 'investor@jse-etf.co.za', { ip });
            sendJson(req, res, 200, result);
        } catch (err) {
            sendJson(req, res, err.statusCode || 400, { error: err.message });
        }
        return true;
    }

    if (safeUrl === '/api/security/mfa/verify' && req.method === 'POST') {
        try {
            const body = await readJsonBody(req);
            const actor = await resolveSecurityActor(req, supabaseAdmin, body.user_id);
            if (!actor.ok) {
                sendJson(req, res, actor.status || 401, { error: actor.error });
                return true;
            }
            const result = verifyMfaCode(actor.userId, body.code, { activatePending: true, ip });
            sendJson(req, res, result.ok ? 200 : (result.status || 401), result);
        } catch (err) {
            sendJson(req, res, err.statusCode || 400, { error: err.message });
        }
        return true;
    }

    if (safeUrl === '/api/security/mfa/disable' && req.method === 'POST') {
        try {
            const body = await readJsonBody(req);
            const actor = await resolveSecurityActor(req, supabaseAdmin, body.user_id);
            if (!actor.ok) {
                sendJson(req, res, actor.status || 401, { error: actor.error });
                return true;
            }
            sendJson(req, res, 200, disableMfa(actor.userId, { ip }));
        } catch (err) {
            sendJson(req, res, err.statusCode || 400, { error: err.message });
        }
        return true;
    }

    // ─── 4. SESSION MANAGEMENT ───────────────────────────────────────────────

    if (safeUrl === '/api/security/sessions' && req.method === 'GET') {
        const query = parseQueryParams(req.url);
        const actor = await resolveSecurityActor(req, supabaseAdmin, query.user_id);
        if (!actor.ok) {
            sendJson(req, res, actor.status || 401, { error: actor.error });
            return true;
        }
        sendJson(req, res, 200, { sessions: listUserSessions(actor.userId) });
        return true;
    }

    if (safeUrl === '/api/security/sessions/revoke' && req.method === 'POST') {
        try {
            const body = await readJsonBody(req);
            const actor = await resolveSecurityActor(req, supabaseAdmin, body.user_id);
            if (!actor.ok) {
                sendJson(req, res, actor.status || 401, { error: actor.error });
                return true;
            }
            const result = revokeSession(actor.userId, body.session_id || body.sessionId, { actorRole: actor.role, ip });
            sendJson(req, res, result.ok ? 200 : (result.status || 400), result);
        } catch (err) {
            sendJson(req, res, err.statusCode || 400, { error: err.message });
        }
        return true;
    }

    if (safeUrl === '/api/security/sessions/revoke-all' && req.method === 'POST') {
        try {
            const body = await readJsonBody(req);
            const actor = await resolveSecurityActor(req, supabaseAdmin, body.user_id);
            if (!actor.ok) {
                sendJson(req, res, actor.status || 401, { error: actor.error });
                return true;
            }
            sendJson(req, res, 200, revokeAllUserSessions(actor.userId, { ip, reason: 'user_signout_all' }));
        } catch (err) {
            sendJson(req, res, err.statusCode || 400, { error: err.message });
        }
        return true;
    }

    // ─── 5. ENCRYPTED USER PREFERENCES ───────────────────────────────────────

    if (safeUrl === '/api/security/preferences' && req.method === 'GET') {
        const query = parseQueryParams(req.url);
        const actor = await resolveSecurityActor(req, supabaseAdmin, query.user_id);
        if (!actor.ok) {
            sendJson(req, res, actor.status || 401, { error: actor.error });
            return true;
        }
        sendJson(req, res, 200, { preferences: getEncryptedUserPreferences(actor.userId), encryption: 'AES-256-GCM' });
        return true;
    }

    if (safeUrl === '/api/security/preferences' && req.method === 'POST') {
        try {
            const body = await readJsonBody(req);
            const actor = await resolveSecurityActor(req, supabaseAdmin, body.user_id);
            if (!actor.ok) {
                sendJson(req, res, actor.status || 401, { error: actor.error });
                return true;
            }
            sendJson(req, res, 200, saveEncryptedUserPreferences(actor.userId, body.preferences || body, { ip }));
        } catch (err) {
            sendJson(req, res, err.statusCode || 400, { error: err.message });
        }
        return true;
    }

    // ─── 6. SERVER-SIDE ENCRYPTED AI PROVIDER KEY VAULT ──────────────────────

    if (safeUrl === '/api/security/ai-keys' && req.method === 'GET') {
        const query = parseQueryParams(req.url);
        const actor = await resolveSecurityActor(req, supabaseAdmin, query.user_id);
        if (!actor.ok) {
            sendJson(req, res, actor.status || 401, { error: actor.error });
            return true;
        }
        sendJson(req, res, 200, { providers: listAiProviderKeysMasked(actor.userId) });
        return true;
    }

    if (safeUrl === '/api/security/ai-keys' && req.method === 'POST') {
        try {
            const body = await readJsonBody(req);
            const actor = await resolveSecurityActor(req, supabaseAdmin, body.user_id);
            if (!actor.ok) {
                sendJson(req, res, actor.status || 401, { error: actor.error });
                return true;
            }
            const result = saveAiProviderKey(actor.userId, body.provider, body.api_key || body.apiKey, body.label, { ip });
            sendJson(req, res, result.ok ? 200 : (result.status || 400), result);
        } catch (err) {
            sendJson(req, res, err.statusCode || 400, { error: err.message });
        }
        return true;
    }

    if ((safeUrl === '/api/security/ai-keys/revoke' && req.method === 'POST') || (safeUrl === '/api/security/ai-keys' && req.method === 'DELETE')) {
        try {
            const body = await readJsonBody(req);
            const actor = await resolveSecurityActor(req, supabaseAdmin, body.user_id);
            if (!actor.ok) {
                sendJson(req, res, actor.status || 401, { error: actor.error });
                return true;
            }
            sendJson(req, res, 200, revokeAiProviderKey(actor.userId, body.provider, { ip }));
        } catch (err) {
            sendJson(req, res, err.statusCode || 400, { error: err.message });
        }
        return true;
    }

    // ─── 7. AUDIT LOGS ───────────────────────────────────────────────────────

    if (safeUrl === '/api/security/audit-logs' && req.method === 'GET') {
        const query = parseQueryParams(req.url);
        const actor = await resolveSecurityActor(req, supabaseAdmin, query.user_id);
        if (!actor.ok) {
            sendJson(req, res, actor.status || 401, { error: actor.error });
            return true;
        }
        sendJson(req, res, 200, getAuditLogsForUser(actor.userId, actor.role, { limit: query.limit, scope: query.scope }));
        return true;
    }

    // ─── 8. PERSONAL DATA EXPORT & ACCOUNT DELETION ──────────────────────────

    if (safeUrl === '/api/security/export-data' && req.method === 'GET') {
        const query = parseQueryParams(req.url);
        const actor = await resolveSecurityActor(req, supabaseAdmin, query.user_id);
        if (!actor.ok) {
            sendJson(req, res, actor.status || 401, { error: actor.error });
            return true;
        }
        sendJson(req, res, 200, exportSecurityUserArchive(actor.userId, actor.email, { ip }));
        return true;
    }

    if (safeUrl === '/api/security/delete-account' && req.method === 'POST') {
        try {
            const body = await readJsonBody(req);
            const actor = await resolveSecurityActor(req, supabaseAdmin, body.user_id, { requireStrictForUuid: true });
            if (!actor.ok) {
                sendJson(req, res, actor.status || 401, { error: actor.error });
                return true;
            }
            const result = purgeSecurityUserAccount(actor.userId, { confirm: Boolean(body.confirm), ip });
            sendJson(req, res, result.ok ? 200 : (result.status || 400), result);
        } catch (err) {
            sendJson(req, res, err.statusCode || 400, { error: err.message });
        }
        return true;
    }

    // ─── 9. BACKUP & DISASTER RECOVERY (ADMINISTRATOR ONLY) ──────────────────

    if (safeUrl === '/api/security/backup/list' && req.method === 'GET') {
        const query = parseQueryParams(req.url);
        const actor = await resolveSecurityActor(req, supabaseAdmin, query.user_id);
        if (!actor.ok) {
            sendJson(req, res, actor.status || 401, { error: actor.error });
            return true;
        }
        const resObj = listBackupSnapshots({ actorRole: actor.role });
        sendJson(req, res, resObj.ok ? 200 : (resObj.status || 403), resObj);
        return true;
    }

    if (safeUrl === '/api/security/backup/create' && req.method === 'POST') {
        try {
            const body = await readJsonBody(req);
            const actor = await resolveSecurityActor(req, supabaseAdmin, body.user_id);
            if (!actor.ok) {
                sendJson(req, res, actor.status || 401, { error: actor.error });
                return true;
            }
            const resObj = createEncryptedBackupSnapshot({ actorUserId: actor.userId, actorRole: actor.role, label: body.label, ip });
            sendJson(req, res, resObj.ok ? 201 : (resObj.status || 403), resObj);
        } catch (err) {
            sendJson(req, res, err.statusCode || 400, { error: err.message });
        }
        return true;
    }

    if (safeUrl === '/api/security/backup/verify' && req.method === 'POST') {
        try {
            const body = await readJsonBody(req);
            const actor = await resolveSecurityActor(req, supabaseAdmin, body.user_id);
            if (!actor.ok) {
                sendJson(req, res, actor.status || 401, { error: actor.error });
                return true;
            }
            const resObj = verifyBackupSnapshot({ actorUserId: actor.userId, actorRole: actor.role, snapshotId: body.snapshot_id || body.snapshotId, ip });
            sendJson(req, res, resObj.ok ? 200 : (resObj.status || 400), resObj);
        } catch (err) {
            sendJson(req, res, err.statusCode || 400, { error: err.message });
        }
        return true;
    }

    if (safeUrl === '/api/security/backup/restore' && req.method === 'POST') {
        try {
            const body = await readJsonBody(req);
            const actor = await resolveSecurityActor(req, supabaseAdmin, body.user_id);
            if (!actor.ok) {
                sendJson(req, res, actor.status || 401, { error: actor.error });
                return true;
            }
            const resObj = restoreBackupSnapshot({ actorUserId: actor.userId, actorRole: actor.role, snapshotId: body.snapshot_id || body.snapshotId, ip });
            sendJson(req, res, resObj.ok ? 200 : (resObj.status || 400), resObj);
        } catch (err) {
            sendJson(req, res, err.statusCode || 400, { error: err.message });
        }
        return true;
    }

    return false;
}

module.exports = { handleSecurityRoutes };
