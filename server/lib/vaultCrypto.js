/**
 * server/lib/vaultCrypto.js
 * Application-Level AES-256-GCM Field & Envelope Encryption for:
 *   - User Portfolios (portfolio_name, description)
 *   - Portfolio Holdings & Allocations (tickers, allocation weights, target weights)
 *   - Portfolio Tracker Transactions (ticker, type, quantity, price, brokerage_fees, notes)
 *   - Portfolio Cash Ledger Entries (entry_type, amount, description)
 *
 * Security Properties:
 *   - Cipher: AES-256-GCM (NIST SP 800-38D authenticated encryption)
 *   - Random 96-bit (12-byte) IV per encryption call (never reused)
 *   - 128-bit GCM authentication tag verified before returning plaintext
 *   - Per-user + per-table Additional Authenticated Data (AAD) prevents cross-user ciphertext swapping
 *   - Supports key rotation via PORTFOLIO_ENCRYPTION_KEY_PREV
 *   - 100% backwards-compatible: transparently reads legacy unencrypted rows alongside encrypted rows
 */

const crypto = require('crypto');

const ENC_PREFIX = 'enc:v1:';
const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12;
const AUTH_TAG_LENGTH = 16;

let _cachedKeys = null;

function deriveKeyFromMaterial(material, salt = 'jse-etf-vault-aes256gcm-v1') {
    const raw = String(material || '').trim();
    if (!raw) return null;
    // Raw 64-char hex (32-byte) key used directly
    if (/^[0-9a-fA-F]{64}$/.test(raw)) {
        return Buffer.from(raw, 'hex');
    }
    // Derive 32-byte key via HKDF-SHA256 for fast, deterministic serverless startup
    return Buffer.from(
        crypto.hkdfSync('sha256', Buffer.from(raw, 'utf8'), Buffer.from(salt, 'utf8'), Buffer.from('portfolio-vault-key', 'utf8'), 32)
    );
}

/**
 * Returns [primaryKey, ...fallbackKeys] for encryption (primary) and decryption/rotation (all).
 */
function getVaultKeys() {
    if (_cachedKeys) return _cachedKeys;

    const keys = [];
    const dedicated = process.env.PORTFOLIO_ENCRYPTION_KEY;
    const prev = process.env.PORTFOLIO_ENCRYPTION_KEY_PREV;
    const envFallback = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY || '';

    if (!dedicated && !envFallback && process.env.NODE_ENV === 'production') {
        throw new Error('[vaultCrypto] FATAL: PORTFOLIO_ENCRYPTION_KEY must be configured in production environment variables.');
    }

    const devSeed = process.env.NODE_ENV !== 'production'
        ? (process.env.LOCAL_DEV_VAULT_SEED || `jse-etf-local-dev-vault:${process.cwd()}`)
        : '';
    const primaryMaterial = dedicated || envFallback || devSeed;

    const kPrimary = deriveKeyFromMaterial(primaryMaterial);
    if (kPrimary) keys.push(kPrimary);

    if (prev) {
        const kPrev = deriveKeyFromMaterial(prev);
        if (kPrev && !keys.some(k => k.equals(kPrev))) keys.push(kPrev);
    }

    if (dedicated && envFallback) {
        const kFallback = deriveKeyFromMaterial(envFallback);
        if (kFallback && !keys.some(k => k.equals(kFallback))) keys.push(kFallback);
    }

    _cachedKeys = keys;
    return keys;
}

function resetKeyCache() {
    _cachedKeys = null;
}

function isEncryptedValue(val) {
    return typeof val === 'string' && val.startsWith(ENC_PREFIX);
}

