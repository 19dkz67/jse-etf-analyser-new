/**
 * server/lib/enterpriseSecurity.js
 * JSE ETF Analyzer — Enterprise Security, Authentication, RBAC, TOTP MFA,
 * Session Management, Rate Limiting, Hash-Chained Audit Logging, Encrypted
 * AI Provider Key Vault, Encrypted Preferences, Account Deletion/Export,
 * and Backup & Disaster Recovery Engine (Prompt 15).
 */

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { encryptString, decryptString, encryptJson, decryptJson } = require('./vaultCrypto');

const ROOT_DIR = path.resolve(__dirname, '../..');
const SECURITY_STORE_FILE = process.env.VERCEL
    ? path.join(os.tmpdir(), 'jse_enterprise_security_store.json')
    : path.join(ROOT_DIR, '.enterprise_security_store.json');
const BACKUP_DIR = process.env.VERCEL
    ? path.join(os.tmpdir(), 'jse_security_backups')
    : path.join(ROOT_DIR, '.security_backups');

// ─── 1. ROLE-BASED ACCESS CONTROL (6 REQUIRED ROLES) ─────────────────────────

const ROLES = Object.freeze({
    GUEST: 'guest',
    FREE_INVESTOR: 'free_investor',
    PRO_INVESTOR: 'pro_investor',
    PREMIUM_INVESTOR: 'premium_investor',
    INSTITUTIONAL_USER: 'institutional_user',
    ADMINISTRATOR: 'administrator'
});

const ROLE_LABELS = Object.freeze({
    [ROLES.GUEST]: 'Guest',
    [ROLES.FREE_INVESTOR]: 'Free Investor',
    [ROLES.PRO_INVESTOR]: 'Pro Investor',
    [ROLES.PREMIUM_INVESTOR]: 'Premium Investor',
    [ROLES.INSTITUTIONAL_USER]: 'Institutional User',
    [ROLES.ADMINISTRATOR]: 'Administrator'
});

const ROLE_HIERARCHY = Object.freeze({
    [ROLES.GUEST]: 0,
    [ROLES.FREE_INVESTOR]: 1,
    [ROLES.PRO_INVESTOR]: 2,
    [ROLES.PREMIUM_INVESTOR]: 3,
    [ROLES.INSTITUTIONAL_USER]: 4,
    [ROLES.ADMINISTRATOR]: 5
});

const ROLE_PERMISSIONS = Object.freeze({
    [ROLES.GUEST]: [
        'etfs:read',
        'sandbox:local'
    ],
    [ROLES.FREE_INVESTOR]: [
        'etfs:read',
        'portfolios:own:read',
        'portfolios:own:write',
        'transactions:own:read',
        'transactions:own:write',
        'preferences:own',
        'mfa:own',
        'sessions:own',
        'audit:own:read',
        'account:export',
        'account:delete'
    ],
    [ROLES.PRO_INVESTOR]: [
        'etfs:read',
        'portfolios:own:read',
        'portfolios:own:write',
        'portfolios:unlimited',
        'transactions:own:read',
        'transactions:own:write',
        'optimizer:run',
        'backtester:full',
        'reports:pdf_excel',
        'ai_keys:own',
        'preferences:own',
        'mfa:own',
        'sessions:own',
        'audit:own:read',
        'account:export',
        'account:delete'
    ],
    [ROLES.PREMIUM_INVESTOR]: [
        'etfs:read',
        'portfolios:own:read',
        'portfolios:own:write',
        'portfolios:unlimited',
        'transactions:own:read',
        'transactions:own:write',
        'optimizer:run',
        'backtester:full',
        'quant_lab:full',
        'ai_committee:run',
        'reports:pdf_excel',
        'ai_keys:own',
        'preferences:own',
        'mfa:own',
        'sessions:own',
        'audit:own:read',
        'account:export',
        'account:delete'
    ],
    [ROLES.INSTITUTIONAL_USER]: [
        'etfs:read',
        'portfolios:own:read',
        'portfolios:own:write',
        'portfolios:unlimited',
        'transactions:own:read',
        'transactions:own:write',
        'optimizer:run',
        'backtester:full',
        'quant_lab:full',
        'ai_committee:run',
        'reports:pdf_excel',
        'reports:white_label',
        'api_v1:access',
        'workspaces:team',
        'ai_keys:own',
        'preferences:own',
        'mfa:own',
        'sessions:own',
        'audit:own:read',
        'account:export',
        'account:delete'
    ],
    [ROLES.ADMINISTRATOR]: [
        '*',
        'admin:roles:manage',
        'admin:audit:read_all',
        'admin:backup:manage',
        'admin:rate_limits:inspect',
        'admin:users:manage'
    ]
});

function isValidRole(role) {
    return Object.values(ROLES).includes(String(role || '').toLowerCase());
}

function hasPermission(role, permission) {
    const cleanRole = isValidRole(role) ? String(role).toLowerCase() : ROLES.GUEST;
    const perms = ROLE_PERMISSIONS[cleanRole] || [];
    return perms.includes('*') || perms.includes(permission);
}

function mapPlanToRole(planCode) {
    const p = String(planCode || '').toLowerCase();
    if (p === 'enterprise' || p === 'advisor' || p === 'institutional') return ROLES.INSTITUTIONAL_USER;
    if (p === 'professional' || p === 'premium') return ROLES.PREMIUM_INVESTOR;
    if (p === 'investor' || p === 'pro') return ROLES.PRO_INVESTOR;
    return ROLES.FREE_INVESTOR;
}

// ─── 2. PERSISTENT ENTERPRISE SECURITY STORE ─────────────────────────────────

function createEmptyStore() {
    return {
        version: '15.0',
        users: {},             // emailLower -> { userId, email, firstName, lastName, passwordHash, passwordSalt, emailVerified, verificationTokenHash, verificationExpiresAt, resetTokenHash, resetExpiresAt, role, failedLoginCount, lockedUntil, createdAt, updatedAt }
        userRoles: {},         // userId -> role
        mfaFactors: {},        // userId -> { enabled, secretEnc, backupCodeHashes: string[], enrolledAt, verifiedAt }
        sessions: {},          // sessionId -> { sessionId, userId, email, role, mfaVerified, csrfToken, ip, userAgent, createdAt, lastActivityAt, expiresAt, revoked, revokedAt }
        preferences: {},       // userId -> encryptedJson envelope
        aiProviderKeys: {},    // userId -> { [provider]: { encryptedKey, last4, label, updatedAt } }
        auditLogs: [],         // hash-chained immutable entries
        backups: []            // metadata list of encrypted DR snapshots
    };
}

let _storeCache = null;

function loadSecurityStore() {
    if (_storeCache) return _storeCache;
    try {
        if (fs.existsSync(SECURITY_STORE_FILE)) {
            const parsed = JSON.parse(fs.readFileSync(SECURITY_STORE_FILE, 'utf8'));
            if (parsed && typeof parsed === 'object') {
                _storeCache = { ...createEmptyStore(), ...parsed };
                return _storeCache;
            }
        }
    } catch (err) {
        console.warn('[enterprise-security] Failed to load store, starting clean:', err.message);
    }
    _storeCache = createEmptyStore();
    return _storeCache;
}

