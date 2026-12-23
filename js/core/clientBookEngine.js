/**
 * js/core/clientBookEngine.js
 * Institutional Multi-Client Portfolio Book & Client-Level SARS TFSA Compliance Engine.
 *
 * Implements the Hybrid Two-Entry Pattern for Unlimited Portfolios & Client TFSAs:
 *   Layer 1: Client / Household (Taxpayer) -> owns 1..N Portfolios across Wrappers
 *   Layer 2: Account Wrapper (tfsa | standard | ra_reg28 | endowment | trust | model)
 *   Layer 3: Portfolio (allocations, holdings, AUM, transactions)
 *
 * SARS TFSA Rule:
 *   Annual cap (R46,000 / SA tax year 1 Mar - 28/29 Feb) and Lifetime cap (R500,000)
 *   are enforced per natural-person CLIENT across ALL TFSA portfolios + external TFSA contributions.
 */

import { state } from "./state.js";
import {
    TFSA_ANNUAL_CAP_ZAR,
    TFSA_LIFETIME_CAP_ZAR,
    isTfsaPortfolioObj,
    getSaTaxYearInfo
} from "../modules/tracker/tfsa.js";

export const ACCOUNT_WRAPPERS = Object.freeze({
    tfsa: { id: "tfsa", label: "TFSA", short: "TFSA", badgeColor: "#2ec282" },
    standard: { id: "standard", label: "Discretionary", short: "STD", badgeColor: "#c7cad1" },
    ra_reg28: { id: "ra_reg28", label: "RA / Reg 28", short: "REG28", badgeColor: "#e2bc69" },
    endowment: { id: "endowment", label: "Endowment", short: "ENDOW", badgeColor: "#d4a84b" },
    trust: { id: "trust", label: "Trust / Entity", short: "TRUST", badgeColor: "#9299a6" },
    model: { id: "model", label: "Master Model", short: "MODEL", badgeColor: "#d4a84b" }
});

const CLIENTS_STORAGE_KEY = "jse_client_book_clients_v1";
const PORTFOLIOS_STORAGE_KEY = "jse_client_book_portfolios_v1";
const PINNED_STORAGE_KEY = "jse_client_book_pinned_v1";
const RECENT_STORAGE_KEY = "jse_client_book_recent_v1";

export const DEFAULT_SELF_CLIENT_ID = "client_self_household";

function safeStorageGet(key) {
    try {
        if (typeof localStorage !== "undefined") return localStorage.getItem(key);
    } catch (_) {}
    return null;
}

function safeStorageSet(key, val) {
    try {
        if (typeof localStorage !== "undefined") localStorage.setItem(key, val);
    } catch (_) {}
}

function getDefaultClients() {
    return [
        {
            clientId: DEFAULT_SELF_CLIENT_ID,
            refCode: "SELF-001",
            name: "My Household (Personal)",
            riskProfile: "Balanced",
            taxResidency: "South Africa",
            externalTfsaFyZar: 0,
            externalTfsaLifetimeZar: 0,
            isSelf: true,
            createdAt: "2026-01-01T00:00:00.000Z"
        },
        {
            clientId: "client_vdm_101",
            refCode: "CL-101",
            name: "J. van der Merwe",
            riskProfile: "Growth",
            taxResidency: "South Africa",
            externalTfsaFyZar: 12000,
            externalTfsaLifetimeZar: 148000,
            isSelf: false,
            createdAt: "2026-02-10T00:00:00.000Z"
        },
        {
            clientId: "client_naidoo_102",
            refCode: "CL-102",
            name: "A. Naidoo",
            riskProfile: "Balanced",
            taxResidency: "South Africa",
            externalTfsaFyZar: 0,
            externalTfsaLifetimeZar: 92000,
            isSelf: false,
            createdAt: "2026-02-15T00:00:00.000Z"
        },
        {
            clientId: "client_mokoena_103",
            refCode: "CL-103",
            name: "T. Mokoena",
            riskProfile: "Conservative",
            taxResidency: "South Africa",
            externalTfsaFyZar: 20000,
            externalTfsaLifetimeZar: 410000,
            isSelf: false,
            createdAt: "2026-03-02T00:00:00.000Z"
        }
    ];
}

