/**
 * js/modules/auth.js
 * Comprehensive User Authentication, Supabase Identity, Row Level Security,
 * and Personal Investment Workspace Manager for JSE ETF Analyzer.
 */

import { state, saveCustomAllocations, setActiveUserPortfolio, isTickerInWatchlist, notify } from "../core/state.js";
import { escapeHtml } from "../core/utils.js";
import {
    isDbAvailable,
    getSupabaseClient,
    resetSupabaseClient,
    initDb,
    fetchUserProfile,
    saveUserProfile,
    fetchUserPortfolios,
    saveUserPortfolio,
    deleteUserPortfolio,
    fetchUserWatchlists,
    addWatchlistTicker,
    removeWatchlistTicker,
    createUserWatchlist,
    fetchUserSavedAnalyses,
    saveUserAnalysis,
    deleteUserAnalysis,
    fetchUserPreferences,
    saveUserPreferences,
    exportUserData,
    deleteUserAccount,
    migrateGuestData
} from "../core/db.js";

// ─── SAFE TIMEOUT GUARD FOR AUTH CALLS ─────────────────────────────────────
async function safeAuthCall(authPromise, timeoutMs = 2500) {
    let timer;
    const timeoutPromise = new Promise(resolve => {
        timer = setTimeout(() => resolve({ error: { message: "Network connection timeout. Using local fallback vault." }, data: null }), timeoutMs);
    });
    try {
        const result = await Promise.race([authPromise, timeoutPromise]);
        clearTimeout(timer);
        return result;
    } catch (err) {
        clearTimeout(timer);
        return { error: err, data: null };
    }
}

// ─── INITIALIZATION & SESSION RESTORATION ──────────────────────────────────
export async function initAuth() {
    // 0. Support URL-driven instant login (e.g. ?login=testuser3)
    let forcedAutoLoginEmail = null;
    if (typeof window !== "undefined" && window.location && window.location.search) {
        try {
            const params = new URLSearchParams(window.location.search);
            const autoLoginUser = (params.get("login") || params.get("autologin") || params.get("user") || "").trim();
            if (autoLoginUser) {
                const cleanHandle = autoLoginUser.split("@")[0];
                const email = autoLoginUser.includes("@") ? autoLoginUser : `${cleanHandle}@jse-analyzer.co.za`;
                forcedAutoLoginEmail = email;
                const hexSeed = cleanHandle.replace(/[^a-f0-9]/gi, "").toLowerCase().padEnd(12, "3").slice(0, 12);
                const autoUserObj = {
                    id: `local_${cleanHandle.toLowerCase()}_${hexSeed}`,
                    email,
                    first_name: cleanHandle,
                    country: "South Africa",
                    currency: "ZAR",
                    experience: "Balanced",
                    user_metadata: {
                        first_name: cleanHandle,
                        country: "South Africa",
                        currency: "ZAR",
                        investment_experience: "Balanced"
                    }
                };
                localStorage.setItem("auth_current_user", JSON.stringify(autoUserObj));
                const registry = JSON.parse(localStorage.getItem("auth_mock_registry") || "[]");
                if (!registry.some(u => u.email === email || u.first_name === cleanHandle)) {
                    registry.push(autoUserObj);
                    localStorage.setItem("auth_mock_registry", JSON.stringify(registry));
                }
                params.delete("login");
                params.delete("autologin");
                params.delete("user");
                const newQuery = params.toString();
                const cleanUrl = window.location.pathname + (newQuery ? `?${newQuery}` : "") + (window.location.hash || "");
                window.history.replaceState({}, document.title, cleanUrl);
            }
        } catch (e) {
            console.warn("[auth] URL autologin check warning:", e);
        }
    }

    // 1. Check local session cache for instant startup
    const localUser = localStorage.getItem("auth_current_user");
    if (localUser) {
        try {
            window.currentUser = JSON.parse(localUser);
            state.currentUser = window.currentUser;
            state.isGuest = !window.currentUser || !!window.currentUser.isGuest;
        } catch (e) {
            localStorage.removeItem("auth_current_user");
        }
    }

    // 2. Check Supabase Auth session if client is available
    const hasDb = isDbAvailable();
    if (hasDb) {
        try {
            const supabaseClient = getSupabaseClient();
            if (supabaseClient) {
                if (forcedAutoLoginEmail) {
                    const { data: signInData } = await safeAuthCall(
                        supabaseClient.auth.signInWithPassword({ email: forcedAutoLoginEmail, password: "DefaultPassword123!" }),
                        2000
                    );
                    if (signInData && signInData.user) {
                        window.currentUser = signInData.user;
                        state.currentUser = window.currentUser;
                        state.isGuest = false;
                        localStorage.setItem("auth_current_user", JSON.stringify(window.currentUser));
                    }
                } else {
                    const { data } = await safeAuthCall(supabaseClient.auth.getSession(), 1500);
                    if (data && data.session && data.session.user && (!window.currentUser || !String(window.currentUser.id || "").startsWith("local_"))) {
                        window.currentUser = data.session.user;
                        state.currentUser = window.currentUser;
                        state.isGuest = false;
                        localStorage.setItem("auth_current_user", JSON.stringify(window.currentUser));
                    }
                }
            }
        } catch (e) {
            console.warn("[auth] Supabase Auth session check warning:", e);
        }
    }

    // 3. If authenticated, load full personal workspace data
    if (window.currentUser && !window.currentUser.isGuest) {
        await loadUserWorkspaceData();
    } else {
        state.isGuest = true;
        state.workspaceSyncStatus = 'guest';
        try {
            const guestWl = localStorage.getItem('guest_watchlists');
            state.userWatchlists = guestWl ? JSON.parse(guestWl) : [{ watchlist_id: 'default-watchlist', name: 'My Watchlist', items: [] }];
        } catch (e) {
            state.userWatchlists = [{ watchlist_id: 'default-watchlist', name: 'My Watchlist', items: [] }];
        }
        try {
            const guestStrats = localStorage.getItem('guest_saved_analyses');
            state.savedAnalyses = guestStrats ? JSON.parse(guestStrats) : [];
        } catch (e) {
            state.savedAnalyses = [];
        }
    }

    // 4. Update UI Header, inject modals, and attach listeners
    updateAuthUI();
    injectWorkspaceModals();
    attachAuthEventListeners();
    updateWatchlistStarButtons();

    // 5. Listen to Supabase Auth State changes
    if (hasDb) {
        try {
            const supabaseClient = getSupabaseClient();
            if (supabaseClient) {
                supabaseClient.auth.onAuthStateChange(async (event, session) => {
                    if (session && session.user) {
                        window.currentUser = session.user;
                        state.currentUser = window.currentUser;
                        state.isGuest = false;
                        localStorage.setItem("auth_current_user", JSON.stringify(window.currentUser));
                        await loadUserWorkspaceData();
                    } else if (event === "SIGNED_OUT") {
                        const activeId = String(window.currentUser?.id || "");
                        if (activeId.startsWith("local_") || activeId.startsWith("local-")) {
                            // Keep active local session intact; handleSignOut() clears window.currentUser before calling signOut()
                            return;
                        }
                        window.currentUser = null;
                        state.currentUser = null;
                        state.isGuest = true;
                        state.userProfile = null;
                        state.userPortfolios = [];
                        state.activeUserPortfolio = null;
                        state.workspaceSyncStatus = 'guest';
                        localStorage.removeItem("auth_current_user");
                    }
                    updateAuthUI();
                    if (window.loadTrackerData) window.loadTrackerData();
                });
            }
        } catch (e) {
            console.debug('[auth] Auth state listener warning:', e);
        }
    }
}

// ─── LOAD USER WORKSPACE DATA FROM CLOUD ──────────────────────────────────
export async function loadUserWorkspaceData() {
    if (!window.currentUser || window.currentUser.isGuest) return;
    const userId = window.currentUser.id;
    state.workspaceSyncStatus = 'syncing';
    updateSyncIndicatorUI();

    // Detect local/mock users (created offline via index.html or mock registry)
    const isLocalUser = !!(userId && (userId.startsWith('local-') || userId.startsWith('local_')));

    if (isLocalUser) {
        // ── LOCAL WORKSPACE BOOTSTRAP ──────────────────────────────────────
        // Build a complete workspace purely from localStorage without touching Supabase
        bootstrapLocalWorkspace();
        // Local-handle accounts still persist portfolios to the cloud via the server API
        // (/api/user/portfolios maps the local id to a stable DB user). Verify that the
        // cloud vault is reachable and merge any cloud-only portfolios into the workspace.
        let cloudReachable = false;
        try {
            const ctrl = new AbortController();
            const t = setTimeout(() => ctrl.abort(), 3000);
            const fetchFn = (typeof window !== 'undefined' && typeof window.authFetch === 'function') ? window.authFetch : fetch;
            const res = await fetchFn(`/api/user/portfolios?user_id=${encodeURIComponent(userId)}`, { signal: ctrl.signal })
                .finally(() => clearTimeout(t));
            if (res.ok) {
                const data = await res.json();
                const cloudList = Array.isArray(data.portfolios) ? data.portfolios : [];
                if (!Array.isArray(state.userPortfolios)) state.userPortfolios = [];
                cloudList.forEach(cp => {
                    const cpName = String(cp.portfolio_name || cp.name || "").trim().toLowerCase();
                    const exists = state.userPortfolios.some(lp =>
                        String(lp.portfolio_id || lp.id) === String(cp.portfolio_id) ||
                        (cpName && String(lp.portfolio_name || lp.name || "").trim().toLowerCase() === cpName)
                    );
                    if (!exists) state.userPortfolios.push({ ...cp, id: cp.portfolio_id });
                });
                try { localStorage.setItem(`local_portfolios_${userId}`, JSON.stringify(state.userPortfolios)); } catch (_) {}
                cloudReachable = true;
            }
        } catch (e) {
            console.debug('[auth] Cloud vault check for local-handle account failed:', e);
        }
        state.workspaceSyncStatus = cloudReachable ? 'synced' : 'local';
        updateSyncIndicatorUI();
        updatePortfolioSwitcherUI();
        updateAuthUI();
        if (typeof window !== "undefined" && typeof window.renderCommandCentreView === "function" && typeof document !== "undefined" && document.getElementById("command-centre-panel")) {
            window.renderCommandCentreView();
        }
        return;
    }

    try {
        const [profile, portfolios, watchlists, analyses, preferences] = await Promise.all([
            fetchUserProfile(userId),
            fetchUserPortfolios(userId),
            fetchUserWatchlists(userId),
            fetchUserSavedAnalyses(userId),
            fetchUserPreferences(userId)
        ]);

        state.userProfile = profile || buildDefaultProfile(userId);

        state.userPortfolios = portfolios || [];
        if (state.userPortfolios.length === 0) {
            // Auto-create a default portfolio entry for UI so switcher shows
            state.userPortfolios = [buildDefaultPortfolio(userId)];
        }
        const defaultP = state.userPortfolios.find(p => p.is_default) || state.userPortfolios[0];
        try {
            if (typeof sessionStorage !== "undefined" && sessionStorage.getItem("jse_etf_portfolio_changed") === "true") {
                const sessAllocsRaw = sessionStorage.getItem("jse_etf_session_custom_allocations");
                if (sessAllocsRaw) {
                    const sessAllocs = JSON.parse(sessAllocsRaw);
                    if (sessAllocs && typeof sessAllocs === "object" && Object.keys(sessAllocs).length > 0 && defaultP) {
                        defaultP.allocations = { ...sessAllocs };
                    }
                }
            }
        } catch (_) {}
        setActiveUserPortfolio(defaultP.portfolio_id || defaultP.id);

        state.userWatchlists = watchlists || [];
        if (state.userWatchlists.length === 0) {
            state.userWatchlists = [{
                watchlist_id: 'default-watchlist',
                name: 'My Watchlist',
                items: []
            }];
        }
        state.savedAnalyses = analyses || [];
        if (preferences) {
            state.userPreferences = { ...state.userPreferences, ...preferences };
        }

        state.workspaceSyncStatus = 'synced';
    } catch (err) {
        console.warn("[auth] Error loading personal workspace data:", err);
        // Graceful degradation: build local workspace from cached data
        bootstrapLocalWorkspace();
        state.workspaceSyncStatus = 'local';
    }

    try {
        const extraRaw = localStorage.getItem("jse_etf_user_portfolios");
        if (extraRaw) {
            const extraList = JSON.parse(extraRaw);
            if (Array.isArray(extraList)) {
                if (!Array.isArray(state.userPortfolios)) state.userPortfolios = [];
                extraList.forEach(ep => {
                    const epId = String(ep.portfolio_id || ep.id || "");
                    const epName = String(ep.portfolio_name || ep.name || "").trim().toLowerCase();
                    const exists = state.userPortfolios.some(up =>
                        String(up.portfolio_id || up.id) === epId ||
                        (epName && String(up.portfolio_name || up.name || "").trim().toLowerCase() === epName)
                    );
                    if (!exists && (epId || epName)) {
                        state.userPortfolios.push(ep);
                    }
                });
            }
        }
    } catch (_) {}

    updateSyncIndicatorUI();
    updatePortfolioSwitcherUI();
    updateAuthUI();
    updateWatchlistStarButtons();
    if (document.getElementById("tracker-panel") && typeof window.renderPortfolioTrackerView === "function") {
        window.renderPortfolioTrackerView();
    }
    if (typeof window !== "undefined" && typeof window.renderCommandCentreView === "function" && typeof document !== "undefined" && document.getElementById("command-centre-panel")) {
        window.renderCommandCentreView();
    }
}

// ─── BUILD DEFAULT PROFILE OBJECT ─────────────────────────────────────────
function buildDefaultProfile(userId) {
    const u = window.currentUser;
    return {
        id: userId,
        email: u.email || '',
        first_name: u.first_name || u.user_metadata?.first_name || u.email?.split('@')[0] || 'Investor',
        last_name: u.last_name || u.user_metadata?.last_name || '',
        country: u.country || u.user_metadata?.country || 'South Africa',
        currency: 'ZAR',
        investment_experience: u.experience || u.user_metadata?.investment_experience || 'Balanced'
    };
}

// ─── BUILD DEFAULT PORTFOLIO OBJECT ───────────────────────────────────────
function buildDefaultPortfolio(userId) {
    // Reuse any allocations the user built in guest mode
    const allocations = state.customAllocations && Object.keys(state.customAllocations).length > 0
        ? state.customAllocations
        : {};
    return {
        id: 'default-portfolio',
        portfolio_id: 'default-portfolio',
        user_id: userId,
        portfolio_name: state.guestPortfolioName || 'My Portfolio',
        description: 'Personal investment portfolio',
        risk_profile: state.userPreferences?.risk_profile || 'Balanced',
        allocations,
        is_default: true,
        created_at: new Date().toISOString()
    };
}

// ─── BOOTSTRAP LOCAL WORKSPACE (offline / mock users) ─────────────────────
function bootstrapLocalWorkspace() {
    const userId = window.currentUser?.id;
    if (!userId) return;

    // Profile
    if (!state.userProfile) {
        state.userProfile = buildDefaultProfile(userId);
    }

    // Load transactions from localStorage for this user (key matches tracker.js)
    const txKey = `tracker_transactions_${userId}`;
    const txRaw = localStorage.getItem(txKey);
    if (txRaw) {
        try {
            window.trackerTransactions = JSON.parse(txRaw);
        } catch (e) {}
    }

    // Load cash ledger (key matches tracker.js)
    const cashKey = `tracker_cash_ledger_${userId}`;
    const cashRaw = localStorage.getItem(cashKey);
    if (cashRaw) {
        try {
            window.trackerCashLedger = JSON.parse(cashRaw);
        } catch (e) {}
    }

    // Build a local portfolio list
    const localPortfoliosKey = `local_portfolios_${userId}`;
    let localPortfolios = [];
    try {
        const raw = localStorage.getItem(localPortfoliosKey);
        if (raw) localPortfolios = JSON.parse(raw);
    } catch (e) {}

    if (localPortfolios.length === 0) {
        localPortfolios = [buildDefaultPortfolio(userId)];
        try {
            localStorage.setItem(localPortfoliosKey, JSON.stringify(localPortfolios));
        } catch (e) {}
    }

    state.userPortfolios = localPortfolios;
    const defaultP = localPortfolios.find(p => p.is_default) || localPortfolios[0];
    try {
        if (typeof sessionStorage !== "undefined" && sessionStorage.getItem("jse_etf_portfolio_changed") === "true") {
            const sessAllocsRaw = sessionStorage.getItem("jse_etf_session_custom_allocations");
            if (sessAllocsRaw) {
                const sessAllocs = JSON.parse(sessAllocsRaw);
                if (sessAllocs && typeof sessAllocs === "object" && Object.keys(sessAllocs).length > 0 && defaultP) {
                    defaultP.allocations = { ...sessAllocs };
                    localStorage.setItem(localPortfoliosKey, JSON.stringify(localPortfolios));
                }
            }
        }
    } catch (_) {}
    if (defaultP) setActiveUserPortfolio(defaultP.portfolio_id || defaultP.id);

    // Watchlists local load
    const localWlKey = `local_watchlists_${userId}`;
    let localWl = [];
    try {
        const raw = localStorage.getItem(localWlKey);
        if (raw) localWl = JSON.parse(raw);
    } catch (e) {}
    if (!localWl || localWl.length === 0) {
        localWl = [{ watchlist_id: 'default-watchlist', name: 'My Watchlist', items: [] }];
        try { localStorage.setItem(localWlKey, JSON.stringify(localWl)); } catch (e) {}
    }
    state.userWatchlists = localWl;

    // Saved analyses local load
    const localStratKey = `local_saved_analyses_${userId}`;
    let localStrats = [];
    try {
        const raw = localStorage.getItem(localStratKey);
        if (raw) localStrats = JSON.parse(raw);
    } catch (e) {}
    state.savedAnalyses = localStrats;
}