function saveSecurityStore() {
    if (!_storeCache) return;
    const json = JSON.stringify(_storeCache, null, 2);
    const tmp = `${SECURITY_STORE_FILE}.tmp`;
    try {
        fs.writeFileSync(tmp, json, { encoding: 'utf8', mode: 0o600 });
        fs.renameSync(tmp, SECURITY_STORE_FILE);
    } catch (_) {
        try { fs.writeFileSync(SECURITY_STORE_FILE, json, 'utf8'); } catch (__) {}
        try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); } catch (__) {}
    }
}

function resetSecurityStoreForTesting() {
    _storeCache = createEmptyStore();
    _rateBuckets.clear();
    try { if (fs.existsSync(SECURITY_STORE_FILE)) fs.unlinkSync(SECURITY_STORE_FILE); } catch (_) {}
}

// ─── 3. PASSWORD STRENGTH & SCRYPT HASHING ───────────────────────────────────

const COMMON_WEAK_PASSWORDS = new Set([
    'password123!',
    'defaultpassword123!',
    'admin123456!',
    'qwerty123456!',
    'welcome123!',
    'jseetf123456!'
]);

function validatePasswordStrength(password) {
    const pw = String(password || '');
    const issues = [];
    if (pw.length < 10) issues.push('Password must be at least 10 characters long.');
    if (pw.length > 128) issues.push('Password must not exceed 128 characters.');
    if (!/[A-Z]/.test(pw)) issues.push('Password must include at least one uppercase letter.');
    if (!/[a-z]/.test(pw)) issues.push('Password must include at least one lowercase letter.');
    if (!/[0-9]/.test(pw)) issues.push('Password must include at least one digit.');
    if (!/[^A-Za-z0-9]/.test(pw)) issues.push('Password must include at least one special character.');
    if (COMMON_WEAK_PASSWORDS.has(pw.toLowerCase())) issues.push('Password is on the compromised/common password denylist.');
    return { valid: issues.length === 0, issues };
}

function hashPasswordScrypt(password) {
    const salt = crypto.randomBytes(16).toString('hex');
    const derived = crypto.scryptSync(String(password), salt, 64).toString('hex');
    return { salt, hash: derived };
}

function verifyPasswordScrypt(password, salt, expectedHash) {
    if (!salt || !expectedHash) return false;
    try {
        const derived = crypto.scryptSync(String(password), String(salt), 64);
        const expected = Buffer.from(String(expectedHash), 'hex');
        if (derived.length !== expected.length) return false;
        return crypto.timingSafeEqual(derived, expected);
    } catch (_) {
        return false;
    }
}

function sha256Hex(value) {
    return crypto.createHash('sha256').update(String(value || '')).digest('hex');
}

function timingSafeHexEqual(a, b) {
    try {
        const ba = Buffer.from(String(a || ''), 'hex');
        const bb = Buffer.from(String(b || ''), 'hex');
        if (ba.length === 0 || ba.length !== bb.length) return false;
        return crypto.timingSafeEqual(ba, bb);
    } catch (_) {
        return false;
    }
}

// ─── 4. HASH-CHAINED IMMUTABLE SECURITY AUDIT LOGGING ────────────────────────

function appendAuditLog({
    actorUserId = 'anonymous',
    actorRole = ROLES.GUEST,
    action,
    resource = 'security',
    outcome = 'success',
    severity = 'info',
    ip = '127.0.0.1',
    metadata = {}
}) {
    const store = loadSecurityStore();
    const prevEntry = store.auditLogs.length > 0 ? store.auditLogs[store.auditLogs.length - 1] : null;
    const prevHash = prevEntry ? prevEntry.entryHash : 'GENESIS';
    const entry = {
        eventId: `evt_${crypto.randomBytes(8).toString('hex')}`,
        timestamp: new Date().toISOString(),
        actorUserId: String(actorUserId || 'anonymous'),
        actorRole: String(actorRole || ROLES.GUEST),
        action: String(action || 'unknown'),
        resource: String(resource || 'security'),
        outcome: String(outcome || 'success'),
        severity: String(severity || 'info'),
        ip: String(ip || '127.0.0.1'),
        metadata: sanitizeMetadata(metadata),
        prevHash
    };
    const canonical = JSON.stringify(entry);
    entry.entryHash = sha256Hex(canonical);
    store.auditLogs.push(entry);
    // Keep last 5000 entries in local file store
    if (store.auditLogs.length > 5000) {
        store.auditLogs = store.auditLogs.slice(-5000);
    }
    saveSecurityStore();
    return entry;
}

function sanitizeMetadata(obj) {
    if (!obj || typeof obj !== 'object') return {};
    const REDACT_KEYS = /password|secret|token|apikey|api_key|authorization|private_key/i;
    const out = {};
    for (const [k, v] of Object.entries(obj)) {
        if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
        if (REDACT_KEYS.test(k)) {
            out[k] = '[REDACTED]';
        } else if (v && typeof v === 'object' && !Array.isArray(v)) {
            out[k] = sanitizeMetadata(v);
        } else {
            out[k] = v;
        }
    }
    return out;
}

function verifyAuditChainIntegrity() {
    const store = loadSecurityStore();
    const logs = store.auditLogs || [];
    let prevHash = 'GENESIS';
    for (let i = 0; i < logs.length; i++) {
        const item = logs[i];
        if (i === 0 && item.prevHash !== 'GENESIS' && logs.length < 5000) {
            return { valid: false, brokenAtIndex: i, reason: 'Invalid genesis link' };
        }
        if (i > 0 && item.prevHash !== prevHash) {
            return { valid: false, brokenAtIndex: i, reason: 'Broken hash chain prevHash mismatch' };
        }
        const { entryHash, ...withoutHash } = item;
        const recomputed = sha256Hex(JSON.stringify(withoutHash));
        if (recomputed !== entryHash) {
            return { valid: false, brokenAtIndex: i, reason: 'Tampered entry hash mismatch' };
        }
        prevHash = entryHash;
    }
    return { valid: true, totalEntries: logs.length };
}

function getAuditLogsForUser(actorUserId, actorRole, options = {}) {
    const store = loadSecurityStore();
    const limit = Math.min(200, Math.max(1, Number(options.limit) || 50));
    const isAdmin = actorRole === ROLES.ADMINISTRATOR;
    const filtered = isAdmin && options.scope === 'all'
        ? store.auditLogs
        : store.auditLogs.filter(e => e.actorUserId === String(actorUserId));
    return {
        entries: filtered.slice(-limit).reverse(),
        total: filtered.length,
        chainIntegrity: verifyAuditChainIntegrity()
    };
}

// ─── 5. REGISTRATION, EMAIL VERIFICATION, LOGIN & PASSWORD RECOVERY ──────────

function isValidEmail(email) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(email || '').trim());
}