function getDefaultClientPortfolios() {
    const fy = getSaTaxYearInfo(new Date());
    const fyStartYear = fy.startYear;
    return [
        {
            portfolioId: "cb_vdm_tfsa_global",
            clientId: "client_vdm_101",
            name: "Global Equity TFSA",
            wrapper: "tfsa",
            allocations: { SYGWD: 55, SYG500: 35, STXEMG: 10 },
            aumZar: 242500,
            fyTfsaContributedZar: 31500,
            lifetimeTfsaContributedZar: 184000,
            ytdReturnPct: 14.8,
            driftPct: 2.1,
            lastRebalanced: `${fyStartYear}-06-15`
        },
        {
            portfolioId: "cb_vdm_tfsa_div",
            clientId: "client_vdm_101",
            name: "SA Dividend TFSA",
            wrapper: "tfsa",
            allocations: { STXDIV: 60, STXPRO: 40 },
            aumZar: 86400,
            fyTfsaContributedZar: 5500, // Combined with 31500 + 12000 external = R49,000 => Breach Risk!
            lifetimeTfsaContributedZar: 72000,
            ytdReturnPct: 9.4,
            driftPct: 4.8,
            lastRebalanced: `${fyStartYear}-04-01`
        },
        {
            portfolioId: "cb_vdm_discretionary",
            clientId: "client_vdm_101",
            name: "Core Discretionary Growth",
            wrapper: "standard",
            allocations: { STX40: 40, SYG500: 40, STXGVI: 10, GLD: 10 },
            aumZar: 1480000,
            fyTfsaContributedZar: 0,
            lifetimeTfsaContributedZar: 0,
            ytdReturnPct: 12.6,
            driftPct: 1.4,
            lastRebalanced: `${fyStartYear}-09-01`
        },
        {
            portfolioId: "cb_naidoo_tfsa_core",
            clientId: "client_naidoo_102",
            name: "Core Index TFSA",
            wrapper: "tfsa",
            allocations: { STXWDM: 65, STX40: 35 },
            aumZar: 196000,
            fyTfsaContributedZar: 42500, // R3,500 left => Near Cap!
            lifetimeTfsaContributedZar: 164000,
            ytdReturnPct: 13.2,
            driftPct: 1.8,
            lastRebalanced: `${fyStartYear}-08-20`
        },
        {
            portfolioId: "cb_naidoo_ra",
            clientId: "client_naidoo_102",
            name: "Regulation 28 Retirement",
            wrapper: "ra_reg28",
            allocations: { STX40: 35, SYGWD: 40, STXGVI: 20, GLD: 5 },
            aumZar: 2150000,
            fyTfsaContributedZar: 0,
            lifetimeTfsaContributedZar: 0,
            ytdReturnPct: 10.9,
            driftPct: 5.7,
            lastRebalanced: `${fyStartYear}-03-15`
        },
        {
            portfolioId: "cb_mokoena_tfsa_income",
            clientId: "client_mokoena_103",
            name: "Tax-Free Income & Bonds",
            wrapper: "tfsa",
            allocations: { STXGVI: 50, STXILB: 30, STXDIV: 20 },
            aumZar: 312000,
            fyTfsaContributedZar: 0, // External R20k only -> R26k FY headroom left
            lifetimeTfsaContributedZar: 68000, // Combined with R410k external = R478k lifetime (R22k lifetime headroom)
            ytdReturnPct: 8.8,
            driftPct: 0.9,
            lastRebalanced: `${fyStartYear}-07-05`
        }
    ];
}

// ─── CLIENT & PORTFOLIO BOOK STORAGE ─────────────────────────────────────────

let _clientsCache = null;
let _bookPortfoliosCache = null;

export function listClients() {
    if (_clientsCache) return _clientsCache;
    const raw = safeStorageGet(CLIENTS_STORAGE_KEY);
    if (raw) {
        try {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed) && parsed.length > 0) {
                _clientsCache = parsed;
                return _clientsCache;
            }
        } catch (_) {}
    }
    _clientsCache = getDefaultClients();
    safeStorageSet(CLIENTS_STORAGE_KEY, JSON.stringify(_clientsCache));
    return _clientsCache;
}

function saveClients(clients) {
    _clientsCache = clients;
    safeStorageSet(CLIENTS_STORAGE_KEY, JSON.stringify(clients));
}

export function createClient({ name, refCode = "", riskProfile = "Balanced", externalTfsaFyZar = 0, externalTfsaLifetimeZar = 0 }) {
    const cleanName = String(name || "").trim();
    if (!cleanName) throw new Error("Client name is required.");
    const clients = [...listClients()];
    // Compute next sequential CL-NNN code from highest existing numeric CL ref (avoids gaps & collisions)
    const maxClNum = clients.reduce((max, c) => {
        const m = String(c?.refCode || "").trim().toUpperCase().match(/^CL-(\d+)$/);
        return m ? Math.max(max, parseInt(m[1], 10)) : max;
    }, 100);
    const nextNum = Math.max(101, maxClNum + 1);
    const client = {
        clientId: `client_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        refCode: String(refCode || `CL-${nextNum}`).trim().toUpperCase(),
        name: cleanName,
        riskProfile: String(riskProfile || "Balanced"),
        taxResidency: "South Africa",
        externalTfsaFyZar: Math.max(0, Number(externalTfsaFyZar) || 0),
        externalTfsaLifetimeZar: Math.max(0, Number(externalTfsaLifetimeZar) || 0),
        isSelf: false,
        createdAt: new Date().toISOString()
    };
    clients.push(client);
    saveClients(clients);
    return client;
}

export function updateClientExternalTfsa(clientId, { externalTfsaFyZar, externalTfsaLifetimeZar }) {
    const clients = listClients().map(c => {
        if (c.clientId !== clientId) return c;
        return {
            ...c,
            externalTfsaFyZar: Math.max(0, Number(externalTfsaFyZar ?? c.externalTfsaFyZar) || 0),
            externalTfsaLifetimeZar: Math.max(0, Number(externalTfsaLifetimeZar ?? c.externalTfsaLifetimeZar) || 0)
        };
    });
    saveClients(clients);
    return clients.find(c => c.clientId === clientId) || null;
}

export function listBookPortfoliosRaw() {
    if (_bookPortfoliosCache) return _bookPortfoliosCache;
    const raw = safeStorageGet(PORTFOLIOS_STORAGE_KEY);
    if (raw) {
        try {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed) && parsed.length > 0) {
                _bookPortfoliosCache = parsed;
                return _bookPortfoliosCache;
            }
        } catch (_) {}
    }
    _bookPortfoliosCache = getDefaultClientPortfolios();
    safeStorageSet(PORTFOLIOS_STORAGE_KEY, JSON.stringify(_bookPortfoliosCache));
    return _bookPortfoliosCache;
}

function saveBookPortfolios(list) {
    _bookPortfoliosCache = list;
    safeStorageSet(PORTFOLIOS_STORAGE_KEY, JSON.stringify(list));
}

export function createClientPortfolio({
    clientId = DEFAULT_SELF_CLIENT_ID,
    name,
    wrapper = "standard",
    allocations = { STX40: 50, SYG500: 50 },
    aumZar = 0,
    fyTfsaContributedZar = 0,
    lifetimeTfsaContributedZar = 0
}) {
    const cleanName = String(name || "").trim();
    if (!cleanName) throw new Error("Portfolio name is required.");
    const cleanWrapper = ACCOUNT_WRAPPERS[wrapper] ? wrapper : "standard";
    const list = [...listBookPortfoliosRaw()];
    const record = {
        portfolioId: `cb_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        clientId,
        name: cleanName,
        wrapper: cleanWrapper,
        allocations: allocations && Object.keys(allocations).length > 0 ? { ...allocations } : { STX40: 50, SYG500: 50 },
        aumZar: Math.max(0, Number(aumZar) || 0),
        fyTfsaContributedZar: cleanWrapper === "tfsa" ? Math.max(0, Number(fyTfsaContributedZar) || 0) : 0,
        lifetimeTfsaContributedZar: cleanWrapper === "tfsa"
            ? Math.max(Number(fyTfsaContributedZar) || 0, Number(lifetimeTfsaContributedZar) || 0)
            : 0,
        ytdReturnPct: 0,
        driftPct: 0,
        lastRebalanced: new Date().toISOString().slice(0, 10)
    };
    list.unshift(record);
    saveBookPortfolios(list);
    return record;
}