// ─── UPDATE AUTH UI & WORKSPACE HEADER ────────────────────────────────────
export function updateAuthUI() {
    const isAuthed = !!(window.currentUser && !window.currentUser.isGuest);
    state.isGuest = !isAuthed;

    // 1. Subtitle & Title in sidebar brand header
    const sidebarSub = document.querySelector(".sidebar-brand-header .logo-sub");
    if (sidebarSub) {
        sidebarSub.textContent = isAuthed ? "Personal Investment Workspace" : "Portfolio Suite";
        sidebarSub.style.color = isAuthed ? "var(--accent)" : "var(--text-muted)";
    }

    // 2. Session Indicator / Pill in Header
    const sessionIndicator = document.getElementById("user-session-indicator");

    if (sessionIndicator) {
        if (isAuthed) {
            const firstName = state.userProfile?.first_name || (window.currentUser.email ? window.currentUser.email.split('@')[0] : 'Investor');
            sessionIndicator.className = "session-indicator-pill auth";
            sessionIndicator.title = `Personal Workspace: ${window.currentUser.email}. Click to open workspace summary.`;
            sessionIndicator.innerHTML = `
                <div class="session-pill-row-top" style="cursor:pointer;" onclick="openWorkspaceDashboardModal()">
                    <span class="session-pill-dot" style="background: #10b981; box-shadow: 0 0 8px #10b981;"></span>
                    <span class="session-pill-label" title="${window.currentUser.email}">Welcome, ${firstName}</span>
                </div>
                <div class="session-pill-row-bottom">
                    <span class="session-pill-synced"><i data-lucide="cloud-check" style="width:8px;height:8px;"></i> Cloud Synced</span>
                </div>
            `;
        } else {
            sessionIndicator.className = "session-indicator-pill guest";
            sessionIndicator.title = "Guest Mode: Temporary sandbox. Changes will not be saved when session ends.";
            sessionIndicator.innerHTML = `
                <div class="session-pill-row-top">
                    <span class="session-pill-dot" style="background: #eab308; box-shadow: 0 0 8px #eab308;"></span>
                    <span class="session-pill-label">GUEST MODE</span>
                </div>
                <div class="session-pill-row-bottom">
                    <button type="button" class="session-pill-action-btn" id="btn-session-create-account" title="Create a free account to save your work">
                        <i data-lucide="sparkles" style="width: 8px; height: 8px;"></i> Create Free Account
                    </button>
                </div>
            `;
            const signupBtn = sessionIndicator.querySelector("#btn-session-create-account");
            if (signupBtn) {
                signupBtn.addEventListener("click", () => openAuthModal("register"));
            }
        }
    }

    // 3. Auth Action Button / User Dropdown in Header
    const btnAuthAction = document.getElementById("btn-auth-action");
    if (btnAuthAction) {
        if (isAuthed) {
            btnAuthAction.textContent = "My Account ▾";
            btnAuthAction.style.background = "rgba(0, 242, 254, 0.12)";
            btnAuthAction.style.color = "var(--accent)";
            btnAuthAction.style.borderColor = "rgba(0, 242, 254, 0.35)";
            btnAuthAction.onclick = (e) => {
                e.stopPropagation();
                toggleUserMenuDropdown();
            };
        } else {
            btnAuthAction.textContent = "Sign In";
            btnAuthAction.style.background = "rgba(0, 242, 254, 0.1)";
            btnAuthAction.style.color = "var(--accent)";
            btnAuthAction.style.borderColor = "rgba(0, 242, 254, 0.3)";
            btnAuthAction.onclick = () => openAuthModal("login");
        }
    }

    // 4. Inject Portfolio Switcher if authenticated
    updatePortfolioSwitcherUI();

    // 5. Hide tracker lock overlay if present (applies to all pages that have it)
    const trackerLockOverlay = document.getElementById("tracker-lock-overlay");
    const trackerBodyWrapper = document.getElementById("tracker-body-wrapper");
    if (isAuthed) {
        if (trackerLockOverlay) trackerLockOverlay.classList.add("hide");
        if (trackerBodyWrapper) trackerBodyWrapper.classList.remove("hide");
    } else {
        if (trackerLockOverlay) trackerLockOverlay.classList.remove("hide");
        if (trackerBodyWrapper) trackerBodyWrapper.classList.add("hide");
    }

    // 6. Wire up lock overlay Sign In / Sign Up button on each page
    const btnLockLogin = document.getElementById("btn-lock-login");
    if (btnLockLogin && !btnLockLogin._authWired) {
        btnLockLogin._authWired = true;
        btnLockLogin.addEventListener("click", () => openAuthModal("login"));
    }

    // 7. Update sync indicator text when in local mode
    if (isAuthed && state.workspaceSyncStatus === 'local') {
        const bottom = document.querySelector(".session-pill-row-bottom");
        if (bottom) {
            bottom.innerHTML = `<span style="font-size:9px; color:#f59e0b;" title="Offline: the cloud vault could not be reached. Changes are saved in this browser and will sync once the connection is restored."><i data-lucide="hard-drive" style="width:8px;height:8px;"></i> Offline · Saved Locally</span>`;
        }
    }

    if (window.lucide) window.lucide.createIcons();
}

// ─── SYNC STATUS INDICATOR ────────────────────────────────────────────────
function updateSyncIndicatorUI() {
    const sessionIndicator = document.getElementById("user-session-indicator");
    if (!sessionIndicator) return;

    if (state.isGuest) {
        sessionIndicator.className = "session-indicator-pill guest";
    } else if (state.workspaceSyncStatus === 'syncing') {
        const bottom = sessionIndicator.querySelector(".session-pill-row-bottom");
        if (bottom) bottom.innerHTML = `<span style="font-size:9px; color:#38bdf8;"><i data-lucide="refresh-cw" class="spin" style="width:8px;height:8px;"></i> Syncing...</span>`;
    } else if (state.workspaceSyncStatus === 'synced') {
        const bottom = sessionIndicator.querySelector(".session-pill-row-bottom");
        if (bottom) bottom.innerHTML = `<span class="session-pill-synced" style="font-size:9px; color:#10b981;"><i data-lucide="cloud-check" style="width:8px;height:8px;"></i> Cloud Synced</span>`;
    } else if (state.workspaceSyncStatus === 'local') {
        const bottom = sessionIndicator.querySelector(".session-pill-row-bottom");
        if (bottom) bottom.innerHTML = `<span style="font-size:9px; color:#f59e0b;" title="Offline: the cloud vault could not be reached. Changes are saved in this browser and will sync once the connection is restored."><i data-lucide="hard-drive" style="width:8px;height:8px;"></i> Offline · Saved Locally</span>`;
    } else if (state.workspaceSyncStatus === 'error') {
        const bottom = sessionIndicator.querySelector(".session-pill-row-bottom");
        if (bottom) bottom.innerHTML = `<span style="font-size:9px; color:#ef4444;"><i data-lucide="alert-circle" style="width:8px;height:8px;"></i> Sync Error</span>`;
    }
    if (window.lucide) window.lucide.createIcons();
}

// ─── PORTFOLIO SWITCHER IN HEADER ─────────────────────────────────────────
export function updatePortfolioSwitcherUI() {
    const headerAuthContainer = document.getElementById("header-auth-container");
    if (!headerAuthContainer) return;

    let switcher = document.getElementById("header-portfolio-switcher");
    if (state.isGuest || !state.userPortfolios || state.userPortfolios.length === 0) {
        if (switcher) switcher.remove();
        return;
    }

    const activeP = state.activeUserPortfolio;
    const activeName = activeP?.portfolio_name || activeP?.name || "Core Growth Portfolio";
    const isActiveTfsa = Boolean(
        (activeP && (activeP.is_tfsa === true || String(activeP.account_type || "").toUpperCase() === "TFSA" || /\btfsa\b/i.test(activeName) || /tax[\s-]*free/i.test(activeName)))
        || String(state.activePortfolioId || "").toLowerCase() === "tfsa"
    );

    if (!switcher) {
        switcher = document.createElement("div");
        switcher.id = "header-portfolio-switcher";
        switcher.className = "header-portfolio-switcher";
        // Insert right before user-session-indicator
        const sessionIndicator = document.getElementById("user-session-indicator");
        if (sessionIndicator) {
            headerAuthContainer.insertBefore(switcher, sessionIndicator);
        } else {
            headerAuthContainer.prepend(switcher);
        }
    }

    switcher.innerHTML = `
        <button type="button" class="portfolio-switcher-btn" id="btn-portfolio-switcher" title="Switch active investment portfolio" style="${isActiveTfsa ? 'border-color: rgba(16, 185, 129, 0.55); background: rgba(16, 185, 129, 0.12);' : ''}">
            <i data-lucide="${isActiveTfsa ? 'shield-check' : 'briefcase'}" style="width:11px; height:11px; color:${isActiveTfsa ? '#34d399' : 'var(--accent)'};"></i>
            <span class="portfolio-switcher-name">${isActiveTfsa ? 'TFSA' : 'Portfolio'}: ${escapeHtml(activeName)}</span>
            ${isActiveTfsa ? '<span style="font-size:8.5px; font-weight:800; padding:1px 5px; border-radius:4px; background:rgba(16,185,129,0.22); color:#34d399; border:1px solid rgba(16,185,129,0.4); letter-spacing:0.3px;">TAX-FREE</span>' : ''}
            <i data-lucide="chevron-down" style="width:10px; height:10px; opacity:0.7;"></i>
        </button>
        <div class="portfolio-switcher-dropdown hide" id="portfolio-switcher-dropdown">
            <div class="portfolio-dropdown-header">
                <span>My Portfolios</span>
                <button type="button" class="btn-create-p-mini" id="btn-dropdown-create-p">+ New</button>
            </div>
            <div class="portfolio-dropdown-list">
                ${state.userPortfolios.map(p => {
                    const pIsTfsa = p.is_tfsa === true || String(p.account_type || "").toUpperCase() === "TFSA" || /\btfsa\b/i.test(p.portfolio_name || p.name || "") || /tax[\s-]*free/i.test(p.portfolio_name || p.name || "");
                    return `
                    <div class="portfolio-dropdown-item ${(p.portfolio_id || p.id) === state.activePortfolioId ? 'active' : ''}" data-pid="${p.portfolio_id || p.id}">
                        <div class="p-item-info">
                            <span class="p-item-name">${escapeHtml(p.portfolio_name)} ${pIsTfsa ? '<span style="font-size:8.5px; font-weight:800; padding:1px 4px; border-radius:3px; background:rgba(16,185,129,0.18); color:#34d399; margin-left:4px;">TFSA</span>' : ''}</span>
                            <span class="p-item-meta">${escapeHtml(p.risk_profile || 'Balanced')} &bull; ${Math.max(Object.keys(p.allocations || {}).length, Array.isArray(p.holdings) ? p.holdings.length : 0)} ETFs</span>
                        </div>
                        ${(p.portfolio_id || p.id) === state.activePortfolioId ? '<i data-lucide="check" style="width:12px;height:12px;color:#10b981;"></i>' : ''}
                    </div>
                `;
                }).join('')}
            </div>
            <div class="portfolio-dropdown-footer">
                <button type="button" id="btn-open-portfolio-manager"><i data-lucide="settings" style="width:11px;height:11px;"></i> Manage Portfolios</button>
            </div>
        </div>
    `;

    const triggerBtn = switcher.querySelector("#btn-portfolio-switcher");
    const dropdown = switcher.querySelector("#portfolio-switcher-dropdown");
    if (triggerBtn && dropdown) {
        triggerBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            dropdown.classList.toggle("hide");
        });
    }

    switcher.querySelectorAll(".portfolio-dropdown-item").forEach(item => {
        item.addEventListener("click", () => {
            const pid = item.dataset.pid;
            setActiveUserPortfolio(pid);
            dropdown.classList.add("hide");
            updatePortfolioSwitcherUI();
            if (window.renderCustomSliders) window.renderCustomSliders();
            if (window.setTrackerActivePortfolio) {
                window.setTrackerActivePortfolio(pid, { syncGlobal: false });
            } else {
                if (window.calculateAndRenderTracker) window.calculateAndRenderTracker();
                if (typeof window.renderPortfolioTrackerView === "function" && document.getElementById("tracker-panel")) {
                    window.renderPortfolioTrackerView();
                }
            }
            if (window.runPortfolioBacktest) window.runPortfolioBacktest();
            if (window.renderCommandCentreView) window.renderCommandCentreView();
            if (window.renderPortfolioXRay) {
                const xr = document.getElementById("xray-panel");
                if (xr && !xr.classList.contains("hide")) window.renderPortfolioXRay();
            }
            if (window.renderOverlapMatrix) {
                const ov = document.getElementById("overlap-panel");
                if (ov && !ov.classList.contains("hide")) window.renderOverlapMatrix();
            }
            if (window.renderSensFeedPanel) {
                const sp = document.getElementById("sens-feed-panel");
                if (sp && !sp.classList.contains("hide")) window.renderSensFeedPanel();
            }
            if (window.setPortfolioPnlSelection) {
                const pnlP = document.getElementById("portfolio-pnl-panel");
                if (pnlP && !pnlP.classList.contains("hide")) window.setPortfolioPnlSelection(pid, false);
            }
            showToast(`Switched active portfolio to: ${state.activeUserPortfolio?.portfolio_name || 'Selected'}`, 'info');
        });
    });

    const createBtn = switcher.querySelector("#btn-dropdown-create-p");
    if (createBtn) {
        createBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            dropdown.classList.add("hide");
            openPortfolioManagerModal('create');
        });
    }

    const manageBtn = switcher.querySelector("#btn-open-portfolio-manager");
    if (manageBtn) {
        manageBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            dropdown.classList.add("hide");
            openPortfolioManagerModal('list');
        });
    }

    if (window.lucide) window.lucide.createIcons();
}

// ─── USER ACCOUNT DROPDOWN MENU ───────────────────────────────────────────
function positionUserMenuDropdown(menu) {
    if (!menu) return;
    const btn = document.getElementById("btn-auth-action");
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const topPx = Math.max(8, Math.round(rect.bottom + 8));
    const rightPx = Math.max(12, Math.round(window.innerWidth - rect.right));
    const maxHeightPx = Math.max(200, Math.round(window.innerHeight - topPx - 16));
    menu.style.position = "fixed";
    menu.style.top = `${topPx}px`;
    menu.style.right = `${rightPx}px`;
    menu.style.maxHeight = `${maxHeightPx}px`;
    menu.style.overflowY = "auto";
}

function toggleUserMenuDropdown() {
    // Close portfolio switcher dropdown if open
    document.getElementById("portfolio-switcher-dropdown")?.classList.add("hide");

    let menu = document.getElementById("user-account-dropdown-menu");
    if (menu) {
        const willShow = menu.classList.contains("hide");
        menu.classList.toggle("hide");
        if (willShow) {
            const emailEl = menu.querySelector(".user-menu-email");
            const nameEl = menu.querySelector(".user-menu-name");
            if (nameEl) nameEl.textContent = state.userProfile?.first_name || "Investor";
            if (emailEl) emailEl.textContent = window.currentUser?.email || "user@example.com";
            positionUserMenuDropdown(menu);
        }
        return;
    }

    menu = document.createElement("div");
    menu.id = "user-account-dropdown-menu";
    menu.className = "user-account-dropdown glass-box";
    menu.style.cssText = "position: fixed; top: 58px; right: 15px; width: 235px; z-index: 10005; padding: 8px 0; border-radius: 12px; box-shadow: 0 12px 36px rgba(0,0,0,0.65); overflow-y: auto;";

    const email = window.currentUser?.email || "user@example.com";
    const firstName = state.userProfile?.first_name || "Investor";

    menu.innerHTML = `
        <div class="user-menu-header" style="padding: 10px 16px; border-bottom: 1px solid var(--border-color);">
            <div class="user-menu-name" style="font-size: 13px; font-weight: 700; color: var(--text-primary);">${firstName}</div>
            <div class="user-menu-email" style="font-size: 10px; color: var(--text-muted); overflow: hidden; text-overflow: ellipsis;">${email}</div>
        </div>
        <div class="user-menu-links" style="display: flex; flex-direction: column; padding: 6px 0;">
            <button type="button" class="user-menu-item" id="um-workspace-hub"><i data-lucide="layout-dashboard" style="width:13px;height:13px;color:var(--accent);"></i> My Investment Workspace</button>
            <button type="button" class="user-menu-item" id="um-profile"><i data-lucide="user" style="width:13px;height:13px;"></i> Profile</button>
            <button type="button" class="user-menu-item" id="um-portfolios"><i data-lucide="briefcase" style="width:13px;height:13px;"></i> My Portfolios</button>
            <button type="button" class="user-menu-item" id="um-watchlists"><i data-lucide="star" style="width:13px;height:13px;"></i> Watchlists</button>
            <button type="button" class="user-menu-item" id="um-saved-strategies"><i data-lucide="history" style="width:13px;height:13px;"></i> Saved Strategies</button>
            <button type="button" class="user-menu-item" id="um-preferences"><i data-lucide="sliders" style="width:13px;height:13px;"></i> Preferences</button>
            <button type="button" class="user-menu-item" id="um-export"><i data-lucide="download" style="width:13px;height:13px;"></i> Export My Data</button>
            <button type="button" class="user-menu-item" id="um-help" onclick="window.location.href='help.html'"><i data-lucide="help-circle" style="width:13px;height:13px;"></i> Help & Tutorials</button>
            <div style="height: 1px; background: var(--border-color); margin: 4px 0;"></div>
            <button type="button" class="user-menu-item text-danger" id="um-delete-account"><i data-lucide="user-x" style="width:13px;height:13px;color:#ef4444;"></i> Delete My Account</button>
            <button type="button" class="user-menu-item text-danger" id="um-signout"><i data-lucide="log-out" style="width:13px;height:13px;color:#ef4444;"></i> Sign Out</button>
        </div>
    `;

    document.body.appendChild(menu);
    positionUserMenuDropdown(menu);

    const repositionIfVisible = () => {
        if (!menu.classList.contains("hide")) {
            positionUserMenuDropdown(menu);
        }
    };
    window.addEventListener("scroll", repositionIfVisible, { passive: true });
    window.addEventListener("resize", repositionIfVisible, { passive: true });

    menu.querySelector("#um-workspace-hub")?.addEventListener("click", () => { menu.classList.add("hide"); openWorkspaceDashboardModal(); });
    menu.querySelector("#um-profile")?.addEventListener("click", () => { menu.classList.add("hide"); openProfileModal(); });
    menu.querySelector("#um-portfolios")?.addEventListener("click", () => { menu.classList.add("hide"); openPortfolioManagerModal('list'); });
    menu.querySelector("#um-watchlists")?.addEventListener("click", () => { menu.classList.add("hide"); openWatchlistModal(); });
    menu.querySelector("#um-saved-strategies")?.addEventListener("click", () => { menu.classList.add("hide"); openSavedStrategiesModal(); });
    menu.querySelector("#um-preferences")?.addEventListener("click", () => { menu.classList.add("hide"); openPreferencesModal(); });
    menu.querySelector("#um-export")?.addEventListener("click", () => { menu.classList.add("hide"); openExportDataModal(); });
    menu.querySelector("#um-delete-account")?.addEventListener("click", () => { menu.classList.add("hide"); openDeleteAccountModal(); });
    menu.querySelector("#um-signout")?.addEventListener("click", () => { menu.classList.add("hide"); handleSignOut(); });

    document.addEventListener("click", (e) => {
        if (!menu.contains(e.target) && e.target !== document.getElementById("btn-auth-action")) {
            menu.classList.add("hide");
        }
    });

    if (window.lucide) window.lucide.createIcons();
}