function registerAccount({ email, password, firstName = '', lastName = '', ip = '127.0.0.1' }) {
    const cleanEmail = String(email || '').trim().toLowerCase();
    if (!isValidEmail(cleanEmail)) {
        return { ok: false, status: 400, error: 'Please provide a valid email address.' };
    }
    const pwCheck = validatePasswordStrength(password);
    if (!pwCheck.valid) {
        return { ok: false, status: 400, error: pwCheck.issues[0], issues: pwCheck.issues };
    }

    const store = loadSecurityStore();
    if (store.users[cleanEmail]) {
        appendAuditLog({ action: 'register_duplicate', resource: 'auth', outcome: 'rejected', severity: 'warning', ip, metadata: { email: cleanEmail } });
        return { ok: false, status: 409, error: 'An account with this email address already exists.' };
    }

    const userId = crypto.randomUUID();
    const { salt, hash } = hashPasswordScrypt(password);
    const verificationToken = crypto.randomBytes(32).toString('hex');
    const now = new Date().toISOString();

    const user = {
        userId,
        email: cleanEmail,
        firstName: String(firstName || cleanEmail.split('@')[0]).slice(0, 60),
        lastName: String(lastName || '').slice(0, 60),
        passwordSalt: salt,
        passwordHash: hash,
        emailVerified: false,
        verificationTokenHash: sha256Hex(verificationToken),
        verificationExpiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
        resetTokenHash: null,
        resetExpiresAt: null,
        role: ROLES.FREE_INVESTOR,
        failedLoginCount: 0,
        lockedUntil: null,
        createdAt: now,
        updatedAt: now
    };

    store.users[cleanEmail] = user;
    store.userRoles[userId] = ROLES.FREE_INVESTOR;
    saveSecurityStore();

    appendAuditLog({
        actorUserId: userId,
        actorRole: ROLES.FREE_INVESTOR,
        action: 'account_registered',
        resource: 'auth',
        outcome: 'success',
        severity: 'info',
        ip,
        metadata: { email: cleanEmail, emailVerified: false }
    });

    const response = {
        ok: true,
        userId,
        email: cleanEmail,
        role: ROLES.FREE_INVESTOR,
        emailVerified: false,
        verificationRequired: true,
        message: 'Account created. Please verify your email address within 24 hours.'
    };
    // Only return raw verification token in non-production for automated testing / local dev mail preview
    if (process.env.NODE_ENV !== 'production') {
        response.devVerificationToken = verificationToken;
    }
    return response;
}

function verifyEmailToken({ email, token, ip = '127.0.0.1' }) {
    const cleanEmail = String(email || '').trim().toLowerCase();
    const store = loadSecurityStore();
    const user = store.users[cleanEmail];
    if (!user || !user.verificationTokenHash) {
        return { ok: false, status: 400, error: 'Invalid or expired verification token.' };
    }
    if (user.verificationExpiresAt && new Date(user.verificationExpiresAt).getTime() < Date.now()) {
        return { ok: false, status: 400, error: 'Verification link has expired. Request a new verification email.' };
    }
    if (!timingSafeHexEqual(sha256Hex(token), user.verificationTokenHash)) {
        appendAuditLog({ actorUserId: user.userId, actorRole: user.role, action: 'email_verification_failed', resource: 'auth', outcome: 'denied', severity: 'warning', ip });
        return { ok: false, status: 400, error: 'Invalid or expired verification token.' };
    }

    user.emailVerified = true;
    user.verificationTokenHash = null;
    user.verificationExpiresAt = null;
    user.updatedAt = new Date().toISOString();
    saveSecurityStore();

    appendAuditLog({
        actorUserId: user.userId,
        actorRole: user.role,
        action: 'email_verified',
        resource: 'auth',
        outcome: 'success',
        severity: 'info',
        ip
    });

    return { ok: true, userId: user.userId, email: user.email, emailVerified: true };
}

function requestPasswordReset({ email, ip = '127.0.0.1' }) {
    const cleanEmail = String(email || '').trim().toLowerCase();
    const store = loadSecurityStore();
    const user = store.users[cleanEmail];

    const genericMsg = 'If an account matches that email address, a password recovery link valid for 30 minutes has been issued.';
    if (!user) {
        appendAuditLog({ action: 'password_reset_requested_unknown', resource: 'auth', outcome: 'ignored', severity: 'info', ip });
        return { ok: true, message: genericMsg };
    }

    const resetToken = crypto.randomBytes(32).toString('hex');
    user.resetTokenHash = sha256Hex(resetToken);
    user.resetExpiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();
    user.updatedAt = new Date().toISOString();
    saveSecurityStore();

    appendAuditLog({
        actorUserId: user.userId,
        actorRole: user.role,
        action: 'password_reset_requested',
        resource: 'auth',
        outcome: 'success',
        severity: 'warning',
        ip
    });

    const out = { ok: true, message: genericMsg };
    if (process.env.NODE_ENV !== 'production') {
        out.devResetToken = resetToken;
    }
    return out;
}

function confirmPasswordReset({ email, token, newPassword, ip = '127.0.0.1' }) {
    const cleanEmail = String(email || '').trim().toLowerCase();
    const pwCheck = validatePasswordStrength(newPassword);
    if (!pwCheck.valid) {
        return { ok: false, status: 400, error: pwCheck.issues[0], issues: pwCheck.issues };
    }

    const store = loadSecurityStore();
    const user = store.users[cleanEmail];
    if (!user || !user.resetTokenHash || !user.resetExpiresAt) {
        return { ok: false, status: 400, error: 'Invalid or expired password recovery token.' };
    }
    if (new Date(user.resetExpiresAt).getTime() < Date.now()) {
        return { ok: false, status: 400, error: 'Password recovery token has expired.' };
    }
    if (!timingSafeHexEqual(sha256Hex(token), user.resetTokenHash)) {
        appendAuditLog({ actorUserId: user.userId, actorRole: user.role, action: 'password_reset_invalid_token', resource: 'auth', outcome: 'denied', severity: 'warning', ip });
        return { ok: false, status: 400, error: 'Invalid or expired password recovery token.' };
    }

    const { salt, hash } = hashPasswordScrypt(newPassword);
    user.passwordSalt = salt;
    user.passwordHash = hash;
    user.resetTokenHash = null;
    user.resetExpiresAt = null;
    user.failedLoginCount = 0;
    user.lockedUntil = null;
    user.updatedAt = new Date().toISOString();

    // Security best practice: revoke all existing sessions after password reset
    revokeAllUserSessions(user.userId, { ip, reason: 'password_reset' });
    saveSecurityStore();

    appendAuditLog({
        actorUserId: user.userId,
        actorRole: user.role,
        action: 'password_reset_completed',
        resource: 'auth',
        outcome: 'success',
        severity: 'warning',
        ip
    });

    return { ok: true, message: 'Password updated securely. All prior sessions have been signed out.' };
}