const READONLY_PORTFOLIO_IDS = new Set([
    "all", "ledger", "custom", "aggressive", "growth", "stable", "income", "ai", "tfsa"
]);

export function isPortfolioRenameable(portfolioIdOrKey) {
    const raw = String(portfolioIdOrKey || "").trim();
    if (!raw) return false;
    if (raw.startsWith("model:") || raw.startsWith("preset:")) return false;
    const id = raw.replace(/^(clientbook:|user:)/i, "").trim();
    if (!id || READONLY_PORTFOLIO_IDS.has(id.toLowerCase())) return false;
    const inBook = listBookPortfoliosRaw().some(p => String(p.portfolioId) === id);
    if (inBook) return true;
    const userList = Array.isArray(state.userPortfolios) ? state.userPortfolios : [];
    if (userList.some(p => String(p.portfolio_id || p.id) === id)) return true;
    try {
        const stored = safeStorageGet("jse_etf_user_portfolios");
        if (stored) {
            const parsed = JSON.parse(stored);
            if (Array.isArray(parsed) && parsed.some(p => String(p.portfolio_id || p.id) === id)) return true;
        }
    } catch (_) {}
    return false;
}

export function getRawPortfolioName(portfolioIdOrKey) {
    const raw = String(portfolioIdOrKey || "").trim();
    if (!raw) return "";
    const id = raw.replace(/^(clientbook:|user:)/i, "").trim();
    const bookHit = listBookPortfoliosRaw().find(p => String(p.portfolioId) === id);
    if (bookHit && bookHit.name) return String(bookHit.name);
    const userList = Array.isArray(state.userPortfolios) ? state.userPortfolios : [];
    const userHit = userList.find(p => String(p.portfolio_id || p.id) === id);
    if (userHit) return String(userHit.portfolio_name || userHit.name || "");
    return "";
}

export function renamePortfolioRecord(portfolioIdOrKey, newName) {
    const raw = String(portfolioIdOrKey || "").trim();
    const cleanName = String(newName || "").trim().slice(0, 80);
    if (!cleanName) throw new Error("Portfolio name cannot be empty.");
    if (!raw || raw.startsWith("model:") || raw.startsWith("preset:")) {
        throw new Error("Built-in master model portfolios cannot be renamed.");
    }

    const rawId = raw.replace(/^(clientbook:|user:)/i, "").trim();
    if (!rawId || READONLY_PORTFOLIO_IDS.has(rawId.toLowerCase())) {
        throw new Error("System default portfolios cannot be renamed.");
    }

    let found = false;
    let oldName = "";
    let source = "";
    let cloudSyncCandidate = null;

    // 1. Update Client Book managed portfolios
    const bookList = listBookPortfoliosRaw();
    let bookUpdated = false;
    const nextBook = bookList.map(p => {
        if (String(p.portfolioId) !== rawId) return p;
        found = true;
        bookUpdated = true;
        oldName = oldName || p.name || "";
        source = source || "clientbook";
        return { ...p, name: cleanName };
    });
    if (bookUpdated) {
        saveBookPortfolios(nextBook);
    }

    // 2. Update state.userPortfolios, state.savedPortfolios, state.activeUserPortfolio & localStorage
    const updateUserArray = (arr) => {
        if (!Array.isArray(arr)) return false;
        let changed = false;
        for (let i = 0; i < arr.length; i++) {
            const p = arr[i];
            if (p && String(p.portfolio_id || p.id) === rawId) {
                found = true;
                changed = true;
                oldName = oldName || p.portfolio_name || p.name || "";
                source = source || "user";
                arr[i] = { ...p, portfolio_name: cleanName, name: cleanName };
                if (p.source !== "clientbook") {
                    cloudSyncCandidate = arr[i];
                }
            }
        }
        return changed;
    };

    const uid = (typeof window !== "undefined" && window.currentUser && window.currentUser.id)
        ? window.currentUser.id
        : null;

    if (updateUserArray(state.userPortfolios)) {
        safeStorageSet("jse_etf_user_portfolios", JSON.stringify(state.userPortfolios));
        if (uid) safeStorageSet(`local_portfolios_${uid}`, JSON.stringify(state.userPortfolios));
    } else {
        // Also check localStorage directly in case state.userPortfolios wasn't hydrated yet
        for (const storageKey of ["jse_etf_user_portfolios", ...(uid ? [`local_portfolios_${uid}`] : [])]) {
            const rawStored = safeStorageGet(storageKey);
            if (!rawStored) continue;
            try {
                const parsed = JSON.parse(rawStored);
                if (updateUserArray(parsed)) {
                    safeStorageSet(storageKey, JSON.stringify(parsed));
                }
            } catch (_) {}
        }
    }

    updateUserArray(state.savedPortfolios);

    if (state.activeUserPortfolio && String(state.activeUserPortfolio.portfolio_id || state.activeUserPortfolio.id) === rawId) {
        state.activeUserPortfolio = {
            ...state.activeUserPortfolio,
            portfolio_name: cleanName,
            name: cleanName
        };
    }

    if (!found) {
        throw new Error(`Portfolio "${rawId}" was not found or cannot be renamed.`);
    }

    // 3. Keep tracker transactions & cash ledger display labels in sync
    if (typeof window !== "undefined") {
        const ledgerUid = (window.currentUser && window.currentUser.id) ? window.currentUser.id : "local_sandbox_user";
        if (Array.isArray(window.trackerTransactions)) {
            let txChanged = false;
            window.trackerTransactions.forEach(t => {
                if (t && String(t.portfolio_id || "") === rawId) {
                    t.portfolio_name = cleanName;
                    txChanged = true;
                }
            });
            if (txChanged) {
                safeStorageSet(`tracker_transactions_${ledgerUid}`, JSON.stringify(window.trackerTransactions));
            }
        }
        if (Array.isArray(window.trackerCashLedger)) {
            let cashChanged = false;
            window.trackerCashLedger.forEach(c => {
                if (c && String(c.portfolio_id || "") === rawId) {
                    c.portfolio_name = cleanName;
                    cashChanged = true;
                }
            });
            if (cashChanged) {
                safeStorageSet(`tracker_cash_ledger_${ledgerUid}`, JSON.stringify(window.trackerCashLedger));
            }
        }
        // Background cloud sync for Supabase-backed user portfolios
        if (cloudSyncCandidate && uid && !String(uid).startsWith("local") && uid !== "guest-user" && typeof window.saveUserPortfolio === "function") {
            try {
                Promise.resolve(window.saveUserPortfolio({ ...cloudSyncCandidate, user_id: uid })).catch(() => {});
            } catch (_) {}
        }
    }

    return { ok: true, id: rawId, oldName, name: cleanName, source };
}