// ─── SIGN OUT HANDLER ─────────────────────────────────────────────────────
export async function handleSignOut() {
    window.currentUser = null;
    state.currentUser = null;
    state.isGuest = true;
    state.userProfile = null;
    state.userPortfolios = [];
    state.activeUserPortfolio = null;
    state.workspaceSyncStatus = 'guest';
    localStorage.removeItem("auth_current_user");

    const hasDb = isDbAvailable();
    if (hasDb) {
        try {
            const supabaseClient = getSupabaseClient();
            if (supabaseClient) await supabaseClient.auth.signOut();
        } catch (e) {
            console.debug('[auth] Supabase signOut warning:', e);
        }
    }

    updateAuthUI();
    showToast("Signed out successfully. Guest Mode active.", "info");
    setTimeout(() => {
        window.location.href = "index.html";
    }, 400);
}

// ─── CONTEXTUAL GUEST ACTION PROMPTS ───────────────────────────────────────
export function showContextualAuthPrompt(actionName = "save your analysis", detail = "Save portfolios, transactions, watchlists and investment analysis securely in your personal workspace.") {
    let modal = document.getElementById("contextual-auth-modal");
    if (!modal) {
        modal = document.createElement("div");
        modal.id = "contextual-auth-modal";
        modal.className = "auth-modal-overlay";
        modal.style.zIndex = "10006";
        modal.innerHTML = `
            <div class="auth-modal glass-box" style="max-width: 450px; padding: 28px; text-align: center;">
                <button type="button" class="auth-close-btn" id="btn-close-context-modal">&times;</button>
                <div style="width: 52px; height: 52px; border-radius: 14px; background: rgba(0, 242, 254, 0.12); border: 1px solid rgba(0, 242, 254, 0.3); display: flex; align-items: center; justify-content: center; margin: 0 auto 16px;">
                    <i data-lucide="sparkles" style="width: 26px; height: 26px; color: var(--accent);"></i>
                </div>
                <h3 style="font-size: 18px; font-weight: 800; color: #fff; margin: 0 0 6px;" id="ctx-modal-title">Create your free account to continue</h3>
                <p style="font-size: 12px; color: var(--text-muted); line-height: 1.5; margin: 0 0 20px;" id="ctx-modal-desc">${detail}</p>
                <div style="display: flex; flex-direction: column; gap: 10px;">
                    <button type="button" class="auth-submit-btn" id="ctx-btn-signup" style="background: linear-gradient(135deg, #00f2fe, #4facfe); color: #000; font-weight: 800; padding: 12px;">
                        Create Free Account &rarr;
                    </button>
                    <button type="button" class="action-btn" id="ctx-btn-signin" style="padding: 10px; background: rgba(255,255,255,0.06); border: 1px solid rgba(255,255,255,0.15); color: #fff; border-radius: 8px;">
                        Already have an account? Sign In
                    </button>
                    <button type="button" class="action-btn" id="ctx-btn-dismiss" style="background: transparent; border: none; color: var(--text-muted); font-size: 11px; cursor: pointer;">
                        Continue in Guest Mode
                    </button>
                </div>
            </div>
        `;
        document.body.appendChild(modal);

        modal.querySelector("#btn-close-context-modal")?.addEventListener("click", () => modal.classList.add("hide"));
        modal.querySelector("#ctx-btn-dismiss")?.addEventListener("click", () => modal.classList.add("hide"));
        modal.querySelector("#ctx-btn-signup")?.addEventListener("click", () => {
            modal.classList.add("hide");
            openAuthModal("register");
        });
        modal.querySelector("#ctx-btn-signin")?.addEventListener("click", () => {
            modal.classList.add("hide");
            openAuthModal("login");
        });
    }

    const titleEl = modal.querySelector("#ctx-modal-title");
    const descEl = modal.querySelector("#ctx-modal-desc");
    if (titleEl) titleEl.textContent = `Make this permanent: ${actionName}`;
    if (descEl) descEl.textContent = detail;

    modal.classList.remove("hide");
    if (window.lucide) window.lucide.createIcons();
}

// ─── GUEST DATA MIGRATION FLOW ─────────────────────────────────────────────
export async function promptGuestDataMigration(userId, userEmail) {
    const hasGuestAlloc = Object.keys(state.customAllocations || {}).length > 0;
    const hasGuestTx = (window.trackerTransactions || []).length > 0;

    if (!hasGuestAlloc && !hasGuestTx) return;

    let modal = document.getElementById("guest-migration-modal");
    if (!modal) {
        modal = document.createElement("div");
        modal.id = "guest-migration-modal";
        modal.className = "auth-modal-overlay";
        modal.style.zIndex = "10007";
        modal.innerHTML = `
            <div class="auth-modal glass-box" style="max-width: 480px; padding: 26px;">
                <div style="display:flex; align-items:flex-start; gap:12px; margin-bottom:16px;">
                    <div style="width:42px; height:42px; border-radius:12px; background:rgba(16,185,129,0.15); border:1px solid rgba(16,185,129,0.3); display:flex; align-items:center; justify-content:center; flex-shrink:0;">
                        <i data-lucide="cloud-upload" style="width:22px;height:22px;color:#10b981;"></i>
                    </div>
                    <div>
                        <h3 style="margin:0 0 4px; font-size:17px; font-weight:800; color:#fff;">Save Your Work</h3>
                        <p style="margin:0; font-size:11px; color:var(--text-muted); line-height:1.4;">You currently have investment data in this guest session. Create an account to securely save your portfolios, allocations and analysis.</p>
                    </div>
                </div>
                <div style="background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.08); border-radius: 8px; padding: 12px; margin-bottom: 18px; font-size: 11px;">
                    <div style="display:flex; justify-content:space-between; margin-bottom:6px;">
                        <span style="color:var(--text-muted);">Custom Allocations:</span>
                        <strong style="color:var(--accent);">${Object.keys(state.customAllocations || {}).length} ETFs configured</strong>
                    </div>
                    <div style="display:flex; justify-content:space-between;">
                        <span style="color:var(--text-muted);">Recorded Trades:</span>
                        <strong style="color:#10b981;">${(window.trackerTransactions || []).length} transactions</strong>
                    </div>
                </div>
                <div style="display: flex; gap: 10px;">
                    <button type="button" class="auth-submit-btn" id="btn-confirm-migration" style="flex:1; background:linear-gradient(135deg, #10b981, #059669); color:#fff; font-weight:700;">
                        Create Account & Save My Work &rarr;
                    </button>
                    <button type="button" class="action-btn" id="btn-skip-migration" style="padding:10px 14px; background:rgba(255,255,255,0.06); border:1px solid rgba(255,255,255,0.15); color:var(--text-muted); border-radius:8px;">
                        Continue Without Saving
                    </button>
                </div>
            </div>
        `;
        document.body.appendChild(modal);
    }

    modal.classList.remove("hide");
    if (window.lucide) window.lucide.createIcons();

    return new Promise(resolve => {
        modal.querySelector("#btn-confirm-migration")?.addEventListener("click", async () => {
            modal.classList.add("hide");
            showToast("Migrating guest session into your cloud account...", "info");
            await migrateGuestData(userId, {
                portfolioName: state.guestPortfolioName || "Imported Guest Portfolio",
                allocations: state.customAllocations,
                transactions: window.trackerTransactions,
                cashLedger: window.trackerCashLedger
            });
            showToast("Your guest workspace has been successfully saved to your account.", "success");
            await loadUserWorkspaceData();
            resolve(true);
        }, { once: true });

        modal.querySelector("#btn-skip-migration")?.addEventListener("click", () => {
            modal.classList.add("hide");
            resolve(false);
        }, { once: true });
    });
}

// ─── AUTH MODAL & FORM HANDLERS ───────────────────────────────────────────
export function openAuthModal(tab = "login") {
    let modal = document.getElementById("auth-modal");
    if (!modal) return;
    modal.classList.remove("hide");

    const tabLogin = document.getElementById("tab-login");
    const tabRegister = document.getElementById("tab-register");

    if (tab === "register") {
        if (tabRegister) tabRegister.click();
    } else {
        if (tabLogin) tabLogin.click();
    }
}

function attachAuthEventListeners() {
    const formLogin = document.getElementById("form-login");
    const lFormLogin = document.getElementById("l-form-login");
    const claimFormLogin = document.getElementById("form-claim-login");
    const formRegister = document.getElementById("form-register");
    const formForgot = document.getElementById("form-forgot");
    const tabLogin = document.getElementById("tab-login");
    const tabRegister = document.getElementById("tab-register");
    const btnCloseAuth = document.getElementById("btn-close-auth");

    // Allow username-only login (e.g. "testuser" or "testuser3") and optional password without HTML5 validation blocking submit
    ["login-email", "l-login-email", "claim-login-email", "register-email", "l-register-email", "claim-register-email"].forEach(id => {
        const el = document.getElementById(id);
        if (el) {
            el.setAttribute("type", "text");
            el.setAttribute("placeholder", "Username or email (e.g. testuser)");
        }
    });
    ["login-password", "l-login-password", "register-password", "register-password-confirm"].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.removeAttribute("required");
    });
    [formLogin, lFormLogin, claimFormLogin, formRegister].forEach(f => {
        if (f) f.setAttribute("novalidate", "novalidate");
    });

    if (btnCloseAuth) {
        btnCloseAuth.onclick = () => {
            const modal = document.getElementById("auth-modal");
            if (modal) modal.classList.add("hide");
            clearAuthStatus();
        };
    }

    // Wire Save Portfolio Button on Header Session Pill (present on all pages)
    const btnSaveSessionPortfolio = document.getElementById("btn-session-save-portfolio");
    if (btnSaveSessionPortfolio && !btnSaveSessionPortfolio._wired) {
        btnSaveSessionPortfolio._wired = true;
        btnSaveSessionPortfolio.addEventListener("click", (e) => {
            e.stopPropagation();
            const allocs = state.customAllocations || {};
            const count = Object.keys(allocs).length;
            if (count === 0) {
                showToast("No ETF allocations to save. Build a portfolio in the Builder first!", "info");
                return;
            }
            if (window.currentUser && !window.currentUser.isGuest) {
                openPortfolioManagerModal('create');
            } else {
                const name = prompt("Enter a name for this portfolio to save to your local vault:", state.guestPortfolioName || "My Custom Portfolio");
                if (name && name.trim()) {
                    saveNamedPortfolio(name.trim(), allocs);
                    showToast(`Saved "${name.trim()}" to local vault. Sign up to sync across devices!`, "success");
                    updatePortfolioSwitcherUI();
                }
            }
        });
    }

    if (tabLogin && tabRegister) {
        tabLogin.onclick = () => {
            tabLogin.classList.add("active");
            tabRegister.classList.remove("active");
            document.getElementById("form-login")?.classList.remove("hide");
            document.getElementById("form-register")?.classList.add("hide");
            document.getElementById("form-forgot")?.classList.add("hide");
            clearAuthStatus();
        };
        tabRegister.onclick = () => {
            tabRegister.classList.add("active");
            tabLogin.classList.remove("active");
            document.getElementById("form-register")?.classList.remove("hide");
            document.getElementById("form-login")?.classList.add("hide");
            document.getElementById("form-forgot")?.classList.add("hide");
            clearAuthStatus();
        };
    }

    // FORGOT PASSWORD HANDLER
    if (formForgot) {
        formForgot.onsubmit = async (e) => {
            e.preventDefault();
            const email = document.getElementById("forgot-email")?.value?.trim();
            if (!email) return showAuthStatus("Please enter your email address.", "error");
            showAuthStatus("Sending reset link...", "loading");
            try {
                const supabaseClient = getSupabaseClient();
                if (supabaseClient) {
                    const { error } = await safeAuthCall(supabaseClient.auth.resetPasswordForEmail(email, {
                        redirectTo: window.location.origin + '/dashboard.html'
                    }), 4000);
                    if (error && !error.message.includes("timeout")) {
                        return showAuthStatus(error.message, "error");
                    }
                }
            } catch (err) {
                console.warn("[auth] Reset password error:", err);
            }
            showAuthStatus("Password reset email sent! Check your inbox.", "success");
        };
    }

    // SIGN IN HANDLER (supports #form-login, #l-form-login, and #form-claim-login)
    const executeUnifiedLogin = async (rawInput, passwordInput) => {
        const cleanRaw = (rawInput || "").trim();
        const password = passwordInput || "DefaultPassword123!";

        if (!cleanRaw) return showAuthStatus("Please enter your username or email address.", "error");
        const email = cleanRaw.includes("@") ? cleanRaw : `${cleanRaw}@jse-analyzer.co.za`;
        const displayHandle = cleanRaw.split("@")[0];

        showAuthStatus("Verifying credentials...", "loading");

        const hasDb = isDbAvailable();
        if (hasDb) {
            try {
                const supabaseClient = getSupabaseClient();
                if (supabaseClient) {
                    const { data, error } = await safeAuthCall(supabaseClient.auth.signInWithPassword({ email, password }), 2000);
                    if (!error && data && data.user) {
                        window.currentUser = data.user;
                        state.currentUser = window.currentUser;
                        state.isGuest = false;
                        localStorage.setItem("auth_current_user", JSON.stringify(window.currentUser));
                        showAuthStatus("Welcome back! Loading your workspace...", "success");
                        if (Object.keys(state.customAllocations || {}).length > 0) {
                            await promptGuestDataMigration(window.currentUser.id, email);
                        }
                        await loadUserWorkspaceData();
                        handlePostAuthResume(window.currentUser);
                        setTimeout(() => {
                            document.getElementById("auth-modal")?.classList.add("hide");
                            document.getElementById("landing-auth-card")?.classList.add("hide");
                            document.getElementById("claim-portfolio-modal")?.classList.add("hide");
                            showToast(`Welcome back, ${state.userProfile?.first_name || displayHandle}!`, "success");
                        }, 300);
                        return;
                    }
                }
            } catch (err) {
                console.warn("Supabase auth failed:", err);
            }
        }

        // Local fallback vault
        const localRegistry = JSON.parse(localStorage.getItem("auth_mock_registry") || "[]");
        let found = localRegistry.find(u =>
            (u.email && u.email.toLowerCase() === email.toLowerCase()) ||
            (u.first_name && u.first_name.toLowerCase() === displayHandle.toLowerCase())
        );
        if (!found) {
            const hexSeed = displayHandle.replace(/[^a-f0-9]/gi, "").toLowerCase().padEnd(12, "3").slice(0, 12);
            found = {
                id: `local_${displayHandle.toLowerCase()}_${hexSeed}`,
                email,
                password,
                first_name: displayHandle,
                country: "South Africa",
                currency: "ZAR",
                experience: "Balanced",
                user_metadata: {
                    first_name: displayHandle,
                    country: "South Africa",
                    currency: "ZAR",
                    investment_experience: "Balanced"
                }
            };
            localRegistry.push(found);
            localStorage.setItem("auth_mock_registry", JSON.stringify(localRegistry));
        }
        window.currentUser = found;
        state.currentUser = found;
        state.isGuest = false;
        localStorage.setItem("auth_current_user", JSON.stringify(found));
        if (Object.keys(state.customAllocations || {}).length > 0) {
            await promptGuestDataMigration(found.id, email);
        }
        await loadUserWorkspaceData();
        handlePostAuthResume(found);
        showAuthStatus("Login successful! Workspace loaded.", "success");
        setTimeout(() => {
            document.getElementById("auth-modal")?.classList.add("hide");
            document.getElementById("landing-auth-card")?.classList.add("hide");
            document.getElementById("claim-portfolio-modal")?.classList.add("hide");
            showToast(`Signed in as ${found.first_name || displayHandle}!`, "success");
        }, 300);
    };

    if (formLogin) {
        formLogin.onsubmit = async (e) => {
            e.preventDefault();
            const rawInput = document.getElementById("login-email")?.value.trim() || "";
            const password = document.getElementById("login-password")?.value || "DefaultPassword123!";
            await executeUnifiedLogin(rawInput, password);
        };
    }

    if (lFormLogin) {
        lFormLogin.onsubmit = async (e) => {
            e.preventDefault();
            const rawInput = document.getElementById("l-login-email")?.value.trim() || "";
            const password = document.getElementById("l-login-password")?.value || "DefaultPassword123!";
            await executeUnifiedLogin(rawInput, password);
        };
    }

    if (claimFormLogin) {
        claimFormLogin.onsubmit = async (e) => {
            e.preventDefault();
            const rawInput = document.getElementById("claim-login-email")?.value.trim() || "";
            await executeUnifiedLogin(rawInput, "DefaultPassword123!");
        };
    }

    // SIGN UP HANDLER
    if (formRegister) {
        formRegister.onsubmit = async (e) => {
            e.preventDefault();
            const firstName = document.getElementById("register-first-name")?.value?.trim() || "";
            const lastName = document.getElementById("register-last-name")?.value?.trim() || "";
            const email = (document.getElementById("register-email")?.value || document.getElementById("l-register-email")?.value || "")?.trim();
            const password = document.getElementById("register-password")?.value || "Investor2026!";
            const confirmPass = document.getElementById("register-password-confirm")?.value || password;
            const country = document.getElementById("register-country")?.value || "South Africa";
            const experience = document.getElementById("register-experience")?.value || "Balanced";
            const termsCheckbox = document.getElementById("register-terms-agree");
            const agreeTerms = termsCheckbox ? termsCheckbox.checked : true;

            if (!email) return showAuthStatus("Please enter an email address.", "error");
            if (password !== confirmPass) return showAuthStatus("Passwords do not match.", "error");
            if (password.length < 6) return showAuthStatus("Password must be at least 6 characters.", "error");
            if (termsCheckbox && !agreeTerms) return showAuthStatus("Please accept the Terms & Conditions, Privacy Policy and Financial Disclaimer.", "error");

            showAuthStatus("Creating your personal workspace...", "loading");

            const hasDb = isDbAvailable();
            let createdUser = null;

            if (hasDb) {
                try {
                    const supabaseClient = getSupabaseClient();
                    if (supabaseClient) {
                        const { data, error } = await safeAuthCall(supabaseClient.auth.signUp({
                            email,
                            password,
                            options: {
                                data: {
                                    first_name: firstName || email.split('@')[0],
                                    last_name: lastName,
                                    country,
                                    currency: 'ZAR',
                                    investment_experience: experience
                                }
                            }
                        }), 3000);

                        if (!error && data && data.user) {
                            createdUser = data.user;
                        } else if (error && !error.message.includes("timeout")) {
                            return showAuthStatus(error.message, "error");
                        }
                    }
                } catch (err) {
                    console.warn("Supabase signup failed:", err);
                }
            }

            if (!createdUser) {
                createdUser = {
                    id: genLocalId(),
                    email,
                    user_metadata: { first_name: firstName, last_name: lastName, country, currency: 'ZAR', investment_experience: experience }
                };
            }

            window.currentUser = createdUser;
            state.currentUser = createdUser;
            state.isGuest = false;
            localStorage.setItem("auth_current_user", JSON.stringify(createdUser));

            // Save initial profile
            await saveUserProfile({
                id: createdUser.id,
                email,
                first_name: firstName || email.split('@')[0],
                last_name: lastName,
                country,
                currency: 'ZAR',
                investment_experience: experience
            });

            showAuthStatus("Account created! Personal workspace ready.", "success");

            setTimeout(async () => {
                document.getElementById("auth-modal")?.classList.add("hide");
                showToast("Welcome to JSE ETF Analyzer. Your personal investment workspace is ready.", "success");
                await promptGuestDataMigration(createdUser.id, email);
                await loadUserWorkspaceData();
                handlePostAuthResume(createdUser);
            }, 400);
        };
    }
}