function authenticatePasswordLogin({ email, password, totpCode = null, ip = '127.0.0.1', userAgent = 'Unknown' }) {
    const cleanEmail = String(email || '').trim().toLowerCase();
    const store = loadSecurityStore();
    const user = store.users[cleanEmail];
    if (!user) {
        appendAuditLog({ action: 'login_failed', resource: 'auth', outcome: 'denied', severity: 'warning', ip, metadata: { reason: 'unknown_user' } });
        return { ok: false, status: 401, error: 'Invalid email address or password.' };
    }

    if (user.lockedUntil && new Date(user.lockedUntil).getTime() > Date.now()) {
        const retrySec = Math.ceil((new Date(user.lockedUntil).getTime() - Date.now()) / 1000);
        appendAuditLog({ actorUserId: user.userId, actorRole: user.role, action: 'login_blocked_lockout', resource: 'auth', outcome: 'denied', severity: 'high', ip });
        return { ok: false, status: 423, error: `Account temporarily locked due to repeated failed sign-in attempts. Try again in ${retrySec}s.`, retryAfterSec: retrySec };
    }

    const pwValid = verifyPasswordScrypt(password, user.passwordSalt, user.passwordHash);
    if (!pwValid) {
        user.failedLoginCount = (user.failedLoginCount || 0) + 1;
        if (user.failedLoginCount >= 5) {
            user.lockedUntil = new Date(Date.now() + 15 * 60 * 1000).toISOString();
        }
        saveSecurityStore();
        appendAuditLog({
            actorUserId: user.userId,
            actorRole: user.role,
            action: 'login_failed',
            resource: 'auth',
            outcome: 'denied',
            severity: user.failedLoginCount >= 5 ? 'high' : 'warning',
            ip,
            metadata: { failedAttempts: user.failedLoginCount, locked: Boolean(user.lockedUntil) }
        });
        return { ok: false, status: 401, error: 'Invalid email address or password.' };
    }

    if (!user.emailVerified) {
        return { ok: false, status: 403, error: 'Email verification required before sign-in.', code: 'EMAIL_NOT_VERIFIED' };
    }

    // Check MFA if enrolled
    const mfa = store.mfaFactors[user.userId];
    let mfaVerified = false;
    if (mfa && mfa.enabled) {
        if (!totpCode) {
            return { ok: false, status: 401, mfaRequired: true, code: 'MFA_REQUIRED', error: 'Multi-factor authentication code required.' };
        }
        const mfaRes = verifyMfaCode(user.userId, totpCode, { ip });
        if (!mfaRes.ok) {
            return { ok: false, status: 401, mfaRequired: true, error: mfaRes.error || 'Invalid MFA verification code.' };
        }
        mfaVerified = true;
    }

    user.failedLoginCount = 0;
    user.lockedUntil = null;
    user.updatedAt = new Date().toISOString();
    saveSecurityStore();

    const role = getUserRole(user.userId);
    const session = createSession({ userId: user.userId, email: user.email, role, mfaVerified, ip, userAgent });

    appendAuditLog({
        actorUserId: user.userId,
        actorRole: role,
        action: 'login_success',
        resource: 'auth',
        outcome: 'success',
        severity: 'info',
        ip,
        metadata: { mfaVerified, sessionId: session.sessionId }
    });

    return {
        ok: true,
        user: {
            id: user.userId,
            email: user.email,
            first_name: user.firstName,
            last_name: user.lastName,
            role,
            roleLabel: ROLE_LABELS[role],
            emailVerified: user.emailVerified,
            mfaEnabled: Boolean(mfa && mfa.enabled)
        },
        session
    };
}

// ─── 6. MULTI-FACTOR AUTHENTICATION (RFC 6238 TOTP + BACKUP CODES) ───────────

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function base32Encode(buffer) {
    let bits = 0;
    let value = 0;
    let output = '';
    for (const byte of buffer) {
        value = (value << 8) | byte;
        bits += 8;
        while (bits >= 5) {
            output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
            bits -= 5;
        }
    }
    if (bits > 0) {
        output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
    }
    return output;
}

function base32Decode(str) {
    const clean = String(str || '').toUpperCase().replace(/[^A-Z2-7]/g, '');
    let bits = 0;
    let value = 0;
    const out = [];
    for (const ch of clean) {
        const idx = BASE32_ALPHABET.indexOf(ch);
        if (idx === -1) continue;
        value = (value << 5) | idx;
        bits += 5;
        if (bits >= 8) {
            out.push((value >>> (bits - 8)) & 0xff);
            bits -= 8;
        }
    }
    return Buffer.from(out);
}

function generateTotpCode(base32Secret, timestampMs = Date.now(), stepSec = 30, digits = 6) {
    const key = base32Decode(base32Secret);
    const counter = Math.floor(timestampMs / 1000 / stepSec);
    const buf = Buffer.alloc(8);
    buf.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
    buf.writeUInt32BE(counter >>> 0, 4);
    const hmac = crypto.createHmac('sha1', key).update(buf).digest();
    const offset = hmac[hmac.length - 1] & 0x0f;
    const codeInt = ((hmac[offset] & 0x7f) << 24)
        | ((hmac[offset + 1] & 0xff) << 16)
        | ((hmac[offset + 2] & 0xff) << 8)
        | (hmac[offset + 3] & 0xff);
    return String(codeInt % Math.pow(10, digits)).padStart(digits, '0');
}

function verifyTotpToken(base32Secret, code, windowSteps = 1) {
    const cleanCode = String(code || '').replace(/\s+/g, '');
    if (!/^\d{6}$/.test(cleanCode)) return false;
    const now = Date.now();
    for (let offset = -windowSteps; offset <= windowSteps; offset++) {
        const expected = generateTotpCode(base32Secret, now + offset * 30 * 1000);
        if (crypto.timingSafeEqual(Buffer.from(cleanCode), Buffer.from(expected))) {
            return true;
        }
    }
    return false;
}

function enrollMfa(userId, email = 'investor@jse-etf.co.za', { ip = '127.0.0.1' } = {}) {
    const store = loadSecurityStore();
    const rawSecret = base32Encode(crypto.randomBytes(20));
    const backupCodes = Array.from({ length: 8 }, () =>
        `${crypto.randomBytes(2).toString('hex').toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`
    );
    const secretEnc = encryptString(rawSecret, `${userId}:mfa_secret`);

    store.mfaFactors[userId] = {
        enabled: false,
        pending: true,
        secretEnc,
        backupCodeHashes: backupCodes.map(c => sha256Hex(c)),
        enrolledAt: new Date().toISOString(),
        verifiedAt: null
    };
    saveSecurityStore();

    const issuer = encodeURIComponent('JSE ETF Analyzer');
    const label = encodeURIComponent(`JSE ETF Analyzer:${email}`);
    const otpauthUri = `otpauth://totp/${label}?secret=${rawSecret}&issuer=${issuer}&algorithm=SHA1&digits=6&period=30`;

    appendAuditLog({
        actorUserId: userId,
        actorRole: getUserRole(userId),
        action: 'mfa_enrollment_started',
        resource: 'mfa',
        outcome: 'success',
        severity: 'info',
        ip
    });

    return {
        ok: true,
        secret: rawSecret,
        otpauthUri,
        backupCodes,
        instructions: 'Scan the QR/URI in Google Authenticator, Authy, or 1Password, then confirm with a 6-digit code.'
    };
}

function verifyMfaCode(userId, code, { activatePending = false, ip = '127.0.0.1' } = {}) {
    const store = loadSecurityStore();
    const record = store.mfaFactors[userId];
    if (!record || !record.secretEnc) {
        return { ok: false, status: 400, error: 'MFA is not enrolled for this account.' };
    }

    const secret = decryptString(record.secretEnc, `${userId}:mfa_secret`);
    const cleanInput = String(code || '').trim().toUpperCase();
    let matched = verifyTotpToken(secret, cleanInput, 1);
    let usedBackupCode = false;

    if (!matched && Array.isArray(record.backupCodeHashes)) {
        const inputHash = sha256Hex(cleanInput);
        const idx = record.backupCodeHashes.findIndex(h => timingSafeHexEqual(h, inputHash));
        if (idx >= 0) {
            matched = true;
            usedBackupCode = true;
            record.backupCodeHashes.splice(idx, 1);
        }
    }

    if (!matched) {
        appendAuditLog({
            actorUserId: userId,
            actorRole: getUserRole(userId),
            action: 'mfa_verification_failed',
            resource: 'mfa',
            outcome: 'denied',
            severity: 'warning',
            ip
        });
        return { ok: false, status: 401, error: 'Invalid 6-digit authenticator code or recovery code.' };
    }

    if (activatePending || record.pending) {
        record.enabled = true;
        record.pending = false;
        record.verifiedAt = new Date().toISOString();
    }
    saveSecurityStore();

    appendAuditLog({
        actorUserId: userId,
        actorRole: getUserRole(userId),
        action: activatePending ? 'mfa_enabled' : 'mfa_verified',
        resource: 'mfa',
        outcome: 'success',
        severity: 'info',
        ip,
        metadata: { usedBackupCode, remainingBackupCodes: (record.backupCodeHashes || []).length }
    });

    return {
        ok: true,
        enabled: record.enabled,
        usedBackupCode,
        remainingBackupCodes: (record.backupCodeHashes || []).length
    };
}