export function isPortfolioDeletable(portfolioIdOrKey) {
    return isPortfolioRenameable(portfolioIdOrKey);
}

export function duplicatePortfolioRecord(portfolioIdOrKey, customName = null) {
    const raw = String(portfolioIdOrKey || "").trim();
    const built = buildUnifiedPortfolioBook();
    const sourceRec = built.records.find(r => r.key === raw || r.id === raw);
    if (!sourceRec) {
        throw new Error("Source portfolio not found for duplication.");
    }
    const baseName = String(customName || `${sourceRec.name} (Copy)`).trim().slice(0, 80);
    const isModel = sourceRec.source === "model" || sourceRec.wrapper === "model";
    const targetClientId = isModel ? DEFAULT_SELF_CLIENT_ID : (sourceRec.clientId || DEFAULT_SELF_CLIENT_ID);
    const targetWrapper = isModel ? "standard" : (ACCOUNT_WRAPPERS[sourceRec.wrapper] ? sourceRec.wrapper : "standard");
    const clonedAllocs = sourceRec.allocations && Object.keys(sourceRec.allocations).length > 0
        ? { ...sourceRec.allocations }
        : { STX40: 50, SYG500: 50 };

    const rec = createClientPortfolio({
        clientId: targetClientId,
        name: baseName,
        wrapper: targetWrapper,
        allocations: clonedAllocs,
        aumZar: isModel ? 100000 : Number(sourceRec.aumZar || 0),
        fyTfsaContributedZar: 0,
        lifetimeTfsaContributedZar: 0
    });
    return { ok: true, key: `clientbook:${rec.portfolioId}`, record: rec };
}

export function deletePortfolioRecord(portfolioIdOrKey) {
    const raw = String(portfolioIdOrKey || "").trim();
    if (!isPortfolioDeletable(raw)) {
        throw new Error("Built-in master model portfolios cannot be deleted.");
    }
    const rawId = raw.replace(/^(clientbook:|user:)/i, "").trim();
    let deletedName = "";
    let removed = false;

    const bookList = listBookPortfoliosRaw();
    const hitBook = bookList.find(p => String(p.portfolioId) === rawId);
    if (hitBook) {
        deletedName = hitBook.name || rawId;
        const nextBook = bookList.filter(p => String(p.portfolioId) !== rawId);
        saveBookPortfolios(nextBook);
        removed = true;
    }

    const uid = (typeof window !== "undefined" && window.currentUser && window.currentUser.id)
        ? window.currentUser.id
        : null;

    if (Array.isArray(state.userPortfolios)) {
        const hitUser = state.userPortfolios.find(p => String(p.portfolio_id || p.id) === rawId);
        if (hitUser) {
            deletedName = deletedName || hitUser.portfolio_name || hitUser.name || rawId;
            state.userPortfolios = state.userPortfolios.filter(p => String(p.portfolio_id || p.id) !== rawId);
            safeStorageSet("jse_etf_user_portfolios", JSON.stringify(state.userPortfolios));
            if (uid) safeStorageSet(`local_portfolios_${uid}`, JSON.stringify(state.userPortfolios));
            removed = true;
        }
    }

    if (!removed) {
        throw new Error(`Portfolio "${rawId}" was not found.`);
    }

    // Clean up pinned & recent lists
    const keysToRemove = new Set([raw, `clientbook:${rawId}`, `user:${rawId}`]);
    const nextPins = getPinnedPortfolioKeys().filter(k => !keysToRemove.has(k));
    safeStorageSet(PINNED_STORAGE_KEY, JSON.stringify(nextPins));
    const nextRecents = getRecentPortfolioKeys().filter(k => !keysToRemove.has(k));
    safeStorageSet(RECENT_STORAGE_KEY, JSON.stringify(nextRecents));

    // Clear active pointers if we just deleted the active portfolio
    if (keysToRemove.has(state._selectedUnifiedPortfolioKey)) {
        state._selectedUnifiedPortfolioKey = null;
    }
    if (state.activeUserPortfolio && String(state.activeUserPortfolio.portfolio_id || state.activeUserPortfolio.id) === rawId) {
        state.activeUserPortfolio = null;
    }

    return { ok: true, id: rawId, name: deletedName };
}