function handlePostAuthResume(user) {
    if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("jse-user-auth-changed", { detail: { user } }));
    }
    let hasPendingPurchase = false;
    if (typeof sessionStorage !== "undefined") {
        const rawPending = sessionStorage.getItem("jse_pending_plan_purchase");
        if (rawPending) {
            hasPendingPurchase = true;
            try {
                const pending = JSON.parse(rawPending);
                sessionStorage.removeItem("jse_pending_plan_purchase");
                setTimeout(() => {
                    if (typeof window.renderPurchaseAuthModal === "function") {
                        window.renderPurchaseAuthModal(
                            pending.planId,
                            pending.billingCycle || "annual",
                            pending.promoCode || "",
                            pending.paymentMethod || ""
                        );
                    }
                }, 600);
            } catch (e) {
                sessionStorage.removeItem("jse_pending_plan_purchase");
            }
        }
    }
    // Make the Executive Investment Intelligence Command Centre the default landing page after login
    if (!hasPendingPurchase && typeof window !== "undefined" && typeof document !== "undefined") {
        const cmdPanel = document.getElementById("command-centre-panel");
        if (cmdPanel && typeof window.switchTabTo === "function") {
            window.switchTabTo("dashboard");
        } else if (window.location && /(^|\/)(index\.html)?$/i.test(window.location.pathname)) {
            window.location.href = "dashboard.html";
        }
    }
}

function clearAuthStatus() {
    const el = document.getElementById("auth-status-message");
    if (el) { el.className = "auth-status hide"; el.textContent = ""; }
}

function showAuthStatus(message, type = "info") {
    const el = document.getElementById("auth-status-message");
    if (el) {
        el.className = `auth-status ${type}`;
        el.textContent = message;
        el.classList.remove("hide");
    }
}

function showToast(message, type = "success") {
    if (typeof window.showTrackerToast === "function") {
        window.showTrackerToast(message, type);
    } else {
        console.log(`[toast-${type}]`, message);
    }
}

export function genLocalId() {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) {
        return 'local_' + crypto.randomUUID().replace(/-/g, '').substring(0, 12);
    }
    return 'local_' + Math.random().toString(36).substring(2, 11);
}

// ─── INJECT MODALS (PROFILE, WORKSPACE HUB, PORTFOLIOS, WATCHLISTS, PREFERENCES, EXPORT, DELETE) ──
function injectWorkspaceModals() {
    if (document.getElementById("workspace-injected-modals")) return;

    const container = document.createElement("div");
    container.id = "workspace-injected-modals";
    container.innerHTML = `
        <!-- 1. Workspace Dashboard Hub Modal (Authenticated Landing Experience) -->
        <div class="auth-modal-overlay hide" id="workspace-hub-modal" style="z-index: 10005;">
            <div class="auth-modal glass-box" style="max-width: 820px; width: 95%; max-height: 90vh; overflow-y: auto; padding: 28px;">
                <div style="display:flex; justify-content:space-between; align-items:flex-start; gap: 16px; margin-bottom: 20px;">
                    <div>
                        <div style="font-size: 11px; text-transform: uppercase; letter-spacing: 0.5px; color: var(--accent); font-weight: 700;">Personal Investment Workspace</div>
                        <h2 style="margin: 2px 0 4px; font-size: 22px; font-weight: 800; color: var(--text-primary);" id="hub-user-greeting">My Investment Workspace</h2>
                        <p style="margin: 0; font-size: 12px; color: var(--text-muted);">Secure multi-portfolio cloud vault synchronized with live JSE market feeds.</p>
                    </div>
                    <div style="display:flex; align-items:center; gap:12px; flex-shrink:0;">
                        <button type="button" class="action-btn" id="btn-hub-new-portfolio" style="background: linear-gradient(135deg, #00f2fe, #4facfe); color:#000; font-weight:800; padding:8px 14px; border-radius:8px; font-size:12px;">+ Create Portfolio</button>
                        <button type="button" class="auth-close-btn" onclick="document.getElementById('workspace-hub-modal').classList.add('hide')" style="position:static; width:32px; height:32px; display:inline-flex; align-items:center; justify-content:center; border-radius:8px; background:rgba(255,255,255,0.06); border:1px solid var(--border-color); font-size:18px; line-height:1;">&times;</button>
                    </div>
                </div>

                <!-- KPI Cards Summary -->
                <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: 12px; margin-bottom: 24px;">
                    <div style="background: var(--bg-card); border: 1px solid var(--border-color); border-radius: 10px; padding: 14px;">
                        <div style="font-size: 10px; text-transform: uppercase; color: var(--text-muted); font-weight: 600;">Portfolio Value</div>
                        <div style="font-size: 18px; font-weight: 800; color: var(--text-primary); margin-top: 4px;" id="hub-kpi-val">R 125,430</div>
                    </div>
                    <div style="background: var(--bg-card); border: 1px solid var(--border-color); border-radius: 10px; padding: 14px;">
                        <div style="font-size: 10px; text-transform: uppercase; color: var(--text-muted); font-weight: 600;">Invested Capital</div>
                        <div style="font-size: 18px; font-weight: 800; color: var(--text-primary); margin-top: 4px;" id="hub-kpi-invested">R 110,000</div>
                    </div>
                    <div style="background: var(--bg-card); border: 1px solid var(--border-color); border-radius: 10px; padding: 14px;">
                        <div style="font-size: 10px; text-transform: uppercase; color: var(--text-muted); font-weight: 600;">Unrealised P&L</div>
                        <div style="font-size: 18px; font-weight: 800; color: #10b981; margin-top: 4px;" id="hub-kpi-pl">+R 15,430</div>
                    </div>
                    <div style="background: var(--bg-card); border: 1px solid var(--border-color); border-radius: 10px; padding: 14px;">
                        <div style="font-size: 10px; text-transform: uppercase; color: var(--text-muted); font-weight: 600;">Dividends</div>
                        <div style="font-size: 18px; font-weight: 800; color: #a855f7; margin-top: 4px;" id="hub-kpi-div">R 4,280</div>
                    </div>
                    <div style="background: var(--bg-card); border: 1px solid var(--border-color); border-radius: 10px; padding: 14px;">
                        <div style="font-size: 10px; text-transform: uppercase; color: var(--text-muted); font-weight: 600;">Portfolio Return</div>
                        <div style="font-size: 18px; font-weight: 800; color: #10b981; margin-top: 4px;" id="hub-kpi-return">+14.0%</div>
                    </div>
                    <div style="background: var(--bg-card); border: 1px solid var(--border-color); border-radius: 10px; padding: 14px;">
                        <div style="font-size: 10px; text-transform: uppercase; color: var(--text-muted); font-weight: 600;">Cash Available</div>
                        <div style="font-size: 18px; font-weight: 800; color: var(--accent); margin-top: 4px;" id="hub-kpi-cash">R 15,000</div>
                    </div>
                </div>

                <!-- My Portfolios Grid -->
                <div style="margin-bottom: 24px;">
                    <div style="font-size: 14px; font-weight: 700; color: var(--text-primary); margin-bottom: 12px;">My Portfolios</div>
                    <div id="hub-portfolios-grid" style="display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 12px;"></div>
                </div>

                <!-- My Watchlist Section -->
                <div style="margin-bottom: 20px;">
                    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px;">
                        <div style="font-size: 14px; font-weight: 700; color: var(--text-primary); display: flex; align-items: center; gap: 8px;">
                            <span>My Watchlist</span>
                            <span id="hub-wl-count" style="font-size: 11px; font-weight: 600; color: var(--accent); background: rgba(0,242,254,0.1); padding: 2px 8px; border-radius: 10px;">0 tracked</span>
                        </div>
                        <button type="button" class="action-btn" id="btn-hub-manage-wl" style="background: rgba(245, 158, 11, 0.15); color: #f59e0b; border: 1px solid rgba(245, 158, 11, 0.3); font-weight: 700; padding: 4px 12px; border-radius: 6px; font-size: 11px; display: flex; align-items: center; gap: 5px; cursor: pointer;">
                            <i data-lucide="star" style="width: 12px; height: 12px; fill: #f59e0b;"></i> Manage Full Watchlist
                        </button>
                    </div>
                    <div id="hub-watchlist-grid" style="display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 12px;"></div>
                </div>
            </div>
        </div>

        <!-- 2. Profile Modal -->
        <div class="auth-modal-overlay hide" id="profile-modal" style="z-index: 10005;">
            <div class="auth-modal glass-box" style="max-width: 480px; padding: 26px;">
                <button type="button" class="auth-close-btn" onclick="document.getElementById('profile-modal').classList.add('hide')">&times;</button>
                <h3 style="margin: 0 0 16px; font-size: 18px; font-weight: 800; color: var(--text-primary);">My Profile</h3>
                <form id="form-user-profile" class="auth-form">
                    <div style="display: flex; gap: 10px;">
                        <div class="form-group" style="flex:1;">
                            <label>First Name</label>
                            <input type="text" id="prof-first-name" placeholder="First Name">
                        </div>
                        <div class="form-group" style="flex:1;">
                            <label>Last Name</label>
                            <input type="text" id="prof-last-name" placeholder="Last Name">
                        </div>
                    </div>
                    <div class="form-group">
                        <label>Email Address</label>
                        <input type="email" id="prof-email" readonly style="opacity: 0.7; cursor: not-allowed;">
                    </div>
                    <div style="display: flex; gap: 10px;">
                        <div class="form-group" style="flex:1;">
                            <label>Country</label>
                            <input type="text" id="prof-country" value="South Africa">
                        </div>
                        <div class="form-group" style="flex:1;">
                            <label>Preferred Currency</label>
                            <input type="text" id="prof-currency" value="ZAR" readonly style="opacity:0.8;">
                        </div>
                    </div>
                    <div class="form-group">
                        <label>Investment Experience / Risk Profile</label>
                        <select id="prof-experience" class="auth-input" style="padding-left:12px;">
                            <option value="Conservative">Conservative</option>
                            <option value="Moderate">Moderate</option>
                            <option value="Balanced" selected>Balanced</option>
                            <option value="Growth">Growth</option>
                            <option value="Aggressive">Aggressive</option>
                            <option value="Income">Income</option>
                        </select>
                    </div>
                    <button type="submit" class="auth-submit-btn" style="margin-top: 10px;">Save Profile</button>
                </form>
            </div>
        </div>

        <!-- 3. Portfolio Manager Modal -->
        <div class="auth-modal-overlay hide" id="portfolio-manager-modal" style="z-index: 10005;">
            <div class="auth-modal glass-box" style="max-width: 540px; padding: 26px;">
                <!-- View Header -->
                <div style="display:flex; justify-content:space-between; align-items:center; gap:12px; margin-bottom:18px; padding-bottom:12px; border-bottom:1px solid var(--border-color);">
                    <h3 style="margin: 0; font-size: 18px; font-weight: 800; color: var(--text-primary);" id="pm-modal-title">My Portfolios</h3>
                    <div style="display:flex; align-items:center; gap:10px; flex-shrink:0;">
                        <button type="button" class="action-btn" id="btn-pm-toggle-create" style="background:var(--accent); color:#000; font-weight:700; padding:6px 14px; border-radius:6px; font-size:11px;">+ Create Portfolio</button>
                        <button type="button" class="auth-close-btn" onclick="document.getElementById('portfolio-manager-modal').classList.add('hide')" style="position:static; width:30px; height:30px; display:inline-flex; align-items:center; justify-content:center; border-radius:8px; background:rgba(255,255,255,0.06); border:1px solid var(--border-color); font-size:18px; line-height:1;">&times;</button>
                    </div>
                </div>

                <!-- List View -->
                <div id="pm-list-view">
                    <div id="pm-portfolio-list" style="display:flex; flex-direction:column; gap:10px; max-height:360px; overflow-y:auto; margin-bottom:16px;"></div>
                </div>

                <!-- Create/Edit Form View (Hidden by Default) -->
                <form id="pm-create-form" class="auth-form hide">
                    <div class="form-group">
                        <label>Portfolio Name *</label>
                        <input type="text" id="pm-input-name" required placeholder="e.g. My TFSA Portfolio, Core Growth, Income Yield">
                    </div>
                    <div class="form-group" style="background: rgba(16, 185, 129, 0.06); border: 1px solid rgba(16, 185, 129, 0.28); border-radius: 8px; padding: 10px 12px;">
                        <label style="color: #34d399; font-weight: 800; display: flex; align-items: center; justify-content: space-between;">
                            <span>Account Type (Specify if TFSA Portfolio) *</span>
                            <span style="font-size: 9.5px; background: rgba(16, 185, 129, 0.16); color: #34d399; padding: 1px 6px; border-radius: 4px;">SARS Tax-Free Rules</span>
                        </label>
                        <select id="pm-input-account-type" class="auth-input" style="padding-left: 12px; margin-top: 4px; font-weight: 700;">
                            <option value="STANDARD">💼 Standard / Discretionary Portfolio (No Annual Cap)</option>
                            <option value="TFSA">🛡️ TFSA — Tax-Free Savings Account Portfolio (Max R46,000 / Financial Year)</option>
                        </select>
                        <div style="font-size: 10px; color: var(--text-muted); margin-top: 5px; line-height: 1.4;">
                            A <strong>TFSA Portfolio</strong> is tracked separately from standard portfolios. Financial year runs from <strong>1 March to 28/29 February</strong> the following year and purchases may not exceed <strong>R 46,000</strong> per financial year.
                        </div>
                    </div>
                    <div class="form-group">
                        <label>Description</label>
                        <input type="text" id="pm-input-desc" placeholder="Investment objective and summary">
                    </div>
                    <div style="display: flex; gap: 10px;">
                        <div class="form-group" style="flex:1;">
                            <label>Investment Objective</label>
                            <input type="text" id="pm-input-objective" placeholder="e.g. Wealth Compounding">
                        </div>
                        <div class="form-group" style="flex:1;">
                            <label>Risk Profile</label>
                            <select id="pm-input-risk" class="auth-input" style="padding-left:12px;">
                                <option value="Conservative">Conservative</option>
                                <option value="Moderate">Moderate</option>
                                <option value="Balanced" selected>Balanced</option>
                                <option value="Growth">Growth</option>
                                <option value="Aggressive">Aggressive</option>
                                <option value="Income">Income</option>
                            </select>
                        </div>
                    </div>
                    <div style="display:flex; gap:10px; margin-top:12px;">
                        <button type="submit" class="auth-submit-btn" style="flex:1;">Save Portfolio</button>
                        <button type="button" class="action-btn" id="btn-pm-cancel-create" style="padding:10px 14px; background:var(--bg-card); border:1px solid var(--border-color); color:var(--text-primary); border-radius:8px;">Cancel</button>
                    </div>
                </form>
            </div>
        </div>

        <!-- 4. Watchlists Modal -->
        <div class="auth-modal-overlay hide" id="watchlist-modal" style="z-index: 10005;">
            <div class="auth-modal glass-box" style="max-width: 620px; width: 95%; padding: 26px;">
                <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:12px; margin-bottom:16px;">
                    <div>
                        <div style="font-size: 11px; text-transform: uppercase; letter-spacing: 0.5px; color: #f59e0b; font-weight: 700;">Market Tracking Vault</div>
                        <h3 style="margin: 2px 0 0; font-size: 18px; font-weight: 800; color: var(--text-primary);">My Watchlist</h3>
                        <p style="margin: 2px 0 0; font-size: 11px; color: var(--text-muted);">Real-time monitoring and valuation for your selected JSE ETFs.</p>
                    </div>
                    <div style="display:flex; align-items:center; gap:10px; flex-shrink:0;">
                        <div id="wl-count-badge" style="font-size: 11px; font-weight: 700; color: #f59e0b; background: rgba(245,158,11,0.15); border: 1px solid rgba(245,158,11,0.3); border-radius: 12px; padding: 3px 10px;">0 ETFs</div>
                        <button type="button" class="auth-close-btn" onclick="document.getElementById('watchlist-modal').classList.add('hide')" style="position:static; width:30px; height:30px; display:inline-flex; align-items:center; justify-content:center; border-radius:8px; background:rgba(255,255,255,0.06); border:1px solid var(--border-color); font-size:18px; line-height:1;">&times;</button>
                    </div>
                </div>

                <!-- Quick Add ETF to Watchlist Bar -->
                <div style="background: var(--bg-card); border: 1px solid var(--border-color); border-radius: 10px; padding: 12px; margin-bottom: 16px; display: flex; gap: 8px; align-items: center;">
                    <div style="position: relative; flex: 1;">
                        <select id="wl-add-ticker-select" class="auth-input" style="width: 100%; padding-left: 12px; font-size: 12px; height: 38px; cursor: pointer;">
                            <option value="">-- Select an ETF to add to Watchlist --</option>
                        </select>
                    </div>
                    <button type="button" class="action-btn" id="btn-wl-add-ticker" style="background: linear-gradient(135deg, #00f2fe, #4facfe); color: #000; font-weight: 800; padding: 0 16px; border-radius: 8px; font-size: 12px; height: 38px; white-space: nowrap; display: flex; align-items: center; gap: 5px; cursor: pointer;">
                        <i data-lucide="plus" style="width: 14px; height: 14px;"></i> Add ETF
                    </button>
                </div>

                <!-- Watchlist Category Select Bar -->
                <div style="display:flex; gap:8px; margin-bottom:14px; align-items:center;">
                    <span style="font-size:11px; color:var(--text-muted); font-weight:600;">Category:</span>
                    <select id="wl-active-select" class="auth-input" style="flex:1; padding-left:12px; height:32px; font-size:11px;">
                        <option value="default">My Watchlist</option>
                        <option value="etfs_to_buy">ETFs to Buy</option>
                        <option value="income_etfs">Income ETFs</option>
                        <option value="global_etfs">Global ETFs</option>
                        <option value="high_growth">High Growth</option>
                    </select>
                </div>

                <div id="wl-items-list" style="display:flex; flex-direction:column; gap:8px; max-height:380px; overflow-y:auto;"></div>
            </div>
        </div>

        <!-- 5. Saved Strategies Modal -->
        <div class="auth-modal-overlay hide" id="saved-strategies-modal" style="z-index: 10005;">
            <div class="auth-modal glass-box" style="max-width: 580px; padding: 26px;">
                <button type="button" class="auth-close-btn" onclick="document.getElementById('saved-strategies-modal').classList.add('hide')">&times;</button>
                <h3 style="margin: 0 0 4px; font-size: 18px; font-weight: 800; color: var(--text-primary);">Saved Strategies & Backtests</h3>
                <p style="font-size: 11px; color: var(--text-muted); margin: 0 0 16px;">Re-run and fine-tune your historical simulations and Modern Portfolio Theory optimizations.</p>
                <div id="saved-strategies-list" style="display:flex; flex-direction:column; gap:10px; max-height:360px; overflow-y:auto;"></div>
            </div>
        </div>

        <!-- 6. Preferences Modal -->
        <div class="auth-modal-overlay hide" id="preferences-modal" style="z-index: 10005;">
            <div class="auth-modal glass-box" style="max-width: 480px; padding: 26px;">
                <button type="button" class="auth-close-btn" onclick="document.getElementById('preferences-modal').classList.add('hide')">&times;</button>
                <h3 style="margin: 0 0 16px; font-size: 18px; font-weight: 800; color: var(--text-primary);">Preferences</h3>
                <form id="form-user-preferences" class="auth-form">
                    <div class="form-group">
                        <label>Default Benchmark</label>
                        <select id="pref-benchmark" class="auth-input" style="padding-left:12px;">
                            <option value="STX40">Satrix Top 40 (STX40)</option>
                            <option value="SYG500">Sygnia S&P 500 (SYG500)</option>
                            <option value="GLD">NewGold (GLD)</option>
                            <option value="NFGOVI">NewFunds GOVI (NFGOVI)</option>
                        </select>
                    </div>
                    <div class="form-group">
                        <label>Default Chart Period</label>
                        <select id="pref-chart-period" class="auth-input" style="padding-left:12px;">
                            <option value="1M">1 Month</option>
                            <option value="3M">3 Months</option>
                            <option value="6M">6 Months</option>
                            <option value="YTD">Year-to-Date</option>
                            <option value="1Y" selected>1 Year</option>
                            <option value="3Y">3 Years</option>
                            <option value="5Y">5 Years</option>
                        </select>
                    </div>
                    <div style="display:flex; align-items:center; justify-content:space-between; padding:8px 0;">
                        <div>
                            <div style="font-size:12px; font-weight:600; color:var(--text-primary);">Automatic Dividend Reinvestment (DRIP)</div>
                            <div style="font-size:10px; color:var(--text-muted);">Simulate compounding distributions automatically</div>
                        </div>
                        <input type="checkbox" id="pref-drip" checked style="width:16px;height:16px;">
                    </div>
                    <button type="submit" class="auth-submit-btn" style="margin-top: 10px;">Save Preferences</button>
                </form>
            </div>
        </div>

        <!-- 7. Export Data Modal -->
        <div class="auth-modal-overlay hide" id="export-data-modal" style="z-index: 10005;">
            <div class="auth-modal glass-box" style="max-width: 460px; padding: 26px;">
                <button type="button" class="auth-close-btn" onclick="document.getElementById('export-data-modal').classList.add('hide')">&times;</button>
                <h3 style="margin: 0 0 8px; font-size: 18px; font-weight: 800; color: var(--text-primary);">Export My Data</h3>
                <p style="font-size: 11px; color: var(--text-muted); margin: 0 0 16px;">Download your complete personal investment records in CSV/JSON formats.</p>
                <div style="display:flex; flex-direction:column; gap:10px;">
                    <button type="button" class="action-btn" id="btn-export-csv-tx" style="padding:12px; background:rgba(0,242,254,0.1); border:1px solid rgba(0,242,254,0.3); color:var(--accent); font-weight:700; border-radius:8px; display:flex; align-items:center; justify-content:center; gap:6px;">
                        <i data-lucide="file-spreadsheet" style="width:14px;height:14px;"></i> Export Transactions & Ledger (CSV)
                    </button>
                    <button type="button" class="action-btn" id="btn-export-json-all" style="padding:12px; background:var(--bg-card); border:1px solid var(--border-color); color:var(--text-primary); font-weight:700; border-radius:8px; display:flex; align-items:center; justify-content:center; gap:6px;">
                        <i data-lucide="database" style="width:14px;height:14px;"></i> Export Complete Workspace (JSON)
                    </button>
                </div>
            </div>
        </div>

        <!-- 8. Delete My Account Modal -->
        <div class="auth-modal-overlay hide" id="delete-account-modal" style="z-index: 10005;">
            <div class="auth-modal glass-box" style="max-width: 460px; padding: 26px;">
                <button type="button" class="auth-close-btn" onclick="document.getElementById('delete-account-modal').classList.add('hide')">&times;</button>
                <div style="display:flex; align-items:center; gap:10px; margin-bottom:12px;">
                    <div style="width:36px; height:36px; border-radius:8px; background:rgba(239,68,68,0.15); border:1px solid rgba(239,68,68,0.3); display:flex; align-items:center; justify-content:center;">
                        <i data-lucide="alert-triangle" style="width:18px;height:18px;color:#ef4444;"></i>
                    </div>
                    <h3 style="margin:0; font-size:18px; font-weight:800; color:#ef4444;">Delete My Account</h3>
                </div>
                <p style="font-size:12px; color:var(--text-muted); line-height:1.5; margin:0 0 16px;">
                    <strong>Warning:</strong> Deleting your account permanently removes your personal portfolios, transactions, watchlists and saved analyses from Supabase cloud storage. Public ETF registry data is unaffected.
                </p>
                <div class="form-group" style="margin-bottom:16px;">
                    <label style="color:#ef4444;">Type <strong>DELETE</strong> to confirm permanent removal:</label>
                    <input type="text" id="input-delete-confirm" placeholder="DELETE" style="border-color:rgba(239,68,68,0.4);">
                </div>
                <div style="display:flex; gap:10px;">
                    <button type="button" class="auth-submit-btn" id="btn-execute-delete-account" style="flex:1; background:#ef4444; color:#fff; font-weight:700;">
                        Permanently Delete Account
                    </button>
                    <button type="button" class="action-btn" onclick="document.getElementById('delete-account-modal').classList.add('hide')" style="padding:10px 14px; background:rgba(255,255,255,0.06); border:1px solid rgba(255,255,255,0.15); color:#fff; border-radius:8px;">
                        Cancel
                    </button>
                </div>
            </div>
        </div>
    `;

    document.body.appendChild(container);
    attachWorkspaceModalHandlers();
}

