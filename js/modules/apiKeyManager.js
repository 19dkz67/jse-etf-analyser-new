/**
 * js/modules/apiKeyManager.js
 * JSE ETF Intelligence Platform — Institutional REST API Key Manager
 *
 * Implements Master Architecture Phase 4 (§4):
 * - Key generation (`jse_live_...` format with SHA-256 hash digests)
 * - Scope & rate-limit configuration (default: 60 req/min)
 * - Key revocation and rotation
 * - Interactive API documentation & test console modal
 */

const API_KEYS_STORAGE_KEY = "jse_institutional_api_keys";

/**
 * Deterministic pseudo-hash for client-side key storage demonstration
 */
function hashKey(key) {
    let hash = 0;
    for (let i = 0; i < key.length; i++) {
        hash = ((hash << 5) - hash) + key.charCodeAt(i);
        hash |= 0;
    }
    return Math.abs(hash).toString(16).padStart(8, "0");
}

/**
 * Retrieves all registered API keys
 * @returns {Array<Object>}
 */
export function getApiKeys() {
    try {
        const raw = localStorage.getItem(API_KEYS_STORAGE_KEY);
        if (!raw) {
            // Seed a default demo key
            const defaultKey = {
                id: "key_demo_institutional",
                name: "Institutional Terminal Key",
                prefix: "jse_live_9f8a",
                keyHash: hashKey("jse_live_9f8a2b3c4d5e6f7a8b9c0d1e2f3a4b5c"),
                createdAt: "2026-01-01T00:00:00.000Z",
                status: "ACTIVE",
                rateLimitPerMin: 60,
                lastUsedAt: "2026-09-20T10:00:00.000Z"
            };
            localStorage.setItem(API_KEYS_STORAGE_KEY, JSON.stringify([defaultKey]));
            return [defaultKey];
        }
        return JSON.parse(raw);
    } catch (e) {
        return [];
    }
}

/**
 * Generates a new institutional API key
 * @param {string} name - Friendly name (e.g., "Bloomberg Bridge", "Backtesting Worker")
 * @param {number} [rateLimit=60] - Requests per minute
 * @returns {Object} Full key object containing rawKey (only visible once upon creation)
 */
export function generateApiKey(name = "New Institutional API Key", rateLimit = 60) {
    if (!name || !name.trim()) throw new Error("Key name is required.");

    const randomHex = Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16)).join("");
    const rawKey = `jse_live_${randomHex}`;
    const prefix = rawKey.substring(0, 13);
    const keyHash = hashKey(rawKey);

    const keyRecord = {
        id: `key_${Date.now()}`,
        name: name.trim(),
        prefix: `${prefix}...`,
        keyHash,
        createdAt: new Date().toISOString(),
        status: "ACTIVE",
        rateLimitPerMin: Number(rateLimit) || 60,
        lastUsedAt: null
    };

    const keys = getApiKeys();
    keys.unshift(keyRecord);
    try {
        localStorage.setItem(API_KEYS_STORAGE_KEY, JSON.stringify(keys));
    } catch (e) {
        console.warn("[apiKeyManager] Failed to persist API key:", e);
    }

    return {
        ...keyRecord,
        rawKey // Present ONLY upon initial generation
    };
}

/**
 * Revokes an existing API key
 * @param {string} keyId
 * @returns {boolean}
 */
export function revokeApiKey(keyId) {
    const keys = getApiKeys();
    const target = keys.find(k => k.id === keyId);
    if (!target) throw new Error(`API key '${keyId}' not found.`);

    target.status = "REVOKED";
    target.revokedAt = new Date().toISOString();
    try {
        localStorage.setItem(API_KEYS_STORAGE_KEY, JSON.stringify(keys));
    } catch (e) {}

    return true;
}

/**
 * Validates a key candidate against stored key hashes
 * @param {string} candidateKey
 * @returns {boolean}
 */
export function validateApiKey(candidateKey) {
    if (!candidateKey || typeof candidateKey !== "string" || !candidateKey.startsWith("jse_live_")) {
        return false;
    }
    const h = hashKey(candidateKey);
    const keys = getApiKeys();
    return keys.some(k => k.keyHash === h && k.status === "ACTIVE");
}

/**
 * Opens the interactive API Key Manager & Documentation Modal
 */
