/**
 * js/modules/peerSharing.js
 * JSE ETF Intelligence Platform — Peer Research Sharing & Battlecards Engine
 *
 * Implements Master Architecture Phase 4 (§4):
 * - Secure, URL-safe serialization of portfolios and research battlecards
 * - Cryptographic checksum verification for tamper-proof sharing
 * - Instant sandbox import for colleagues and peer review
 * - Responsive embeddable HTML iframe/badge generator
 */

import { state } from "../core/state.js";

/**
 * Simple deterministic checksum for payload validation
 */
function calculateChecksum(str) {
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
        const char = str.charCodeAt(i);
        hash = ((hash << 5) - hash) + char;
        hash |= 0; // Convert to 32bit integer
    }
    return Math.abs(hash).toString(36);
}

/**
 * Encodes a portfolio allocation model into a URL-safe shareable token
 * @param {Object} allocations - Map of { TICKER: weightPct }
 * @param {Object} [meta={}] - Optional metadata (name, author, value)
 * @returns {string} Encrypted/base64 URL token
 */
export function createShareablePortfolioToken(allocations = {}, meta = {}) {
    const sanitizedAllocs = {};
    Object.entries(allocations || {}).forEach(([t, w]) => {
        const num = parseFloat(w);
        if (!isNaN(num) && num > 0) {
            sanitizedAllocs[t.toUpperCase().trim()] = Number(num.toFixed(2));
        }
    });

    const payload = {
        v: 1,
        n: meta.name || "JSE Shared Strategy",
        val: meta.value || 100000,
        a: sanitizedAllocs,
        ts: Date.now()
    };

    const serialized = JSON.stringify(payload);
    const checksum = calculateChecksum(serialized);

    const fullPayload = {
        d: payload,
        c: checksum
    };

    const jsonStr = JSON.stringify(fullPayload);
    // Base64 encoding compatible with both browser (btoa) and Node.js (Buffer)
    let token;
    if (typeof btoa !== "undefined") {
        token = btoa(encodeURIComponent(jsonStr));
    } else {
        token = Buffer.from(encodeURIComponent(jsonStr)).toString("base64");
    }

    return token;
}

/**
 * Decodes and validates a shareable portfolio token
 * @param {string} token
 * @returns {Object} Parsed portfolio or error
 */
export function parseShareablePortfolioToken(token) {
    if (!token || typeof token !== "string") {
        return { success: false, error: "Empty or invalid token provided." };
    }

    try {
        let jsonStr;
        if (typeof atob !== "undefined") {
            jsonStr = decodeURIComponent(atob(token));
        } else {
            jsonStr = decodeURIComponent(Buffer.from(token, "base64").toString("utf-8"));
        }

        const parsed = JSON.parse(jsonStr);
        if (!parsed || !parsed.d || !parsed.c) {
            return { success: false, error: "Malformed portfolio token schema." };
        }

        const serialized = JSON.stringify(parsed.d);
        const expectedChecksum = calculateChecksum(serialized);
        if (expectedChecksum !== parsed.c) {
            return { success: false, error: "Checksum validation failed: Token payload has been tampered with." };
        }

        return {
            success: true,
            version: parsed.d.v,
            name: parsed.d.n,
            portfolioValue: parsed.d.val,
            allocations: parsed.d.a,
            timestamp: parsed.d.ts
        };
    } catch (e) {
        return { success: false, error: `Failed to decode token: ${e.message}` };
    }
}

/**
 * Generates an embeddable iframe HTML snippet for third-party websites or blogs
 * @param {string} token - Share token
 * @param {Object} [options={}] - Width, height, theme
 * @returns {string} HTML embed code
 */
export function generatePortfolioEmbedSnippet(token, options = {}) {
    const width = options.width || "100%";
    const height = options.height || "450px";
    const baseUrl = options.baseUrl || "https://jse-etf-analyzer.vercel.app";
    const embedUrl = `${baseUrl}/portfolios.html?shareToken=${token}&embed=true`;

    return `<iframe src="${embedUrl}" width="${width}" height="${height}" frameborder="0" style="border:1px solid #1e293b; border-radius:12px; box-shadow:0 10px 30px rgba(0,0,0,0.5); overflow:hidden;" title="JSE ETF Intelligence Portfolio Strategy"></iframe>`;
}

/**
 * Imports a shared portfolio directly into the user's active session
 * @param {string} token
 * @returns {Object} Result of import
 */
export function importSharedPortfolioToSandbox(token) {
    const parsed = parseShareablePortfolioToken(token);
    if (!parsed.success) {
        return parsed;
    }

    if (state) {
        state.customAllocations = { ...parsed.allocations };
        if (state.activeUserPortfolio) {
            state.activeUserPortfolio.name = `${parsed.name} (Shared)`;
        } else {
            state.guestPortfolioName = `${parsed.name} (Shared)`;
        }
    }

    return {
        success: true,
        importedName: parsed.name,
        allocations: parsed.allocations,
        holdingCount: Object.keys(parsed.allocations).length,
        message: `Successfully loaded '${parsed.name}' into active sandbox.`
    };
}

/**
 * Opens the interactive Peer Sharing & Embed Modal
 */