function disableMfa(userId, { ip = '127.0.0.1' } = {}) {
    const store = loadSecurityStore();
    delete store.mfaFactors[userId];
    saveSecurityStore();

    appendAuditLog({
        actorUserId: userId,
        actorRole: getUserRole(userId),
        action: 'mfa_disabled',
        resource: 'mfa',
        outcome: 'success',
        severity: 'warning',
        ip
    });

    return { ok: true, enabled: false };
}

function getMfaStatus(userId) {
    const store = loadSecurityStore();
    const record = store.mfaFactors[userId];
    return {
        enabled: Boolean(record && record.enabled),
        pending: Boolean(record && record.pending),
        enrolledAt: record?.enrolledAt || null,
        verifiedAt: record?.verifiedAt || null,
        remainingBackupCodes: Array.isArray(record?.backupCodeHashes) ? record.backupCodeHashes.length : 0
    };
}

// ─── 7. SECURE SESSION MANAGEMENT ────────────────────────────────────────────

const SESSION_IDLE_TIMEOUT_MS = 30 * 60 * 1000;      // 30 minutes
const SESSION_MAX_LIFETIME_MS = 24 * 60 * 60 * 1000; // 24 hours

function createSession({ userId, email = null, role = ROLES.FREE_INVESTOR, mfaVerified = false, ip = '127.0.0.1', userAgent = 'Unknown' }) {
    const store = loadSecurityStore();
    const sessionId = `sess_${crypto.randomBytes(24).toString('base64url')}`;
    const csrfToken = crypto.randomBytes(24).toString('base64url');
    const now = Date.now();
    const session = {
        sessionId,
        userId: String(userId),
        email,
        role: isValidRole(role) ? role : ROLES.FREE_INVESTOR,
        mfaVerified: Boolean(mfaVerified),
        csrfToken,
        ip: String(ip || '127.0.0.1'),
        userAgent: String(userAgent || 'Unknown').slice(0, 160),
        createdAt: new Date(now).toISOString(),
        lastActivityAt: new Date(now).toISOString(),
        expiresAt: new Date(now + SESSION_MAX_LIFETIME_MS).toISOString(),
        revoked: false,
        revokedAt: null
    };
    store.sessions[sessionId] = session;
    saveSecurityStore();
    return session;
}

function validateSession(sessionId) {
    if (!sessionId) return { ok: false, error: 'Missing session ID.' };
    const store = loadSecurityStore();
    const sess = store.sessions[sessionId];
    if (!sess || sess.revoked) {
        return { ok: false, error: 'Session is revoked or invalid.' };
    }
    const now = Date.now();
    if (new Date(sess.expiresAt).getTime() < now) {
        sess.revoked = true;
        sess.revokedAt = new Date(now).toISOString();
        saveSecurityStore();
        return { ok: false, error: 'Session expired (absolute lifetime exceeded).' };
    }
    if (now - new Date(sess.lastActivityAt).getTime() > SESSION_IDLE_TIMEOUT_MS) {
        sess.revoked = true;
        sess.revokedAt = new Date(now).toISOString();
        saveSecurityStore();
        return { ok: false, error: 'Session expired due to inactivity.' };
    }
    sess.lastActivityAt = new Date(now).toISOString();
    saveSecurityStore();
    return { ok: true, session: sess };
}

function listUserSessions(userId) {
    const store = loadSecurityStore();
    const now = Date.now();
    return Object.values(store.sessions)
        .filter(s => s.userId === String(userId) && !s.revoked && new Date(s.expiresAt).getTime() > now)
        .map(({ csrfToken, ...safe }) => safe)
        .sort((a, b) => new Date(b.lastActivityAt) - new Date(a.lastActivityAt));
}

function revokeSession(userId, sessionId, { actorRole = ROLES.FREE_INVESTOR, ip = '127.0.0.1' } = {}) {
    const store = loadSecurityStore();
    const sess = store.sessions[sessionId];
    if (!sess) return { ok: false, status: 404, error: 'Session not found.' };
    if (sess.userId !== String(userId) && actorRole !== ROLES.ADMINISTRATOR) {
        appendAuditLog({ actorUserId: userId, actorRole, action: 'cross_user_session_revoke_denied', resource: 'session', outcome: 'denied', severity: 'high', ip });
        return { ok: false, status: 403, error: 'Forbidden: cannot revoke another user session.' };
    }
    sess.revoked = true;
    sess.revokedAt = new Date().toISOString();
    saveSecurityStore();
    appendAuditLog({ actorUserId: userId, actorRole, action: 'session_revoked', resource: 'session', outcome: 'success', severity: 'info', ip, metadata: { sessionId } });
    return { ok: true, sessionId };
}

function revokeAllUserSessions(userId, { ip = '127.0.0.1', reason = 'user_request' } = {}) {
    const store = loadSecurityStore();
    let count = 0;
    const now = new Date().toISOString();
    Object.values(store.sessions).forEach(s => {
        if (s.userId === String(userId) && !s.revoked) {
            s.revoked = true;
            s.revokedAt = now;
            count++;
        }
    });
    saveSecurityStore();
    appendAuditLog({ actorUserId: userId, actorRole: getUserRole(userId), action: 'all_sessions_revoked', resource: 'session', outcome: 'success', severity: 'warning', ip, metadata: { count, reason } });
    return { ok: true, revokedCount: count };
}

// ─── 8. ROLE MANAGEMENT & OWNERSHIP ISOLATION ────────────────────────────────

function getUserRole(userId, fallbackPlan = null) {
    if (!userId || userId === 'guest' || userId === 'guest_sandbox') return ROLES.GUEST;
    const store = loadSecurityStore();
    if (store.userRoles[userId] && isValidRole(store.userRoles[userId])) {
        return store.userRoles[userId];
    }
    // Check env configured admin list
    const adminIds = (process.env.ADMIN_USER_IDS || '').split(',').map(s => s.trim()).filter(Boolean);
    if (adminIds.includes(String(userId))) return ROLES.ADMINISTRATOR;
    if (fallbackPlan) return mapPlanToRole(fallbackPlan);
    return ROLES.FREE_INVESTOR;
}

function assignUserRole({ actorUserId, actorRole, targetUserId, newRole, ip = '127.0.0.1' }) {
    if (actorRole !== ROLES.ADMINISTRATOR) {
        appendAuditLog({
            actorUserId,
            actorRole,
            action: 'role_assignment_denied',
            resource: 'rbac',
            outcome: 'denied',
            severity: 'high',
            ip,
            metadata: { targetUserId, attemptedRole: newRole }
        });
        return { ok: false, status: 403, error: 'Forbidden: Administrator role required to modify user roles.' };
    }
    const cleanRole = String(newRole || '').toLowerCase();
    if (!isValidRole(cleanRole)) {
        return { ok: false, status: 400, error: `Invalid role. Allowed roles: ${Object.values(ROLES).join(', ')}` };
    }
    const store = loadSecurityStore();
    const prevRole = getUserRole(targetUserId);
    store.userRoles[targetUserId] = cleanRole;
    Object.values(store.users).forEach(u => {
        if (u.userId === targetUserId) u.role = cleanRole;
    });
    saveSecurityStore();

    appendAuditLog({
        actorUserId,
        actorRole,
        action: 'role_assigned',
        resource: 'rbac',
        outcome: 'success',
        severity: 'warning',
        ip,
        metadata: { targetUserId, previousRole: prevRole, newRole: cleanRole }
    });

    return { ok: true, userId: targetUserId, role: cleanRole, roleLabel: ROLE_LABELS[cleanRole] };
}