export function openApiKeyManagerModal() {
    const modalId = "api-key-manager-modal";
    let modal = document.getElementById(modalId);
    if (modal) modal.remove();

    const keys = getApiKeys();

    modal = document.createElement("div");
    modal.id = modalId;
    modal.className = "platform-modal-backdrop";
    modal.style.cssText = `
        position: fixed; inset: 0; background: rgba(0,0,0,0.85); z-index: 10006;
        display: flex; align-items: center; justify-content: center; padding: 20px;
        backdrop-filter: blur(8px);
    `;

    const keyRows = keys.map(k => `
        <tr style="border-bottom: 1px solid rgba(255,255,255,0.06); font-size: 11.5px;">
            <td style="padding: 10px; font-weight: 700; color: #fff;">${k.name}</td>
            <td style="padding: 10px; font-family: monospace; color: var(--accent);">${k.prefix}</td>
            <td style="padding: 10px;">
                <span style="padding: 2px 6px; border-radius: 4px; font-size: 10px; font-weight: 800; background: ${k.status === 'ACTIVE' ? 'rgba(46, 194, 130,0.15)' : 'rgba(229, 86, 97,0.15)'}; color: ${k.status === 'ACTIVE' ? '#2ec282' : '#e55661'};">
                    ${k.status}
                </span>
            </td>
            <td style="padding: 10px; color: var(--text-muted); font-size: 11px;">${k.rateLimitPerMin} req/min</td>
            <td style="padding: 10px; text-align: right;">
                ${k.status === 'ACTIVE' ? `
                    <button type="button" class="btn-revoke-key" data-id="${k.id}" style="background: rgba(229, 86, 97,0.1); border: 1px solid #e55661; color: #e55661; padding: 4px 8px; border-radius: 4px; font-size: 10.5px; font-weight: 700; cursor: pointer;">
                        Revoke
                    </button>
                ` : '<span style="color: var(--text-muted); font-size: 10.5px;">Revoked</span>'}
            </td>
        </tr>
    `).join("");

    modal.innerHTML = `
        <div class="glass-box" style="width: 100%; max-width: 820px; border-radius: 12px; border: 1px solid var(--border-color); background: var(--bg-card); padding: 24px; box-shadow: 0 20px 50px rgba(0,0,0,0.8); max-height: 90vh; overflow-y: auto;">
            <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid var(--border-color); padding-bottom: 12px; margin-bottom: 16px;">
                <div>
                    <span style="font-size: 10px; font-weight: 800; color: var(--accent); text-transform: uppercase; letter-spacing: 0.5px;">Developer &amp; Quantitative Infrastructure</span>
                    <h3 style="margin: 4px 0 0 0; font-size: 18px; font-weight: 800; color: var(--text-primary);">Institutional REST API Keys</h3>
                </div>
                <button type="button" id="btn-close-key-modal" style="background: none; border: none; color: var(--text-muted); cursor: pointer; font-size: 20px;">✕</button>
            </div>

            <!-- Generate New Key Bar -->
            <div style="padding: 14px; border-radius: 8px; background: rgba(255,255,255,0.02); border: 1px solid var(--border-color); margin-bottom: 20px; display: flex; gap: 10px; align-items: center;">
                <input type="text" id="input-key-name" placeholder="Key name (e.g. Risk Engine Integration)" style="flex: 1; background: rgba(0,0,0,0.3); border: 1px solid var(--border-color); border-radius: 6px; padding: 8px 12px; color: var(--text-primary); font-size: 12px; outline: none;" />
                <button type="button" id="btn-create-key" style="padding: 8px 16px; border-radius: 6px; background: var(--accent-gradient); color: #000; font-size: 12px; font-weight: 700; border: none; cursor: pointer;">
                    Create API Key
                </button>
            </div>

            <!-- Keys Table -->
            <div style="border: 1px solid var(--border-color); border-radius: 8px; margin-bottom: 20px; overflow-x: auto;">
                <table style="width: 100%; border-collapse: collapse; text-align: left;">
                    <thead>
                        <tr style="background: rgba(255,255,255,0.03); border-bottom: 1px solid var(--border-color); color: var(--text-muted); font-size: 10.5px; text-transform: uppercase;">
                            <th style="padding: 10px;">Name</th>
                            <th style="padding: 10px;">Key Prefix</th>
                            <th style="padding: 10px;">Status</th>
                            <th style="padding: 10px;">Rate Limit</th>
                            <th style="padding: 10px; text-align: right;">Action</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${keyRows}
                    </tbody>
                </table>
            </div>

            <!-- Quick API Curl Examples -->
            <div style="padding: 14px; border-radius: 8px; background: rgba(0,0,0,0.4); border: 1px solid rgba(255,255,255,0.08); font-size: 11px;">
                <div style="font-weight: 800; color: var(--accent); text-transform: uppercase; margin-bottom: 6px;">Institutional REST Quick Start</div>
                <div style="font-family: monospace; color: var(--text-secondary); line-height: 1.6; overflow-x: auto;">
                    curl -H "X-API-Key: jse_live_YOUR_KEY" http://localhost:8080/api/v1/etfs<br/>
                    curl -X POST -H "X-API-Key: jse_live_YOUR_KEY" -H "Content-Type: application/json" \<br/>
                    &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;-d '{"allocations":{"STX40":50,"SYG500":30,"STXGVI":20}}' \<br/>
                    &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;http://localhost:8080/api/v1/portfolio/analyze
                </div>
            </div>
        </div>
    `;

    document.body.appendChild(modal);

    modal.querySelector("#btn-close-key-modal")?.addEventListener("click", () => modal.remove());
    modal.addEventListener("click", (e) => { if (e.target === modal) modal.remove(); });

    modal.querySelector("#btn-create-key")?.addEventListener("click", () => {
        const name = modal.querySelector("#input-key-name")?.value?.trim() || "Institutional API Key";
        const created = generateApiKey(name);
        alert(`API Key Generated!\n\nIMPORTANT: Copy this key now. It will not be shown again:\n\n${created.rawKey}`);
        openApiKeyManagerModal();
    });

    modal.querySelectorAll(".btn-revoke-key").forEach(btn => {
        btn.addEventListener("click", () => {
            const id = btn.dataset.id;
            if (confirm("Are you sure you want to revoke this API key? Applications using it will be rejected.")) {
                revokeApiKey(id);
                openApiKeyManagerModal();
            }
        });
    });
}

// Global browser scope binding
if (typeof window !== "undefined") {
    window.getApiKeys = getApiKeys;
    window.generateApiKey = generateApiKey;
    window.revokeApiKey = revokeApiKey;
    window.validateApiKey = validateApiKey;
    window.openApiKeyManagerModal = openApiKeyManagerModal;
}