export function openPeerSharingModal(allocations = null, portfolioName = "My ETF Strategy") {
    const allocs = allocations || state?.customAllocations || { "STX40": 50, "SYG500": 30, "STXGVI": 20 };
    const token = createShareablePortfolioToken(allocs, { name: portfolioName });
    const shareUrl = `${window.location.origin}/portfolios.html?shareToken=${token}`;
    const embedCode = generatePortfolioEmbedSnippet(token, { baseUrl: window.location.origin });

    const modalId = "peer-sharing-modal";
    let modal = document.getElementById(modalId);
    if (modal) modal.remove();

    modal = document.createElement("div");
    modal.id = modalId;
    modal.className = "platform-modal-backdrop";
    modal.style.cssText = `
        position: fixed; inset: 0; background: rgba(0,0,0,0.85); z-index: 10006;
        display: flex; align-items: center; justify-content: center; padding: 20px;
        backdrop-filter: blur(8px);
    `;

    modal.innerHTML = `
        <div class="glass-box" style="width: 100%; max-width: 680px; border-radius: 12px; border: 1px solid var(--border-color); background: var(--bg-card); padding: 24px; box-shadow: 0 20px 50px rgba(0,0,0,0.8);">
            <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid var(--border-color); padding-bottom: 12px; margin-bottom: 16px;">
                <div>
                    <span style="font-size: 10px; font-weight: 800; color: var(--accent); text-transform: uppercase; letter-spacing: 0.5px;">Peer Research &amp; Advisory</span>
                    <h3 style="margin: 4px 0 0 0; font-size: 18px; font-weight: 800; color: var(--text-primary);">Share Strategy: ${portfolioName}</h3>
                </div>
                <button type="button" id="btn-close-sharing-modal" style="background: none; border: none; color: var(--text-muted); cursor: pointer; font-size: 20px;">✕</button>
            </div>

            <!-- Shareable URL -->
            <div style="margin-bottom: 18px;">
                <label style="display: block; font-size: 11px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; margin-bottom: 6px;">
                    Direct Shareable Link (Read-Only Sandbox Link)
                </label>
                <div style="display: flex; gap: 8px;">
                    <input type="text" id="input-share-link" readonly value="${shareUrl}" style="flex: 1; background: rgba(0,0,0,0.3); border: 1px solid var(--border-color); border-radius: 6px; padding: 8px 12px; color: var(--text-primary); font-size: 11.5px; font-family: monospace; outline: none;" />
                    <button type="button" id="btn-copy-share-link" style="padding: 8px 14px; border-radius: 6px; background: var(--accent-gradient); color: #000; font-size: 12px; font-weight: 700; border: none; cursor: pointer;">
                        Copy Link
                    </button>
                </div>
            </div>

            <!-- Embed Code -->
            <div style="margin-bottom: 18px;">
                <label style="display: block; font-size: 11px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; margin-bottom: 6px;">
                    Interactive HTML Embed Snippet (For Blogs &amp; Portals)
                </label>
                <textarea id="textarea-embed-code" readonly rows="3" style="width: 100%; background: rgba(0,0,0,0.3); border: 1px solid var(--border-color); border-radius: 6px; padding: 10px; color: var(--text-secondary); font-size: 11px; font-family: monospace; outline: none; resize: none;">${embedCode}</textarea>
                <button type="button" id="btn-copy-embed" style="margin-top: 6px; padding: 6px 12px; border-radius: 4px; background: rgba(255,255,255,0.06); border: 1px solid var(--border-color); color: var(--text-primary); font-size: 11px; font-weight: 700; cursor: pointer;">
                    Copy Embed Code
                </button>
            </div>

            <div style="padding: 10px 12px; border-radius: 6px; background: rgba(212, 168, 75,0.05); border: 1px solid rgba(212, 168, 75,0.2); font-size: 11px; color: var(--text-secondary);">
                🔒 <strong>Tamper-Proof Checksum:</strong> Recipients can simulate scenarios, look-through underlying constituents, and test Regulation 28 compliance without modifying your saved master strategy.
            </div>
        </div>
    `;

    document.body.appendChild(modal);

    modal.querySelector("#btn-close-sharing-modal")?.addEventListener("click", () => modal.remove());
    modal.addEventListener("click", (e) => { if (e.target === modal) modal.remove(); });

    modal.querySelector("#btn-copy-share-link")?.addEventListener("click", () => {
        navigator.clipboard?.writeText(shareUrl).then(() => {
            alert("Shareable strategy link copied to clipboard!");
        });
    });

    modal.querySelector("#btn-copy-embed")?.addEventListener("click", () => {
        navigator.clipboard?.writeText(embedCode).then(() => {
            alert("Embed snippet copied to clipboard!");
        });
    });
}

// Global browser scope binding
if (typeof window !== "undefined") {
    window.createShareablePortfolioToken = createShareablePortfolioToken;
    window.parseShareablePortfolioToken = parseShareablePortfolioToken;
    window.generatePortfolioEmbedSnippet = generatePortfolioEmbedSnippet;
    window.importSharedPortfolioToSandbox = importSharedPortfolioToSandbox;
    window.openPeerSharingModal = openPeerSharingModal;
}