function assertResourceOwnership({ authenticatedUserId, actorRole = ROLES.FREE_INVESTOR, resourceOwnerId, resourceType = 'portfolio', ip = '127.0.0.1' }) {
    if (!authenticatedUserId) {
        return { ok: false, status: 401, error: 'Authentication required.' };
    }
    if (String(authenticatedUserId) === String(resourceOwnerId)) {
        return { ok: true };
    }
    appendAuditLog({
        actorUserId: authenticatedUserId,
        actorRole,
        action: 'cross_user_access_denied',
        resource: resourceType,
        outcome: 'denied',
        severity: 'high',
        ip,
        metadata: { targetOwnerId: resourceOwnerId }
    });
    return { ok: false, status: 403, error: `Forbidden: you cannot access another user's ${resourceType}.` };
}

// ─── 9. ENCRYPTED USER PREFERENCES & SERVER-SIDE AI PROVIDER KEY VAULT ───────

const ALLOWED_AI_PROVIDERS = new Set(['gemini', 'openai', 'anthropic']);

function saveEncryptedUserPreferences(userId, prefsObj, { ip = '127.0.0.1' } = {}) {
    const store = loadSecurityStore();
    const safePrefs = {
        currency: String(prefsObj.currency || 'ZAR').slice(0, 8),
        theme: prefsObj.theme === 'light' ? 'light' : 'dark',
        experienceMode: prefsObj.experienceMode === 'beginner' ? 'beginner' : 'pro',
        riskProfile: String(prefsObj.riskProfile || prefsObj.risk_profile || 'Balanced').slice(0, 32),
        defaultBenchmark: String(prefsObj.defaultBenchmark || prefsObj.default_benchmark || 'STX40').slice(0, 16),
        defaultChartPeriod: String(prefsObj.defaultChartPeriod || prefsObj.default_chart_period || '1Y').slice(0, 12),
        dripEnabled: prefsObj.dripEnabled !== false,
        emailNotifications: Boolean(prefsObj.emailNotifications),
        updatedAt: new Date().toISOString()
    };
    store.preferences[userId] = encryptJson(safePrefs, `${userId}:preferences`);
    saveSecurityStore();
    appendAuditLog({ actorUserId: userId, actorRole: getUserRole(userId), action: 'preferences_saved_encrypted', resource: 'preferences', outcome: 'success', severity: 'info', ip });
    return { ok: true, preferences: safePrefs, encryption: 'AES-256-GCM' };
}

function getEncryptedUserPreferences(userId) {
    const store = loadSecurityStore();
    const enc = store.preferences[userId];
    if (!enc) {
        return {
            currency: 'ZAR',
            theme: 'dark',
            experienceMode: 'pro',
            riskProfile: 'Balanced',
            defaultBenchmark: 'STX40',
            defaultChartPeriod: '1Y',
            dripEnabled: true,
            emailNotifications: false
        };
    }
    return decryptJson(enc, `${userId}:preferences`) || {};
}

function saveAiProviderKey(userId, provider, rawApiKey, label = '', { ip = '127.0.0.1' } = {}) {
    const cleanProvider = String(provider || '').trim().toLowerCase();
    if (!ALLOWED_AI_PROVIDERS.has(cleanProvider)) {
        return { ok: false, status: 400, error: `Unsupported AI provider. Supported: ${[...ALLOWED_AI_PROVIDERS].join(', ')}` };
    }
    const cleanKey = String(rawApiKey || '').trim();
    if (cleanKey.length < 16 || cleanKey.length > 256) {
        return { ok: false, status: 400, error: 'API key format appears invalid (expected 16–256 characters).' };
    }

    const store = loadSecurityStore();
    if (!store.aiProviderKeys[userId]) store.aiProviderKeys[userId] = {};
    const encryptedKey = encryptString(cleanKey, `${userId}:ai_key:${cleanProvider}`);
    const last4 = cleanKey.slice(-4);
    const updatedAt = new Date().toISOString();

    store.aiProviderKeys[userId][cleanProvider] = {
        provider: cleanProvider,
        encryptedKey,
        last4,
        label: String(label || `${cleanProvider.toUpperCase()} Key`).slice(0, 60),
        updatedAt
    };
    saveSecurityStore();

    appendAuditLog({
        actorUserId: userId,
        actorRole: getUserRole(userId),
        action: 'ai_provider_key_stored',
        resource: `ai_key:${cleanProvider}`,
        outcome: 'success',
        severity: 'warning',
        ip,
        metadata: { provider: cleanProvider, last4 }
    });

    return {
        ok: true,
        provider: cleanProvider,
        configured: true,
        maskedKey: `••••••••••••${last4}`,
        last4,
        updatedAt,
        encryption: 'AES-256-GCM (Server-Side Vault)'
    };
}