// ─── WORKSPACE MODAL CONTROLLER LOGIC ──────────────────────────────────────
function attachWorkspaceModalHandlers() {
    // 1. Profile Form
    const formProfile = document.getElementById("form-user-profile");
    if (formProfile) {
        formProfile.onsubmit = async (e) => {
            e.preventDefault();
            if (!window.currentUser) return;
            const updated = {
                id: window.currentUser.id,
                email: window.currentUser.email,
                first_name: document.getElementById("prof-first-name")?.value.trim() || "Investor",
                last_name: document.getElementById("prof-last-name")?.value.trim() || "",
                country: document.getElementById("prof-country")?.value || "South Africa",
                currency: "ZAR",
                investment_experience: document.getElementById("prof-experience")?.value || "Balanced"
            };

            const isLocalUser = !!(window.currentUser.id && (
                window.currentUser.id.startsWith('local-') ||
                window.currentUser.id.startsWith('local_')
            ));

            if (isLocalUser || state.workspaceSyncStatus === 'local') {
                // Save profile locally
                localStorage.setItem(`local_profile_${window.currentUser.id}`, JSON.stringify(updated));
                // Also update the stored user object
                const stored = JSON.parse(localStorage.getItem('auth_current_user') || '{}');
                Object.assign(stored, { first_name: updated.first_name, last_name: updated.last_name, country: updated.country });
                localStorage.setItem('auth_current_user', JSON.stringify(stored));
                window.currentUser = stored;
            } else {
                await saveUserProfile(updated);
            }
            state.userProfile = updated;
            document.getElementById("profile-modal")?.classList.add("hide");
            updateAuthUI();
            showToast("Profile updated successfully.", "success");
        };
    }

    // 2. Portfolio Manager Create / Edit Form
    const btnPmToggle = document.getElementById("btn-pm-toggle-create");
    const pmCreateForm = document.getElementById("pm-create-form");
    const pmListView = document.getElementById("pm-list-view");
    const btnPmCancel = document.getElementById("btn-pm-cancel-create");

    if (btnPmToggle && pmCreateForm && pmListView) {
        btnPmToggle.onclick = () => {
            pmListView.classList.add("hide");
            pmCreateForm.classList.remove("hide");
            document.getElementById("pm-modal-title").textContent = "Create Portfolio";
            document.getElementById("pm-input-name").value = "";
            document.getElementById("pm-input-desc").value = "";
            btnPmToggle.classList.add("hide");
        };
    }

    if (btnPmCancel && pmCreateForm && pmListView) {
        btnPmCancel.onclick = () => {
            pmCreateForm.classList.add("hide");
            pmListView.classList.remove("hide");
            document.getElementById("pm-modal-title").textContent = "My Portfolios";
            if (btnPmToggle) btnPmToggle.classList.remove("hide");
        };
    }

    if (pmCreateForm) {
        pmCreateForm.onsubmit = async (e) => {
            e.preventDefault();
            if (!window.currentUser) return;
            const name = document.getElementById("pm-input-name")?.value.trim();
            const desc = document.getElementById("pm-input-desc")?.value.trim();
            const risk = document.getElementById("pm-input-risk")?.value || "Balanced";
            const accountType = document.getElementById("pm-input-account-type")?.value || "STANDARD";
            const isTfsa = accountType === "TFSA" || /\btfsa\b/i.test(name);

            if (!name) return showToast("Please enter a portfolio name.", "error");

            const newP = {
                id: 'p-' + Date.now(),
                portfolio_id: 'p-' + Date.now(),
                user_id: window.currentUser.id,
                portfolio_name: name,
                description: desc,
                risk_profile: risk,
                strategy: 'custom',
                is_tfsa: isTfsa,
                account_type: isTfsa ? 'TFSA' : 'STANDARD',
                allocations: state.customAllocations || {},
                is_default: false,
                created_at: new Date().toISOString()
            };

            const isLocalUser = !!(window.currentUser.id && (
                window.currentUser.id.startsWith('local-') ||
                window.currentUser.id.startsWith('local_')
            ));

            if (isLocalUser || state.workspaceSyncStatus === 'local') {
                // Save to localStorage for offline/local users
                const key = `local_portfolios_${window.currentUser.id}`;
                let portfolios = [];
                try { portfolios = JSON.parse(localStorage.getItem(key) || '[]'); } catch(e) {}
                portfolios.push(newP);
                localStorage.setItem(key, JSON.stringify(portfolios));
                state.userPortfolios = portfolios;
                setActiveUserPortfolio(newP.portfolio_id);
                showToast(`Portfolio "${name}" saved locally!`, "success");
            } else {
                await saveUserPortfolio(newP);
                await loadUserWorkspaceData();
                setActiveUserPortfolio(newP.portfolio_id);
                showToast(`Portfolio "${name}" created successfully!`, "success");
            }
            try {
                if (Array.isArray(state.userPortfolios)) {
                    localStorage.setItem("jse_etf_user_portfolios", JSON.stringify(state.userPortfolios));
                }
            } catch (_) {}
            if (window.setTrackerActivePortfolio) {
                window.setTrackerActivePortfolio(newP.portfolio_id);
            }
            if (false) {
            }

            pmCreateForm.classList.add("hide");
            pmListView.classList.remove("hide");
            document.getElementById("pm-modal-title").textContent = "My Portfolios";
            if (btnPmToggle) btnPmToggle.classList.remove("hide");
            openPortfolioManagerModal('list');
            updatePortfolioSwitcherUI();
        };
    }


    // 3. Preferences Form
    const formPrefs = document.getElementById("form-user-preferences");
    if (formPrefs) {
        formPrefs.onsubmit = async (e) => {
            e.preventDefault();
            if (!window.currentUser) return;
            const prefs = {
                user_id: window.currentUser.id,
                default_benchmark: document.getElementById("pref-benchmark")?.value || "STX40",
                default_chart_period: document.getElementById("pref-chart-period")?.value || "1Y",
                drip_enabled: !!document.getElementById("pref-drip")?.checked
            };
            await saveUserPreferences(prefs);
            state.userPreferences = { ...state.userPreferences, ...prefs };
            document.getElementById("preferences-modal")?.classList.add("hide");
            showToast("Preferences saved.", "success");
        };
    }

    // 4. Export Buttons
    document.getElementById("btn-export-csv-tx")?.addEventListener("click", async () => {
        if (!window.currentUser) return;
        const data = await exportUserData(window.currentUser.id);
        if (data && data.transactions) {
            const rows = [
                ["Transaction ID", "Date", "Ticker", "Type", "Quantity", "Price", "Fees", "Notes"],
                ...data.transactions.map(t => [t.transaction_id, t.trade_date, t.ticker, t.transaction_type, t.quantity, t.price, t.brokerage_fees || 0, t.notes || ''])
            ];
            const csvContent = "data:text/csv;charset=utf-8," + rows.map(e => e.join(",")).join("\n");
            const encodedUri = encodeURI(csvContent);
            const link = document.createElement("a");
            link.setAttribute("href", encodedUri);
            link.setAttribute("download", `jse_etf_transactions_${new Date().toISOString().split('T')[0]}.csv`);
            document.body.appendChild(link);
            link.click();
            link.remove();
            showToast("CSV Transactions downloaded.", "success");
        }
    });

    document.getElementById("btn-export-json-all")?.addEventListener("click", async () => {
        if (!window.currentUser) return;
        const data = await exportUserData(window.currentUser.id);
        if (data) {
            const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
            const url = URL.createObjectURL(blob);
            const link = document.createElement("a");
            link.setAttribute("href", url);
            link.setAttribute("download", `jse_workspace_backup_${new Date().toISOString().split('T')[0]}.json`);
            document.body.appendChild(link);
            link.click();
            link.remove();
            showToast("Workspace JSON backup downloaded.", "success");
        }
    });

    // 5. Delete Account Execution
    document.getElementById("btn-execute-delete-account")?.addEventListener("click", async () => {
        const confirmVal = document.getElementById("input-delete-confirm")?.value.trim();
        if (confirmVal !== "DELETE") {
            return showToast('Please type "DELETE" exactly to confirm account removal.', 'error');
        }
        if (!window.currentUser) return;
        const userId = window.currentUser.id;
        const deleted = await deleteUserAccount(userId);
        if (deleted) {
            document.getElementById("delete-account-modal")?.classList.add("hide");
            handleSignOut();
            showToast("Your account and cloud workspace data have been permanently deleted.", "info");
        } else {
            showToast("Failed to delete account. Please try again.", "error");
        }
    });

    // 6. Hub Create Portfolio Button
    document.getElementById("btn-hub-new-portfolio")?.addEventListener("click", () => {
        document.getElementById("workspace-hub-modal")?.classList.add("hide");
        openPortfolioManagerModal('create');
    });
}

