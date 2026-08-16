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

    async function initAuth() {
        // 1. Check if Supabase client has a cached auth session
        const hasDb = isDbAvailable();
        if (hasDb) {
            try {
                const supabaseClient = getSupabaseClient();
                const sessionPromise = supabaseClient.auth.getSession();
                const timeoutPromise = new Promise(resolve => setTimeout(() => resolve({ data: { session: null } }), 1500));
                const { data: { session } } = await Promise.race([sessionPromise, timeoutPromise]);
                if (session && session.user) {
                    window.currentUser = session.user;
                }
            } catch (e) {
                console.warn("Supabase Auth session check failed:", e);
            }
        }

        // 2. Fallback to localStorage session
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

        updateAuthUI();
        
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
        if (window.currentUser) {
            if (userBadge) {
                userBadge.classList.remove("hide");
                if (userEmailText) userEmailText.textContent = window.currentUser.email;
            }
            if (btnAuthAction) {
                btnAuthAction.textContent = "Log Out";
                btnAuthAction.style.background = "rgba(239, 68, 68, 0.1)";
                btnAuthAction.style.color = "#ef4444";
                btnAuthAction.style.borderColor = "rgba(239, 68, 68, 0.3)";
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

            showAuthStatus("Logging in...", "loading");

            // 1. Try Supabase Auth first
            const hasDb = isDbAvailable();
            if (hasDb) {
                try {
                    const supabaseClient = getSupabaseClient();
                    const { data, error } = await supabaseClient.auth.signInWithPassword({ email, password });
                    
                    if (error) {
                        console.warn("Supabase Auth signin failed, checking mock DB:", error.message);
                    } else if (data && data.user) {
                        window.currentUser = data.user;
                        window.trackerSyncMode = "supabase";
                        localStorage.setItem("auth_current_user", JSON.stringify(window.currentUser));
                        showAuthStatus("Login successful! Syncing cloud data...", "success");
                        setTimeout(() => {
                            if (authModal) authModal.classList.add("hide");
                            if (window.initTrackerSyncMode) window.initTrackerSyncMode();
                            if (window.loadTrackerData) window.loadTrackerData();
                        }, 1000);
                        return;
                    }
                } catch (err) {
                    console.warn("Supabase connection error, trying local auth:", err);
                }
            }

            // 2. Fallback to Local Mock Auth Registry
            const localRegistry = JSON.parse(localStorage.getItem("auth_mock_registry") || "[]");
            const foundUser = localRegistry.find(u => u.email === email && u.password === password);
            if (foundUser) {
                window.currentUser = { id: foundUser.id, email: foundUser.email };
                window.trackerSyncMode = "local";
                localStorage.setItem("auth_current_user", JSON.stringify(window.currentUser));
                showAuthStatus("Login successful! Sandbox Mode active.", "success");
                setTimeout(() => {
                    if (authModal) authModal.classList.add("hide");
                    if (window.initTrackerSyncMode) window.initTrackerSyncMode();
                    if (window.loadTrackerData) window.loadTrackerData();
                }, 1000);
            } else {
                // In email-only mode, if they login but don't exist yet, we can register them automatically!
                // This is a premium UX touch.
                showAuthStatus("First-time email detected. Automatically creating your sandbox account...", "loading");
                setTimeout(async () => {
                    const newUser = { id: genLocalId(), email, password };
                    localRegistry.push(newUser);
                    localStorage.setItem("auth_mock_registry", JSON.stringify(localRegistry));
                    
                    window.currentUser = { id: newUser.id, email: newUser.email };
                    window.trackerSyncMode = "local";
                    localStorage.setItem("auth_current_user", JSON.stringify(window.currentUser));

                    showAuthStatus("Account created! Logging in...", "success");
                    setTimeout(() => {
                        if (authModal) authModal.classList.add("hide");
                        if (window.initTrackerSyncMode) window.initTrackerSyncMode();
                        if (window.loadTrackerData) window.loadTrackerData();
                    }, 1000);
                }, 1000);
            }
        });
    }

    // Register Submission Handler
    if (formRegister) {
        formRegister.addEventListener("submit", async (e) => {
            e.preventDefault();
            const email = document.getElementById("register-email").value.trim();
            const password = "DefaultPassword123!"; // Internal key for email-only authentication flow

            showAuthStatus("Creating secure account...", "loading");

            // 1. Try Supabase Auth first
            let supabaseRegistered = false;
            const hasDb = isDbAvailable();
            if (hasDb) {
                try {
                    const supabaseClient = getSupabaseClient();
                    const { data, error } = await supabaseClient.auth.signUp({ email, password });
                    
                    if (error) {
                        console.warn("Supabase Auth signup failed:", error.message);
                    } else if (data && data.user) {
                        window.currentUser = data.user;
                        window.trackerSyncMode = "supabase";
                        localStorage.setItem("auth_current_user", JSON.stringify(window.currentUser));
                        supabaseRegistered = true;
                        
                        showAuthStatus("Account created! Verify email link sent (Demo auto-login active).", "success");
                        setTimeout(() => {
                            if (authModal) authModal.classList.add("hide");
                            if (window.initTrackerSyncMode) window.initTrackerSyncMode();
                            if (window.loadTrackerData) window.loadTrackerData();
                        }, 1500);
                        return;
                    }
                } catch (err) {
                    console.warn("Supabase signup connection error:", err);
                }
            }

            if (!supabaseRegistered) {
                // 2. Fallback to Local Mock Auth Registry
                const localRegistry = JSON.parse(localStorage.getItem("auth_mock_registry") || "[]");
                if (localRegistry.some(u => u.email === email)) {
                    showAuthStatus("An account with this email already exists.", "error");
                    return;
                }

                const newUser = { id: genLocalId(), email, password };
                localRegistry.push(newUser);
                localStorage.setItem("auth_mock_registry", JSON.stringify(localRegistry));
                
                window.currentUser = { id: newUser.id, email: newUser.email };
                window.trackerSyncMode = "local";
                localStorage.setItem("auth_current_user", JSON.stringify(window.currentUser));

                showAuthStatus("Sandbox account created successfully! Logging in...", "success");
                setTimeout(() => {
                    if (authModal) authModal.classList.add("hide");
                    if (window.initTrackerSyncMode) window.initTrackerSyncMode();
                    if (window.loadTrackerData) window.loadTrackerData();
                }, 1500);
            }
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

                showLandingAuthStatus("Logging in...", "loading");

                // Try Supabase Auth first
                const hasDb = isDbAvailable();
                if (hasDb) {
                    try {
                        const supabaseClient = getSupabaseClient();
                        const { data, error } = await supabaseClient.auth.signInWithPassword({ email, password });
                        
                        if (error) {
                            console.warn("Supabase Auth signin failed, checking mock DB:", error.message);
                        } else if (data && data.user) {
                            window.currentUser = data.user;
                            localStorage.setItem("auth_current_user", JSON.stringify(window.currentUser));
                            showLandingAuthStatus("Login successful!", "success");
                            setTimeout(() => {
                                launchDashboardFromLanding();
                            }, 800);
                            return;
                        }
                    } catch (err) {
                        console.warn("Supabase connection error:", err);
                    }
                }

                // Fallback mock database login
                const localRegistry = JSON.parse(localStorage.getItem("auth_mock_registry") || "[]");
                const foundUser = localRegistry.find(u => u.email === email && u.password === password);
                if (foundUser) {
                    window.currentUser = { id: foundUser.id, email: foundUser.email };
                    localStorage.setItem("auth_current_user", JSON.stringify(window.currentUser));
                    showLandingAuthStatus("Login successful! Sandbox Mode active.", "success");
                    setTimeout(() => {
                        launchDashboardFromLanding();
                    }, 800);
                } else {
                    // Auto-register first time email
                    showLandingAuthStatus("First-time email detected. Automatically creating your sandbox account...", "loading");
                    setTimeout(() => {
                        const newUser = { id: genLocalId(), email, password };
                        localRegistry.push(newUser);
                        localStorage.setItem("auth_mock_registry", JSON.stringify(localRegistry));
                        
                        window.currentUser = { id: newUser.id, email: newUser.email };
                        localStorage.setItem("auth_current_user", JSON.stringify(window.currentUser));

                        showLandingAuthStatus("Account created! Logging in...", "success");
                        setTimeout(() => {
                            launchDashboardFromLanding();
                        }, 800);
                    }, 1000);
                }
            });
        }

        if (lFormRegister) {
            lFormRegister.addEventListener("submit", async (e) => {
                e.preventDefault();
                const email = document.getElementById("l-register-email").value.trim();
                const password = "DefaultPassword123!";

                showLandingAuthStatus("Creating secure account...", "loading");

                // Try Supabase Auth first
                let supabaseRegistered = false;
                const hasDb = isDbAvailable();
                if (hasDb) {
                    try {
                        const supabaseClient = getSupabaseClient();
                        const { data, error } = await supabaseClient.auth.signUp({ email, password });
                        
                        if (error) {
                            console.warn("Supabase Auth signup failed:", error.message);
                        } else if (data && data.user) {
                            window.currentUser = data.user;
                            localStorage.setItem("auth_current_user", JSON.stringify(window.currentUser));
                            supabaseRegistered = true;
                            
                            showLandingAuthStatus("Account created! (Demo auto-login active).", "success");
                            setTimeout(() => {
                                launchDashboardFromLanding();
                            }, 1200);
                            return;
                        }
                    } catch (err) {
                        console.warn("Supabase signup connection error:", err);
                    }
                }

                if (!supabaseRegistered) {
                    // Local Storage Mock Auth Registry
                    const localRegistry = JSON.parse(localStorage.getItem("auth_mock_registry") || "[]");
                    if (localRegistry.some(u => u.email === email)) {
                        showLandingAuthStatus("An account with this email already exists.", "error");
                        return;
                    }

                    const newUser = { id: genLocalId(), email, password };
                    localRegistry.push(newUser);
                    localStorage.setItem("auth_mock_registry", JSON.stringify(localRegistry));
                    
                    window.currentUser = { id: newUser.id, email: newUser.email };
                    localStorage.setItem("auth_current_user", JSON.stringify(window.currentUser));

                    showLandingAuthStatus("Sandbox account created successfully! Logging in...", "success");
                    setTimeout(() => {
                        launchDashboardFromLanding();
                    }, 1200);
                }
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


// ─── Global Bindings ───
window.initAuth = initAuth;
window.updateAuthUI = updateAuthUI;
window.clearAuthStatus = clearAuthStatus;
window.showAuthStatus = showAuthStatus;
window.openAuthModal = openAuthModal;
window.genLocalId = genLocalId;
window.checkSessionAndLaunch = checkSessionAndLaunch;
window.initLandingAuthUI = initLandingAuthUI;

export {
  initAuth,
  updateAuthUI,
  clearAuthStatus,
  showAuthStatus,
  openAuthModal,
  genLocalId,
  checkSessionAndLaunch,
  initLandingAuthUI
};
