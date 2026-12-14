/**
 * js/core/localVault.js
 * Transparent Web Crypto AES-256-GCM Encryption Layer for Browser localStorage.
 *
 * Encrypts sensitive portfolio, holdings, allocation, transaction, and cash-ledger
 * keys in localStorage while preserving 100% synchronous localStorage.getItem/setItem
 * compatibility via a pre-hydrated in-memory mirror.
 *
 * Key Storage:
 *   - Generates a non-extractable 256-bit AES-GCM CryptoKey stored in IndexedDB
 *     (`jse_etf_vault_keystore`), never exposed in localStorage.
 *   - Automatically upgrades any existing plaintext sensitive keys in localStorage
 *     to `enc:web:v1:<iv>.<ciphertext>` on startup.
 */

const WEB_ENC_PREFIX = "enc:web:v1:";
const IDB_NAME = "jse_etf_vault_keystore";
const IDB_STORE = "keys";
const IDB_KEY_ID = "local_vault_aes256gcm_v1";

const SENSITIVE_EXACT_KEYS = new Set([
    "jse_etf_user_portfolios",
    "jse_etf_custom_allocations",
    "jse_etf_tracker_transactions",
    "jse_etf_tracker_cash",
    "jse_tracker_transactions",
    "jse_tracker_cash_ledger",
    "tracker_transactions",
    "tracker_cash_ledger",
    "jse_tracker_portfolio_meta_v1",
    "jse_tracker_valuation_history_v1",
    "jse_purchase_auth"
]);

const SENSITIVE_PREFIXES = [
    "local_portfolios_",
    "local_profile_",
    "local_tracker_",
    "jse_tracker_tx_",
    "jse_tracker_cash_",
    "tracker_transactions_",
    "tracker_cash_ledger_",
    "tracker_recurring_plans_",
    "jse_tracker_portfolio_meta_",
    "jse_tracker_valuation_history_",
    "jse_saved_reports_"
];

let _cryptoKey = null;
let _initialized = false;
let _installed = false;
const _memoryMirror = new Map();
let _rawGetItem = null;
let _rawSetItem = null;
let _rawRemoveItem = null;

export function isSensitiveVaultKey(key) {
    if (!key || typeof key !== "string") return false;
    if (SENSITIVE_EXACT_KEYS.has(key)) return true;
    return SENSITIVE_PREFIXES.some(prefix => key.startsWith(prefix));
}

function bytesToBase64(bytes) {
    let bin = "";
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
}

function base64ToBytes(b64) {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
}

function openKeyStoreDb() {
    return new Promise((resolve, reject) => {
        if (typeof indexedDB === "undefined") {
            reject(new Error("IndexedDB unavailable"));
            return;
        }
        const req = indexedDB.open(IDB_NAME, 1);
        req.onupgradeneeded = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains(IDB_STORE)) {
                db.createObjectStore(IDB_STORE);
            }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error || new Error("IndexedDB open failed"));
    });
}

async function getOrCreateVaultKey() {
    if (_cryptoKey) return _cryptoKey;
    if (typeof crypto === "undefined" || !crypto.subtle) return null;

    try {
        const db = await openKeyStoreDb();
        const existing = await new Promise((resolve, reject) => {
            const tx = db.transaction(IDB_STORE, "readonly");
            const req = tx.objectStore(IDB_STORE).get(IDB_KEY_ID);
            req.onsuccess = () => resolve(req.result || null);
            req.onerror = () => reject(req.error);
        });
        if (existing) {
            _cryptoKey = existing;
            return _cryptoKey;
        }

        const generated = await crypto.subtle.generateKey(
            { name: "AES-GCM", length: 256 },
            false, // non-extractable
            ["encrypt", "decrypt"]
        );

        await new Promise((resolve, reject) => {
            const tx = db.transaction(IDB_STORE, "readwrite");
            const req = tx.objectStore(IDB_STORE).put(generated, IDB_KEY_ID);
            req.onsuccess = () => resolve();
            req.onerror = () => reject(req.error);
        });
        _cryptoKey = generated;
        return _cryptoKey;
    } catch (_) {
        return null;
    }
}