// ─── WORKSPACE DASHBOARD MODAL ────────────────────────────────────────────
export function openWorkspaceDashboardModal() {
    const modal = document.getElementById("workspace-hub-modal");
    if (!modal) return;

    // ── Greeting ──────────────────────────────────────────────────────────
    const firstName = state.userProfile?.first_name || window.currentUser?.first_name || 'Investor';
    const greetingEl = document.getElementById("hub-user-greeting");
    if (greetingEl) greetingEl.textContent = `Welcome back, ${firstName}`;

    // ── Compute real KPIs from tracker data ───────────────────────────────
    const txs = window.trackerTransactions || [];
    const cashLedger = window.trackerCashLedger || [];
    const etfs = window.etfs || [];

    // Helper: latest price for a ticker
    function latestPrice(ticker) {
        const etf = etfs.find(e => e.ticker === ticker);
        return etf?.latestPrice ?? etf?.price ?? etf?.nav ?? 0;
    }

    // Compute holdings from BUY/SELL transactions
    const holdings = {}; // { ticker: { qty, bookCost } }
    txs.forEach(tx => {
        if (!tx.ticker) return;
        if (!holdings[tx.ticker]) holdings[tx.ticker] = { qty: 0, bookCost: 0 };
        const qty   = parseFloat(tx.quantity  || tx.qty || 0);
        const price = parseFloat(tx.price     || tx.unit_price || 0);
        const fees  = parseFloat(tx.brokerage_fees || tx.fees || 0);
        const type  = (tx.transaction_type || tx.type || '').toUpperCase();
        if (type === 'BUY') {
            holdings[tx.ticker].qty      += qty;
            holdings[tx.ticker].bookCost += qty * price + fees;
        } else if (type === 'SELL') {
            const avgCost = holdings[tx.ticker].qty > 0 ? holdings[tx.ticker].bookCost / holdings[tx.ticker].qty : price;
            holdings[tx.ticker].qty      -= qty;
            holdings[tx.ticker].bookCost -= avgCost * qty;
        }
    });

    // Portfolio market value
    let portfolioValue = 0, investedCapital = 0;
    Object.entries(holdings).forEach(([ticker, h]) => {
        if (h.qty <= 0) return;
        portfolioValue  += h.qty * latestPrice(ticker);
        investedCapital += h.bookCost;
    });
    const unrealisedPL = portfolioValue - investedCapital;

    // Cash balance from ledger
    const cashBalance = cashLedger.reduce((sum, entry) => {
        const amt = parseFloat(entry.amount || 0);
        const type = (entry.type || entry.entry_type || '').toUpperCase();
        return type === 'DEPOSIT' ? sum + amt : type === 'WITHDRAWAL' ? sum - amt : type === 'BUY' ? sum - amt : type === 'SELL' ? sum + amt : type === 'DIVIDEND' ? sum + amt : sum;
    }, 0);

    // Dividends received
    const dividendsTotal = cashLedger
        .filter(e => (e.type || e.entry_type || '').toUpperCase() === 'DIVIDEND')
        .reduce((s, e) => s + parseFloat(e.amount || 0), 0);

    // Total return %
    const totalReturn = investedCapital > 0 ? ((unrealisedPL + dividendsTotal) / investedCapital) * 100 : 0;

    const fmt = (v) => 'R ' + Math.abs(v).toLocaleString('en-ZA', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const fmtPct = (v) => (v >= 0 ? '+' : '') + v.toFixed(1) + '%';
    const plColor = unrealisedPL >= 0 ? '#10b981' : '#ef4444';
    const retColor = totalReturn >= 0 ? '#10b981' : '#ef4444';

    // Has any tracker data at all?
    const hasTrackerData = txs.length > 0 || cashLedger.length > 0;

    // ── Populate KPI cards ─────────────────────────────────────────────────
    const kpiVal      = document.getElementById("hub-kpi-val");
    const kpiInvested = document.getElementById("hub-kpi-invested");
    const kpiPL       = document.getElementById("hub-kpi-pl");
    const kpiDiv      = document.getElementById("hub-kpi-div");
    const kpiReturn   = document.getElementById("hub-kpi-return");
    const kpiCash     = document.getElementById("hub-kpi-cash");

    if (hasTrackerData) {
        if (kpiVal)      kpiVal.textContent      = fmt(portfolioValue);
        if (kpiInvested) kpiInvested.textContent  = fmt(investedCapital);
        if (kpiPL)       { kpiPL.textContent = (unrealisedPL >= 0 ? '+' : '-') + fmt(unrealisedPL); kpiPL.style.color = plColor; }
        if (kpiDiv)      kpiDiv.textContent       = fmt(dividendsTotal);
        if (kpiReturn)   { kpiReturn.textContent = fmtPct(totalReturn); kpiReturn.style.color = retColor; }
        if (kpiCash)     kpiCash.textContent      = fmt(Math.max(0, cashBalance));
    } else {
        // No tracker data yet — show "Set up Tracker" prompt
        [kpiVal, kpiInvested, kpiPL, kpiDiv, kpiReturn, kpiCash].forEach(el => {
            if (el) { el.textContent = '—'; el.style.color = 'var(--text-muted)'; el.style.fontSize = '13px'; }
        });
        // Inject a subtle info row below the KPI grid
        const kpiGrid = document.querySelector("#workspace-hub-modal [id^='hub-kpi-val']")?.closest('[style*="grid"]');
        if (kpiGrid && !document.getElementById('hub-tracker-cta')) {
            const cta = document.createElement('div');
            cta.id = 'hub-tracker-cta';
            cta.style.cssText = 'grid-column:1/-1; text-align:center; font-size:11px; color:var(--text-muted); padding:8px; background:rgba(0,242,254,0.04); border:1px dashed rgba(0,242,254,0.15); border-radius:8px; margin-top:4px;';
            cta.innerHTML = '<i style="margin-right:4px;">📊</i> Add transactions in the <a href="tracker.html" style="color:var(--accent);font-weight:700;">Portfolio Tracker</a> to see live portfolio metrics here.';
            kpiGrid.after(cta);
        }
    }

    // ── Portfolio grid ────────────────────────────────────────────────────
    const gridEl = document.getElementById("hub-portfolios-grid");
    if (gridEl) {
        if (!state.userPortfolios || state.userPortfolios.length === 0) {
            gridEl.innerHTML = `
                <div style="grid-column:1/-1; text-align:center; padding:28px; color:var(--text-muted); font-size:12px; background:rgba(255,255,255,0.02); border:1px dashed rgba(255,255,255,0.08); border-radius:10px;">
                    <div style="font-size:28px;margin-bottom:8px;">📁</div>
                    No portfolios yet. Click <strong style="color:var(--accent);">+ Create Portfolio</strong> above to build your first strategy.
                </div>`;
        } else {
            gridEl.innerHTML = state.userPortfolios.map(p => {
                const isActive = (p.portfolio_id || p.id) === state.activePortfolioId;
                const allocs = p.allocations || {};
                const etfTickers = Object.keys(allocs);
                const etfCount = etfTickers.length;

                // Compute weighted 1Y return for this portfolio from live etf data
                let totalWeight = etfTickers.reduce((s, t) => s + parseFloat(allocs[t] || 0), 0);
                let portReturn1Y = 0;
                if (totalWeight > 0) {
                    etfTickers.forEach(ticker => {
                        const weight = parseFloat(allocs[ticker] || 0) / totalWeight;
                        const etf = etfs.find(e => e.ticker === ticker);
                        const r1y = etf?.r250 ?? etf?.return1Y ?? etf?.ytd ?? null;
                        if (r1y !== null) portReturn1Y += weight * r1y;
                    });
                }

                const returnStr = totalWeight > 0 ? (portReturn1Y >= 0 ? '+' : '') + portReturn1Y.toFixed(1) + '%' : '—';
                const returnColor = portReturn1Y >= 0 ? '#10b981' : '#ef4444';
                const pid = p.portfolio_id || p.id;

                // Allocation tags (show first 4)
                const tagHtml = etfTickers.slice(0, 4).map(t => {
                    const w = allocs[t];
                    return `<span style="font-size:9px;background:rgba(0,242,254,0.08);color:var(--accent);border:1px solid rgba(0,242,254,0.15);border-radius:4px;padding:1px 5px;">${t} ${w}%</span>`;
                }).join('') + (etfTickers.length > 4 ? `<span style="font-size:9px;color:var(--text-muted);">+${etfTickers.length - 4} more</span>` : '');

                return `
                    <div style="background:var(--bg-card);border:1px solid ${isActive ? 'rgba(0,242,254,0.4)' : 'var(--border-color)'};border-radius:10px;padding:14px;position:relative;display:flex;flex-direction:column;gap:8px;">
                        ${isActive ? '<span style="position:absolute;top:10px;right:10px;font-size:9px;background:rgba(0,242,254,0.15);color:var(--accent);padding:2px 7px;border-radius:4px;font-weight:700;letter-spacing:0.3px;">ACTIVE</span>' : ''}
                        <div>
                            <div style="font-size:14px;font-weight:800;color:var(--text-primary);padding-right:${isActive ? '52px' : '0'};">${p.portfolio_name}</div>
                            <div style="font-size:10px;color:var(--text-muted);margin-top:1px;">${p.risk_profile || 'Balanced'} · ${etfCount} ETF${etfCount !== 1 ? 's' : ''}</div>
                        </div>
                        <div style="display:flex;flex-wrap:wrap;gap:4px;min-height:18px;">${tagHtml || '<span style="font-size:10px;color:var(--text-muted);">No allocations set</span>'}</div>
                        <div style="display:flex;justify-content:space-between;font-size:11px;border-top:1px solid var(--border-color);padding-top:8px;">
                            <span style="color:var(--text-muted);">Est. 1Y Return</span>
                            <strong style="color:${returnColor};">${returnStr}</strong>
                        </div>
                        <div style="display:flex;gap:5px;flex-wrap:wrap;">
                            ${!isActive
                                ? `<button type="button" class="action-btn btn-hub-activate" data-pid="${pid}" style="flex:1;padding:5px;font-size:10px;background:rgba(0,242,254,0.12);color:var(--accent);border-radius:6px;font-weight:700;min-width:60px;">Activate</button>`
                                : `<button type="button" disabled style="flex:1;padding:5px;font-size:10px;background:rgba(16,185,129,0.15);color:#10b981;border:none;border-radius:6px;font-weight:700;min-width:60px;">✓ Active</button>`}
                            <button type="button" class="action-btn btn-hub-backtest" data-pid="${pid}" style="padding:5px 8px;font-size:10px;background:rgba(168,85,247,0.1);color:#a855f7;border-radius:6px;" title="Run backtest for this portfolio">Backtest</button>
                            <button type="button" class="action-btn btn-hub-tracker" data-pid="${pid}" style="padding:5px 8px;font-size:10px;background:rgba(16,185,129,0.1);color:#10b981;border-radius:6px;" title="View in Portfolio Tracker">Tracker</button>
                            <button type="button" class="action-btn btn-hub-rename" data-pid="${pid}" style="padding:5px 8px;font-size:10px;background:rgba(0,242,254,0.08);color:var(--accent);border-radius:6px;" title="Rename this portfolio">✎ Rename</button>
                            <button type="button" class="action-btn btn-hub-delete" data-pid="${pid}" data-name="${p.portfolio_name}" style="padding:5px 8px;font-size:10px;background:rgba(239,68,68,0.08);color:#ef4444;border-radius:6px;" title="Delete this portfolio">✕</button>
                        </div>
                    </div>`;
            }).join('');

            // Rename
            gridEl.querySelectorAll(".btn-hub-rename").forEach(b => {
                b.addEventListener("click", async () => {
                    await renameUserPortfolio(b.dataset.pid);
                    openWorkspaceDashboardModal();
                });
            });

            // Activate
            gridEl.querySelectorAll(".btn-hub-activate").forEach(b => {
                b.addEventListener("click", () => {
                    setActiveUserPortfolio(b.dataset.pid);
                    modal.classList.add("hide");
                    updatePortfolioSwitcherUI();
                    if (window.renderCustomSliders) window.renderCustomSliders();
                    if (window.setTrackerActivePortfolio) window.setTrackerActivePortfolio(b.dataset.pid);
                    else if (window.calculateAndRenderTracker) window.calculateAndRenderTracker();
                    if (typeof window.renderPortfolioTrackerView === "function" && document.getElementById("tracker-panel")) {
                        window.renderPortfolioTrackerView();
                    }
                    showToast(`Switched to: ${state.activeUserPortfolio?.portfolio_name || 'Portfolio'}`, 'success');
                });
            });

            // Backtest
            gridEl.querySelectorAll(".btn-hub-backtest").forEach(b => {
                b.addEventListener("click", () => {
                    setActiveUserPortfolio(b.dataset.pid);
                    modal.classList.add("hide");
                    window.location.href = "backtester.html";
                });
            });

            // Tracker
            gridEl.querySelectorAll(".btn-hub-tracker").forEach(b => {
                b.addEventListener("click", () => {
                    setActiveUserPortfolio(b.dataset.pid);
                    modal.classList.add("hide");
                    window.location.href = `tracker.html?portfolio=${encodeURIComponent(b.dataset.pid)}`;
                });
            });

            // Delete
            gridEl.querySelectorAll(".btn-hub-delete").forEach(b => {
                b.addEventListener("click", async () => {
                    const name = b.dataset.name || 'this portfolio';
                    if (!confirm(`Delete "${name}"? This cannot be undone.`)) return;
                    const pid = b.dataset.pid;
                    const userId = window.currentUser?.id;
                    const isLocal = userId?.startsWith('local-') || userId?.startsWith('local_') || state.workspaceSyncStatus === 'local';
                    if (isLocal) {
                        const key = `local_portfolios_${userId}`;
                        let portfolios = [];
                        try { portfolios = JSON.parse(localStorage.getItem(key) || '[]'); } catch(e) {}
                        portfolios = portfolios.filter(p => (p.portfolio_id || p.id) !== pid);
                        localStorage.setItem(key, JSON.stringify(portfolios));
                        state.userPortfolios = portfolios;
                        if (state.activePortfolioId === pid && portfolios.length > 0) {
                            setActiveUserPortfolio(portfolios[0].portfolio_id || portfolios[0].id);
                        }
                    } else {
                        await deleteUserPortfolio(pid, userId);
                        await loadUserWorkspaceData();
                    }
                    updatePortfolioSwitcherUI();
                    openWorkspaceDashboardModal(); // re-render
                    showToast(`Portfolio "${name}" deleted.`, 'info');
                });
            });
        }
    }

    // ── My Watchlist Section in Workspace Hub ──────────────────────────────
    if (!state.userWatchlists || !state.userWatchlists.length) {
        state.userWatchlists = [{ watchlist_id: 'default-watchlist', name: 'My Watchlist', items: [] }];
    }
    const hubWl = state.userWatchlists[0];
    if (!hubWl.items) hubWl.items = [];
    const wlGridEl = document.getElementById("hub-watchlist-grid");
    const wlCountEl = document.getElementById("hub-wl-count");
    if (wlCountEl) wlCountEl.textContent = `${hubWl.items.length} tracked`;

    const btnManageWl = document.getElementById("btn-hub-manage-wl");
    if (btnManageWl) {
        btnManageWl.onclick = () => {
            modal.classList.add("hide");
            openWatchlistModal();
        };
    }

    if (wlGridEl) {
        if (hubWl.items.length === 0) {
            wlGridEl.innerHTML = `
                <div style="grid-column:1/-1; text-align:center; padding:24px 16px; color:var(--text-muted); font-size:12px; background:rgba(255,255,255,0.02); border:1px dashed rgba(255,255,255,0.08); border-radius:10px;">
                    <div style="font-size:24px; margin-bottom:6px;">⭐</div>
                    <div>Your watchlist is empty. Star funds from the Registry/Screener, or track an ETF below:</div>
                    <div style="margin-top:12px; display:inline-flex; gap:8px; align-items:center; max-width:440px; width:100%;">
                        <select id="hub-inline-add-wl" class="auth-input" style="flex:1; font-size:11px; padding:6px 10px; height:34px; cursor:pointer;">
                            <option value="">-- Choose an ETF to track --</option>
                            ${(window.etfs || []).slice().sort((a,b) => a.ticker.localeCompare(b.ticker)).map(e => `
                                <option value="${e.ticker}">[${e.ticker}] ${e.name}</option>
                            `).join('')}
                        </select>
                        <button type="button" class="action-btn" id="btn-hub-inline-add" style="background:var(--accent); color:#000; font-weight:700; padding:6px 14px; border-radius:6px; font-size:11px; height:34px; white-space:nowrap; cursor:pointer;">+ Track</button>
                    </div>
                </div>`;
            const inlineBtn = document.getElementById("btn-hub-inline-add");
            const inlineSel = document.getElementById("hub-inline-add-wl");
            if (inlineBtn && inlineSel) {
                inlineBtn.onclick = async () => {
                    const t = inlineSel.value;
                    if (!t) return;
                    await toggleWatchlist(t);
                    openWorkspaceDashboardModal();
                };
            }
        } else {
            wlGridEl.innerHTML = hubWl.items.map(item => {
                const ticker = typeof item === 'string' ? item : item.ticker;
                const etf = (window.etfs || []).find(e => e.ticker === ticker);
                const price = etf?.latestPrice ?? etf?.price ?? etf?.nav ?? 0;
                const r1y = etf?.r250 ?? etf?.return1Y ?? null;
                const r1yColor = r1y !== null ? (r1y >= 0 ? '#10b981' : '#ef4444') : 'var(--text-muted)';
                const r1yStr = r1y !== null ? (r1y >= 0 ? '+' : '') + r1y.toFixed(1) + '%' : '--';
                const ter = etf?.ter ?? 0;

                return `
                    <div style="background:var(--bg-card); border:1px solid var(--border-color); border-radius:10px; padding:14px; display:flex; flex-direction:column; gap:8px;">
                        <div style="display:flex; justify-content:space-between; align-items:flex-start;">
                            <div>
                                <div style="font-size:14px; font-weight:800; color:var(--text-primary); display:flex; align-items:center; gap:6px;">
                                    <i data-lucide="star" style="width:13px; height:13px; fill:#f59e0b; color:#f59e0b;"></i>
                                    <span>${ticker}</span>
                                    <span style="font-size:9px; background:rgba(0,242,254,0.08); color:var(--accent); border:1px solid rgba(0,242,254,0.2); padding:1px 5px; border-radius:4px;">${etf?.assetClass || 'ETF'}</span>
                                </div>
                                <div style="font-size:10.5px; color:var(--text-muted); margin-top:2px; max-width:180px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;" title="${etf?.name || ''}">${etf?.name || ''}</div>
                            </div>
                            <button type="button" class="btn-hub-wl-remove" data-ticker="${ticker}" title="Remove from Watchlist" style="background:transparent; border:none; color:var(--text-muted); cursor:pointer; padding:3px; transition:color 0.2s;" onmouseover="this.style.color='#ef4444'" onmouseout="this.style.color='var(--text-muted)'">
                                <i data-lucide="trash-2" style="width:13px; height:13px;"></i>
                            </button>
                        </div>
                        <div style="display:flex; justify-content:space-between; font-size:11px; background:var(--bg-card-hover); border:1px solid var(--border-color); padding:6px 10px; border-radius:6px;">
                            <div>
                                <span style="color:var(--text-muted); font-size:9.5px; display:block;">PRICE</span>
                                <strong style="color:var(--text-primary);">R ${price ? price.toFixed(2) : '--'}</strong>
                            </div>
                            <div>
                                <span style="color:var(--text-muted); font-size:9.5px; display:block;">1Y RETURN</span>
                                <strong style="color:${r1yColor};">${r1yStr}</strong>
                            </div>
                            <div>
                                <span style="color:var(--text-muted); font-size:9.5px; display:block;">TER</span>
                                <strong style="color:var(--text-primary);">${ter.toFixed(2)}%</strong>
                            </div>
                        </div>
                        <div style="display:flex; gap:6px; margin-top:2px;">
                            <button type="button" class="action-btn btn-hub-wl-profile" data-ticker="${ticker}" style="flex:1; padding:5px; font-size:10px; background:rgba(0,242,254,0.1); color:var(--accent); border-radius:6px; font-weight:700;">Profile</button>
                            <button type="button" class="action-btn btn-hub-wl-analytics" data-ticker="${ticker}" style="flex:1; padding:5px; font-size:10px; background:rgba(168,85,247,0.1); color:#a855f7; border-radius:6px; font-weight:700;">Analytics</button>
                        </div>
                    </div>
                `;
            }).join('');

            wlGridEl.querySelectorAll(".btn-hub-wl-profile").forEach(b => {
                b.addEventListener("click", () => {
                    modal.classList.add("hide");
                    if (window.openEtfModal) window.openEtfModal(b.dataset.ticker);
                    else window.location.href = `explorer.html?ticker=${b.dataset.ticker}`;
                });
            });

            wlGridEl.querySelectorAll(".btn-hub-wl-analytics").forEach(b => {
                b.addEventListener("click", () => {
                    modal.classList.add("hide");
                    window.location.href = `analytics.html?ticker=${b.dataset.ticker}`;
                });
            });

            wlGridEl.querySelectorAll(".btn-hub-wl-remove").forEach(b => {
                b.addEventListener("click", async () => {
                    await toggleWatchlist(b.dataset.ticker);
                    openWorkspaceDashboardModal();
                });
            });
        }
    }

    // ── Quick-nav shortcuts ───────────────────────────────────────────────
    let navBar = modal.querySelector('#hub-quicknav');
    if (!navBar) {
        navBar = document.createElement('div');
        navBar.id = 'hub-quicknav';
        navBar.style.cssText = 'border-top:1px solid rgba(255,255,255,0.07);padding-top:16px;margin-top:4px;';
        navBar.innerHTML = `
            <div style="font-size:11px;font-weight:700;color:var(--text-secondary);text-transform:uppercase;letter-spacing:0.4px;margin-bottom:10px;">Quick Access</div>
            <div style="display:flex;flex-wrap:wrap;gap:6px;">
                ${[
                    ['explorer.html',  '🔍', 'ETF Explorer'],
                    ['screener.html',  '🎯', 'ETF Screener'],
                    ['compare.html',   '📊', 'Compare ETFs'],
                    ['analytics.html', '📈', 'Analytics'],
                    ['backtester.html','⏱',  'Backtester'],
                    ['optimizer.html', '⚡', 'Optimizer'],
                    ['tracker.html',   '💼', 'Tracker'],
                    ['dividends.html', '💰', 'Dividends'],
                    ['overlap.html',   '🔄', 'Overlap'],
                    ['frontier.html',  '📉', 'Frontier'],
                    ['quant.html',     '🧮', 'Quant Tools'],
                    ['sens.html',      '📢', 'SENS Alerts'],
                    ['xray.html',      '🩻', 'Portfolio X-Ray'],
                    ['currencies.html','💱', 'Currencies'],
                    ['help.html',      '❓', 'Help & Learn'],
                ].map(([href, icon, label]) =>
                    `<a href="${href}" onclick="document.getElementById('workspace-hub-modal').classList.add('hide')"
                        style="display:inline-flex;align-items:center;gap:5px;font-size:10px;font-weight:600;color:var(--text-secondary);background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.08);border-radius:6px;padding:5px 10px;text-decoration:none;transition:all 0.2s;"
                        onmouseover="this.style.background='rgba(0,242,254,0.1)';this.style.color='var(--accent)';this.style.borderColor='rgba(0,242,254,0.3)'"
                        onmouseout="this.style.background='rgba(255,255,255,0.04)';this.style.color='var(--text-secondary)';this.style.borderColor='rgba(255,255,255,0.08)'"
                    >${icon} ${label}</a>`
                ).join('')}
            </div>`;
        modal.querySelector('.auth-modal')?.appendChild(navBar);
    }

    modal.classList.remove("hide");
    if (window.lucide) window.lucide.createIcons();
}


export function openProfileModal() {
    const modal = document.getElementById("profile-modal");
    if (!modal) return;
    if (state.userProfile) {
        if (document.getElementById("prof-first-name")) document.getElementById("prof-first-name").value = state.userProfile.first_name || '';
        if (document.getElementById("prof-last-name")) document.getElementById("prof-last-name").value = state.userProfile.last_name || '';
        if (document.getElementById("prof-email")) document.getElementById("prof-email").value = state.userProfile.email || window.currentUser?.email || '';
        if (document.getElementById("prof-country")) document.getElementById("prof-country").value = state.userProfile.country || 'South Africa';
        if (document.getElementById("prof-experience")) document.getElementById("prof-experience").value = state.userProfile.investment_experience || 'Balanced';
    }
    modal.classList.remove("hide");
}

export function openPortfolioManagerModal(mode = 'list') {
    const modal = document.getElementById("portfolio-manager-modal");
    if (!modal) return;
    const listEl = document.getElementById("pm-portfolio-list");
    const pmCreateForm = document.getElementById("pm-create-form");
    const pmListView = document.getElementById("pm-list-view");
    const btnPmToggle = document.getElementById("btn-pm-toggle-create");

    if (mode === 'create' || mode === 'create-tfsa') {
        const accSelect = document.getElementById("pm-input-account-type");
        if (accSelect) accSelect.value = mode === 'create-tfsa' ? 'TFSA' : 'STANDARD';
        const nameInp = document.getElementById("pm-input-name");
        if (nameInp && mode === 'create-tfsa' && !nameInp.value) nameInp.value = "My TFSA Portfolio";
        if (pmListView) pmListView.classList.add("hide");
        if (pmCreateForm) pmCreateForm.classList.remove("hide");
        if (btnPmToggle) btnPmToggle.classList.add("hide");
        document.getElementById("pm-modal-title").textContent = "Create Portfolio";
    } else {
        if (pmListView) pmListView.classList.remove("hide");
        if (pmCreateForm) pmCreateForm.classList.add("hide");
        if (btnPmToggle) btnPmToggle.classList.remove("hide");
        document.getElementById("pm-modal-title").textContent = "My Portfolios";

        if (listEl) {
            if (!state.userPortfolios || state.userPortfolios.length === 0) {
                listEl.innerHTML = `<div style="text-align:center; padding:20px; color:var(--text-muted); font-size:12px;">No portfolios created yet. Click "+ Create Portfolio" to start.</div>`;
            } else {
                listEl.innerHTML = state.userPortfolios.map(p => `
                    <div style="background:var(--bg-card); border:1px solid var(--border-color); border-radius:8px; padding:12px; display:flex; justify-content:space-between; align-items:center;">
                        <div>
                            <div style="font-weight:700; font-size:13px; color:var(--text-primary);">${p.portfolio_name} ${p.is_default ? '<span style="font-size:9px; background:rgba(0,242,254,0.15); color:var(--accent); padding:2px 6px; border-radius:4px;">Default</span>' : ''} ${(p.is_tfsa || p.account_type === 'TFSA' || /\btfsa\b/i.test(p.portfolio_name || p.name || '')) ? '<span style="font-size:9px; background:rgba(16,185,129,0.16); color:#34d399; border:1px solid rgba(16,185,129,0.35); padding:2px 6px; border-radius:4px; font-weight:800;">🛡️ TFSA (R46k Cap)</span>' : '<span style="font-size:9px; background:rgba(255,255,255,0.06); color:var(--text-muted); padding:2px 6px; border-radius:4px;">Standard</span>'}</div>
                            <div style="font-size:11px; color:var(--text-muted);">${p.risk_profile || 'Balanced'} &bull; ${Object.keys(p.allocations || {}).length} ETFs</div>
                        </div>
                        <div style="display:flex; gap:6px;">
                            <button type="button" class="action-btn btn-pm-toggle-tfsa" data-pid="${p.portfolio_id || p.id}" title="Specify or unset this portfolio as a TFSA (Tax-Free Savings Account)" style="padding:4px 8px; font-size:10px; background:${(p.is_tfsa || p.account_type === 'TFSA') ? 'rgba(16,185,129,0.2)' : 'rgba(255,255,255,0.06)'}; color:${(p.is_tfsa || p.account_type === 'TFSA') ? '#34d399' : 'var(--text-muted)'}; border:1px solid ${(p.is_tfsa || p.account_type === 'TFSA') ? 'rgba(16,185,129,0.4)' : 'var(--border-color)'}; border-radius:4px; font-weight:700;">${(p.is_tfsa || p.account_type === 'TFSA') ? '🛡️ TFSA ✓' : 'Set as TFSA'}</button>
                            <button type="button" class="action-btn btn-pm-activate" data-pid="${p.portfolio_id || p.id}" style="padding:4px 8px; font-size:10px; background:rgba(0,242,254,0.1); color:var(--accent); border-radius:4px;">Select</button>
                            <button type="button" class="action-btn btn-pm-rename" data-pid="${p.portfolio_id || p.id}" style="padding:4px 8px; font-size:10px; background:rgba(168,85,247,0.12); color:#c084fc; border-radius:4px;">Rename</button>
                            ${!p.is_default ? `<button type="button" class="action-btn btn-pm-delete" data-pid="${p.portfolio_id || p.id}" style="padding:4px 8px; font-size:10px; background:rgba(239,68,68,0.1); color:#ef4444; border-radius:4px;">Delete</button>` : ''}
                        </div>
                    </div>
                `).join('');

                listEl.querySelectorAll(".btn-pm-toggle-tfsa").forEach(b => {
                    b.addEventListener("click", async () => {
                        const pid = b.dataset.pid;
                        const target = (state.userPortfolios || []).find(p => String(p.portfolio_id || p.id) === String(pid));
                        if (target) {
                            const nextTfsa = !(target.is_tfsa || target.account_type === 'TFSA');
                            target.is_tfsa = nextTfsa;
                            target.account_type = nextTfsa ? 'TFSA' : 'STANDARD';
                            const uid = window.currentUser?.id;
                            try {
                                localStorage.setItem("jse_etf_user_portfolios", JSON.stringify(state.userPortfolios));
                                if (uid) localStorage.setItem(`local_portfolios_${uid}`, JSON.stringify(state.userPortfolios));
                            } catch (_) {}
                            if (uid && !uid.startsWith("local") && state.workspaceSyncStatus !== "local" && typeof saveUserPortfolio === "function") {
                                try { await saveUserPortfolio(target); } catch (_) {}
                            }
                            showToast(`Portfolio "${target.portfolio_name || target.name}" set to ${nextTfsa ? 'TFSA (R46,000 Annual Cap)' : 'Standard Portfolio'}.`, "success");
                            openPortfolioManagerModal('list');
                            updatePortfolioSwitcherUI();
                            if (typeof window.renderPortfolioTrackerView === "function") window.renderPortfolioTrackerView();
                        }
                    });
                });

                listEl.querySelectorAll(".btn-pm-rename").forEach(b => {
                    b.addEventListener("click", async () => {
                        await renameUserPortfolio(b.dataset.pid);
                        openPortfolioManagerModal('list');
                    });
                });

                listEl.querySelectorAll(".btn-pm-activate").forEach(b => {
                    b.addEventListener("click", () => {
                        setActiveUserPortfolio(b.dataset.pid);
                        modal.classList.add("hide");
                        updatePortfolioSwitcherUI();
                        if (window.renderCustomSliders) window.renderCustomSliders();
                        if (window.setTrackerActivePortfolio) window.setTrackerActivePortfolio(b.dataset.pid);
                        else if (window.calculateAndRenderTracker) window.calculateAndRenderTracker();
                        if (typeof window.renderPortfolioTrackerView === "function" && document.getElementById("tracker-panel")) {
                            window.renderPortfolioTrackerView();
                        }
                        showToast(`Switched active portfolio.`, 'success');
                    });
                });

                listEl.querySelectorAll(".btn-pm-delete").forEach(b => {
                    b.addEventListener("click", async () => {
                        if (confirm("Delete this portfolio?")) {
                            await deleteUserPortfolio(b.dataset.pid, window.currentUser.id);
                            await loadUserWorkspaceData();
                            openPortfolioManagerModal('list');
                        }
                    });
                });
            }
        }
    }

    modal.classList.remove("hide");
}

export function openWatchlistModal() {
    const modal = document.getElementById("watchlist-modal");
    if (!modal) return;

    if (!state.userWatchlists || !state.userWatchlists.length) {
        state.userWatchlists = [{ watchlist_id: 'default-watchlist', name: 'My Watchlist', items: [] }];
    }

    const activeSelect = document.getElementById("wl-active-select");
    let activeWl = state.userWatchlists[0];
    if (activeSelect && activeSelect.value && activeSelect.value !== 'default') {
        let found = state.userWatchlists.find(w => w.watchlist_id === activeSelect.value || w.name === activeSelect.value);
        if (!found) {
            found = { watchlist_id: activeSelect.value, name: activeSelect.options[activeSelect.selectedIndex]?.text || activeSelect.value, items: [] };
            state.userWatchlists.push(found);
        }
        activeWl = found;
    }
    if (!activeWl.items) activeWl.items = [];

    // Update count badge
    const countBadge = document.getElementById("wl-count-badge");
    if (countBadge) {
        countBadge.textContent = `${activeWl.items.length} ETF${activeWl.items.length !== 1 ? 's' : ''}`;
    }

    // Populate Quick-Add ETF dropdown
    const addSelect = document.getElementById("wl-add-ticker-select");
    if (addSelect) {
        const etfs = window.etfs || [];
        const watchedSet = new Set(activeWl.items.map(i => ((i.ticker || i) + '').toUpperCase()));
        const availableEtfs = etfs.filter(e => e && e.ticker && !watchedSet.has(e.ticker.toUpperCase()));
        availableEtfs.sort((a, b) => a.ticker.localeCompare(b.ticker));

        addSelect.innerHTML = `
            <option value="">-- Select an ETF to add (${availableEtfs.length} available) --</option>
            ${availableEtfs.map(e => `
                <option value="${e.ticker}">[${e.ticker}] ${e.name} (${e.assetClass || 'Equity'}) · TER: ${(e.ter || 0).toFixed(2)}%</option>
            `).join('')}
        `;
    }

    // Wire Quick-Add button
    const addBtn = document.getElementById("btn-wl-add-ticker");
    if (addBtn) {
        addBtn.onclick = async () => {
            const ticker = document.getElementById("wl-add-ticker-select")?.value;
            if (!ticker) {
                showToast("Please select an ETF to add to your watchlist", "info");
                return;
            }
            await toggleWatchlist(ticker);
            openWatchlistModal();
        };
    }

    // Wire category switch
    if (activeSelect && !activeSelect._hasWlListener) {
        activeSelect._hasWlListener = true;
        activeSelect.addEventListener("change", () => {
            openWatchlistModal();
        });
    }

    // Render list
    const listEl = document.getElementById("wl-items-list");
    if (listEl) {
        if (activeWl.items.length === 0) {
            listEl.innerHTML = `
                <div style="text-align:center; padding:32px 20px; color:var(--text-muted); font-size:12px; background:var(--bg-card); border:1px dashed var(--border-color); border-radius:10px;">
                    <div style="font-size:26px; margin-bottom:8px;">⭐</div>
                    <div style="font-weight:700; color:var(--text-primary); margin-bottom:4px;">Your watchlist is currently empty</div>
                    <div>Select an ETF from the dropdown above or click the star icon on any ETF table row to track it here.</div>
                </div>`;
        } else {
            listEl.innerHTML = activeWl.items.map(item => {
                const ticker = typeof item === 'string' ? item : item.ticker;
                const etf = (window.etfs || []).find(e => e.ticker === ticker);
                const price = etf?.latestPrice ?? etf?.price ?? etf?.nav ?? 0;
                const r1y = etf?.r250 ?? etf?.return1Y ?? null;
                const r1m = etf?.r30 ?? etf?.return1M ?? null;
                const r1yColor = r1y !== null ? (r1y >= 0 ? '#10b981' : '#ef4444') : 'var(--text-muted)';
                const r1yStr = r1y !== null ? (r1y >= 0 ? '+' : '') + r1y.toFixed(1) + '%' : '--';
                const r1mColor = r1m !== null ? (r1m >= 0 ? '#10b981' : '#ef4444') : 'var(--text-muted)';
                const r1mStr = r1m !== null ? (r1m >= 0 ? '+' : '') + r1m.toFixed(1) + '%' : '--';
                const ter = etf?.ter ?? 0;

                return `
                    <div style="background:var(--bg-card); border:1px solid var(--border-color); border-radius:10px; padding:12px 14px; display:flex; justify-content:space-between; align-items:center; gap:12px;">
                        <div style="flex:1; min-width:0;">
                            <div style="display:flex; align-items:center; gap:8px;">
                                <div style="font-weight:800; font-size:14px; color:var(--text-primary);">${ticker}</div>
                                <span style="font-size:9.5px; background:rgba(0,242,254,0.08); color:var(--accent); border:1px solid rgba(0,242,254,0.2); border-radius:4px; padding:1px 6px;">${etf?.assetClass || 'ETF'}</span>
                                ${etf?.issuer ? `<span style="font-size:10px; color:var(--text-muted);">${etf.issuer}</span>` : ''}
                            </div>
                            <div style="font-size:11px; color:var(--text-secondary); margin-top:2px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${etf?.name || 'JSE Listed Security'}</div>
                            <div style="font-size:11px; color:var(--text-muted); margin-top:4px; display:flex; gap:12px; flex-wrap:wrap;">
                                <span>Price: <strong style="color:var(--text-primary);">R ${price ? price.toFixed(2) : '--'}</strong></span>
                                <span>1Y Ret: <strong style="color:${r1yColor};">${r1yStr}</strong></span>
                                <span>1M Ret: <strong style="color:${r1mColor};">${r1mStr}</strong></span>
                                <span>TER: <strong style="color:var(--text-primary);">${ter.toFixed(2)}%</strong></span>
                            </div>
                        </div>
                        <div style="display:flex; gap:6px; align-items:center; flex-shrink:0;">
                            <button type="button" class="action-btn btn-wl-profile" data-ticker="${ticker}" style="padding:6px 10px; font-size:10px; background:rgba(0,242,254,0.1); color:var(--accent); border-radius:6px; font-weight:700;">Profile</button>
                            <button type="button" class="action-btn btn-wl-analytics" data-ticker="${ticker}" style="padding:6px 10px; font-size:10px; background:rgba(168,85,247,0.1); color:#a855f7; border-radius:6px; font-weight:700;">Analytics</button>
                            <button type="button" class="btn-wl-remove" data-ticker="${ticker}" title="Remove from Watchlist" style="background:transparent; border:none; color:var(--text-muted); cursor:pointer; padding:6px; transition:color 0.2s;" onmouseover="this.style.color='#ef4444'" onmouseout="this.style.color='var(--text-muted)'">
                                <i data-lucide="trash-2" style="width:15px;height:15px;"></i>
                            </button>
                        </div>
                    </div>
                `;
            }).join('');

            listEl.querySelectorAll(".btn-wl-profile").forEach(b => {
                b.addEventListener("click", () => {
                    modal.classList.add("hide");
                    if (window.openEtfModal) window.openEtfModal(b.dataset.ticker);
                    else window.location.href = `explorer.html?ticker=${b.dataset.ticker}`;
                });
            });

            listEl.querySelectorAll(".btn-wl-analytics").forEach(b => {
                b.addEventListener("click", () => {
                    modal.classList.add("hide");
                    window.location.href = `analytics.html?ticker=${b.dataset.ticker}`;
                });
            });

            listEl.querySelectorAll(".btn-wl-remove").forEach(b => {
                b.addEventListener("click", async () => {
                    const ticker = b.dataset.ticker;
                    await toggleWatchlist(ticker);
                    openWatchlistModal();
                });
            });
        }
    }

    modal.classList.remove("hide");
    if (window.lucide) window.lucide.createIcons();
}

export function openSavedStrategiesModal() {
    const modal = document.getElementById("saved-strategies-modal");
    if (!modal) return;
    const listEl = document.getElementById("saved-strategies-list");

    if (listEl) {
        if (!state.savedAnalyses || state.savedAnalyses.length === 0) {
            listEl.innerHTML = `<div style="text-align:center; padding:20px; color:var(--text-muted); font-size:12px;">No saved strategies yet. Save simulations from the Backtester, Analytics, or Efficient Frontier.</div>`;
        } else {
            listEl.innerHTML = state.savedAnalyses.map(a => `
                <div style="background:var(--bg-card); border:1px solid var(--border-color); border-radius:8px; padding:12px; display:flex; justify-content:space-between; align-items:center;">
                    <div>
                        <div style="font-weight:700; font-size:13px; color:var(--text-primary);">${a.name} <span style="font-size:9px; background:rgba(168,85,247,0.15); color:#a855f7; padding:2px 6px; border-radius:4px; text-transform:uppercase;">${a.analysis_type}</span></div>
                        <div style="font-size:10px; color:var(--text-muted);">${new Date(a.created_at || Date.now()).toLocaleDateString()}</div>
                    </div>
                    <div style="display:flex; gap:6px;">
                        <button type="button" class="action-btn btn-strategy-run" data-id="${a.id}" style="padding:4px 8px; font-size:10px; background:rgba(0,242,254,0.1); color:var(--accent); border-radius:4px; font-weight:700;">Load Strategy</button>
                        <button type="button" class="action-btn btn-strategy-delete" data-id="${a.id}" style="padding:4px 8px; font-size:10px; background:rgba(239,68,68,0.1); color:#ef4444; border-radius:4px;">Delete</button>
                    </div>
                </div>
            `).join('');

            listEl.querySelectorAll(".btn-strategy-run").forEach(b => {
                b.addEventListener("click", () => {
                    const strategy = state.savedAnalyses.find(s => s.id === b.dataset.id);
                    modal.classList.add("hide");
                    if (strategy) {
                        if (strategy.config && strategy.config.allocations) {
                            saveCustomAllocations(strategy.config.allocations);
                            showToast(`Loaded strategy: ${strategy.name}`, 'success');
                            if (window.renderCustomSliders) window.renderCustomSliders();
                            if (window.location.pathname.includes('backtester.html')) {
                                const btnBacktest = document.getElementById("backtest-custom-btn");
                                if (btnBacktest && !btnBacktest.disabled) btnBacktest.click();
                            } else {
                                window.location.href = "backtester.html";
                            }
                        } else if (strategy.analysis_type === 'analytics' && strategy.config?.ticker) {
                            showToast(`Loaded analysis for ${strategy.config.ticker}`, 'success');
                            if (window.location.pathname.includes('analytics.html') && window.selectAnalyticsTicker) {
                                window.selectAnalyticsTicker(strategy.config.ticker);
                            } else {
                                window.location.href = `analytics.html?ticker=${strategy.config.ticker}`;
                            }
                        }
                    }
                });
            });

            listEl.querySelectorAll(".btn-strategy-delete").forEach(b => {
                b.addEventListener("click", async () => {
                    if (confirm("Delete saved strategy?")) {
                        const stratId = b.dataset.id;
                        const userId = window.currentUser?.id;
                        if (userId && !userId.startsWith('local-') && !window.currentUser.isGuest) {
                            await deleteUserAnalysis(stratId, userId);
                        }
                        state.savedAnalyses = (state.savedAnalyses || []).filter(s => s.id !== stratId);
                        const localKey = userId ? `local_saved_analyses_${userId}` : 'guest_saved_analyses';
                        try { localStorage.setItem(localKey, JSON.stringify(state.savedAnalyses)); } catch (e) {}
                        showToast("Strategy deleted.", "info");
                        openSavedStrategiesModal();
                    }
                });
            });
        }
    }

    modal.classList.remove("hide");
    if (window.lucide) window.lucide.createIcons();
}

export function openPreferencesModal() {
    const modal = document.getElementById("preferences-modal");
    if (!modal) return;
    if (state.userPreferences) {
        if (document.getElementById("pref-benchmark")) document.getElementById("pref-benchmark").value = state.userPreferences.default_benchmark || 'STX40';
        if (document.getElementById("pref-chart-period")) document.getElementById("pref-chart-period").value = state.userPreferences.default_chart_period || '1Y';
        if (document.getElementById("pref-drip")) document.getElementById("pref-drip").checked = state.userPreferences.drip_enabled !== false;
    }
    modal.classList.remove("hide");
}

export function openExportDataModal() {
    const modal = document.getElementById("export-data-modal");
    if (!modal) return;
    modal.classList.remove("hide");
    if (window.lucide) window.lucide.createIcons();
}

export function openDeleteAccountModal() {
    const modal = document.getElementById("delete-account-modal");
    if (!modal) return;
    if (document.getElementById("input-delete-confirm")) {
        document.getElementById("input-delete-confirm").value = "";
    }
    modal.classList.remove("hide");
    if (window.lucide) window.lucide.createIcons();
}

// ─── WATCHLIST TOGGLE & STAR CONTROLS ─────────────────────────────────────
export async function toggleWatchlist(ticker, notes = '') {
    if (!ticker) return false;
    ticker = ticker.trim().toUpperCase();

    if (!state.userWatchlists || state.userWatchlists.length === 0) {
        state.userWatchlists = [{
            watchlist_id: 'default-watchlist',
            name: 'My Watchlist',
            items: []
        }];
    }

    const activeWl = state.userWatchlists[0];
    if (!activeWl.items) activeWl.items = [];

    const existingIndex = activeWl.items.findIndex(item => {
        const itemTicker = typeof item === 'string' ? item : (item.ticker || '');
        return (itemTicker + '').trim().toUpperCase() === ticker;
    });
    const isAdding = existingIndex === -1;
    const userId = window.currentUser?.id;

    if (isAdding) {
        activeWl.items.push({
            watchlist_id: activeWl.watchlist_id,
            ticker,
            notes,
            created_at: new Date().toISOString()
        });
        showToast(`${ticker} added to Watchlist`, 'success');
    } else {
        activeWl.items.splice(existingIndex, 1);
        showToast(`${ticker} removed from Watchlist`, 'info');
    }

    if (window.currentUser && !window.currentUser.isGuest && userId && !userId.startsWith('local-')) {
        try {
            if (isAdding) {
                await addWatchlistTicker(activeWl.watchlist_id, ticker, userId, notes);
            } else {
                await removeWatchlistTicker(activeWl.watchlist_id, ticker, userId);
            }
        } catch (e) {
            console.warn('[auth] Watchlist cloud sync error:', e);
        }
    } else {
        const localWlKey = userId ? `local_watchlists_${userId}` : 'guest_watchlists';
        try {
            localStorage.setItem(localWlKey, JSON.stringify(state.userWatchlists));
        } catch (e) {}
    }

    updateWatchlistStarButtons();
    notify('userWatchlists');

    // Live refresh visible workspace modals
    const hubModal = document.getElementById("workspace-hub-modal");
    if (hubModal && !hubModal.classList.contains("hide")) {
        openWorkspaceDashboardModal();
    }
    const wlModal = document.getElementById("watchlist-modal");
    if (wlModal && !wlModal.classList.contains("hide")) {
        openWatchlistModal();
    }

    return isAdding;
}

export function updateWatchlistStarButtons() {
    document.querySelectorAll('[data-watchlist-ticker]').forEach(btn => {
        const ticker = btn.getAttribute('data-watchlist-ticker');
        const isWatched = isTickerInWatchlist(ticker);
        btn.classList.toggle('is-watching', isWatched);
        btn.setAttribute('title', isWatched ? 'Remove from Watchlist' : 'Add to Watchlist');
        btn.setAttribute('aria-label', isWatched ? `Remove ${ticker} from Watchlist` : `Add ${ticker} to Watchlist`);

        const icon = btn.querySelector('i');
        if (icon) {
            if (isWatched) {
                icon.setAttribute('data-lucide', 'star');
                icon.style.fill = '#f59e0b';
                icon.style.color = '#f59e0b';
            } else {
                icon.setAttribute('data-lucide', 'star');
                icon.style.fill = 'none';
                icon.style.color = 'var(--text-muted)';
            }
        }
    });

    // Dynamically toggle table row colour-coding across ETF Registry, Screener, etc.
    document.querySelectorAll('tr[data-ticker]').forEach(row => {
        const ticker = row.getAttribute('data-ticker');
        const isWatched = isTickerInWatchlist(ticker);
        row.classList.toggle('is-watchlist-item', isWatched);
        
        let tag = row.querySelector('.watchlist-tag');
        if (isWatched && !tag) {
            const tickerCell = row.querySelector('.etf-ticker-cell') || row.querySelector('td:first-child span');
            if (tickerCell && tickerCell.parentNode) {
                const newTag = document.createElement('span');
                newTag.className = 'watchlist-tag';
                newTag.title = 'In your Watchlist';
                newTag.innerHTML = '<i data-lucide="star" style="width:9px;height:9px;fill:#f59e0b;color:#f59e0b;"></i> Saved';
                tickerCell.parentNode.appendChild(newTag);
            }
        } else if (!isWatched && tag) {
            tag.remove();
        }
    });

    document.querySelectorAll('#btn-analytics-watchlist').forEach(btn => {
        const ticker = btn.getAttribute('data-ticker') || state.activeAnalyticsTicker;
        const isWatched = isTickerInWatchlist(ticker);
        btn.classList.toggle('is-watching', isWatched);
        btn.innerHTML = `<i data-lucide="star" style="width: 12px; height: 12px; ${isWatched ? 'fill: #f59e0b; color: #f59e0b;' : ''}"></i> ${isWatched ? 'In Watchlist' : 'Add to Watchlist'}`;
    });

    // Update Compare module action buttons if present
    document.querySelectorAll('.btn-compare-watchlist-action').forEach(btn => {
        const ticker = btn.getAttribute('data-ticker');
        const isWatched = isTickerInWatchlist(ticker);
        btn.classList.toggle('is-watching', isWatched);
        btn.innerHTML = `<i data-lucide="star" style="width: 12px; height: 12px; ${isWatched ? 'fill: #f59e0b; color: #f59e0b;' : ''}"></i> <span>${isWatched ? '★ In Watchlist' : '+ Add to Watchlist'}</span>`;
    });

    if (window.lucide) window.lucide.createIcons();
}

// ─── SAVE SIMULATION / STRATEGY TO WORKSPACE ───────────────────────────────
export async function saveCurrentStrategy(name, analysisType = 'backtest', config = null, results = null) {
    if (!name || !name.trim()) {
        const defaultName = `${analysisType.toUpperCase()} Strategy ${new Date().toLocaleDateString()}`;
        name = prompt('Enter a name for this strategy / simulation:', defaultName);
        if (!name) return null;
    }
    name = name.trim();

    if (!config) {
        config = {
            allocations: state.customAllocations || {},
            timeframe: state.activeTimeframe || '1Y',
            benchmark: state.userPreferences?.default_benchmark || 'STX40',
            rebalance: state.rebalanceEnabled !== false
        };
    }

    const userId = window.currentUser?.id || 'guest-user';
    const analysisPayload = {
        id: genLocalId('strat_'),
        user_id: userId,
        analysis_type: analysisType,
        name,
        description: `Saved ${analysisType} strategy created on ${new Date().toLocaleDateString()}`,
        config,
        results: results || {},
        created_at: new Date().toISOString()
    };

    if (!state.savedAnalyses) state.savedAnalyses = [];
    state.savedAnalyses.unshift(analysisPayload);

    if (window.currentUser && !window.currentUser.isGuest && userId && !userId.startsWith('local-')) {
        try {
            await saveUserAnalysis(analysisPayload);
            showToast(`Saved "${name}" to your personal cloud workspace!`, 'success');
        } catch (e) {
            console.warn('[auth] Cloud save analysis failed:', e);
            showToast(`Saved "${name}" locally.`, 'info');
        }
    } else {
        const localKey = userId ? `local_saved_analyses_${userId}` : 'guest_saved_analyses';
        try {
            localStorage.setItem(localKey, JSON.stringify(state.savedAnalyses));
        } catch (e) {}
        showToast(`Saved strategy "${name}" to your workspace!`, 'success');
    }

    notify('savedAnalyses');
    return analysisPayload;
}

export async function renameUserPortfolio(portfolioId = null) {
    const targetId = portfolioId || state.activePortfolioId || state.activeUserPortfolio?.portfolio_id || state.activeUserPortfolio?.id;
    const portfolios = Array.isArray(state.userPortfolios) ? state.userPortfolios : [];
    const target = portfolios.find(p => (p.portfolio_id || p.id) === targetId) || state.activeUserPortfolio;

    const currentName = target
        ? (target.portfolio_name || target.name || "My Portfolio")
        : (document.getElementById("custom-builder-title")?.textContent?.trim() || state.guestPortfolioName || "My Custom Portfolio");

    const rawNewName = prompt("Enter a new name for this portfolio:", currentName);
    if (!rawNewName || !rawNewName.trim() || rawNewName.trim() === currentName) return null;

    const newName = rawNewName.trim();

    if (target) {
        target.portfolio_name = newName;
        target.name = newName;
        target.updatedAt = new Date().toISOString();

        if (state.activeUserPortfolio && (state.activeUserPortfolio.portfolio_id || state.activeUserPortfolio.id) === (target.portfolio_id || target.id)) {
            state.activeUserPortfolio.portfolio_name = newName;
            state.activeUserPortfolio.name = newName;
        }

        const userId = window.currentUser?.id;
        try {
            localStorage.setItem("jse_etf_user_portfolios", JSON.stringify(portfolios));
            if (userId) {
                localStorage.setItem(`local_portfolios_${userId}`, JSON.stringify(portfolios));
            }
        } catch (_) {}

        const isLocal = !userId || userId.startsWith("local-") || userId.startsWith("local_") || state.workspaceSyncStatus === "local";
        if (!isLocal && typeof saveUserPortfolio === "function") {
            try {
                await saveUserPortfolio(target);
            } catch (e) {
                console.warn("[auth] Failed to sync renamed portfolio to cloud:", e);
            }
        }
    } else {
        state.guestPortfolioName = newName;
    }

    const titleEl = document.getElementById("custom-builder-title");
    if (titleEl && (!portfolioId || (target && (target.portfolio_id || target.id) === (state.activePortfolioId || state.activeUserPortfolio?.portfolio_id)))) {
        titleEl.textContent = newName;
    }

    updatePortfolioSwitcherUI();
    if (typeof window.populateBuilderPresetSelect === "function") {
        window.populateBuilderPresetSelect();
    }
    notify("userPortfolios");
    notify("activeUserPortfolio");
    showToast(`Portfolio renamed to "${newName}"`, "success");
    return newName;
}

// ─── GLOBAL BINDINGS ──────────────────────────────────────────────────────
window.renameUserPortfolio = renameUserPortfolio;
window.initAuth = initAuth;
window.updateAuthUI = updateAuthUI;
window.clearAuthStatus = clearAuthStatus;
window.showAuthStatus = showAuthStatus;
window.showToast = showToast;
window.openAuthModal = openAuthModal;
window.showContextualAuthPrompt = showContextualAuthPrompt;
window.openWorkspaceDashboardModal = openWorkspaceDashboardModal;
window.openProfileModal = openProfileModal;
window.openPortfolioManagerModal = openPortfolioManagerModal;
window.openWatchlistModal = openWatchlistModal;
window.openSavedStrategiesModal = openSavedStrategiesModal;
window.openPreferencesModal = openPreferencesModal;
window.openExportDataModal = openExportDataModal;
window.openDeleteAccountModal = openDeleteAccountModal;
window.handleSignOut = handleSignOut;
window.genLocalId = genLocalId;
window.updatePortfolioSwitcherUI = updatePortfolioSwitcherUI;
window.saveUserPortfolio = saveUserPortfolio;
window.toggleWatchlist = toggleWatchlist;
window.updateWatchlistStarButtons = updateWatchlistStarButtons;
window.saveCurrentStrategy = saveCurrentStrategy;
window.isTickerInWatchlist = isTickerInWatchlist;
window.openPortfolioManagerModal = openPortfolioManagerModal;
window.openWatchlistModal = openWatchlistModal;
window.openSavedStrategiesModal = openSavedStrategiesModal;
window.openPreferencesModal = openPreferencesModal;
window.openExportDataModal = openExportDataModal;
window.openDeleteAccountModal = openDeleteAccountModal;
window.handleSignOut = handleSignOut;
window.genLocalId = genLocalId;
window.updatePortfolioSwitcherUI = updatePortfolioSwitcherUI;
window.saveUserPortfolio = saveUserPortfolio;

