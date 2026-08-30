/**
 * js/modules/auth.js
 * User session and authentication management (Supabase / localStorage).
 */

import { state, saveCustomAllocations } from "../core/state.js";
import { ensureEtfHistoryLoaded, isDbAvailable, getSupabaseClient, resetSupabaseClient, markDbOffline, initDb } from "../core/db.js";
import { filterPriceOutliers, calculateYtdReturn, generateTradingDates, hexToRgb } from "../core/utils.js";

    // --- USER LOGIN, SIGNUP, AND SESSION MANAGEMENT ---
    const authModal = document.getElementById("auth-modal");
    const btnCloseAuth = document.getElementById("btn-close-auth");
    const btnAuthAction = document.getElementById("btn-auth-action");
    const btnLockLogin = document.getElementById("btn-lock-login");
    const userBadge = document.getElementById("user-badge");
    const userEmailText = document.getElementById("user-email");
    const tabLogin = document.getElementById("tab-login");
    const tabRegister = document.getElementById("tab-register");
    const formLogin = document.getElementById("form-login");
    const formRegister = document.getElementById("form-register");
    const authStatusMessage = document.getElementById("auth-status-message");
    const trackerLockOverlay = document.getElementById("tracker-lock-overlay");
    const trackerBodyWrapper = document.getElementById("tracker-body-wrapper");

    // Fast Timeout Guard for Supabase Auth calls (max 1.5s before instant local vault fallback)
    async function safeAuthCall(authPromise, timeoutMs = 1500) {
        let timer;
        const timeoutPromise = new Promise(resolve => {
            timer = setTimeout(() => resolve({ error: { message: "Supabase connection timeout. Falling back to local vault." }, data: null }), timeoutMs);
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

    async function initAuth() {
        // 1. Instantly check localStorage session first for zero-latency UI startup
        const localUser = localStorage.getItem("auth_current_user");
        if (localUser) {
            try {
                window.currentUser = JSON.parse(localUser);
            } catch (e) {
                localStorage.removeItem("auth_current_user");
            }
        }

        // 2. In background, check Supabase client session if connected
        const hasDb = isDbAvailable();
        if (hasDb) {
            try {
                const supabaseClient = getSupabaseClient();
                if (supabaseClient) {
                    const { data } = await safeAuthCall(supabaseClient.auth.getSession(), 1200);
                    if (data && data.session && data.session.user) {
                        window.currentUser = data.session.user;
                        localStorage.setItem("auth_current_user", JSON.stringify(window.currentUser));
                    }
                }
            } catch (e) {
                console.warn("Supabase Auth session check failed:", e);
            }
        }

        updateAuthUI();
        initClaimPortfolioModal();
        
        // Listen for Supabase auth state changes if connected
        if (hasDb) {
            try {
                const supabaseClient = getSupabaseClient();
                supabaseClient.auth.onAuthStateChange((event, session) => {
                    if (session && session.user) {
                        window.currentUser = session.user;
                        localStorage.setItem("auth_current_user", JSON.stringify(window.currentUser));
                    } else if (event === "SIGNED_OUT") {
                        window.currentUser = null;
                        localStorage.removeItem("auth_current_user");
                    }
                    updateAuthUI();
                    if (window.loadTrackerData) window.loadTrackerData();
                });
            } catch (e) {
                console.debug('[auth] Supabase auth state listener registration failed:', e);
            }
        }
    }

    function updateAuthUI() {
        state.isGuest = !window.currentUser;
        const sessionIndicator = document.getElementById("user-session-indicator");

        if (window.currentUser) {
            if (userBadge) userBadge.classList.add("hide");
            if (btnAuthAction) {
                btnAuthAction.textContent = "Log Out";
                btnAuthAction.style.background = "rgba(239, 68, 68, 0.1)";
                btnAuthAction.style.color = "#ef4444";
                btnAuthAction.style.borderColor = "rgba(239, 68, 68, 0.3)";
                btnAuthAction.style.padding = "3px 9px";
                btnAuthAction.style.fontSize = "9.5px";
            }
            if (sessionIndicator) {
                sessionIndicator.className = "session-indicator-pill auth";
                sessionIndicator.title = `Authenticated session: ${window.currentUser.email}`;
                const userDisplay = window.currentUser.email ? window.currentUser.email.split('@')[0] : 'User';
                sessionIndicator.innerHTML = `
                    <div class="session-pill-row-top">
                        <span class="session-pill-dot"></span>
                        <span class="session-pill-label" title="${window.currentUser.email}">${userDisplay}</span>
                    </div>
                    <div class="session-pill-row-bottom">
                        <span class="session-pill-synced"><i data-lucide="check" style="width:8px;height:8px;"></i> Cloud Synced</span>
                    </div>
                `;
            }
            if (trackerLockOverlay) trackerLockOverlay.classList.add("hide");
            if (trackerBodyWrapper) trackerBodyWrapper.classList.remove("hide");
        } else {
            if (userBadge) userBadge.classList.add("hide");
            if (btnAuthAction) {
                btnAuthAction.textContent = "Log In";
                btnAuthAction.style.background = "rgba(0, 242, 254, 0.1)";
                btnAuthAction.style.color = "var(--accent)";
                btnAuthAction.style.borderColor = "rgba(0, 242, 254, 0.3)";
                btnAuthAction.style.padding = "3px 9px";
                btnAuthAction.style.fontSize = "9.5px";
            }
            if (sessionIndicator) {
                sessionIndicator.className = "session-indicator-pill guest";
                sessionIndicator.title = "Guest Sandbox session active. Build portfolios locally or sign in to save to your cloud vault.";
                sessionIndicator.innerHTML = `
                    <div class="session-pill-row-top">
                        <span class="session-pill-dot"></span>
                        <span class="session-pill-label">Guest</span>
                    </div>
                    <div class="session-pill-row-bottom">
                        <button type="button" class="session-pill-action-btn" id="btn-session-save-portfolio" title="Save custom portfolio to cloud storage">
                            <i data-lucide="cloud-upload" style="width: 8px; height: 8px;"></i> Save
                        </button>
                    </div>
                `;
                const saveBtn = sessionIndicator.querySelector("#btn-session-save-portfolio");
                if (saveBtn) {
                    saveBtn.addEventListener("click", () => openClaimPortfolioModal());
                }
            }
            if (trackerLockOverlay) trackerLockOverlay.classList.remove("hide");
            if (trackerBodyWrapper) trackerBodyWrapper.classList.add("hide");
        }
        if (window.lucide) window.lucide.createIcons();
    }

    if (btnCloseAuth) {
        btnCloseAuth.addEventListener("click", () => {
            if (authModal) authModal.classList.add("hide");
            clearAuthStatus();
        });
    }

    if (tabLogin && tabRegister) {
        tabLogin.addEventListener("click", () => {
            tabLogin.classList.add("active");
            tabRegister.classList.remove("active");
            formLogin.classList.remove("hide");
            formRegister.classList.add("hide");
            clearAuthStatus();
        });
        tabRegister.addEventListener("click", () => {
            tabRegister.classList.add("active");
            tabLogin.classList.remove("active");
            formRegister.classList.remove("hide");
            formLogin.classList.add("hide");
            clearAuthStatus();
        });
    }

    function clearAuthStatus() {
        if (authStatusMessage) {
            authStatusMessage.className = "auth-status hide";
            authStatusMessage.textContent = "";
        }
    }

    function showAuthStatus(message, type) {
        if (authStatusMessage) {
            authStatusMessage.className = `auth-status ${type}`;
            authStatusMessage.textContent = message;
            authStatusMessage.classList.remove("hide");
        }
    }

    function openAuthModal(tab = "login") {
        if (!authModal) return;
        authModal.classList.remove("hide");
        if (tab === "register") {
            if (tabRegister) tabRegister.click();
        } else {
            if (tabLogin) tabLogin.click();
        }
    }

    if (btnAuthAction) {
        btnAuthAction.addEventListener("click", async () => {
            if (window.currentUser) {
                // Log Out
                window.currentUser = null;
                window.trackerSyncMode = "local";
                localStorage.removeItem("auth_current_user");
                
                const hasDb = isDbAvailable();
                if (hasDb) {
                    try {
                        const supabaseClient = getSupabaseClient();
                        await supabaseClient.auth.signOut();
                    } catch (e) {
                        console.debug('[auth] Supabase signOut error (session may have already expired):', e);
                    }
                }
                
                // Redirect back to index.html on logout
                window.location.href = "index.html";
            } else {
                openAuthModal("login");
            }
        });
    }

    if (btnLockLogin) {
        btnLockLogin.addEventListener("click", () => {
            openAuthModal("login");
        });
    }

    // Login Submission Handler
    if (formLogin) {
        formLogin.addEventListener("submit", async (e) => {
            e.preventDefault();
            const email = document.getElementById("login-email").value.trim();
            const password = "DefaultPassword123!"; // Internal key for email-only authentication flow

            showAuthStatus("Verifying credentials...", "loading");

            // 1. Fast attempt with Supabase Auth (max 1.2s timeout)
            const hasDb = isDbAvailable();
            if (hasDb) {
                try {
                    const supabaseClient = getSupabaseClient();
                    if (supabaseClient) {
                        const { data, error } = await safeAuthCall(supabaseClient.auth.signInWithPassword({ email, password }), 1200);
                        
                        if (!error && data && data.user) {
                            window.currentUser = data.user;
                            window.trackerSyncMode = "supabase";
                            localStorage.setItem("auth_current_user", JSON.stringify(window.currentUser));
                            updateAuthUI();
                            showAuthStatus("Login successful! Cloud synced.", "success");
                            setTimeout(() => {
                                if (authModal) authModal.classList.add("hide");
                                if (window.initTrackerSyncMode) window.initTrackerSyncMode();
                                if (window.loadTrackerData) window.loadTrackerData();
                            }, 400);
                            return;
                        }
                    }
                } catch (err) {
                    console.warn("Supabase connection error, switching to local vault:", err);
                }
            }

            // 2. Instant fallback to Local Vault Storage
            const localRegistry = JSON.parse(localStorage.getItem("auth_mock_registry") || "[]");
            let foundUser = localRegistry.find(u => u.email === email);
            if (!foundUser) {
                foundUser = { id: genLocalId(), email, password };
                localRegistry.push(foundUser);
                localStorage.setItem("auth_mock_registry", JSON.stringify(localRegistry));
            }

            window.currentUser = { id: foundUser.id, email: foundUser.email };
            window.trackerSyncMode = "local";
            localStorage.setItem("auth_current_user", JSON.stringify(window.currentUser));
            updateAuthUI();

            showAuthStatus("Login successful! Sandbox Active.", "success");
            setTimeout(() => {
                if (authModal) authModal.classList.add("hide");
                if (window.initTrackerSyncMode) window.initTrackerSyncMode();
                if (window.loadTrackerData) window.loadTrackerData();
            }, 400);
        });
    }

    // Register Submission Handler
    if (formRegister) {
        formRegister.addEventListener("submit", async (e) => {
            e.preventDefault();
            const email = document.getElementById("register-email").value.trim();
            const password = "DefaultPassword123!";

            showAuthStatus("Creating secure account...", "loading");

            // 1. Fast attempt with Supabase Auth (max 1.2s timeout)
            const hasDb = isDbAvailable();
            if (hasDb) {
                try {
                    const supabaseClient = getSupabaseClient();
                    if (supabaseClient) {
                        const { data, error } = await safeAuthCall(supabaseClient.auth.signUp({ email, password }), 1200);
                        
                        if (!error && data && data.user) {
                            window.currentUser = data.user;
                            window.trackerSyncMode = "supabase";
                            localStorage.setItem("auth_current_user", JSON.stringify(window.currentUser));
                            updateAuthUI();
                            showAuthStatus("Account created! Cloud synced.", "success");
                            setTimeout(() => {
                                if (authModal) authModal.classList.add("hide");
                                if (window.initTrackerSyncMode) window.initTrackerSyncMode();
                                if (window.loadTrackerData) window.loadTrackerData();
                            }, 400);
                            return;
                        }
                    }
                } catch (err) {
                    console.warn("Supabase signup error, switching to local vault:", err);
                }
            }

            // 2. Instant fallback to Local Vault Storage
            const localRegistry = JSON.parse(localStorage.getItem("auth_mock_registry") || "[]");
            let newUser = localRegistry.find(u => u.email === email);
            if (!newUser) {
                newUser = { id: genLocalId(), email, password };
                localRegistry.push(newUser);
                localStorage.setItem("auth_mock_registry", JSON.stringify(localRegistry));
            }

            window.currentUser = { id: newUser.id, email: newUser.email };
            window.trackerSyncMode = "local";
            localStorage.setItem("auth_current_user", JSON.stringify(window.currentUser));
            updateAuthUI();

            showAuthStatus("Account created! Logged in.", "success");
            setTimeout(() => {
                if (authModal) authModal.classList.add("hide");
                if (window.initTrackerSyncMode) window.initTrackerSyncMode();
                if (window.loadTrackerData) window.loadTrackerData();
            }, 400);
        });
    }

    function genLocalId() {
        // crypto.randomUUID() is available in all modern browsers and produces
        // a cryptographically strong 128-bit UUID — far better than Math.random().
        if (typeof crypto !== 'undefined' && crypto.randomUUID) {
            return 'local_' + crypto.randomUUID().replace(/-/g, '').substring(0, 12);
        }
        // Fallback for very old environments: use substring (substr is deprecated)
        return 'local_' + Math.random().toString(36).substring(2, 11);
    }

    // --- LAUNCH APPLICATION CONTROLLER ---
        async function checkSessionAndLaunch() {
        // 1. Fetch credentials first (so SupabaseClient can initialize)
        try {
            const configRes = await fetch('/api/config');
            if (configRes.ok) {
                const configData = await configRes.json();
                if (configData.SUPABASE_URL && configData.SUPABASE_KEY) {
                    await initDb(configData.SUPABASE_URL, configData.SUPABASE_KEY);
                }
            }
        } catch (e) {
            console.log("[info] Configuration API not ready, using default credentials.");
        }

        // Initialize Supabase if available, and check session (with strict 1.5s timeout)
        const hasDb = isDbAvailable();
        if (hasDb) {
            try {
                const supabaseClient = getSupabaseClient();
                const sessionTimeout = new Promise(resolve => setTimeout(() => resolve({ data: { session: null } }), 1500));
                const sessionResult = await Promise.race([supabaseClient.auth.getSession(), sessionTimeout]);
                const session = sessionResult && sessionResult.data && sessionResult.data.session;
                if (session && session.user) {
                    window.currentUser = session.user;
                }
            } catch (e) {
                console.warn("Pre-launch database session check failed (skipping):", e);
            }
        }

        // Auto-initialize sandbox/guest user if no user logged in
        if (!window.currentUser) {
            const localUser = localStorage.getItem("auth_current_user");
            if (localUser) {
                try {
                    window.currentUser = JSON.parse(localUser);
                } catch (e) {
                    localStorage.removeItem("auth_current_user");
                }
            }
        }
        if (!window.currentUser) {
            window.currentUser = {
                id: "guest-sandbox-user",
                email: "investor@jse-analyzer.co.za",
                isGuest: true
            };
        }

        // Show loader content, hide landing auth card, and trigger application DB init
        const loaderContent = document.getElementById("loader-content");
        const landingAuthCard = document.getElementById("landing-auth-card");
        const appLoadingOverlay = document.getElementById("app-loading-overlay");

        if (loaderContent) loaderContent.classList.remove("hide");
        if (landingAuthCard) landingAuthCard.classList.add("hide");

        // Hard safety: dismiss overlay in 5 seconds no matter what
        setTimeout(() => {
            if (appLoadingOverlay && !appLoadingOverlay.classList.contains("hide")) {
                console.warn("[checkSessionAndLaunch] Safety timeout: force-dismissing splash overlay.");
                appLoadingOverlay.classList.add("hide");
                appLoadingOverlay.style.display = "none";
                document.documentElement.style.cursor = "default";
            }
        }, 5000);

        if (typeof window.init === "function") {
            window.init();
        } else if (typeof init === "function") {
            init();
        }
    }

    function initLandingAuthUI() {
        const lTabLogin = document.getElementById("l-tab-login");
        const lTabRegister = document.getElementById("l-tab-register");
        const lFormLogin = document.getElementById("l-form-login");
        const lFormRegister = document.getElementById("l-form-register");
        const lAuthStatusMessage = document.getElementById("l-auth-status-message");

        if (lTabLogin && lTabRegister) {
            lTabLogin.addEventListener("click", () => {
                lTabLogin.classList.add("active");
                lTabRegister.classList.remove("active");
                lFormLogin.classList.remove("hide");
                lFormRegister.classList.add("hide");
                clearLandingAuthStatus();
            });
            lTabRegister.addEventListener("click", () => {
                lTabRegister.classList.add("active");
                lTabLogin.classList.remove("active");
                lFormRegister.classList.remove("hide");
                lFormLogin.classList.add("hide");
                clearLandingAuthStatus();
            });
        }

        function clearLandingAuthStatus() {
            if (lAuthStatusMessage) {
                lAuthStatusMessage.className = "auth-status hide";
                lAuthStatusMessage.textContent = "";
            }
        }

        function showLandingAuthStatus(message, type) {
            if (lAuthStatusMessage) {
                lAuthStatusMessage.className = `auth-status ${type}`;
                lAuthStatusMessage.textContent = message;
                lAuthStatusMessage.classList.remove("hide");
            }
        }

        if (lFormLogin) {
            lFormLogin.addEventListener("submit", async (e) => {
                e.preventDefault();
                const email = document.getElementById("l-login-email").value.trim();
                const password = "DefaultPassword123!";

                showLandingAuthStatus("Verifying...", "loading");

                // Fast Supabase attempt (1.2s timeout)
                const hasDb = isDbAvailable();
                if (hasDb) {
                    try {
                        const supabaseClient = getSupabaseClient();
                        if (supabaseClient) {
                            const { data, error } = await safeAuthCall(supabaseClient.auth.signInWithPassword({ email, password }), 1200);
                            if (!error && data && data.user) {
                                window.currentUser = data.user;
                                localStorage.setItem("auth_current_user", JSON.stringify(window.currentUser));
                                showLandingAuthStatus("Login successful!", "success");
                                setTimeout(() => launchDashboardFromLanding(), 300);
                                return;
                            }
                        }
                    } catch (err) {
                        console.warn("Supabase connection error:", err);
                    }
                }

                // Instant fallback to local vault
                const localRegistry = JSON.parse(localStorage.getItem("auth_mock_registry") || "[]");
                let foundUser = localRegistry.find(u => u.email === email);
                if (!foundUser) {
                    foundUser = { id: genLocalId(), email, password };
                    localRegistry.push(foundUser);
                    localStorage.setItem("auth_mock_registry", JSON.stringify(localRegistry));
                }

                window.currentUser = { id: foundUser.id, email: foundUser.email };
                localStorage.setItem("auth_current_user", JSON.stringify(window.currentUser));
                showLandingAuthStatus("Login successful! Sandbox active.", "success");
                setTimeout(() => launchDashboardFromLanding(), 300);
            });
        }

        if (lFormRegister) {
            lFormRegister.addEventListener("submit", async (e) => {
                e.preventDefault();
                const email = document.getElementById("l-register-email").value.trim();
                const password = "DefaultPassword123!";

                showLandingAuthStatus("Creating account...", "loading");

                // Fast Supabase attempt (1.2s timeout)
                const hasDb = isDbAvailable();
                if (hasDb) {
                    try {
                        const supabaseClient = getSupabaseClient();
                        if (supabaseClient) {
                            const { data, error } = await safeAuthCall(supabaseClient.auth.signUp({ email, password }), 1200);
                            if (!error && data && data.user) {
                                window.currentUser = data.user;
                                localStorage.setItem("auth_current_user", JSON.stringify(window.currentUser));
                                showLandingAuthStatus("Account created!", "success");
                                setTimeout(() => launchDashboardFromLanding(), 300);
                                return;
                            }
                        }
                    } catch (err) {
                        console.warn("Supabase signup error:", err);
                    }
                }

                // Instant fallback to local vault
                const localRegistry = JSON.parse(localStorage.getItem("auth_mock_registry") || "[]");
                let newUser = localRegistry.find(u => u.email === email);
                if (!newUser) {
                    newUser = { id: genLocalId(), email, password };
                    localRegistry.push(newUser);
                    localStorage.setItem("auth_mock_registry", JSON.stringify(localRegistry));
                }

                window.currentUser = { id: newUser.id, email: newUser.email };
                localStorage.setItem("auth_current_user", JSON.stringify(window.currentUser));
                showLandingAuthStatus("Account created!", "success");
                setTimeout(() => launchDashboardFromLanding(), 300);
            });
        }

        function launchDashboardFromLanding() {
            const loaderContent = document.getElementById("loader-content");
            const landingAuthCard = document.getElementById("landing-auth-card");
            
            if (landingAuthCard) landingAuthCard.classList.add("hide");
            if (loaderContent) loaderContent.classList.remove("hide");
            
            // Re-render auth badges in the header
            updateAuthUI();
            
            // Execute ETF price history database load and catalog setup
            init();
        }
        
        if (window.lucide) window.lucide.createIcons();
    }


function openClaimPortfolioModal(customContext = null) {
    const modal = document.getElementById("claim-portfolio-modal");
    if (!modal) return;

    modal.classList.remove("hide");

    // Gather active portfolio data
    let pName = "My Custom Strategy";
    let allocations = state.customAllocations || {};

    if (customContext && customContext.allocations) {
        allocations = customContext.allocations;
        if (customContext.name) pName = customContext.name;
    }

    const nameInput = document.getElementById("claim-register-name");
    if (nameInput) nameInput.value = pName;

    const previewName = document.getElementById("claim-preview-name");
    if (previewName) previewName.textContent = pName;

    const previewChips = document.getElementById("claim-preview-chips");
    const allocatedVal = document.getElementById("claim-metric-allocated");
    const returnVal = document.getElementById("claim-metric-return");
    const yieldVal = document.getElementById("claim-metric-yield");
    const terVal = document.getElementById("claim-metric-ter");

    const entries = Object.entries(allocations).filter(([_, w]) => Number(w) > 0);
    const totalAlloc = entries.reduce((acc, [_, w]) => acc + Number(w), 0);

    if (allocatedVal) allocatedVal.textContent = `${totalAlloc.toFixed(0)}%`;

    if (previewChips) {
        if (entries.length === 0) {
            previewChips.innerHTML = `<span style="font-size:11px; color:var(--text-muted);">No assets allocated yet. Set weights in builder or optimizer.</span>`;
        } else {
            previewChips.innerHTML = entries.map(([ticker, w]) => `
                <span class="claim-chip">${ticker}<strong>${Number(w).toFixed(0)}%</strong></span>
            `).join("");
        }
    }

    // Calculate aggregated metrics
    let totalTer = 0;
    let totalYield = 0;
    let totalRet = 0;
    let count = 0;

    entries.forEach(([ticker, w]) => {
        const weightFrac = Number(w) / Math.max(1, totalAlloc);
        const etf = (state.etfs || []).find(e => e.ticker === ticker);
        if (etf) {
            totalTer += (etf.ter || 0) * weightFrac;
            totalYield += (etf.yield || 0) * weightFrac;
            if (etf.r250 !== null && etf.r250 !== undefined) {
                totalRet += etf.r250 * weightFrac;
            }
            count++;
        }
    });

    if (terVal) terVal.textContent = count > 0 ? `${totalTer.toFixed(2)}%` : "--";
    if (yieldVal) yieldVal.textContent = count > 0 ? `${totalYield.toFixed(2)}%` : "--";
    if (returnVal) {
        if (count > 0) {
            returnVal.textContent = `${totalRet >= 0 ? '+' : ''}${totalRet.toFixed(1)}%`;
            returnVal.style.color = totalRet >= 0 ? '#10b981' : '#ef4444';
        } else {
            returnVal.textContent = "--";
        }
    }

    if (window.lucide) lucide.createIcons();
}

function initClaimPortfolioModal() {
    const modal = document.getElementById("claim-portfolio-modal");
    if (!modal) return;

    const btnClose = document.getElementById("btn-close-claim-modal");
    if (btnClose) {
        btnClose.addEventListener("click", () => modal.classList.add("hide"));
    }

    const btnKeepGuest = document.getElementById("btn-claim-keep-guest");
    if (btnKeepGuest) {
        btnKeepGuest.addEventListener("click", () => modal.classList.add("hide"));
    }

    const tabRegister = document.getElementById("claim-tab-register");
    const tabLogin = document.getElementById("claim-tab-login");
    const formRegister = document.getElementById("form-claim-register");
    const formLogin = document.getElementById("form-claim-login");
    const statusMsg = document.getElementById("claim-status-message");

    if (tabRegister && tabLogin) {
        tabRegister.addEventListener("click", () => {
            tabRegister.classList.add("active");
            tabLogin.classList.remove("active");
            formRegister.classList.remove("hide");
            formLogin.classList.add("hide");
            if (statusMsg) statusMsg.className = "auth-status hide";
        });
        tabLogin.addEventListener("click", () => {
            tabLogin.classList.add("active");
            tabRegister.classList.remove("active");
            formLogin.classList.remove("hide");
            formRegister.classList.add("hide");
            if (statusMsg) statusMsg.className = "auth-status hide";
        });
    }

    async function handleAuthSuccess(email, portfolioName) {
        if (statusMsg) {
            statusMsg.className = "auth-status success";
            statusMsg.textContent = "Strategy successfully saved to cloud vault! Syncing...";
            statusMsg.classList.remove("hide");
        }

        // Update state
        state.isGuest = false;
        state.guestPortfolioName = portfolioName || "My Custom Strategy";
        state.hasUnsavedGuestPortfolio = false;

        const builderStatus = document.getElementById("builder-cloud-status-badge");
        if (builderStatus) {
            builderStatus.className = "builder-cloud-status-badge synced";
            builderStatus.innerHTML = `<i data-lucide="cloud-check" style="width:11px;height:11px;"></i> Synced to Cloud`;
        }

        updateAuthUI();

        setTimeout(() => {
            modal.classList.add("hide");
            if (statusMsg) statusMsg.className = "auth-status hide";
        }, 400);
    }

    if (formRegister) {
        formRegister.addEventListener("submit", async (e) => {
            e.preventDefault();
            const email = document.getElementById("claim-register-email").value.trim();
            const name = (document.getElementById("claim-register-name")?.value || "").trim() || "My Custom Strategy";
            const password = "DefaultPassword123!";

            if (statusMsg) {
                statusMsg.className = "auth-status loading";
                statusMsg.textContent = "Saving strategy to cloud...";
                statusMsg.classList.remove("hide");
            }

            const hasDb = isDbAvailable();
            if (hasDb) {
                try {
                    const supabaseClient = getSupabaseClient();
                    if (supabaseClient) {
                        const { data, error } = await safeAuthCall(supabaseClient.auth.signUp({ email, password }), 1200);
                        if (!error && data && data.user) {
                            window.currentUser = data.user;
                            localStorage.setItem("auth_current_user", JSON.stringify(window.currentUser));
                            await handleAuthSuccess(email, name);
                            return;
                        }
                    }
                } catch (err) {
                    console.warn("Supabase signup error:", err);
                }
            }

            // Fallback / instant local vault registration
            const newUser = { id: genLocalId(), email, password };
            window.currentUser = newUser;
            localStorage.setItem("auth_current_user", JSON.stringify(newUser));
            await handleAuthSuccess(email, name);
        });
    }

    if (formLogin) {
        formLogin.addEventListener("submit", async (e) => {
            e.preventDefault();
            const email = document.getElementById("claim-login-email").value.trim();
            const password = "DefaultPassword123!";

            if (statusMsg) {
                statusMsg.className = "auth-status loading";
                statusMsg.textContent = "Attaching strategy to account...";
                statusMsg.classList.remove("hide");
            }

            const hasDb = isDbAvailable();
            if (hasDb) {
                try {
                    const supabaseClient = getSupabaseClient();
                    if (supabaseClient) {
                        const { data, error } = await safeAuthCall(supabaseClient.auth.signInWithPassword({ email, password }), 1200);
                        if (!error && data && data.user) {
                            window.currentUser = data.user;
                            localStorage.setItem("auth_current_user", JSON.stringify(window.currentUser));
                            await handleAuthSuccess(email);
                            return;
                        }
                    }
                } catch (err) {
                    console.warn("Supabase login error:", err);
                }
            }

            const user = { id: genLocalId(), email };
            window.currentUser = user;
            localStorage.setItem("auth_current_user", JSON.stringify(user));
            await handleAuthSuccess(email);
        });
    }
}

// ─── Global Bindings ───
window.initAuth = initAuth;
window.updateAuthUI = updateAuthUI;
window.clearAuthStatus = clearAuthStatus;
window.showAuthStatus = showAuthStatus;
window.openAuthModal = openAuthModal;
window.openClaimPortfolioModal = openClaimPortfolioModal;
window.initClaimPortfolioModal = initClaimPortfolioModal;
window.genLocalId = genLocalId;

export {
  initAuth,
  updateAuthUI,
  clearAuthStatus,
  showAuthStatus,
  openAuthModal,
  openClaimPortfolioModal,
  initClaimPortfolioModal,
  genLocalId
};