async function encryptLocalValue(keyName, plaintext) {
    const key = await getOrCreateVaultKey();
    if (!key) return plaintext;
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const enc = new TextEncoder();
    const ctBuf = await crypto.subtle.encrypt(
        { name: "AES-GCM", iv, additionalData: enc.encode(`ls:${keyName}`) },
        key,
        enc.encode(String(plaintext))
    );
    return `${WEB_ENC_PREFIX}${bytesToBase64(iv)}.${bytesToBase64(new Uint8Array(ctBuf))}`;
}

async function decryptLocalValue(keyName, storedValue) {
    if (typeof storedValue !== "string" || !storedValue.startsWith(WEB_ENC_PREFIX)) {
        return storedValue;
    }
    const key = await getOrCreateVaultKey();
    if (!key) return null;
    try {
        const body = storedValue.slice(WEB_ENC_PREFIX.length);
        const [ivB64, ctB64] = body.split(".");
        if (!ivB64 || !ctB64) return null;
        const iv = base64ToBytes(ivB64);
        const ct = base64ToBytes(ctB64);
        const enc = new TextEncoder();
        const plainBuf = await crypto.subtle.decrypt(
            { name: "AES-GCM", iv, additionalData: enc.encode(`ls:${keyName}`) },
            key,
            ct
        );
        return new TextDecoder().decode(plainBuf);
    } catch (_) {
        return null;
    }
}

function installStorageProxy() {
    if (_installed || typeof window === "undefined" || typeof Storage === "undefined") return;
    _rawGetItem = Storage.prototype.getItem;
    _rawSetItem = Storage.prototype.setItem;
    _rawRemoveItem = Storage.prototype.removeItem;

    Storage.prototype.getItem = function (key) {
        if (this === window.localStorage && isSensitiveVaultKey(key)) {
            if (_memoryMirror.has(key)) return _memoryMirror.get(key);
            const raw = _rawGetItem.call(this, key);
            if (typeof raw === "string" && raw.startsWith(WEB_ENC_PREFIX)) {
                return null; // Not yet hydrated or undecryptable
            }
            return raw;
        }
        return _rawGetItem.call(this, key);
    };

    Storage.prototype.setItem = function (key, value) {
        if (this === window.localStorage && isSensitiveVaultKey(key)) {
            const strVal = String(value);
            _memoryMirror.set(key, strVal);
            if (_cryptoKey) {
                encryptLocalValue(key, strVal)
                    .then(cipher => {
                        try { _rawSetItem.call(window.localStorage, key, cipher); } catch (_) {}
                    })
                    .catch(() => {
                        try { _rawSetItem.call(window.localStorage, key, strVal); } catch (_) {}
                    });
                return;
            }
        }
        return _rawSetItem.call(this, key, value);
    };

    Storage.prototype.removeItem = function (key) {
        if (this === window.localStorage && isSensitiveVaultKey(key)) {
            _memoryMirror.delete(key);
        }
        return _rawRemoveItem.call(this, key);
    };

    _installed = true;
}

/**
 * Hydrates all encrypted sensitive localStorage entries into the synchronous memory mirror,
 * and transparently upgrades any legacy plaintext entries to AES-256-GCM ciphertext.
 */
export async function initLocalEncryptedVault() {
    if (_initialized || typeof window === "undefined" || typeof localStorage === "undefined") {
        return { active: Boolean(_cryptoKey) };
    }

    const key = await getOrCreateVaultKey();
    if (!key) {
        _initialized = true;
        return { active: false };
    }

    installStorageProxy();

    const keysToProcess = [];
    for (let i = 0; i < window.localStorage.length; i++) {
        const k = window.localStorage.key(i);
        if (isSensitiveVaultKey(k)) keysToProcess.push(k);
    }

    for (const k of keysToProcess) {
        const raw = _rawGetItem.call(window.localStorage, k);
        if (raw === null || raw === undefined) continue;

        if (raw.startsWith(WEB_ENC_PREFIX)) {
            const decrypted = await decryptLocalValue(k, raw);
            if (decrypted !== null) {
                _memoryMirror.set(k, decrypted);
            }
        } else {
            // Upgrade legacy plaintext entry to AES-256-GCM in-place
            _memoryMirror.set(k, raw);
            try {
                const cipher = await encryptLocalValue(k, raw);
                _rawSetItem.call(window.localStorage, k, cipher);
            } catch (_) {}
        }
    }

    _initialized = true;
    window.__jseVaultEncryptionActive = true;
    return { active: true, protectedKeys: keysToProcess.length };
}