function listAiProviderKeysMasked(userId) {
    const store = loadSecurityStore();
    const userKeys = store.aiProviderKeys[userId] || {};
    return [...ALLOWED_AI_PROVIDERS].map(provider => {
        const entry = userKeys[provider];
        const envConfigured =
            (provider === 'gemini' && Boolean((process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim())) ||
            (provider === 'openai' && Boolean((process.env.OPENAI_API_KEY || '').trim())) ||
            (provider === 'anthropic' && Boolean((process.env.ANTHROPIC_API_KEY || '').trim()));
        return {
            provider,
            userKeyConfigured: Boolean(entry && entry.encryptedKey),
            serverEnvConfigured: envConfigured,
            maskedKey: entry ? `••••••••••••${entry.last4}` : null,
            label: entry?.label || null,
            updatedAt: entry?.updatedAt || null
        };
    });
}

function revokeAiProviderKey(userId, provider, { ip = '127.0.0.1' } = {}) {
    const cleanProvider = String(provider || '').trim().toLowerCase();
    const store = loadSecurityStore();
    if (store.aiProviderKeys[userId] && store.aiProviderKeys[userId][cleanProvider]) {
        delete store.aiProviderKeys[userId][cleanProvider];
        saveSecurityStore();
        appendAuditLog({
            actorUserId: userId,
            actorRole: getUserRole(userId),
            action: 'ai_provider_key_revoked',
            resource: `ai_key:${cleanProvider}`,
            outcome: 'success',
            severity: 'warning',
            ip
        });
        return { ok: true, provider: cleanProvider, revoked: true };
    }
    return { ok: true, provider: cleanProvider, revoked: false };
}

/**
 * Strictly server-side resolver for AI provider credentials.
 * Never exposed to the browser; prefers user's server-encrypted vault key, then server process.env.
 */
function resolveServerAiProviderKey(userId, provider = 'gemini') {
    const cleanProvider = String(provider || 'gemini').toLowerCase();
    if (userId) {
        const store = loadSecurityStore();
        const entry = store.aiProviderKeys[userId]?.[cleanProvider];
        if (entry && entry.encryptedKey) {
            try {
                return decryptString(entry.encryptedKey, `${userId}:ai_key:${cleanProvider}`);
            } catch (_) {}
        }
    }
    if (cleanProvider === 'gemini') return (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim();
    if (cleanProvider === 'openai') return (process.env.OPENAI_API_KEY || '').trim();
    if (cleanProvider === 'anthropic') return (process.env.ANTHROPIC_API_KEY || '').trim();
    return '';
}

// ─── 10. GLOBAL SLIDING-WINDOW RATE LIMITING & OWASP HEADERS ─────────────────

const _rateBuckets = new Map();

const RATE_LIMIT_POLICIES = Object.freeze({
    auth: { windowMs: 60 * 1000, maxRequests: 25 },
    sensitive: { windowMs: 60 * 1000, maxRequests: 20 },
    ai: { windowMs: 60 * 1000, maxRequests: 25 },
    api: { windowMs: 60 * 1000, maxRequests: 180 }
});

function getClientIp(req) {
    const fwd = req && req.headers && req.headers['x-forwarded-for'];
    if (fwd) return String(fwd).split(',')[0].trim();
    return (req && req.socket && req.socket.remoteAddress) || '127.0.0.1';
}

function classifyRouteRateLimit(safeUrl) {
    if (!safeUrl || !safeUrl.startsWith('/api/')) return null;
    if (safeUrl.startsWith('/api/security/auth/') || safeUrl.startsWith('/api/security/mfa/')) return 'auth';
    if (safeUrl.includes('/delete') || safeUrl.includes('/erase') || safeUrl.includes('/export') || safeUrl.startsWith('/api/security/backup/')) return 'sensitive';
    if (safeUrl.startsWith('/api/ai/') || safeUrl.startsWith('/api/research/')) return 'ai';
    return 'api';
}

function checkRateLimit(req, policyClass = 'api', overrideLimit = null) {
    const policy = RATE_LIMIT_POLICIES[policyClass] || RATE_LIMIT_POLICIES.api;
    const maxReq = Number(overrideLimit || policy.maxRequests);
    const ip = getClientIp(req);
    const key = `${policyClass}:${ip}`;
    const now = Date.now();
    let timestamps = _rateBuckets.get(key) || [];
    timestamps = timestamps.filter(ts => now - ts < policy.windowMs);

    if (timestamps.length >= maxReq) {
        const oldest = timestamps[0] || now;
        const retryAfterSec = Math.max(1, Math.ceil((policy.windowMs - (now - oldest)) / 1000));
        _rateBuckets.set(key, timestamps);
        return {
            allowed: false,
            limit: maxReq,
            remaining: 0,
            retryAfterSec
        };
    }

    timestamps.push(now);
    _rateBuckets.set(key, timestamps);
    if (_rateBuckets.size > 4000) {
        const firstKey = _rateBuckets.keys().next().value;
        _rateBuckets.delete(firstKey);
    }

    return {
        allowed: true,
        limit: maxReq,
        remaining: Math.max(0, maxReq - timestamps.length),
        retryAfterSec: 0
    };
}

function getSecurityHeaders(req = null) {
    const origin = req && req.headers && req.headers.origin;
    const allowedOrigins = (process.env.ALLOWED_ORIGINS || '')
        .split(',')
        .map(s => s.trim())
        .filter(Boolean);
    let allowOrigin = '*';
    if (process.env.NODE_ENV === 'production' && allowedOrigins.length > 0) {
        allowOrigin = origin && allowedOrigins.includes(origin) ? origin : allowedOrigins[0];
    } else if (origin && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)) {
        allowOrigin = origin;
    }

    return {
        'X-Content-Type-Options': 'nosniff',
        'X-Frame-Options': 'DENY',
        'Referrer-Policy': 'strict-origin-when-cross-origin',
        'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
        'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
        'X-XSS-Protection': '0',
        'Access-Control-Allow-Origin': allowOrigin,
        'Vary': 'Origin'
    };
}

function stripPrototypePollution(value) {
    if (Array.isArray(value)) return value.map(stripPrototypePollution);
    if (!value || typeof value !== 'object') return value;
    const clean = {};
    for (const [k, v] of Object.entries(value)) {
        if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
        clean[k] = stripPrototypePollution(v);
    }
    return clean;
}

// ─── 11. PERSONAL DATA EXPORT & ACCOUNT DELETION ─────────────────────────────

function exportSecurityUserArchive(userId, email = null, { ip = '127.0.0.1' } = {}) {
    const store = loadSecurityStore();
    const role = getUserRole(userId);
    const userRecord = Object.values(store.users).find(u => u.userId === userId);
    const safeProfile = userRecord ? {
        userId: userRecord.userId,
        email: userRecord.email,
        firstName: userRecord.firstName,
        lastName: userRecord.lastName,
        emailVerified: userRecord.emailVerified,
        role,
        createdAt: userRecord.createdAt,
        updatedAt: userRecord.updatedAt
    } : { userId, email, role };

    const archive = {
        schemaVersion: 'POPIA-EXPORT-2026.1',
        exportedAt: new Date().toISOString(),
        profile: safeProfile,
        rolePermissions: ROLE_PERMISSIONS[role] || [],
        preferences: getEncryptedUserPreferences(userId),
        mfaStatus: getMfaStatus(userId),
        aiProviderKeys: listAiProviderKeysMasked(userId),
        activeSessions: listUserSessions(userId),
        securityAuditLogs: getAuditLogsForUser(userId, role, { limit: 200 }).entries
    };

    appendAuditLog({
        actorUserId: userId,
        actorRole: role,
        action: 'personal_data_exported',
        resource: 'account',
        outcome: 'success',
        severity: 'warning',
        ip
    });

    return archive;
}

function purgeSecurityUserAccount(userId, { confirm = false, ip = '127.0.0.1' } = {}) {
    if (!confirm) {
        return { ok: false, status: 400, error: 'Explicit confirmation (confirm: true) required to permanently delete account.' };
    }
    const store = loadSecurityStore();
    const role = getUserRole(userId);

    for (const [emailKey, u] of Object.entries(store.users)) {
        if (u.userId === userId) delete store.users[emailKey];
    }
    delete store.userRoles[userId];
    delete store.mfaFactors[userId];
    delete store.preferences[userId];
    delete store.aiProviderKeys[userId];
    for (const [sid, sess] of Object.entries(store.sessions)) {
        if (sess.userId === userId) delete store.sessions[sid];
    }
    saveSecurityStore();

    // Pseudonymized erasure record for POPIA compliance proof
    appendAuditLog({
        actorUserId: `erased_${sha256Hex(userId).slice(0, 12)}`,
        actorRole: role,
        action: 'account_permanently_deleted',
        resource: 'account',
        outcome: 'success',
        severity: 'high',
        ip
    });

    return { ok: true, deleted: true, deletedAt: new Date().toISOString() };
}

// ─── 12. BACKUP & DISASTER RECOVERY PROCEDURES ───────────────────────────────

const DR_OBJECTIVES = Object.freeze({
    rpoMinutes: 15,
    rtoMinutes: 30,
    encryptionStandard: 'AES-256-GCM + SHA-256 Integrity Checksum',
    retentionPolicy: '30 daily encrypted snapshots + 12 monthly archival snapshots',
    procedures: [
        '1. Automated AES-256-GCM encrypted snapshot generation with SHA-256 checksum manifest.',
        '2. Scheduled integrity verification drills decrypting & validating snapshot checksums without downtime.',
        '3. Isolated Supabase Point-in-Time Recovery (PITR) paired with encrypted application vault key rotation.',
        '4. Role-gated Administrator restore workflow with mandatory hash-chained audit logging.'
    ]
});

function createEncryptedBackupSnapshot({ actorUserId, actorRole, label = 'scheduled', ip = '127.0.0.1' }) {
    if (actorRole !== ROLES.ADMINISTRATOR) {
        appendAuditLog({ actorUserId, actorRole, action: 'backup_create_denied', resource: 'backup', outcome: 'denied', severity: 'high', ip });
        return { ok: false, status: 403, error: 'Forbidden: Administrator role required to create backups.' };
    }

    const store = loadSecurityStore();
    const snapshotId = `bkp_${new Date().toISOString().replace(/[:.]/g, '-')}_${crypto.randomBytes(3).toString('hex')}`;
    const payload = {
        snapshotId,
        createdAt: new Date().toISOString(),
        label: String(label || 'manual').slice(0, 60),
        data: {
            users: store.users,
            userRoles: store.userRoles,
            mfaFactors: store.mfaFactors,
            preferences: store.preferences,
            aiProviderKeys: store.aiProviderKeys,
            auditLogs: store.auditLogs
        }
    };
    const serialized = JSON.stringify(payload);
    const checksumSha256 = sha256Hex(serialized);
    const encryptedEnvelope = encryptString(serialized, `backup:${snapshotId}`);

    if (!fs.existsSync(BACKUP_DIR)) {
        fs.mkdirSync(BACKUP_DIR, { recursive: true, mode: 0o700 });
    }
    const filePath = path.join(BACKUP_DIR, `${snapshotId}.enc.json`);
    fs.writeFileSync(filePath, JSON.stringify({ snapshotId, checksumSha256, encryptedEnvelope }), { encoding: 'utf8', mode: 0o600 });

    const meta = {
        snapshotId,
        label: payload.label,
        createdAt: payload.createdAt,
        checksumSha256,
        sizeBytes: Buffer.byteLength(encryptedEnvelope, 'utf8'),
        encryption: 'AES-256-GCM',
        createdBy: actorUserId
    };
    store.backups.unshift(meta);
    store.backups = store.backups.slice(0, 30);
    saveSecurityStore();

    appendAuditLog({ actorUserId, actorRole, action: 'backup_snapshot_created', resource: 'backup', outcome: 'success', severity: 'info', ip, metadata: { snapshotId, checksumSha256 } });
    return { ok: true, snapshot: meta, drObjectives: DR_OBJECTIVES };
}

function verifyBackupSnapshot({ actorUserId, actorRole, snapshotId, ip = '127.0.0.1' }) {
    if (actorRole !== ROLES.ADMINISTRATOR) {
        return { ok: false, status: 403, error: 'Forbidden: Administrator role required to verify backups.' };
    }
    const safeId = String(snapshotId || '').replace(/[^a-zA-Z0-9_-]/g, '');
    const filePath = path.join(BACKUP_DIR, `${safeId}.enc.json`);
    if (!fs.existsSync(filePath)) {
        return { ok: false, status: 404, error: 'Backup snapshot file not found.' };
    }
    try {
        const wrapper = JSON.parse(fs.readFileSync(filePath, 'utf8'));
        const decrypted = decryptString(wrapper.encryptedEnvelope, `backup:${safeId}`);
        const actualHash = sha256Hex(decrypted);
        const checksumValid = timingSafeHexEqual(actualHash, wrapper.checksumSha256);
        const parsed = JSON.parse(decrypted);

        appendAuditLog({
            actorUserId,
            actorRole,
            action: 'backup_snapshot_verified',
            resource: 'backup',
            outcome: checksumValid ? 'success' : 'corrupted',
            severity: checksumValid ? 'info' : 'critical',
            ip,
            metadata: { snapshotId: safeId, checksumValid }
        });

        return {
            ok: checksumValid,
            snapshotId: safeId,
            checksumValid,
            createdAt: parsed.createdAt,
            userCount: Object.keys(parsed.data?.users || {}).length,
            auditLogCount: (parsed.data?.auditLogs || []).length
        };
    } catch (err) {
        return { ok: false, status: 500, error: `Backup verification failed: ${err.message}` };
    }
}

function restoreBackupSnapshot({ actorUserId, actorRole, snapshotId, ip = '127.0.0.1' }) {
    if (actorRole !== ROLES.ADMINISTRATOR) {
        return { ok: false, status: 403, error: 'Forbidden: Administrator role required to restore backups.' };
    }
    const check = verifyBackupSnapshot({ actorUserId, actorRole, snapshotId, ip });
    if (!check.ok) return check;

    const safeId = String(snapshotId || '').replace(/[^a-zA-Z0-9_-]/g, '');
    const filePath = path.join(BACKUP_DIR, `${safeId}.enc.json`);
    const wrapper = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    const parsed = JSON.parse(decryptString(wrapper.encryptedEnvelope, `backup:${safeId}`));

    const store = loadSecurityStore();
    store.users = parsed.data.users || {};
    store.userRoles = parsed.data.userRoles || {};
    store.mfaFactors = parsed.data.mfaFactors || {};
    store.preferences = parsed.data.preferences || {};
    store.aiProviderKeys = parsed.data.aiProviderKeys || {};
    saveSecurityStore();

    appendAuditLog({
        actorUserId,
        actorRole,
        action: 'backup_snapshot_restored',
        resource: 'backup',
        outcome: 'success',
        severity: 'high',
        ip,
        metadata: { snapshotId: safeId }
    });

    return { ok: true, restored: true, snapshotId: safeId, restoredAt: new Date().toISOString() };
}

function listBackupSnapshots({ actorRole }) {
    if (actorRole !== ROLES.ADMINISTRATOR) {
        return { ok: false, status: 403, error: 'Forbidden: Administrator role required.' };
    }
    const store = loadSecurityStore();
    return { ok: true, snapshots: store.backups || [], drObjectives: DR_OBJECTIVES };
}

module.exports = {
    ROLES,
    ROLE_LABELS,
    ROLE_HIERARCHY,
    ROLE_PERMISSIONS,
    DR_OBJECTIVES,
    isValidRole,
    hasPermission,
    mapPlanToRole,
    validatePasswordStrength,
    hashPasswordScrypt,
    verifyPasswordScrypt,
    registerAccount,
    verifyEmailToken,
    requestPasswordReset,
    confirmPasswordReset,
    authenticatePasswordLogin,
    generateTotpCode,
    verifyTotpToken,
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
    assertResourceOwnership,
    saveEncryptedUserPreferences,
    getEncryptedUserPreferences,
    saveAiProviderKey,
    listAiProviderKeysMasked,
    revokeAiProviderKey,
    resolveServerAiProviderKey,
    appendAuditLog,
    verifyAuditChainIntegrity,
    getAuditLogsForUser,
    checkRateLimit,
    classifyRouteRateLimit,
    getClientIp,
    getSecurityHeaders,
    stripPrototypePollution,
    exportSecurityUserArchive,
    purgeSecurityUserAccount,
    createEncryptedBackupSnapshot,
    verifyBackupSnapshot,
    restoreBackupSnapshot,
    listBackupSnapshots,
    resetSecurityStoreForTesting
};