export function resetClientBookForTesting() {
    _clientsCache = null;
    _bookPortfoliosCache = null;
    try {
        if (typeof localStorage !== "undefined") {
            localStorage.removeItem(CLIENTS_STORAGE_KEY);
            localStorage.removeItem(PORTFOLIOS_STORAGE_KEY);
            localStorage.removeItem(PINNED_STORAGE_KEY);
            localStorage.removeItem(RECENT_STORAGE_KEY);
        }
    } catch (_) {}
}

// ─── PINNED & RECENT TRACKING ────────────────────────────────────────────────

export function getPinnedPortfolioKeys() {
    const raw = safeStorageGet(PINNED_STORAGE_KEY);
    if (!raw) return [];
    try {
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
    } catch (_) {
        return [];
    }
}

export function togglePinPortfolioKey(key) {
    const cur = getPinnedPortfolioKeys();
    const exists = cur.includes(key);
    const next = exists ? cur.filter(k => k !== key) : [key, ...cur].slice(0, 25);
    safeStorageSet(PINNED_STORAGE_KEY, JSON.stringify(next));
    return { pinned: !exists, pinnedKeys: next };
}

export function getRecentPortfolioKeys() {
    const raw = safeStorageGet(RECENT_STORAGE_KEY);
    if (!raw) return [];
    try {
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
    } catch (_) {
        return [];
    }
}

export function recordRecentPortfolioKey(key) {
    if (!key) return [];
    const cur = getRecentPortfolioKeys().filter(k => k !== key);
    const next = [key, ...cur].slice(0, 6);
    safeStorageSet(RECENT_STORAGE_KEY, JSON.stringify(next));
    return next;
}

// ─── UNIFIED PORTFOLIO RECORD AGGREGATOR ─────────────────────────────────────

function inferWrapper(p) {
    if (p.wrapper && ACCOUNT_WRAPPERS[p.wrapper]) return p.wrapper;
    if (isTfsaPortfolioObj(p)) return "tfsa";
    const name = String(p.portfolio_name || p.name || "").toLowerCase();
    if (name.includes("reg 28") || name.includes("reg28") || name.includes("retirement") || name.includes("pension")) return "ra_reg28";
    if (name.includes("trust")) return "trust";
    if (name.includes("endowment")) return "endowment";
    return "standard";
}

/**
 * Merges:
 *  - Client Book managed portfolios (multi-client + multi-TFSA)
 *  - Saved User Portfolios (`state.userPortfolios`) under "My Household"
 *  - Model / Core Benchmark Portfolios (`state.portfolios`)
 */