function encryptString(plaintext, aad = '') {
    if (plaintext === undefined || plaintext === null) return null;
    const str = String(plaintext);
    if (str.startsWith(ENC_PREFIX)) return str; // Already encrypted

    const [key] = getVaultKeys();
    const iv = crypto.randomBytes(IV_LENGTH);
    const cipher = crypto.createCipheriv(ALGORITHM, key, iv, { authTagLength: AUTH_TAG_LENGTH });
    if (aad) cipher.setAAD(Buffer.from(String(aad), 'utf8'));

    const encrypted = Buffer.concat([cipher.update(str, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();

    return `${ENC_PREFIX}${iv.toString('base64url')}.${tag.toString('base64url')}.${encrypted.toString('base64url')}`;
}

function decryptString(value, aad = '') {
    if (value === undefined || value === null) return value;
    if (typeof value !== 'string' || !value.startsWith(ENC_PREFIX)) {
        return value; // Legacy unencrypted plaintext passthrough
    }

    const body = value.slice(ENC_PREFIX.length);
    const parts = body.split('.');
    if (parts.length !== 3) return value;

    const [ivB64, tagB64, ctB64] = parts;
    const iv = Buffer.from(ivB64, 'base64url');
    const tag = Buffer.from(tagB64, 'base64url');
    const ct = Buffer.from(ctB64, 'base64url');

    const keys = getVaultKeys();
    for (const key of keys) {
        try {
            const decipher = crypto.createDecipheriv(ALGORITHM, key, iv, { authTagLength: AUTH_TAG_LENGTH });
            if (aad) decipher.setAAD(Buffer.from(String(aad), 'utf8'));
            decipher.setAuthTag(tag);
            const decrypted = Buffer.concat([decipher.update(ct), decipher.final()]);
            return decrypted.toString('utf8');
        } catch (_) {
            // Try next key in rotation chain
        }
    }

    throw new Error('Failed to decrypt vault payload (invalid key or tampered ciphertext)');
}

function encryptJson(obj, aad = '') {
    return encryptString(JSON.stringify(obj), aad);
}

function decryptJson(value, aad = '') {
    const str = decryptString(value, aad);
    if (typeof str !== 'string') return null;
    try {
        return JSON.parse(str);
    } catch (_) {
        return null;
    }
}

// ─── DOMAIN ENVELOPE HELPERS (ZERO SQL SCHEMA MIGRATION REQUIRED) ──────────

/**
 * Encrypts portfolio name, description, holdings, and allocations into AES-256-GCM envelopes.
 * Plaintext holdings are never written to portfolio_holdings once encrypted.
 */
function encryptPortfolioPayload(userId, payload) {
    const aad = `${userId}:portfolio`;
    const plainName = String(payload.portfolio_name || 'My Portfolio');
    const plainDesc = String(payload.description || '');
    const allocations = {};

    if (payload.allocations && typeof payload.allocations === 'object') {
        for (const [ticker, w] of Object.entries(payload.allocations)) {
            const num = Number(w);
            if (ticker && Number.isFinite(num) && num > 0) {
                allocations[String(ticker).toUpperCase().trim()] = num;
            }
        }
    }

    const holdings = Object.entries(allocations).map(([ticker, weight]) => ({
        ticker,
        allocation: weight,
        target_weight: weight
    }));

    const vaultEnvelope = {
        v: 1,
        description: plainDesc,
        allocations,
        holdings,
        is_tfsa: Boolean(payload.is_tfsa)
    };

    const row = {
        user_id: userId,
        portfolio_name: encryptString(plainName, aad),
        description: encryptJson(vaultEnvelope, aad),
        strategy: payload.strategy || 'custom',
        risk_profile: payload.risk_profile || 'Balanced',
        is_default: Boolean(payload.is_default),
        updated_at: new Date().toISOString()
    };

    if (payload.portfolio_id && String(payload.portfolio_id).length === 36) {
        row.portfolio_id = payload.portfolio_id;
    }

    return { row, plainName, plainDesc, allocations, holdings };
}

/**
 * Transparently decrypts a user_portfolios row (and falls back to legacy portfolio_holdings if unencrypted).
 */
function decryptPortfolioRow(userId, row, legacyHoldings = []) {
    if (!row) return null;
    const aad = `${userId}:portfolio`;
    const nameEncrypted = isEncryptedValue(row.portfolio_name);
    const descEncrypted = isEncryptedValue(row.description);

    let portfolioName = row.portfolio_name;
    if (nameEncrypted) {
        try {
            portfolioName = decryptString(row.portfolio_name, aad);
        } catch (e) {
            console.warn('[vaultCrypto] Portfolio name decrypt warning:', e.message);
        }
    }

    let description = row.description || '';
    let allocations = {};
    let holdings = [];
    let isTfsa = Boolean(row.is_tfsa);

    if (descEncrypted) {
        try {
            const env = decryptJson(row.description, aad);
            if (env && typeof env === 'object') {
                description = env.description || '';
                allocations = (env.allocations && typeof env.allocations === 'object') ? env.allocations : {};
                holdings = Array.isArray(env.holdings)
                    ? env.holdings.map(h => ({
                        portfolio_id: row.portfolio_id,
                        user_id: userId,
                        ticker: h.ticker,
                        allocation: parseFloat(h.allocation),
                        target_weight: parseFloat(h.target_weight ?? h.allocation)
                    }))
                    : Object.entries(allocations).map(([ticker, w]) => ({
                        portfolio_id: row.portfolio_id,
                        user_id: userId,
                        ticker,
                        allocation: parseFloat(w),
                        target_weight: parseFloat(w)
                    }));
                if (typeof env.is_tfsa === 'boolean') isTfsa = env.is_tfsa;
            }
        } catch (e) {
            console.warn('[vaultCrypto] Portfolio envelope decrypt warning:', e.message);
        }
    } else if (Array.isArray(legacyHoldings) && legacyHoldings.length > 0) {
        holdings = legacyHoldings;
        legacyHoldings.forEach(h => {
            allocations[h.ticker] = parseFloat(h.allocation);
        });
    }

    return {
        ...row,
        portfolio_name: portfolioName,
        description,
        is_tfsa: isTfsa,
        holdings,
        allocations,
        vault_encrypted: nameEncrypted || descEncrypted
    };
}

/**
 * Encrypts sensitive trade fields (ticker, type, quantity, price, brokerage_fees, notes)
 * into an AES-256-GCM envelope stored in `notes`, scrubbing numeric/ticker DB columns.
 */
function encryptTransactionPayload(userId, tx) {
    const aad = `${userId}:transaction`;
    const sensitive = {
        v: 1,
        ticker: String(tx.ticker || '').toUpperCase().trim(),
        transaction_type: String(tx.transaction_type || 'BUY').toUpperCase().trim(),
        quantity: Number(tx.quantity || 0),
        price: Number(tx.price || 0),
        brokerage_fees: Number(tx.brokerage_fees || 0),
        other_costs: Number(tx.other_costs || 0),
        notes: tx.notes ? String(tx.notes) : ''
    };

    const row = {
        user_id: userId,
        portfolio_id: tx.portfolio_id || null,
        ticker: 'ENC',
        trade_date: tx.trade_date || new Date().toISOString().slice(0, 10),
        transaction_type: 'ENC',
        quantity: 0,
        price: 0,
        brokerage_fees: 0,
        notes: encryptJson(sensitive, aad)
    };

    if (tx.transaction_id && String(tx.transaction_id).length === 36) {
        row.transaction_id = tx.transaction_id;
    }

    return { row, sensitive };
}

/**
 * Transparently decrypts a user_transactions row (backwards-compatible with plaintext rows).
 */
function decryptTransactionRow(userId, row) {
    if (!row) return null;
    if (!isEncryptedValue(row.notes)) {
        return { ...row, vault_encrypted: false };
    }
    const aad = `${userId}:transaction`;
    try {
        const env = decryptJson(row.notes, aad);
        if (env && typeof env === 'object') {
            return {
                ...row,
                ticker: env.ticker ?? row.ticker,
                transaction_type: env.transaction_type ?? row.transaction_type,
                quantity: Number(env.quantity ?? row.quantity ?? 0),
                price: Number(env.price ?? row.price ?? 0),
                brokerage_fees: Number(env.brokerage_fees ?? row.brokerage_fees ?? 0),
                other_costs: Number(env.other_costs ?? row.other_costs ?? 0),
                notes: env.notes ?? '',
                vault_encrypted: true
            };
        }
    } catch (e) {
        console.warn('[vaultCrypto] Transaction decrypt warning:', e.message);
    }
    return { ...row, vault_encrypted: true };
}

/**
 * Encrypts sensitive cash ledger fields (entry_type, amount, description) into an AES-256-GCM envelope.
 */
function encryptCashLedgerPayload(userId, entry) {
    const aad = `${userId}:cash`;
    const sensitive = {
        v: 1,
        entry_type: String(entry.entry_type || 'DEPOSIT').toUpperCase().trim(),
        amount: Number(entry.amount || 0),
        description: entry.description ? String(entry.description) : ''
    };

    const row = {
        user_id: userId,
        portfolio_id: entry.portfolio_id || null,
        entry_date: entry.entry_date || new Date().toISOString().slice(0, 10),
        entry_type: 'ENC',
        amount: 0,
        description: encryptJson(sensitive, aad)
    };

    if (entry.ledger_id && String(entry.ledger_id).length === 36) {
        row.ledger_id = entry.ledger_id;
    }

    return { row, sensitive };
}

/**
 * Transparently decrypts a user_cash_ledger row (backwards-compatible with plaintext rows).
 */
function decryptCashLedgerRow(userId, row) {
    if (!row) return null;
    if (!isEncryptedValue(row.description)) {
        return { ...row, vault_encrypted: false };
    }
    const aad = `${userId}:cash`;
    try {
        const env = decryptJson(row.description, aad);
        if (env && typeof env === 'object') {
            return {
                ...row,
                entry_type: env.entry_type ?? row.entry_type,
                amount: Number(env.amount ?? row.amount ?? 0),
                description: env.description ?? '',
                vault_encrypted: true
            };
        }
    } catch (e) {
        console.warn('[vaultCrypto] Cash ledger decrypt warning:', e.message);
    }
    return { ...row, vault_encrypted: true };
}

module.exports = {
    ENC_PREFIX,
    isEncryptedValue,
    encryptString,
    decryptString,
    encryptJson,
    decryptJson,
    encryptPortfolioPayload,
    decryptPortfolioRow,
    encryptTransactionPayload,
    decryptTransactionRow,
    encryptCashLedgerPayload,
    decryptCashLedgerRow,
    resetKeyCache
};
