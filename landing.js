// JSE ETF ANALYZER - LANDING PAGE INTERACTION ENGINE
// Coordinates Lucide icons, statistics counters, and the MPT Sandbox simulation

document.addEventListener("DOMContentLoaded", () => {
    // --- INITIALIZE LUCIDE ICONS ---
    if (window.lucide) {
        window.lucide.createIcons();
    }

    // --- DYNAMIC BACKTESTER DATE LABELS ---
    const updateBacktestDates = (anchorDateStr) => {
        const endDate = new Date(anchorDateStr);
        if (isNaN(endDate.getTime())) return;

        const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
        
        const endLabel = `${months[endDate.getMonth()]} ${endDate.getFullYear()} (Live)`;
        
        const midDate = new Date(endDate);
        midDate.setMonth(endDate.getMonth() - 6);
        const midLabel = `${months[midDate.getMonth()]} ${midDate.getFullYear()}`;
        
        const startDate = new Date(endDate);
        startDate.setFullYear(endDate.getFullYear() - 1);
        const startLabel = `${months[startDate.getMonth()]} ${startDate.getFullYear()}`;

        const startEl = document.getElementById("backtest-date-start");
        const midEl = document.getElementById("backtest-date-mid");
        const endEl = document.getElementById("backtest-date-end");

        if (startEl) startEl.textContent = startLabel;
        if (midEl) midEl.textContent = midLabel;
        if (endEl) endEl.textContent = endLabel;
    };

    // Initialize with fallback date
    updateBacktestDates("2026-06-10");

    // --- DYNAMIC DATABASE ETF COUNT & DATES ---
    const updateEtfsCount = async () => {
        let SUPABASE_URL = "https://swkwxeobnxgfhmvjwcmm.supabase.co";
        let SUPABASE_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InN3a3d4ZW9ibnhnZmhtdmp3Y21tIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzk3MTM4MTYsImV4cCI6MjA5NTI4OTgxNn0.J5g7zu_gm7QNcWuoWw3KTzR9rLKEAdgnozQT0mz1rlU";
        
        try {
            const configRes = await fetch('/api/config');
            if (configRes.ok) {
                const configData = await configRes.json();
                if (configData.SUPABASE_URL) SUPABASE_URL = configData.SUPABASE_URL;
                if (configData.SUPABASE_KEY) SUPABASE_KEY = configData.SUPABASE_KEY;
                console.log("[database] Loaded database credentials dynamically from Vercel config API on landing page.");
            }
        } catch (e) {
            console.log("[info] Could not load config API, using default database credentials.", e);
        }

        let count = 0;
        let localCustomsCount = 0;
        try {
            const localCustoms = JSON.parse(localStorage.getItem("custom_registry_etfs") || "[]");
            localCustomsCount = localCustoms.length;
        } catch (e) {
            console.error("Failed to load local custom count", e);
        }

        if (window.JSE_DATA && window.JSE_DATA.etfs) {
            count = window.JSE_DATA.etfs.length + localCustomsCount;
        }

        const statEl = document.getElementById("stat-etfs-count");
        const explorerEl = document.getElementById("explorer-etfs-count");

        // Synchronously set initial target to local data array length (fallback)
        if (statEl) {
            statEl.setAttribute("data-target", count.toString());
        }
        if (explorerEl) {
            explorerEl.textContent = count.toString();
        }

        try {
            if (window.supabase && SUPABASE_URL && SUPABASE_KEY) {
                const supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
                
                // Fetch ETF count and latest price date in parallel wrapped in a 3-second timeout race
                const fetchPromise = Promise.all([
                    supabaseClient.from('etfs').select('*', { count: 'exact', head: true }),
                    supabaseClient.from('etf_price_history').select('trading_date').order('trading_date', { ascending: false }).limit(1)
                ]);

                const timeoutPromise = new Promise((_, reject) => 
                    setTimeout(() => reject(new Error("Landing page database fetch timed out after 3 seconds")), 3000)
                );

                const [countRes, dateRes] = await Promise.race([fetchPromise, timeoutPromise]);
                
                if (!countRes.error && countRes.count !== null) {
                    count = countRes.count + localCustomsCount;
                    console.log(`Dynamic ETF count loaded from Supabase: ${count}`);
                    
                    // Update elements with the fresh live count
                    if (statEl) {
                        statEl.setAttribute("data-target", count.toString());
                        if (statEl.textContent !== "0") {
                            statEl.textContent = count.toString();
                        }
                    }
                    if (explorerEl) {
                        explorerEl.textContent = count.toString();
                    }
                } else if (countRes.error) {
                    console.warn("Supabase count query error:", countRes.error);
                }

                if (!dateRes.error && dateRes.data && dateRes.data.length > 0) {
                    const latestDate = dateRes.data[0].trading_date;
                    updateBacktestDates(latestDate);
                    console.log(`Dynamic backtest dates aligned to: ${latestDate}`);
                } else if (dateRes.error) {
                    console.warn("Supabase date query error:", dateRes.error);
                }
            } else {
                console.warn("Supabase SDK not loaded or credentials missing.");
            }
        } catch (err) {
            console.warn("Error fetching dynamic database details:", err.message || err);
        }
    };

    updateEtfsCount();

    // --- DYNAMIC STATISTICS COUNTER ANIMATIONS ---
    const stats = document.querySelectorAll(".stat-num");
    
    const animateCounter = (el) => {
        const target = parseInt(el.getAttribute("data-target"), 10);
        const duration = 1500; // milliseconds
        const stepTime = 15; // frequency of updates
        const steps = duration / stepTime;
        const increment = target / steps;
        let current = 0;
        
        const timer = setInterval(() => {
            current += increment;
            if (current >= target) {
                el.textContent = target;
                clearInterval(timer);
            } else {
                el.textContent = Math.floor(current);
            }
        }, stepTime);
    };

    // Trigger statistics when scrolled into view
    const observerOptions = {
        root: null,
        threshold: 0.2
    };

    const statsObserver = new IntersectionObserver((entries, observer) => {
        entries.forEach(entry => {
            if (entry.isIntersecting) {
                const numEl = entry.target.querySelector(".stat-num");
                if (numEl && numEl.textContent === "0") {
                    animateCounter(numEl);
                }
            }
        });
    }, observerOptions);

    document.querySelectorAll(".hero-stat-item").forEach(item => {
        statsObserver.observe(item);
    });


    // --- EFFICIENT FRONTIER SANDBOX MODEL ---
    const riskSlider = document.getElementById("risk-slider");
    const riskPctReadout = document.getElementById("risk-pct");
    const strategyBadge = document.getElementById("sandbox-strategy-badge");
    
    // Output Metric Elements
    const mptReturnEl = document.getElementById("mpt-return");
    const mptSharpeEl = document.getElementById("mpt-sharpe");
    const mptVolEl = document.getElementById("mpt-vol");
    
    // Target Allocations Bar Elements
    const wCashEl = document.getElementById("w-cash");
    const wBondsEl = document.getElementById("w-bonds");
    const wSaeqEl = document.getElementById("w-saeq");
    const wGleqEl = document.getElementById("w-gleq");
    
    const fillCash = document.getElementById("fill-cash");
    const fillBonds = document.getElementById("fill-bonds");
    const fillSaeq = document.getElementById("fill-saeq");
    const fillGleq = document.getElementById("fill-gleq");
    
    // Vector Tracker Dots
    const trackerDot = document.getElementById("sandbox-tracker-dot");
    const trackerCore = document.getElementById("sandbox-tracker-core");

    const updateSandbox = () => {
        const risk = parseInt(riskSlider.value, 10);
        const t = risk / 100; // t normalized between 0 and 1
        
        // 1. Update text pct
        riskPctReadout.textContent = `${risk}%`;

        // 2. Determine Strategy Label & Badges
        if (risk < 20) {
            strategyBadge.textContent = "Capital Preservation";
            strategyBadge.style.background = "rgba(16, 185, 129, 0.1)";
            strategyBadge.style.border = "1px solid #10b981";
            strategyBadge.style.color = "#a7f3d0";
        } else if (risk < 45) {
            strategyBadge.textContent = "Stable Conservative";
            strategyBadge.style.background = "rgba(59, 130, 246, 0.1)";
            strategyBadge.style.border = "1px solid #3b82f6";
            strategyBadge.style.color = "#bfdbfe";
        } else if (risk < 70) {
            strategyBadge.textContent = "Balanced Growth";
            strategyBadge.style.background = "rgba(168, 85, 247, 0.1)";
            strategyBadge.style.border = "1px solid #a855f7";
            strategyBadge.style.color = "#d8b4fe";
        } else if (risk < 90) {
            strategyBadge.textContent = "High-Beta Growth";
            strategyBadge.style.background = "rgba(245, 158, 11, 0.1)";
            strategyBadge.style.border = "1px solid #f59e0b";
            strategyBadge.style.color = "#fef3c7";
        } else {
            strategyBadge.textContent = "Aggressive Compounding";
            strategyBadge.style.background = "rgba(239, 68, 68, 0.1)";
            strategyBadge.style.border = "1px solid #ef4444";
            strategyBadge.style.color = "#fecaca";
        }

        // 3. Mathematical Interpolation for Expected Return, Volatility and Sharpe Ratio
        // expected return ranges from 7.5% (conservative) to 19.45% (extreme aggressive)
        const expectedReturn = 7.50 + (t * 11.95); 
        mptReturnEl.textContent = `${expectedReturn.toFixed(2)}%`;

        // Volatility (Risk) ranges from 2.50% (cash/bonds) to 16.85% (high-beta equities)
        const volatility = 2.50 + (t * 14.35);
        mptVolEl.textContent = `${volatility.toFixed(2)}%`;

        // Sharpe Ratio curve peaks in the middle (Balanced Frontier maximum Sharpe)
        // Max Sharpe is 1.94 near t=0.6, drops to 0.90 at conservative and 1.10 at aggressive
        const sharpe = 0.90 + Math.sin(t * Math.PI) * 1.04;
        mptSharpeEl.textContent = sharpe.toFixed(2);

        // 4. Interpolate Allocation Weights (Cash, Bonds, SA Equity, Global Equity)
        // Conservative baseline: 60% Cash, 40% Bonds, 0% SA Eq, 0% Gl Eq
        // Balanced: 10% Cash, 30% Bonds, 40% SA Eq, 20% Gl Eq
        // Aggressive baseline: 0% Cash, 0% Bonds, 30% SA Eq, 70% Gl Eq
        
        let cash, bonds, saeq, gleq;
        
        if (t <= 0.5) {
            // Interpolate between Conservative (t=0) and Balanced (t=0.5)
            const k = t * 2; // scale k to 0..1
            cash = Math.round(60 - (k * 50)); // 60 -> 10
            bonds = Math.round(40 - (k * 10)); // 40 -> 30
            saeq = Math.round(0 + (k * 40));   // 0 -> 40
            gleq = Math.round(0 + (k * 20));   // 0 -> 20
        } else {
            // Interpolate between Balanced (t=0.5) and Aggressive (t=1.0)
            const k = (t - 0.5) * 2; // scale k to 0..1
            cash = Math.max(0, Math.round(10 - (k * 10))); // 10 -> 0
            bonds = Math.max(0, Math.round(30 - (k * 30))); // 30 -> 0
            saeq = Math.round(40 - (k * 10)); // 40 -> 30
            gleq = Math.round(20 + (k * 50)); // 20 -> 70
        }

        // Adjust to sum exactly to 100%
        const total = cash + bonds + saeq + gleq;
        if (total !== 100) {
            const diff = 100 - total;
            if (saeq > 0) saeq += diff;
            else gleq += diff;
        }

        // Update Allocations view
        wCashEl.textContent = `${cash}%`;
        wBondsEl.textContent = `${bonds}%`;
        wSaeqEl.textContent = `${saeq}%`;
        wGleqEl.textContent = `${gleq}%`;

        fillCash.style.width = `${cash}%`;
        fillBonds.style.width = `${bonds}%`;
        fillSaeq.style.width = `${saeq}%`;
        fillGleq.style.width = `${gleq}%`;

        // 5. Map the vector dot along the parabolic path in SVG
        // Curve: M 50,180 Q 180,100 260,35
        // Bezier points: P0 = (50, 180), P1 = (180, 100), P2 = (260, 35)
        // Quadratic Bezier formula: B(t) = (1-t)^2*P0 + 2*(1-t)*t*P1 + t^2*P2
        const p0x = 50, p0y = 180;
        const p1x = 180, p1y = 100;
        const p2x = 260, p2y = 35;
        
        const cx = Math.round(Math.pow(1 - t, 2) * p0x + 2 * (1 - t) * t * p1x + Math.pow(t, 2) * p2x);
        const cy = Math.round(Math.pow(1 - t, 2) * p0y + 2 * (1 - t) * t * p1y + Math.pow(t, 2) * p2y);
        
        trackerDot.setAttribute("cx", cx);
        trackerDot.setAttribute("cy", cy);
        
        trackerCore.setAttribute("cx", cx);
        trackerCore.setAttribute("cy", cy);
    };

    // Run initially
    updateSandbox();
    
    // Attach slider changes
    riskSlider.addEventListener("input", updateSandbox);

    // --- DYNAMIC HISTORICAL BACKTESTER ENGINE ---
    const initHistoricalBacktester = () => {
        if (!window.JSE_DATA || !window.JSE_DATA.etfs) {
            console.error("JSE ETF data not loaded.");
            return;
        }

        const etfs = window.JSE_DATA.etfs;
        const stx40 = etfs.find(e => e.ticker === "STX40");

        if (!stx40) {
            console.error("STX40 baseline not found.");
            return;
        }

        // Get SVG elements
        const activeLine = document.getElementById("active-line");
        const activeArea = document.getElementById("active-area");
        const benchmarkLine = document.getElementById("benchmark-line");
        const legendContainer = document.getElementById("backtester-legend");
        const shuffleBtn = document.getElementById("shuffle-etf-btn");

        if (!activeLine || !benchmarkLine || !legendContainer) return;

        const runBacktest = () => {
            // 1. Randomly select any other ETF (ticker !== 'STX40')
            const otherEtfs = etfs.filter(e => e.ticker !== "STX40");
            if (otherEtfs.length === 0) return;
            const randomEtf = otherEtfs[Math.floor(Math.random() * otherEtfs.length)];

            // 2. Perform backtest calculations (Growth of R10,000 baseline)
            const length = 250; // Use full trading days history
            const baselineAmount = 10000;

            const stx40History = stx40.history.slice(-length);
            const randomHistory = randomEtf.history.slice(-length);

            const stx40Start = stx40History[0];
            const randomStart = randomHistory[0];

            const stx40Growth = stx40History.map(price => baselineAmount * (price / stx40Start));
            const randomGrowth = randomHistory.map(price => baselineAmount * (price / randomStart));

            // 3. Find global min and max to scale paths perfectly inside viewBox 400x100
            const allPoints = [...stx40Growth, ...randomGrowth];
            const minVal = Math.min(...allPoints);
            const maxVal = Math.max(...allPoints);
            const range = maxVal - minVal;
            const yPad = range * 0.05 || 1; // 5% padding to keep lines off absolute borders
            const minY = minVal - yPad;
            const maxY = maxVal + yPad;

            // 4. Map values to SVG coordinates (width=400, height=100)
            const getCoordinatesPath = (dataArray) => {
                const points = dataArray.map((v, index) => {
                    const x = (index / (length - 1)) * 400;
                    const y = 100 - ((v - minY) / (maxY - minY)) * 100;
                    return `${x.toFixed(1)},${y.toFixed(1)}`;
                });
                return points;
            };

            const stx40Coords = getCoordinatesPath(stx40Growth);
            const randomCoords = getCoordinatesPath(randomGrowth);

            // Create Path Strings
            const linePathBenchmark = `M ${stx40Coords.join(" L ")}`;
            const linePathActive = `M ${randomCoords.join(" L ")}`;
            const areaPathActive = `M 0,100 L ${randomCoords.join(" L ")} L 400,100 Z`;

            // 5. Update SVG paths
            benchmarkLine.setAttribute("d", linePathBenchmark);
            activeLine.setAttribute("d", linePathActive);
            activeArea.setAttribute("d", areaPathActive);

            // 6. Update dynamic Legend with final values
            const finalStx40 = stx40Growth[stx40Growth.length - 1];
            const finalRandom = randomGrowth[randomGrowth.length - 1];

            legendContainer.innerHTML = `
                <span class="legend-item" style="display: flex; align-items: center; gap: 6px;">
                    <span class="legend-color" style="width: 10px; height: 10px; border-radius: 50%; background-color: #a855f7; box-shadow: 0 0 6px #a855f7; display: inline-block;"></span>
                    <span><strong>${randomEtf.name} (${randomEtf.ticker}):</strong> R${Math.round(finalRandom).toLocaleString()}</span>
                </span>
                <span class="legend-item" style="display: flex; align-items: center; gap: 6px;">
                    <span class="legend-color" style="width: 10px; height: 2px; border-top: 2px dashed rgba(255,255,255,0.4); display: inline-block;"></span>
                    <span><strong>JSE Benchmark (STX40):</strong> R${Math.round(finalStx40).toLocaleString()}</span>
                </span>
            `;

            // Re-render any new Lucide icons inside the legend if needed
            if (window.lucide) {
                window.lucide.createIcons();
            }
        };

        // Run initially
        runBacktest();

        // Attach event to Shuffle button
        shuffleBtn.addEventListener("click", () => {
            // Subtle rotation animation to indicate action
            const icon = shuffleBtn.querySelector("i");
            if (icon) {
                icon.style.transform = "rotate(360deg)";
                icon.style.transition = "transform 0.4s ease";
                setTimeout(() => {
                    icon.style.transform = "none";
                    icon.style.transition = "none";
                }, 400);
            }
            runBacktest();
        });
    };

    initHistoricalBacktester();

    // --- LANDING PAGE AUTH CONTROLLER ---
    (function initLandingAuth() {
        let SUPABASE_URL = 'https://swkwxeobnxgfhmvjwcmm.supabase.co';
        let SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InN3a3d4ZW9ibnhnZmhtdmp3Y21tIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzk3MTM4MTYsImV4cCI6MjA5NTI4OTgxNn0.J5g7zu_gm7QNcWuoWw3KTzR9rLKEAdgnozQT0mz1rlU';

        // --- Elements ---
        const sessionBanner     = document.getElementById('session-banner');
        const sessionBannerEmail= document.getElementById('session-banner-email');
        const navLaunchBtn      = document.getElementById('nav-launch-btn');
        const heroSigninBtn     = document.getElementById('hero-signin-btn');
        const tabLogin          = document.getElementById('l-tab-login');
        const tabRegister       = document.getElementById('l-tab-register');
        const formLogin         = document.getElementById('l-form-login');
        const formRegister      = document.getElementById('l-form-register');
        const statusMsg         = document.getElementById('l-auth-status');

        // --- Helpers ---
        function showStatus(msg, type) {
            if (!statusMsg) return;
            statusMsg.textContent = msg;
            statusMsg.className = 'auth-status-msg show ' + type;
        }
        function clearStatus() {
            if (statusMsg) statusMsg.className = 'auth-status-msg';
        }
        function genLocalId() {
            if (typeof crypto !== 'undefined' && crypto.randomUUID) {
                return 'local_' + crypto.randomUUID().replace(/-/g, '').substring(0, 12);
            }
            return 'local_' + Math.random().toString(36).substring(2, 11);
        }
        function goToDashboard() {
            window.location.href = 'dashboard.html';
        }

        // --- Session Check ---
        async function checkExistingSession() {
            // 1. Try Supabase session
            try {
                const cfgRes = await fetch('/api/config');
                if (cfgRes.ok) {
                    const cfg = await cfgRes.json();
                    if (cfg.SUPABASE_URL) SUPABASE_URL = cfg.SUPABASE_URL;
                    if (cfg.SUPABASE_KEY) SUPABASE_KEY = cfg.SUPABASE_KEY;
                }
            } catch (e) {
                console.debug('[landing-auth] Config API unavailable, using defaults.', e);
            }

            if (window.supabase && SUPABASE_URL && SUPABASE_KEY) {
                try {
                    const client = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
                    const { data: { session } } = await client.auth.getSession();
                    if (session && session.user) {
                        onSessionDetected(session.user.email);
                        return;
                    }
                } catch (e) {
                    console.debug('[landing-auth] Supabase session check failed.', e);
                }
            }

            // 2. Fallback: check localStorage
            const local = localStorage.getItem('auth_current_user');
            if (local) {
                try {
                    const user = JSON.parse(local);
                    if (user && user.email) {
                        onSessionDetected(user.email);
                        return;
                    }
                } catch (e) {
                    localStorage.removeItem('auth_current_user');
                }
            }
        }

        function onSessionDetected(email) {
            // Show welcome banner
            if (sessionBanner) {
                if (sessionBannerEmail) sessionBannerEmail.textContent = email;
                sessionBanner.classList.add('show');
            }
            // Update nav and hero CTA to go straight to dashboard
            if (navLaunchBtn) {
                navLaunchBtn.href = 'dashboard.html';
                navLaunchBtn.style.background = 'linear-gradient(135deg, rgba(0,242,254,0.18), rgba(79,172,254,0.18))';
            }
            if (heroSigninBtn) {
                heroSigninBtn.innerHTML = '<i data-lucide="layout-dashboard"></i> Go to Dashboard';
                heroSigninBtn.href = 'dashboard.html';
            }
            // Update auth card to show a "You're already signed in" message
            if (formLogin) formLogin.innerHTML = `
                <div style="text-align:center; padding: 16px 0;">
                    <div style="font-size: 32px; margin-bottom: 12px;">✓</div>
                    <p style="color: #6ee7b7; font-size: 14px; margin: 0 0 16px;">Signed in as <strong>${email}</strong></p>
                    <button onclick="window.location.href='dashboard.html'" class="auth-submit-btn">Open Dashboard &rarr;</button>
                    <button onclick="signOut()" style="margin-top:10px; width:100%; padding:10px; background:transparent; border:1px solid rgba(255,255,255,0.08); border-radius:10px; color:#64748b; font-family:'Outfit',sans-serif; font-size:13px; cursor:pointer;">Sign out</button>
                </div>`;
            if (tabRegister) tabRegister.style.display = 'none';
            if (window.lucide) window.lucide.createIcons();
        }

        // --- Tab Switching ---
        if (tabLogin && tabRegister) {
            tabLogin.addEventListener('click', () => {
                tabLogin.classList.add('active');
                tabRegister.classList.remove('active');
                formLogin.classList.remove('hidden');
                formRegister.classList.add('hidden');
                clearStatus();
            });
            tabRegister.addEventListener('click', () => {
                tabRegister.classList.add('active');
                tabLogin.classList.remove('active');
                formRegister.classList.remove('hidden');
                formLogin.classList.add('hidden');
                clearStatus();
            });
        }

        // --- Shared auth handler ---
        async function handleAuth(email, mode) {
            const btn = mode === 'login'
                ? formLogin.querySelector('button[type=submit]')
                : formRegister.querySelector('button[type=submit]');

            if (btn) btn.disabled = true;
            showStatus(mode === 'login' ? 'Signing in...' : 'Creating account...', 'loading');

            const password = 'DefaultPassword123!'; // internal key for email-only flow

            // 1. Try Supabase
            if (window.supabase && SUPABASE_URL && SUPABASE_KEY) {
                try {
                    const client = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
                    const { data, error } = mode === 'login'
                        ? await client.auth.signInWithPassword({ email, password })
                        : await client.auth.signUp({ email, password });

                    if (!error && data && data.user) {
                        localStorage.setItem('auth_current_user', JSON.stringify({ id: data.user.id, email: data.user.email }));
                        showStatus(mode === 'login' ? 'Signed in! Loading dashboard...' : 'Account created! Loading dashboard...', 'success');
                        setTimeout(goToDashboard, 900);
                        return;
                    }
                } catch (e) {
                    console.debug('[landing-auth] Supabase auth failed, using local fallback.', e);
                }
            }

            // 2. Local mock registry fallback
            const registry = JSON.parse(localStorage.getItem('auth_mock_registry') || '[]');

            if (mode === 'register') {
                if (registry.some(u => u.email === email)) {
                    showStatus('An account with this email already exists. Try signing in.', 'error');
                    if (btn) btn.disabled = false;
                    return;
                }
                const newUser = { id: genLocalId(), email, password };
                registry.push(newUser);
                localStorage.setItem('auth_mock_registry', JSON.stringify(registry));
                localStorage.setItem('auth_current_user', JSON.stringify({ id: newUser.id, email }));
                showStatus('Account created! Loading dashboard...', 'success');
                setTimeout(goToDashboard, 900);
            } else {
                // Login: find existing, or auto-register first-time email
                const found = registry.find(u => u.email === email);
                if (found) {
                    localStorage.setItem('auth_current_user', JSON.stringify({ id: found.id, email }));
                    showStatus('Signed in! Loading dashboard...', 'success');
                    setTimeout(goToDashboard, 900);
                } else {
                    showStatus('First visit detected — creating your sandbox account...', 'loading');
                    setTimeout(() => {
                        const newUser = { id: genLocalId(), email, password };
                        registry.push(newUser);
                        localStorage.setItem('auth_mock_registry', JSON.stringify(registry));
                        localStorage.setItem('auth_current_user', JSON.stringify({ id: newUser.id, email }));
                        showStatus('Account created! Loading dashboard...', 'success');
                        setTimeout(goToDashboard, 900);
                    }, 800);
                }
            }
        }

        // Global sign out function (referenced inside the inline button)
        window.signOut = function() {
            localStorage.removeItem('auth_current_user');
            if (window.supabase && SUPABASE_URL && SUPABASE_KEY) {
                try { window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY).auth.signOut(); } catch(e) {}
            }
            window.location.reload();
        };

        // --- Form Submissions ---
        if (formLogin) {
            formLogin.addEventListener('submit', (e) => {
                e.preventDefault();
                const email = document.getElementById('l-login-email').value.trim();
                if (email) handleAuth(email, 'login');
            });
        }
        if (formRegister) {
            formRegister.addEventListener('submit', (e) => {
                e.preventDefault();
                const email = document.getElementById('l-register-email').value.trim();
                if (email) handleAuth(email, 'register');
            });
        }

        // Nav button: check session then decide
        if (navLaunchBtn) {
            navLaunchBtn.addEventListener('click', (e) => {
                const local = localStorage.getItem('auth_current_user');
                if (local) {
                    // Already logged in → go straight to dashboard
                    return; // href is already set to dashboard.html by onSessionDetected
                }
                // Not logged in → scroll to auth card
                e.preventDefault();
                document.getElementById('auth-card')?.scrollIntoView({ behavior: 'smooth' });
                document.getElementById('l-login-email')?.focus();
            });
        }

        // Ticker tape click -> go to ETF Registry in dashboard
        const tickerTrack = document.querySelector(".ticker-track");
        if (tickerTrack) {
            tickerTrack.addEventListener("click", (e) => {
                const item = e.target.closest(".ticker-item");
                if (item) {
                    const tickerEl = item.querySelector(".t-ticker, .ticker-ticker");
                    const ticker = item.dataset.ticker || (tickerEl ? tickerEl.textContent.trim() : "");
                    if (ticker) {
                        window.location.href = `dashboard.html?ticker=${encodeURIComponent(ticker)}#registry`;
                    } else {
                        window.location.href = "dashboard.html#registry";
                    }
                }
            });
        }

        // Run session check
        checkExistingSession();
    })();
});