export function buildUnifiedPortfolioBook({ extraClients = null, extraPortfolios = null } = {}) {
    const clients = Array.isArray(extraClients) ? extraClients : listClients();
    const clientMap = new Map(clients.map(c => [c.clientId, c]));
    const clientRefMap = new Map(clients.map(c => [String(c.refCode || "").trim().toUpperCase(), c]));
    const selfClient = clientMap.get(DEFAULT_SELF_CLIENT_ID) || clients[0];
    const resolveOwner = (p) => {
        if (p?.clientId && clientMap.has(p.clientId)) return clientMap.get(p.clientId);
        const refKey = String(p?.clientRef || p?.refCode || "").trim().toUpperCase();
        if (refKey && clientRefMap.has(refKey)) return clientRefMap.get(refKey);
        return selfClient;
    };
    const pinnedSet = new Set(getPinnedPortfolioKeys());
    const recentList = getRecentPortfolioKeys();
    const records = [];
    const seenKeys = new Set();

    // 1. User's personal saved portfolios (`state.userPortfolios`) -> My Household
    // Deduplicate against Client Book managed portfolios so mirrored records never appear twice
    const managed = Array.isArray(extraPortfolios) ? extraPortfolios : listBookPortfoliosRaw();
    const managedIds = new Set(managed.map(p => String(p.portfolioId || "")));
    const userPortfolios = Array.isArray(state.userPortfolios) ? state.userPortfolios : [];
    userPortfolios.forEach(p => {
        const id = String(p.portfolio_id || p.id || "");
        if (!id || p.source === "clientbook" || managedIds.has(id) || seenKeys.has(`user:${id}`)) return;
        seenKeys.add(`user:${id}`);
        const allocs = (p.allocations && typeof p.allocations === "object") ? { ...p.allocations } : {};
        const wrapper = inferWrapper(p);
        const owner = resolveOwner(p);
        records.push({
            key: `user:${id}`,
            id,
            source: "user",
            clientId: owner.clientId,
            clientName: owner.name,
            clientRef: owner.refCode,
            name: p.portfolio_name || p.name || "Personal Portfolio",
            wrapper,
            wrapperMeta: ACCOUNT_WRAPPERS[wrapper] || ACCOUNT_WRAPPERS.standard,
            allocations: allocs,
            tickers: Object.keys(allocs).filter(t => Number(allocs[t]) > 0),
            tickerCount: Object.keys(allocs).filter(t => Number(allocs[t]) > 0).length,
            aumZar: Number(p.aumZar || p.marketValue || 0),
            fyTfsaContributedZar: Number(p.fyTfsaContributedZar || 0),
            lifetimeTfsaContributedZar: Number(p.lifetimeTfsaContributedZar || 0),
            ytdReturnPct: Number(p.ytdReturnPct || 0),
            driftPct: Number(p.driftPct || 0),
            lastRebalanced: p.lastRebalanced || new Date().toISOString().slice(0, 10),
            pinned: pinnedSet.has(`user:${id}`),
            recentRank: recentList.indexOf(`user:${id}`)
        });
    });

    // 2. Client Book managed portfolios (multi-client + multi-TFSA)
    managed.forEach(p => {
        const key = `clientbook:${p.portfolioId}`;
        if (seenKeys.has(key)) return;
        seenKeys.add(key);
        const owner = resolveOwner(p);
        const allocs = (p.allocations && typeof p.allocations === "object") ? { ...p.allocations } : {};
        const wrapper = ACCOUNT_WRAPPERS[p.wrapper] ? p.wrapper : inferWrapper(p);
        records.push({
            key,
            id: p.portfolioId,
            source: "clientbook",
            clientId: owner.clientId,
            clientName: owner.name,
            clientRef: owner.refCode,
            name: p.name,
            wrapper,
            wrapperMeta: ACCOUNT_WRAPPERS[wrapper],
            allocations: allocs,
            tickers: Object.keys(allocs).filter(t => Number(allocs[t]) > 0),
            tickerCount: Object.keys(allocs).filter(t => Number(allocs[t]) > 0).length,
            aumZar: Number(p.aumZar || 0),
            fyTfsaContributedZar: Number(p.fyTfsaContributedZar || 0),
            lifetimeTfsaContributedZar: Number(p.lifetimeTfsaContributedZar || 0),
            ytdReturnPct: Number(p.ytdReturnPct || 0),
            driftPct: Number(p.driftPct || 0),
            lastRebalanced: p.lastRebalanced || new Date().toISOString().slice(0, 10),
            pinned: pinnedSet.has(key),
            recentRank: recentList.indexOf(key)
        });
    });

    // 3. Model / Benchmark Portfolios
    const models = Array.isArray(state.portfolios) && state.portfolios.length > 0
        ? state.portfolios
        : (typeof window !== "undefined" && Array.isArray(window.portfolios) ? window.portfolios : []);
    models.forEach((m, idx) => {
        const id = String(m.id || m.name || `model-${idx}`);
        const key = `model:${id}`;
        if (seenKeys.has(key)) return;
        seenKeys.add(key);
        let allocs = {};
        if (m.allocations && typeof m.allocations === "object" && !Array.isArray(m.allocations)) {
            allocs = { ...m.allocations };
        } else if (Array.isArray(m.etfs)) {
            m.etfs.forEach(item => {
                if (item && item.ticker && Number(item.weight) > 0) allocs[item.ticker] = Number(item.weight);
            });
        }
        records.push({
            key,
            id,
            source: "model",
            clientId: "model_house",
            clientName: "Master Models",
            clientRef: "MODEL",
            name: m.name || `Model Portfolio ${idx + 1}`,
            wrapper: "model",
            wrapperMeta: ACCOUNT_WRAPPERS.model,
            allocations: allocs,
            tickers: Object.keys(allocs).filter(t => Number(allocs[t]) > 0),
            tickerCount: Object.keys(allocs).filter(t => Number(allocs[t]) > 0).length,
            aumZar: 0,
            fyTfsaContributedZar: 0,
            lifetimeTfsaContributedZar: 0,
            ytdReturnPct: Number(m.r250 || m.expectedReturn || 0),
            driftPct: 0,
            lastRebalanced: "Model Benchmark",
            pinned: pinnedSet.has(key),
            recentRank: recentList.indexOf(key)
        });
    });

    return { clients, records };
}

// ─── CLIENT-LEVEL SARS TFSA COMPLIANCE ENGINE ────────────────────────────────

/**
 * Rolls up ALL TFSA accounts belonging to each natural-person Client into ONE SARS cap calculation.
 */
export function computeClientTfsaCompliance({ clients = null, records = null, dateInput = new Date() } = {}) {
    const fy = getSaTaxYearInfo(dateInput);
    const built = (!clients || !records) ? buildUnifiedPortfolioBook() : { clients, records };
    const clientList = clients || built.clients;
    const allRecords = records || built.records;

    const rows = clientList.map(client => {
        const clientPortfolios = allRecords.filter(r => r.clientId === client.clientId);
        const tfsaPortfolios = clientPortfolios.filter(r => r.wrapper === "tfsa");
        const fyInternalZar = tfsaPortfolios.reduce((s, p) => s + (Number(p.fyTfsaContributedZar) || 0), 0);
        const lifetimeInternalZar = tfsaPortfolios.reduce((s, p) => s + (Number(p.lifetimeTfsaContributedZar) || 0), 0);
        const fyExternalZar = Math.max(0, Number(client.externalTfsaFyZar) || 0);
        const lifetimeExternalZar = Math.max(0, Number(client.externalTfsaLifetimeZar) || 0);

        const fyTotalZar = fyInternalZar + fyExternalZar;
        const fyRemainingZar = Math.max(0, TFSA_ANNUAL_CAP_ZAR - fyTotalZar);
        const fyExcessZar = Math.max(0, fyTotalZar - TFSA_ANNUAL_CAP_ZAR);
        const fyPct = Math.min(100, (fyTotalZar / TFSA_ANNUAL_CAP_ZAR) * 100);

        const lifetimeTotalZar = lifetimeInternalZar + lifetimeExternalZar;
        const lifetimeRemainingZar = Math.max(0, TFSA_LIFETIME_CAP_ZAR - lifetimeTotalZar);
        const lifetimeExcessZar = Math.max(0, lifetimeTotalZar - TFSA_LIFETIME_CAP_ZAR);
        const lifetimePct = Math.min(100, (lifetimeTotalZar / TFSA_LIFETIME_CAP_ZAR) * 100);

        const totalTfsaAumZar = tfsaPortfolios.reduce((s, p) => s + (Number(p.aumZar) || 0), 0);
        const sarsPenaltyExposureZar = Math.round((fyExcessZar + lifetimeExcessZar) * 0.40);

        let status = "compliant";
        let statusLabel = "Compliant";
        if (fyExcessZar > 0 || lifetimeExcessZar > 0) {
            status = "breach";
            statusLabel = "Breach Risk (40% SARS Penalty)";
        } else if (fyRemainingZar <= 5000 || lifetimeRemainingZar <= 15000) {
            status = "near_cap";
            statusLabel = "Near Cap (< R5k Left)";
        } else if (fyTotalZar === 0) {
            status = "unused_fy";
            statusLabel = "Unused FY Allowance";
        }

        return {
            clientId: client.clientId,
            refCode: client.refCode,
            clientName: client.name,
            riskProfile: client.riskProfile || "Balanced",
            isSelf: Boolean(client.isSelf),
            tfsaPortfolioCount: tfsaPortfolios.length,
            tfsaPortfolios,
            totalPortfolioCount: clientPortfolios.length,
            totalTfsaAumZar,
            fyInternalZar,
            fyExternalZar,
            fyTotalZar,
            fyRemainingZar,
            fyExcessZar,
            fyPct: Math.round(fyPct * 10) / 10,
            lifetimeInternalZar,
            lifetimeExternalZar,
            lifetimeTotalZar,
            lifetimeRemainingZar,
            lifetimeExcessZar,
            lifetimePct: Math.round(lifetimePct * 10) / 10,
            sarsPenaltyExposureZar,
            status,
            statusLabel
        };
    });

    return {
        fy,
        annualCapZar: TFSA_ANNUAL_CAP_ZAR,
        lifetimeCapZar: TFSA_LIFETIME_CAP_ZAR,
        clients: rows,
        summary: {
            totalClients: rows.length,
            totalTfsaAccounts: rows.reduce((s, r) => s + r.tfsaPortfolioCount, 0),
            breachCount: rows.filter(r => r.status === "breach").length,
            nearCapCount: rows.filter(r => r.status === "near_cap").length,
            unusedFyCount: rows.filter(r => r.status === "unused_fy").length,
            compliantCount: rows.filter(r => r.status === "compliant").length,
            totalUnusedFyOpportunityZar: rows.reduce((s, r) => s + r.fyRemainingZar, 0),
            totalPenaltyExposureZar: rows.reduce((s, r) => s + r.sarsPenaltyExposureZar, 0)
        }
    };
}

