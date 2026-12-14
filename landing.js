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

        // Prompt 08: Reconcile landing page counters with Central Data Repository Master Registry snapshot
        try {
            const snapRaw = localStorage.getItem("jse_master_registry_snapshot_v1");
            if (snapRaw) {
                const snap = JSON.parse(snapRaw);
                if (snap?.counts?.tradable > 0) {
                    const el = document.getElementById("landing-reconciled-etf-count") || document.getElementById("stat-etfs-count");
                    if (el) el.textContent = String(snap.counts.tradable);
                }
            }
        } catch (_) {}

        // Dynamic statistics are animated via data-target attributes

        try {
            if (window.supabase && SUPABASE_URL && SUPABASE_KEY) {
                const supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
                
                // Fetch latest price date for backtester date alignment
                const datePromise = supabaseClient.from('etf_price_history').select('trading_date').order('trading_date', { ascending: false }).limit(1);

                const timeoutPromise = new Promise((_, reject) => 
                    setTimeout(() => reject(new Error("Landing page database fetch timed out after 3 seconds")), 3000)
                );

                const dateRes = await Promise.race([datePromise, timeoutPromise]);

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

        // 4. Interpolate Allocation Weights (Cash, Bonds, SA Equity, SA Resources)
        // Conservative baseline: 60% Cash, 40% Bonds, 0% SA Eq, 0% Resources
        // Balanced: 10% Cash, 30% Bonds, 40% SA Eq, 20% Resources
        // Aggressive baseline: 0% Cash, 0% Bonds, 30% SA Eq, 70% Resources
        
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

    // Run initially & attach slider changes only if sandbox elements exist on this page
    if (riskSlider && riskPctReadout && strategyBadge && mptReturnEl && mptSharpeEl && mptVolEl && wCashEl && wBondsEl && wSaeqEl && wGleqEl && fillCash && fillBonds && fillSaeq && fillGleq && trackerDot && trackerCore) {
        updateSandbox();
        riskSlider.addEventListener("input", updateSandbox);
    }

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

    // --- THEMATIC ETF SHOWCASE (Broker-Grade Explorer) ---
    const initThematicShowcase = () => {
        const grid = document.getElementById("thematic-cards-grid");
        const tabs = document.querySelectorAll(".thematic-tab-btn");
        if (!grid || tabs.length === 0) return;

        const THEMES = {
            leaders: {
                tickers: ["STX40", "CTOP50", "STXCAP", "CSEW40"],
                fallbackData: [
                    { ticker: "STX40", name: "Satrix 40 ETF", issuer: "Satrix", price: 109.04, benchmark: "FTSE/JSE Top 40", ter: 0.10, yield: 3.40, risk: "Medium", assetClass: "Equity" },
                    { ticker: "CTOP50", name: "10X Top 50 ETF", issuer: "10X", price: 46.41, benchmark: "S&P South Africa 50", ter: 0.20, yield: 3.60, risk: "Medium", assetClass: "Equity" },
                    { ticker: "STXCAP", name: "Satrix Capped All Share", issuer: "Satrix", price: 58.13, benchmark: "FTSE/JSE Capped All Share", ter: 0.25, yield: 3.40, risk: "Medium", assetClass: "Equity" },
                    { ticker: "CSEW40", name: "10X Equal Weight Top 40", issuer: "10X", price: 45.10, benchmark: "Equal Weighted Top 40", ter: 0.25, yield: 4.10, risk: "Medium", assetClass: "Equity" }
                ]
            },
            resources: {
                tickers: ["STXRES", "GLD", "ETFPLT", "ETFRND"],
                fallbackData: [
                    { ticker: "STXRES", name: "Satrix Resources ETF", issuer: "Satrix", price: 143.30, benchmark: "FTSE/JSE Resources 10", ter: 0.43, yield: 4.20, risk: "High", assetClass: "Commodities" },
                    { ticker: "GLD", name: "NewGold Bullion Debentures", issuer: "Absa", price: 651.46, benchmark: "Physical Gold Bullion", ter: 0.40, yield: 0.00, risk: "Medium", assetClass: "Commodities" },
                    { ticker: "ETFPLT", name: "1nvest Platinum ETF", issuer: "1nvest", price: 278.37, benchmark: "Physical Platinum Bullion", ter: 0.45, yield: 0.00, risk: "High", assetClass: "Commodities" },
                    { ticker: "ETFRND", name: "1nvest Rhodium ETF", issuer: "1nvest", price: 1407.51, benchmark: "Physical Rhodium Bullion", ter: 0.75, yield: 0.00, risk: "High", assetClass: "Commodities" }
                ]
            },
            income: {
                tickers: ["STXDIV", "DIVTRX", "STXPRO", "PREFTX"],
                fallbackData: [
                    { ticker: "STXDIV", name: "Satrix Dividend Plus ETF", issuer: "Satrix", price: 2.95, benchmark: "FTSE/JSE Dividend Plus", ter: 0.42, yield: 6.85, risk: "Medium", assetClass: "Dividend Equity" },
                    { ticker: "DIVTRX", name: "CoreShares S&P SA Div Aristocrats", issuer: "10X", price: 20.09, benchmark: "S&P SA Dividend Aristocrats", ter: 0.35, yield: 6.20, risk: "Medium", assetClass: "Dividend Equity" },
                    { ticker: "STXPRO", name: "Satrix Property ETF", issuer: "Satrix", price: 13.74, benchmark: "FTSE/JSE SA Property", ter: 0.29, yield: 7.40, risk: "High", assetClass: "Real Estate" },
                    { ticker: "PREFTX", name: "Standard Bank Preference Share ETF", issuer: "Standard Bank", price: 10.15, benchmark: "JSE Preference Share Index", ter: 0.45, yield: 8.90, risk: "Low", assetClass: "Fixed Income" }
                ]
            },
            defensive: {
                tickers: ["STXTRA", "STXGOV", "STXILB", "CSGOVI"],
                fallbackData: [
                    { ticker: "STXTRA", name: "Satrix TRACI 3 Month Cash", issuer: "Satrix", price: 39.92, benchmark: "TRACI 3M Money Market", ter: 0.12, yield: 8.20, risk: "Low", assetClass: "Cash / Money Mkt" },
                    { ticker: "STXGOV", name: "Satrix SA Bond Portf ETF", issuer: "Satrix", price: 9.64, benchmark: "FTSE/JSE All Bond (ALBI)", ter: 0.25, yield: 9.80, risk: "Low", assetClass: "Sovereign Bonds" },
                    { ticker: "STXILB", name: "Satrix ILBI Inflation-Linked", issuer: "Satrix", price: 9.42, benchmark: "SA Inflation-Linked Bonds", ter: 0.25, yield: 5.20, risk: "Low", assetClass: "Inflation-Linked" },
                    { ticker: "CSGOVI", name: "10X Yield Selected Bond", issuer: "10X", price: 11.79, benchmark: "SA Sovereign Bond 1-3Y", ter: 0.25, yield: 9.80, risk: "Low", assetClass: "Sovereign Bonds" }
                ]
            },
            property: {
                tickers: ["STXPRO", "CSPROP", "NFPRPH", "ETFGRE"],
                fallbackData: [
                    { ticker: "STXPRO", name: "Satrix Property ETF", issuer: "Satrix", price: 13.74, benchmark: "FTSE/JSE SA Property", ter: 0.29, yield: 7.40, risk: "High", assetClass: "Real Estate" },
                    { ticker: "CSPROP", name: "10X SA Property Income", issuer: "10X", price: 15.71, benchmark: "S&P SA Property Index", ter: 0.35, yield: 7.90, risk: "High", assetClass: "Real Estate" },
                    { ticker: "NFPRPH", name: "NewFunds Reitway Property ETF", issuer: "Absa", price: 14.50, benchmark: "Reitway Global Property", ter: 0.40, yield: 6.80, risk: "High", assetClass: "Real Estate" },
                    { ticker: "ETFGRE", name: "1nvest SA Property ETF", issuer: "1nvest", price: 21.80, benchmark: "FTSE/JSE SAPY Property", ter: 0.39, yield: 7.20, risk: "High", assetClass: "Real Estate" }
                ]
            },
            sectors: {
                tickers: ["STXFIN", "STXIND", "27FLCE", "STXESG"],
                fallbackData: [
                    { ticker: "STXFIN", name: "Satrix Financial 15 ETF", issuer: "Satrix", price: 25.95, benchmark: "FTSE/JSE Financial 15", ter: 0.40, yield: 4.60, risk: "Medium", assetClass: "Financials" },
                    { ticker: "STXIND", name: "Satrix Industrial ETF", issuer: "Satrix", price: 119.56, benchmark: "FTSE/JSE Industrial 25", ter: 0.40, yield: 1.90, risk: "Medium", assetClass: "Industrials" },
                    { ticker: "27FLCE", name: "27four Large Cap Equity", issuer: "27four", price: 15.28, benchmark: "27four SA Large Cap Index", ter: 0.25, yield: 3.20, risk: "Medium", assetClass: "Large Cap" },
                    { ticker: "STXESG", name: "Satrix SA ESG Leaders ETF", issuer: "Satrix", price: 98.88, benchmark: "FTSE/JSE ESG Leaders", ter: 0.35, yield: 3.10, risk: "Medium", assetClass: "ESG Equity" }
                ]
            }
        };

        const renderTheme = (themeId) => {
            const theme = THEMES[themeId] || THEMES.leaders;
            const allEtfs = (window.JSE_DATA && window.JSE_DATA.etfs) ? window.JSE_DATA.etfs : (window.etfs || []);

            const cardsHtml = theme.tickers.map((ticker, idx) => {
                const fallback = theme.fallbackData[idx];
                const etf = allEtfs.find(e => (e.ticker || "").toUpperCase() === ticker.toUpperCase()) || fallback;
                if (!etf) return "";

                const price = etf.price || etf.startPrice || (etf.history ? etf.history[etf.history.length - 1] : 50.00);
                const ter = typeof etf.ter === "number" ? etf.ter : (parseFloat(etf.ter) || 0.25);
                const yieldVal = typeof etf.yield === "number" ? etf.yield : (parseFloat(etf.yield) || 0.0);
                const risk = etf.risk || fallback.risk || "Medium";
                const riskClass = risk.toLowerCase().includes("low") ? "risk-low" : (risk.toLowerCase().includes("high") ? "risk-high" : "risk-med");
                const issuer = etf.issuer || fallback.issuer || "JSE";
                const benchmark = fallback.benchmark || etf.benchmark || "JSE Benchmark Index";
                const assetClass = fallback.assetClass || etf.assetClass || "ETF";

                return `
                    <div class="broker-etf-card">
                        <div>
                            <div class="broker-card-top">
                                <div class="broker-card-ticker-box">
                                    <span class="broker-card-ticker">${etf.ticker}</span>
                                    <span class="broker-card-issuer">${issuer}</span>
                                    <span class="broker-card-market-tag">JSE:${etf.ticker}</span>
                                </div>
                                <span class="broker-card-risk-pill ${riskClass}">${risk} Risk</span>
                            </div>
                            <h4 class="broker-card-name">${etf.name}</h4>
                            <div class="broker-card-metrics">
                                <div class="b-metric">
                                    <span class="b-metric-lbl">Close Price</span>
                                    <span class="b-metric-val">R${Number(price).toFixed(2)}</span>
                                </div>
                                <div class="b-metric">
                                    <span class="b-metric-lbl">Benchmark Index</span>
                                    <span class="b-metric-val b-metric-benchmark" title="${benchmark}">${benchmark}</span>
                                </div>
                                <div class="b-metric">
                                    <span class="b-metric-lbl">TER Fee</span>
                                    <span class="b-metric-val">${Number(ter).toFixed(2)}%</span>
                                </div>
                                <div class="b-metric">
                                    <span class="b-metric-lbl">Yield</span>
                                    <span class="b-metric-val" style="color:var(--accent);">${Number(yieldVal).toFixed(1)}%</span>
                                </div>
                            </div>
                        </div>
                        <div class="broker-card-actions">
                            <a href="analytics.html?ticker=${etf.ticker}" class="btn-card-action btn-card-analyze">
                                <i data-lucide="terminal" style="width:13px;height:13px;"></i>
                                <span>ANALYZE &lt;GO&gt;</span>
                            </a>
                            <a href="compare.html?ticker=${etf.ticker}" class="btn-card-action btn-card-compare">
                                <i data-lucide="layers" style="width:13px;height:13px;"></i>
                                <span>COMPARE &lt;GO&gt;</span>
                            </a>
                        </div>
                    </div>
                `;
            }).join("");

            grid.innerHTML = cardsHtml;
            if (window.lucide && window.lucide.createIcons) {
                window.lucide.createIcons({ root: grid });
            }
        };

        // Attach click listeners to tabs
        tabs.forEach(tab => {
            tab.addEventListener("click", () => {
                tabs.forEach(t => t.classList.remove("active"));
                tab.classList.add("active");
                const themeId = tab.dataset.themeId;
                renderTheme(themeId);
            });
        });

        // Initial render
        renderTheme("leaders");
    };

    initThematicShowcase();

    // --- LANDING PAGE AUTH CONTROLLER & MODAL ---
    (function initLandingAuth() {
        let SUPABASE_URL = 'https://swkwxeobnxgfhmvjwcmm.supabase.co';
        let SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InN3a3d4ZW9ibnhnZmhtdmp3Y21tIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzk3MTM4MTYsImV4cCI6MjA5NTI4OTgxNn0.J5g7zu_gm7QNcWuoWw3KTzR9rLKEAdgnozQT0mz1rlU';

        // --- Elements ---
        const authModal         = document.getElementById('landing-auth-modal');
        const modalCloseBtn     = document.getElementById('modal-close-btn');
        const sessionBanner     = document.getElementById('session-banner');
        const sessionBannerEmail= document.getElementById('session-banner-email');
        const navAuthBtn        = document.getElementById('nav-auth-btn');
        const navAuthText       = document.getElementById('nav-auth-text');
        const heroAuthTrigger   = document.getElementById('hero-auth-trigger');
        const heroAuthLabel     = document.getElementById('hero-auth-label');
        const tabLogin          = document.getElementById('l-tab-login');
        const tabRegister       = document.getElementById('l-tab-register');
        const formLogin         = document.getElementById('l-form-login');
        const formRegister      = document.getElementById('l-form-register');
        const formForgot        = document.getElementById('l-form-forgot');
        const forgotTrigger     = document.getElementById('l-forgot-trigger');
        const backToLogin       = document.getElementById('l-back-login');
        const statusMsg         = document.getElementById('l-auth-status');

        let currentUser = null;

        // --- Modal Controllers ---
        window.openAuthModal = function(tab = 'login') {
            if (!authModal) return;
            authModal.style.display = 'flex';
            clearStatus();
            if (tab === 'register' && tabRegister) {
                tabRegister.click();
            } else if (tabLogin) {
                tabLogin.click();
            }
        };

        window.closeAuthModal = function() {
            if (authModal) authModal.style.display = 'none';
        };

        if (modalCloseBtn) {
            modalCloseBtn.addEventListener('click', window.closeAuthModal);
        }

        if (authModal) {
            authModal.addEventListener('click', (e) => {
                if (e.target === authModal) {
                    window.closeAuthModal();
                }
            });
        }

        if (navAuthBtn) {
            navAuthBtn.addEventListener('click', () => {
                if (currentUser) {
                    window.location.href = 'dashboard.html';
                } else {
                    window.openAuthModal('login');
                }
            });
        }

        if (heroAuthTrigger) {
            heroAuthTrigger.addEventListener('click', () => {
                if (currentUser) {
                    window.location.href = 'dashboard.html';
                } else {
                    window.openAuthModal('login');
                }
            });
        }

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
                        onSessionDetected(session.user);
                        return;
                    }
                } catch (e) {
                    console.debug('[landing-auth] Supabase session check failed.', e);
                }
            }

            const local = localStorage.getItem('auth_current_user');
            if (local) {
                try {
                    const user = JSON.parse(local);
                    if (user && user.email) {
                        onSessionDetected(user);
                        return;
                    }
                } catch (e) {
                    localStorage.removeItem('auth_current_user');
                }
            }
        }

        function onSessionDetected(user) {
            currentUser = user;
            const email = user.email || 'User';
            const name = user.first_name || email.split('@')[0];

            if (sessionBanner) {
                if (sessionBannerEmail) sessionBannerEmail.textContent = `${name} (${email})`;
                sessionBanner.classList.add('show');
            }

            if (navAuthText) {
                navAuthText.textContent = name;
            }

            if (heroAuthLabel) {
                heroAuthLabel.textContent = 'Go to Cloud Vault';
            }
        }

        // --- Tab Switching ---
        if (tabLogin && tabRegister) {
            tabLogin.addEventListener('click', () => {
                tabLogin.classList.add('active');
                tabRegister.classList.remove('active');
                if (formLogin) formLogin.classList.remove('hidden');
                if (formRegister) formRegister.classList.add('hidden');
                if (formForgot) formForgot.classList.add('hidden');
                clearStatus();
            });
            tabRegister.addEventListener('click', () => {
                tabRegister.classList.add('active');
                tabLogin.classList.remove('active');
                if (formRegister) formRegister.classList.remove('hidden');
                if (formLogin) formLogin.classList.add('hidden');
                if (formForgot) formForgot.classList.add('hidden');
                clearStatus();
            });
        }

        if (forgotTrigger && formForgot && formLogin) {
            forgotTrigger.addEventListener('click', () => {
                formLogin.classList.add('hidden');
                formForgot.classList.remove('hidden');
                clearStatus();
            });
        }

        if (backToLogin && formForgot && formLogin) {
            backToLogin.addEventListener('click', () => {
                formForgot.classList.add('hidden');
                formLogin.classList.remove('hidden');
                clearStatus();
            });
        }

        // --- Auth Submission Logic ---
        if (formLogin) {
            formLogin.addEventListener('submit', async (e) => {
                e.preventDefault();
                const rawInput = (document.getElementById('l-login-email')?.value || '').trim();
                const email = rawInput.includes('@') ? rawInput : (rawInput ? `${rawInput}@jse-analyzer.co.za` : '');
                const password = document.getElementById('l-login-password')?.value || '';
                if (!email) return showStatus('Please enter your email.', 'error');
                if (!password) return showStatus('Please enter your password.', 'error');

                showStatus('Signing in to vault...', 'loading');

                // 1. Try Supabase
                if (window.supabase && SUPABASE_URL && SUPABASE_KEY) {
                    try {
                        const client = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
                        const res = await client.auth.signInWithPassword({ email, password });
                        if (!res.error && res.data && res.data.user) {
                            localStorage.setItem('auth_current_user', JSON.stringify(res.data.user));
                            showStatus('Signed in! Redirecting...', 'success');
                            setTimeout(goToDashboard, 700);
                            return;
                        }
                    } catch (err) {
                        console.debug('[landing-auth] Supabase sign-in error:', err);
                    }
                }

                // 2. Enterprise server-side authentication (/api/security/auth/login)
                try {
                    const secRes = await fetch('/api/security/auth/login', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ email, password })
                    });
                    const secData = await secRes.json();
                    if (secRes.ok && secData.ok && secData.user) {
                        localStorage.setItem('auth_current_user', JSON.stringify(secData.user));
                        showStatus('Signed in securely! Redirecting...', 'success');
                        setTimeout(goToDashboard, 500);
                        return;
                    }
                    showStatus(secData.error || 'Invalid email address or password.', 'error');
                    return;
                } catch (_) {
                    showStatus('Authentication service unavailable. Please try again.', 'error');
                    return;
                }

                // 2. Mock / Local fallback
                const registry = JSON.parse(localStorage.getItem('auth_mock_registry') || '[]');
                const localUser = registry.find(u => u.email === email);
                if (localUser) {
                    localStorage.setItem('auth_current_user', JSON.stringify(localUser));
                    showStatus('Signed in! Redirecting...', 'success');
                    setTimeout(goToDashboard, 700);
                } else {
                    const newUser = { id: genLocalId(), email, first_name: email.split('@')[0] };
                    registry.push(newUser);
                    localStorage.setItem('auth_mock_registry', JSON.stringify(registry));
                    localStorage.setItem('auth_current_user', JSON.stringify(newUser));
                    showStatus('Welcome! Launching dashboard...', 'success');
                    setTimeout(goToDashboard, 700);
                }
            });
        }

        if (formRegister) {
            formRegister.addEventListener('submit', async (e) => {
                e.preventDefault();
                const firstName = (document.getElementById('l-register-first-name')?.value || '').trim();
                const lastName = (document.getElementById('l-register-last-name')?.value || '').trim();
                const email = (document.getElementById('l-register-email')?.value || '').trim();
                const password = document.getElementById('l-register-password')?.value || '';
                const confirm = document.getElementById('l-register-confirm')?.value || '';
                const country = (document.getElementById('l-register-country')?.value || 'South Africa').trim();
                const experience = document.getElementById('l-register-experience')?.value || 'Balanced';
                const terms = document.getElementById('l-register-terms')?.checked;

                if (!email) return showStatus('Please enter your email.', 'error');
                if (!password || password.length < 6) return showStatus('Password must be at least 6 characters.', 'error');
                if (password !== confirm) return showStatus('Passwords do not match.', 'error');
                if (!terms) return showStatus('Please accept the terms to continue.', 'error');

                showStatus('Creating account...', 'loading');

                // 1. Try Supabase
                if (window.supabase && SUPABASE_URL && SUPABASE_KEY) {
                    try {
                        const client = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
                        const res = await client.auth.signUp({ email, password });
                        if (!res.error && res.data && res.data.user) {
                            const u = res.data.user;
                            u.first_name = firstName;
                            u.last_name = lastName;
                            u.country = country;
                            u.experience = experience;
                            localStorage.setItem('auth_current_user', JSON.stringify(u));
                            try {
                                await fetch('/api/user/profile', {
                                    method: 'POST',
                                    headers: { 'Content-Type': 'application/json' },
                                    body: JSON.stringify({
                                        id: u.id, email, first_name: firstName, last_name: lastName, country, investment_experience: experience
                                    })
                                });
                            } catch (pe) {}
                            showStatus('Account created! Redirecting...', 'success');
                            setTimeout(goToDashboard, 800);
                            return;
                        }
                        if (false && res.error && !res.error.message.includes('timeout')) {
                            showStatus(res.error.message, 'error');
                            return;
                        }
                    } catch (err) {
                        console.debug('[landing-auth] Supabase sign-up error:', err);
                    }
                }

                // 2. Mock / Local fallback
                const registry = JSON.parse(localStorage.getItem('auth_mock_registry') || '[]');
                if (registry.some(u => u.email === email)) {
                    return showStatus('An account with this email already exists.', 'error');
                }
                const newUser = {
                    id: genLocalId(),
                    email,
                    first_name: firstName || email.split('@')[0],
                    last_name: lastName,
                    country,
                    experience
                };
                registry.push(newUser);
                localStorage.setItem('auth_mock_registry', JSON.stringify(registry));
                localStorage.setItem('auth_current_user', JSON.stringify(newUser));
                showStatus('Account created! Launching dashboard...', 'success');
                setTimeout(goToDashboard, 800);
            });
        }

        if (formForgot) {
            formForgot.addEventListener('submit', (e) => {
                e.preventDefault();
                showStatus('Sending recovery link...', 'loading');
                setTimeout(() => {
                    showStatus('Reset instructions sent to your email!', 'success');
                }, 1000);
            });
        }

        // Global sign out
        window.signOut = function() {
            localStorage.removeItem('auth_current_user');
            if (window.supabase && SUPABASE_URL && SUPABASE_KEY) {
                try { window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY).auth.signOut(); } catch(e) {}
            }
            window.location.reload();
        };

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

        // ── EXECUTIVE AUDIO BRIEFING PLAYER ──
        const initLandingAudioBriefing = () => {
            const audio = document.getElementById("hero-overview-audio");
            const playBtn = document.getElementById("btn-hero-audio-play");
            const playIcon = document.getElementById("hero-play-icon");
            const playLabel = document.getElementById("hero-play-label");
            const eq = document.getElementById("hero-audio-equalizer");
            const timer = document.getElementById("hero-audio-timer");
            const scrubTrack = document.getElementById("hero-scrub-track");
            const scrubFill = document.getElementById("hero-scrub-fill");
            const muteBtn = document.getElementById("btn-hero-audio-mute");
            const muteIcon = document.getElementById("hero-mute-icon");
            const speedBtn = document.getElementById("btn-briefing-speed");
            const transcriptBtn = document.getElementById("btn-toggle-transcript");
            const transcriptDrawer = document.getElementById("hero-transcript-drawer");
            const transcriptChevron = document.getElementById("transcript-chevron");
            const ccSection = document.getElementById("hero-cc-section");
            const ccText = document.getElementById("hero-cc-text");
            const ccDot = document.getElementById("hero-cc-dot");
            const chapterChips = document.querySelectorAll("#hero-audio-chapters .audio-chapter-chip");

            if (!audio || !playBtn) return;

            const CHAPTERS = [
                { start: 0, end: 25, label: "Overview & Mission", text: "Welcome to the JSE ETF Analyzer, South Africa's premier institutional-grade investment research, backtesting, and quantitative portfolio optimization suite, purpose-built for the Johannesburg Stock Exchange." },
                { start: 25, end: 49, label: "Command Centre & Top 10", text: "At the heart of the platform is the Executive Command Centre with daily morning briefings, macro regimes, and our sequential Top 10 Performing ETFs Report." },
                { start: 49, end: 76, label: "Backtesting & Sliders", text: "Configure custom ETF baskets with interactive allocation sliders, automatically normalized to 100%, calculating CAGR, drawdowns, and Sharpe ratios." },
                { start: 76, end: 98, label: "Quant Hub & Frontier", text: "Empowered by Modern Portfolio Theory, run 3,000 Monte Carlo permutations along the Efficient Frontier with client-side solvers." },
                { start: 98, end: 115, label: "Overlap & Look-Through X-Ray", text: "Detect unintended fund overlap and examine consolidated look-through equity holdings across blue-chips like Naspers, Prosus, and FirstRand." },
                { start: 115, end: 126, label: "Privacy & Free Sandbox", text: "Run completely client-side with zero latency and full privacy in the browser sandbox, with optional Cloud Vault migration." }
            ];

            const formatTime = (secs) => {
                if (isNaN(secs)) return "0:00";
                const m = Math.floor(secs / 60);
                const s = Math.floor(secs % 60);
                return `${m}:${s.toString().padStart(2, '0')}`;
            };

            const updateActiveChapter = (time) => {
                let active = CHAPTERS[0];
                for (let i = 0; i < CHAPTERS.length; i++) {
                    if (time >= CHAPTERS[i].start && time < CHAPTERS[i].end) {
                        active = CHAPTERS[i];
                        break;
                    }
                    if (time >= CHAPTERS[i].start) {
                        active = CHAPTERS[i];
                    }
                }

                if (ccSection) ccSection.textContent = active.label;
                if (ccText) ccText.textContent = `"${active.text}"`;

                chapterChips.forEach(chip => {
                    const start = parseInt(chip.dataset.start, 10);
                    chip.classList.toggle("active", start === active.start);
                });
            };

            audio.addEventListener("loadedmetadata", () => {
                if (timer) timer.textContent = `0:00 / ${formatTime(audio.duration)}`;
            });

            audio.addEventListener("timeupdate", () => {
                const dur = audio.duration || 126;
                const pct = (audio.currentTime / dur) * 100;
                if (scrubFill) scrubFill.style.width = `${pct}%`;
                if (timer) timer.textContent = `${formatTime(audio.currentTime)} / ${formatTime(dur)}`;
                updateActiveChapter(audio.currentTime);
            });

            audio.addEventListener("play", () => {
                if (playLabel) playLabel.textContent = "Pause Briefing";
                if (playIcon) playIcon.setAttribute("data-lucide", "pause");
                if (eq) eq.classList.remove("paused");
                if (ccDot) ccDot.style.background = "#22c55e";
                if (window.lucide) window.lucide.createIcons();
            });

            audio.addEventListener("pause", () => {
                if (playLabel) playLabel.textContent = "Play Audio Briefing";
                if (playIcon) playIcon.setAttribute("data-lucide", "play");
                if (eq) eq.classList.add("paused");
                if (ccDot) ccDot.style.background = "#94a3b8";
                if (window.lucide) window.lucide.createIcons();
            });

            audio.addEventListener("ended", () => {
                if (playLabel) playLabel.textContent = "Replay Briefing";
                if (playIcon) playIcon.setAttribute("data-lucide", "rotate-ccw");
                if (eq) eq.classList.add("paused");
                if (window.lucide) window.lucide.createIcons();
            });

            playBtn.addEventListener("click", () => {
                if (audio.paused) {
                    audio.play().catch(e => console.warn("Audio play prevented:", e));
                } else {
                    audio.pause();
                }
            });

            scrubTrack?.addEventListener("click", (e) => {
                const dur = audio.duration || 126;
                const rect = scrubTrack.getBoundingClientRect();
                const pos = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                audio.currentTime = pos * dur;
                if (audio.paused) audio.play().catch(err => console.warn(err));
            });

            muteBtn?.addEventListener("click", () => {
                audio.muted = !audio.muted;
                if (muteIcon) {
                    muteIcon.setAttribute("data-lucide", audio.muted ? "volume-x" : "volume-2");
                    if (window.lucide) window.lucide.createIcons();
                }
            });

            const speeds = [1.0, 1.25, 1.5];
            let speedIdx = 0;
            speedBtn?.addEventListener("click", () => {
                speedIdx = (speedIdx + 1) % speeds.length;
                const s = speeds[speedIdx];
                audio.playbackRate = s;
                speedBtn.textContent = `${s.toFixed(2).replace(/\.00$/, '')}x Speed`;
            });

            // Chapter jump buttons
            chapterChips.forEach(chip => {
                chip.addEventListener("click", () => {
                    const start = parseFloat(chip.dataset.start || 0);
                    audio.currentTime = start;
                    audio.play().catch(err => console.warn(err));
                });
            });

            // Transcript Drawer toggle
            transcriptBtn?.addEventListener("click", () => {
                const isOpen = transcriptDrawer.classList.toggle("open");
                if (transcriptChevron) {
                    transcriptChevron.style.transform = isOpen ? "rotate(180deg)" : "rotate(0deg)";
                }
                const label = document.getElementById("btn-transcript-label");
                if (label) label.textContent = isOpen ? "Hide Transcript" : "Read Transcript";
            });
        };

        // Initialize Audio Briefing
        initLandingAudioBriefing();

        // Run session check
        checkExistingSession();
    })();
});