/**
 * Validates whether a proposed TFSA contribution into ANY of a client's TFSA accounts
 * complies with that client's aggregated SARS annual (R46k) & lifetime (R500k) caps.
 */
export function validateClientTfsaContribution(clientId, proposedAmountZar, complianceSnapshot = null) {
    const amount = Number(proposedAmountZar);
    if (!Number.isFinite(amount) || amount <= 0) {
        return { allowed: false, reason: "Enter a positive ZAR contribution amount." };
    }
    const snap = complianceSnapshot || computeClientTfsaCompliance();
    const row = snap.clients.find(c => c.clientId === clientId);
    if (!row) {
        return { allowed: false, reason: "Client not found." };
    }
    const projectedFy = row.fyTotalZar + amount;
    if (projectedFy > TFSA_ANNUAL_CAP_ZAR + 0.01) {
        const excess = projectedFy - TFSA_ANNUAL_CAP_ZAR;
        return {
            allowed: false,
            clientName: row.clientName,
            excessZar: excess,
            estimatedSarsPenaltyZar: Math.round(excess * 0.40),
            maxSafeAmountZar: row.fyRemainingZar,
            reason: `Exceeds ${row.clientName}'s combined R46,000 SARS annual TFSA cap across ${row.tfsaPortfolioCount} TFSA account(s) by R${excess.toLocaleString("en-ZA")} (40% penalty = R${Math.round(excess * 0.40).toLocaleString("en-ZA")}). Max safe top-up: R${row.fyRemainingZar.toLocaleString("en-ZA")}.`
        };
    }
    const projectedLife = row.lifetimeTotalZar + amount;
    if (projectedLife > TFSA_LIFETIME_CAP_ZAR + 0.01) {
        const excess = projectedLife - TFSA_LIFETIME_CAP_ZAR;
        return {
            allowed: false,
            clientName: row.clientName,
            excessZar: excess,
            estimatedSarsPenaltyZar: Math.round(excess * 0.40),
            maxSafeAmountZar: row.lifetimeRemainingZar,
            reason: `Exceeds ${row.clientName}'s R500,000 SARS lifetime TFSA cap by R${excess.toLocaleString("en-ZA")}. Max safe top-up: R${row.lifetimeRemainingZar.toLocaleString("en-ZA")}.`
        };
    }
    return {
        allowed: true,
        clientName: row.clientName,
        projectedFyZar: projectedFy,
        remainingAfterFyZar: Math.max(0, TFSA_ANNUAL_CAP_ZAR - projectedFy),
        projectedLifetimeZar: projectedLife,
        remainingAfterLifetimeZar: Math.max(0, TFSA_LIFETIME_CAP_ZAR - projectedLife),
        reason: `Compliant — ${row.clientName} will retain R${Math.max(0, TFSA_ANNUAL_CAP_ZAR - projectedFy).toLocaleString("en-ZA")} of FY ${snap.fy.fyKey} allowance.`
    };
}

// ─── UNLIMITED-SCALE PORTFOLIO BOOK QUERY, FILTER, SORT & PAGINATION ─────────

export function queryPortfolioBook({
    search = "",
    wrapper = "all",
    clientId = "all",
    pinnedOnly = false,
    recentOnly = false,
    statusFilter = "all", // all | drift | breach | near_cap | unused_fy
    sortBy = "client",    // client | name | aum | drift | fyHeadroom
    sortDir = "asc",
    page = 1,
    pageSize = 25,
    extraClients = null,
    extraPortfolios = null
} = {}) {
    const built = buildUnifiedPortfolioBook({ extraClients, extraPortfolios });
    const compliance = computeClientTfsaCompliance({ clients: built.clients, records: built.records });
    const compByClient = new Map(compliance.clients.map(c => [c.clientId, c]));

    // Attach client-level TFSA compliance status to every portfolio record
    const enriched = built.records.map(r => {
        const cComp = compByClient.get(r.clientId) || null;
        return {
            ...r,
            clientTfsaStatus: cComp ? cComp.status : null,
            clientTfsaFyRemainingZar: cComp ? cComp.fyRemainingZar : null,
            clientTfsaFyTotalZar: cComp ? cComp.fyTotalZar : null
        };
    });

    const rawQ = String(search || "").trim();
    const q = rawQ.replace(/^#+/, "").toLowerCase();
    const qCompact = q.replace(/[\s_-]+/g, "");
    let filtered = enriched.filter(r => {
        if (wrapper && wrapper !== "all" && r.wrapper !== wrapper) return false;
        if (clientId && clientId !== "all" && r.clientId !== clientId) return false;
        if (pinnedOnly && !r.pinned) return false;
        if (recentOnly && r.recentRank < 0) return false;
        if (statusFilter === "drift" && (Number(r.driftPct) || 0) < 4.0) return false;
        if (["breach", "near_cap", "unused_fy"].includes(statusFilter)) {
            if (r.wrapper !== "tfsa" || r.clientTfsaStatus !== statusFilter) return false;
        }
        if (q) {
            const hay = `${r.clientName} ${r.clientRef} ${r.clientId} ${r.name} ${r.wrapperMeta.label} ${r.tickers.join(" ")}`.toLowerCase();
            const refCompact = String(r.clientRef || "").toLowerCase().replace(/[\s_-]+/g, "");
            if (!hay.includes(q) && (!qCompact || !refCompact.includes(qCompact))) return false;
        }
        return true;
    });

    const dir = sortDir === "desc" ? -1 : 1;
    filtered.sort((a, b) => {
        if (recentOnly) return a.recentRank - b.recentRank;
        // Pinned items bubble to top when sorting by default client order
        if (sortBy === "client" && a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        // Keep real client portfolios ahead of Master Models in default client sort
        if (sortBy === "client") {
            const aModel = a.source === "model" ? 1 : 0;
            const bModel = b.source === "model" ? 1 : 0;
            if (aModel !== bModel) return aModel - bModel;
        }
        if (sortBy === "aum") return (a.aumZar - b.aumZar) * dir;
        if (sortBy === "drift") return (a.driftPct - b.driftPct) * dir;
        if (sortBy === "fyHeadroom") return ((a.clientTfsaFyRemainingZar ?? 999999) - (b.clientTfsaFyRemainingZar ?? 999999)) * dir;
        if (sortBy === "name") return a.name.localeCompare(b.name) * dir;
        const cmpClient = a.clientName.localeCompare(b.clientName) * dir;
        return cmpClient !== 0 ? cmpClient : a.name.localeCompare(b.name);
    });

    // Clients registered in the Client Book that currently have 0 matching portfolios
    // (ensures newly added clients like CL-105 are always visible and searchable in Switcher & Client Book Grid)
    const clientIdsWithFilteredPortfolios = new Set(filtered.map(r => r.clientId));
    const clientIdsWithAnyPortfolios = new Set(enriched.map(r => r.clientId));
    const allowEmptyClients = (!wrapper || wrapper === "all") && !pinnedOnly && !recentOnly && statusFilter === "all";
    const unassignedClients = allowEmptyClients
        ? built.clients
            .filter(c => {
                if (!c) return false;
                if (clientId && clientId !== "all" && c.clientId !== clientId) return false;
                if (clientIdsWithFilteredPortfolios.has(c.clientId)) return false;
                if (q) {
                    const hay = `${c.name || ""} ${c.refCode || ""} ${c.clientId || ""} ${c.riskProfile || ""}`.toLowerCase();
                    const refCompact = String(c.refCode || "").toLowerCase().replace(/[\s_-]+/g, "");
                    if (!hay.includes(q) && (!qCompact || !refCompact.includes(qCompact))) return false;
                }
                return true;
            })
            .map(c => {
                const cComp = compByClient.get(c.clientId) || null;
                return {
                    ...c,
                    hasAnyPortfolios: clientIdsWithAnyPortfolios.has(c.clientId),
                    clientTfsaStatus: cComp ? cComp.status : "unused_fy",
                    clientTfsaFyRemainingZar: cComp ? cComp.fyRemainingZar : TFSA_ANNUAL_CAP_ZAR
                };
            })
            .sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")))
        : [];

    const cleanPageSize = Math.max(5, Math.min(100, Number(pageSize) || 25));
    const totalCount = filtered.length;
    const totalPages = Math.max(1, Math.ceil(totalCount / cleanPageSize));
    const cleanPage = Math.max(1, Math.min(totalPages, Number(page) || 1));
    const start = (cleanPage - 1) * cleanPageSize;
    const items = filtered.slice(start, start + cleanPageSize);

    return {
        items,
        unassignedClients,
        totalCount,
        totalPages,
        page: cleanPage,
        pageSize: cleanPageSize,
        clients: built.clients,
        complianceSummary: compliance.summary,
        summary: {
            totalClients: built.clients.length,
            clientsWithoutPortfolios: built.clients.filter(c => !clientIdsWithAnyPortfolios.has(c.clientId)).length,
            totalPortfolios: enriched.length,
            totalTfsaPortfolios: enriched.filter(r => r.wrapper === "tfsa").length,
            totalAumZar: enriched.reduce((s, r) => s + (Number(r.aumZar) || 0), 0),
            driftAlertCount: enriched.filter(r => (Number(r.driftPct) || 0) >= 4.0).length,
            breachCount: compliance.summary.breachCount,
            nearCapCount: compliance.summary.nearCapCount
        }
    };
}
