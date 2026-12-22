/**
 * guestTutorial.js
 * Interactive Online Help Tutorial: Guest Portfolio Builder & Zero-Loss Cloud Migration
 * Based on docs/GUEST_PORTFOLIO_GUIDE.md
 */

export const GUEST_TUTORIAL_STEPS = [
    {
        id: 'sandbox-intro',
        stepNumber: 1,
        title: 'The Local Sandbox Architecture',
        subtitle: 'Build and analyze portfolios immediately — zero login or registration required',
        badge: 'Part 1: Guest Mode',
        content: `
            <p>JSE ETF Analyzer uses an isolated <strong>Local Sandbox</strong> architecture. When you enter the application as a guest, the complete analytical engine boots immediately into your browser's local memory (<code>localStorage</code>).</p>
            <div class="gt-diagram-box">
                <div class="gt-node active">
                    <span class="gt-node-label">Landing Page</span>
                    <span class="gt-node-sub">"Launch Dashboard"</span>
                </div>
                <div class="gt-arrow">➔</div>
                <div class="gt-node highlight">
                    <span class="gt-node-label">Local Sandbox</span>
                    <span class="gt-node-sub">Browser Memory</span>
                </div>
                <div class="gt-arrow">➔</div>
                <div class="gt-node">
                    <span class="gt-node-label">Portfolio Builder</span>
                    <span class="gt-node-sub">Full Quant Engine</span>
                </div>
            </div>
            <p class="gt-note"><strong>Why this matters:</strong> You test strategies, backtest multi-asset allocations, and monitor watchlists without credit cards, tracking cookies, or passwords.</p>
        `,
        interactiveType: 'sandbox-checker'
    },
    {
        id: 'research-watchlist',
        stepNumber: 2,
        title: 'Research & Star Funds to Watchlist',
        subtitle: 'Browse 142+ JSE ETFs and save your top candidates locally',
        badge: 'Part 1: Research',
        content: `
            <p>In the <strong>ETF Explorer</strong> and <strong>Screener</strong>, you can filter funds by asset class, fee (TER), and dividend yield. Star funds to pin them to your browser's persistent watchlist.</p>
            <p style="font-size:12px; color:var(--text-secondary); margin-bottom:12px;">Try clicking the star icons below to see how funds are tracked in the sandbox:</p>
        `,
        interactiveType: 'mini-screener'
    },
    {
        id: 'custom-builder',
        stepNumber: 3,
        title: 'Build a Custom Model with Allocation Sliders',
        subtitle: 'Combine funds, adjust weights, and compute real-time blended metrics',
        badge: 'Part 1: Portfolio Building',
        content: `
            <p>Inside the <strong>Portfolio Builder</strong> (<a href="portfolios.html" style="color:var(--accent); text-decoration:underline;">portfolios.html</a>), select the <em>Custom Builder</em> tab to add ETFs and set target allocation weights.</p>
            <p style="font-size:12px; color:var(--text-secondary); margin-bottom:12px;">Adjust the sliders below to see the weighted expense ratio (TER), yield, and asset breakdown calculate in real-time:</p>
        `,
        interactiveType: 'interactive-builder'
    },
    {
        id: 'backtest-simulation',
        stepNumber: 4,
        title: 'Run Historical Risk & Performance Backtests',
        subtitle: 'Simulate CAGR, Sharpe ratio, and drawdowns stored in browser state',
        badge: 'Part 1: Backtesting',
        content: `
            <p>Once your allocation equals 100%, the backtesting engine simulates historical growth from daily JSE price records. Your custom model metrics are saved directly in <code>state.customAllocations</code>.</p>
            <p style="font-size:12px; color:var(--text-secondary); margin-bottom:12px;">Click below to simulate running the 3-Year historical backtest for your custom 50/50 model:</p>
        `,
        interactiveType: 'mini-backtest'
    },
    {
        id: 'cloud-conversion',
        stepNumber: 5,
        title: 'Zero-Data-Loss Cloud Conversion',
        subtitle: 'Seamlessly migrate your local sandbox data into a permanent Supabase Cloud Vault',
        badge: 'Part 2: Cloud Sync',
        content: `
            <p>When you want multi-device synchronization, automated daily portfolio tracking, or multiple named portfolios, you can convert from guest to an authenticated user with <strong>zero data loss</strong>.</p>
            <div class="gt-diagram-box">
                <div class="gt-node">
                    <span class="gt-node-label">Guest Sandbox</span>
                    <span class="gt-node-sub">2 ETFs &amp; Watchlist</span>
                </div>
                <div class="gt-arrow">➔</div>
                <div class="gt-node highlight">
                    <span class="gt-node-label">"Save Your Work"</span>
                    <span class="gt-node-sub">Automated Migration</span>
                </div>
                <div class="gt-arrow">➔</div>
                <div class="gt-node active">
                    <span class="gt-node-label">Cloud Vault</span>
                    <span class="gt-node-sub">Supabase Synced</span>
                </div>
            </div>
            <p style="font-size:12px; color:var(--text-secondary); margin-bottom:12px;">Test the simulated migration prompt below to see how guest data transfers seamlessly into your account:</p>
        `,
        interactiveType: 'migration-simulator'
    }
];

// Interactive Tutorial State
let currentStepIndex = 0;
let tutorialWatchlist = { STX40: true, SYG500: true, GLD: false };
let tutorialWeights = { STX40: 50, SYG500: 50 };
let tutorialBacktestRun = false;
let tutorialMigrationComplete = false;

/**
 * Start the Interactive Guest Portfolio Tutorial
 */
export function startGuestPortfolioTutorial(stepNumber = 1) {
    currentStepIndex = Math.max(0, Math.min(stepNumber - 1, GUEST_TUTORIAL_STEPS.length - 1));

    // Ensure modal container exists in DOM
    let modal = document.getElementById('guest-tutorial-modal');
    if (!modal) {
        modal = createTutorialModalContainer();
        document.body.appendChild(modal);
    }

    modal.classList.remove('hide');
    modal.style.display = 'flex';
    document.body.style.overflow = 'hidden';

    renderCurrentStep();
    window.addEventListener('keydown', handleTutorialKeyDown);
}

/**
 * Close the Interactive Tutorial Modal
 */
export function closeGuestPortfolioTutorial() {
    const modal = document.getElementById('guest-tutorial-modal');
    if (modal) {
        modal.classList.add('hide');
        modal.style.display = 'none';
    }
    document.body.style.overflow = '';
    window.removeEventListener('keydown', handleTutorialKeyDown);
}

function handleTutorialKeyDown(e) {
    if (e.key === 'ArrowRight' || e.key === 'PageDown') {
        goToNextStep();
    } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        goToPrevStep();
    } else if (e.key === 'Escape') {
        closeGuestPortfolioTutorial();
    }
}

/**
 * Creates the modal shell if not already present in the DOM
 */
function createTutorialModalContainer() {
    const wrapper = document.createElement('div');
    wrapper.id = 'guest-tutorial-modal';
    wrapper.className = 'guest-tutorial-backdrop hide';
    wrapper.setAttribute('role', 'dialog');
    wrapper.setAttribute('aria-modal', 'true');
    wrapper.setAttribute('aria-label', 'Interactive Guest Portfolio Tutorial');

    wrapper.innerHTML = `
        <div class="guest-tutorial-card glass-box">
            <!-- Modal Header -->
            <div class="gt-header">
                <div class="gt-header-left">
                    <span class="gt-pill-badge" id="gt-header-badge">Part 1: Guest Mode</span>
                    <span class="gt-step-indicator" id="gt-step-counter">Step 1 of 5</span>
                </div>
                <div class="gt-header-right">
                    <button type="button" class="gt-close-btn" id="btn-close-guest-tutorial" title="Close Tutorial">&times;</button>
                </div>
            </div>

            <!-- Progress Bar Tracker -->
            <div class="gt-progress-track">
                <div class="gt-progress-fill" id="gt-progress-bar" style="width: 20%;"></div>
            </div>

            <!-- Dynamic Body Content -->
            <div class="gt-body" id="gt-body-content">
                <!-- Injected by renderCurrentStep() -->
            </div>

            <!-- Footer Navigation -->
            <div class="gt-footer">
                <button type="button" class="gt-btn-secondary" id="gt-btn-prev" style="visibility: hidden;">
                    &larr; Previous Step
                </button>
                <div class="gt-dots" id="gt-stepper-dots"></div>
                <button type="button" class="gt-btn-primary" id="gt-btn-next">
                    Next Step &rarr;
                </button>
            </div>
        </div>
    `;

    // Wire up events
    wrapper.querySelector('#btn-close-guest-tutorial').addEventListener('click', closeGuestPortfolioTutorial);
    wrapper.addEventListener('click', (e) => {
        if (e.target === wrapper) closeGuestPortfolioTutorial();
    });

    wrapper.querySelector('#gt-btn-prev').addEventListener('click', goToPrevStep);
    wrapper.querySelector('#gt-btn-next').addEventListener('click', goToNextStep);

    return wrapper;
}

function goToNextStep() {
    if (currentStepIndex < GUEST_TUTORIAL_STEPS.length - 1) {
        currentStepIndex++;
        renderCurrentStep();
    } else {
        // Completed tutorial
        localStorage.setItem('jse_guest_tutorial_completed', 'true');
        closeGuestPortfolioTutorial();
        if (window.switchTabTo) {
            window.switchTabTo('portfolios');
        }
    }
}

function goToPrevStep() {
    if (currentStepIndex > 0) {
        currentStepIndex--;
        renderCurrentStep();
    }
}

/**
 * Renders the active step into the modal card
 */
function renderCurrentStep() {
    const step = GUEST_TUTORIAL_STEPS[currentStepIndex];
    const total = GUEST_TUTORIAL_STEPS.length;

    const counter = document.getElementById('gt-step-counter');
    const badge = document.getElementById('gt-header-badge');
    const progressBar = document.getElementById('gt-progress-bar');
    const body = document.getElementById('gt-body-content');
    const prevBtn = document.getElementById('gt-btn-prev');
    const nextBtn = document.getElementById('gt-btn-next');
    const dots = document.getElementById('gt-stepper-dots');

    if (counter) counter.textContent = `Step ${currentStepIndex + 1} of ${total}`;
    if (badge) badge.textContent = step.badge;
    if (progressBar) progressBar.style.width = `${((currentStepIndex + 1) / total) * 100}%`;

    if (prevBtn) {
        prevBtn.style.visibility = currentStepIndex === 0 ? 'hidden' : 'visible';
    }

    if (nextBtn) {
        if (currentStepIndex === total - 1) {
            nextBtn.innerHTML = 'Finish &amp; Open Builder &check;';
            nextBtn.classList.add('finish-mode');
        } else {
            nextBtn.innerHTML = 'Next Step &rarr;';
            nextBtn.classList.remove('finish-mode');
        }
    }

    // Render stepper dots
    if (dots) {
        dots.innerHTML = GUEST_TUTORIAL_STEPS.map((s, idx) => `
            <button type="button" class="gt-dot ${idx === currentStepIndex ? 'active' : ''} ${idx < currentStepIndex ? 'done' : ''}" data-step="${idx}" title="Go to Step ${idx + 1}"></button>
        `).join('');

        dots.querySelectorAll('.gt-dot').forEach(btn => {
            btn.addEventListener('click', () => {
                const stepIdx = parseInt(btn.dataset.step, 10);
                if (!isNaN(stepIdx)) {
                    currentStepIndex = stepIdx;
                    renderCurrentStep();
                }
            });
        });
    }

    // Render step body with interactive widget
    if (body) {
        body.innerHTML = `
            <div class="gt-step-header">
                <h2 class="gt-step-title">${step.title}</h2>
                <p class="gt-step-subtitle">${step.subtitle}</p>
            </div>
            <div class="gt-step-text">
                ${step.content}
            </div>
            <div class="gt-interactive-widget" id="gt-widget-area">
                ${renderInteractiveWidget(step.interactiveType)}
            </div>
        `;

        // Attach listeners for specific interactive widgets
        attachWidgetListeners(step.interactiveType);
    }

    if (window.lucide && window.lucide.createIcons) {
        window.lucide.createIcons();
    }
}

/**
 * Returns HTML for the interactive component of each step
 */
function renderInteractiveWidget(type) {
    switch (type) {
        case 'sandbox-checker': {
            const hasCustom = !!localStorage.getItem('jse_custom_allocations');
            const hasWatchlist = !!localStorage.getItem('jse_watchlist');
            return `
                <div class="gt-widget-box sandbox-status-box">
                    <div class="gt-widget-header">
                        <div style="display:flex; align-items:center; gap:8px;">
                            <span class="pulse-dot" style="background:#22c55e;"></span>
                            <strong style="font-size:12.5px; color:var(--text-primary);">Live Browser Sandbox Inspector</strong>
                        </div>
                        <span class="portfolio-badge" style="font-size:9.5px; background:rgba(34,197,94,0.1); color:#22c55e; border:1px solid rgba(34,197,94,0.25);">Connected (localStorage)</span>
                    </div>
                    <div class="gt-sandbox-grid">
                        <div class="gt-stat-cell">
                            <span class="cell-label">Sandbox Storage</span>
                            <span class="cell-val" style="color:#22c55e;">Client-side Only</span>
                        </div>
                        <div class="gt-stat-cell">
                            <span class="cell-label">Requires Account</span>
                            <span class="cell-val" style="color:var(--accent);">No (0% Friction)</span>
                        </div>
                        <div class="gt-stat-cell">
                            <span class="cell-label">Active Sandbox Data</span>
                            <span class="cell-val" id="gt-active-sandbox-status">${hasCustom || hasWatchlist ? 'Active Models Detected' : 'Clean Sandbox Ready'}</span>
                        </div>
                    </div>
                    <div style="display:flex; gap:10px; margin-top:12px;">
                        <button type="button" class="gt-action-btn" id="btn-test-sandbox">
                            <i data-lucide="database" style="width:12px; height:12px;"></i> Inspect Local Storage
                        </button>
                    </div>
                    <div id="gt-sandbox-inspect-output" class="gt-json-preview hide"></div>
                </div>
            `;
        }

        case 'mini-screener': {
            return `
                <div class="gt-widget-box">
                    <div class="gt-widget-header">
                        <strong style="font-size:12px; color:var(--text-primary);">Interactive ETF Screener Sandbox</strong>
                        <span style="font-size:11px; color:var(--text-muted);">Click ★ to toggle local watchlist</span>
                    </div>
                    <div class="gt-screener-cards">
                        <!-- STX40 -->
                        <div class="gt-etf-card ${tutorialWatchlist.STX40 ? 'is-watched' : ''}" id="card-stx40">
                            <div class="etf-card-top">
                                <div>
                                    <span class="etf-code">STX40</span>
                                    <span class="etf-issuer">Satrix Top 40</span>
                                </div>
                                <button type="button" class="gt-star-btn ${tutorialWatchlist.STX40 ? 'active' : ''}" data-ticker="STX40" title="Toggle Watchlist">
                                    ${tutorialWatchlist.STX40 ? '★ Saved' : '☆ Star'}
                                </button>
                            </div>
                            <div class="etf-metrics-row">
                                <div>TER: <strong>0.12%</strong></div>
                                <div>Yield: <strong>2.80%</strong></div>
                                <div>Class: <strong>SA Equity</strong></div>
                            </div>
                        </div>

                        <!-- SYG500 -->
                        <div class="gt-etf-card ${tutorialWatchlist.SYG500 ? 'is-watched' : ''}" id="card-syg500">
                            <div class="etf-card-top">
                                <div>
                                    <span class="etf-code">SYG500</span>
                                    <span class="etf-issuer">Sygnia S&P 500</span>
                                </div>
                                <button type="button" class="gt-star-btn ${tutorialWatchlist.SYG500 ? 'active' : ''}" data-ticker="SYG500" title="Toggle Watchlist">
                                    ${tutorialWatchlist.SYG500 ? '★ Saved' : '☆ Star'}
                                </button>
                            </div>
                            <div class="etf-metrics-row">
                                <div>TER: <strong>0.16%</strong></div>
                                <div>Yield: <strong>1.20%</strong></div>
                                <div>Class: <strong>Global Equity</strong></div>
                            </div>
                        </div>

                        <!-- GLD -->
                        <div class="gt-etf-card ${tutorialWatchlist.GLD ? 'is-watched' : ''}" id="card-gld">
                            <div class="etf-card-top">
                                <div>
                                    <span class="etf-code">GLD</span>
                                    <span class="etf-issuer">1nvest Gold ETF</span>
                                </div>
                                <button type="button" class="gt-star-btn ${tutorialWatchlist.GLD ? 'active' : ''}" data-ticker="GLD" title="Toggle Watchlist">
                                    ${tutorialWatchlist.GLD ? '★ Saved' : '☆ Star'}
                                </button>
                            </div>
                            <div class="etf-metrics-row">
                                <div>TER: <strong>0.25%</strong></div>
                                <div>Yield: <strong>0.00%</strong></div>
                                <div>Class: <strong>Commodities</strong></div>
                            </div>
                        </div>
                    </div>
                    <div class="gt-watchlist-summary" id="gt-watchlist-status">
                        <i data-lucide="bookmark" style="width:12px; height:12px; color:var(--accent);"></i>
                        <span>Saved to Browser Watchlist: <strong>${Object.keys(tutorialWatchlist).filter(k => tutorialWatchlist[k]).join(', ')}</strong></span>
                    </div>
                </div>
            `;
        }

        case 'interactive-builder': {
            const totalWeight = tutorialWeights.STX40 + tutorialWeights.SYG500;
            const weightedTer = ((tutorialWeights.STX40 * 0.12 + tutorialWeights.SYG500 * 0.16) / 100).toFixed(2);
            const weightedYield = ((tutorialWeights.STX40 * 2.80 + tutorialWeights.SYG500 * 1.20) / 100).toFixed(2);
            return `
                <div class="gt-widget-box">
                    <div class="gt-widget-header">
                        <strong style="font-size:12px; color:var(--text-primary);">Interactive Allocation Sliders</strong>
                        <button type="button" class="gt-pill-action" id="btn-equal-weight">Equal Weight (50 / 50)</button>
                    </div>

                    <!-- Slider 1: STX40 -->
                    <div class="gt-slider-row">
                        <div class="gt-slider-info">
                            <span style="font-weight:700; color:var(--accent);">STX40</span>
                            <span style="font-size:11px; color:var(--text-muted);">(Satrix 40 - SA Equity)</span>
                            <strong style="margin-left:auto; font-size:12px;" id="val-stx40">${tutorialWeights.STX40}%</strong>
                        </div>
                        <input type="range" id="slider-stx40" min="0" max="100" value="${tutorialWeights.STX40}" class="custom-slider">
                    </div>

                    <!-- Slider 2: SYG500 -->
                    <div class="gt-slider-row" style="margin-top:10px;">
                        <div class="gt-slider-info">
                            <span style="font-weight:700; color:var(--purple);">SYG500</span>
                            <span style="font-size:11px; color:var(--text-muted);">(Sygnia S&P 500 - Offshore)</span>
                            <strong style="margin-left:auto; font-size:12px;" id="val-syg500">${tutorialWeights.SYG500}%</strong>
                        </div>
                        <input type="range" id="slider-syg500" min="0" max="100" value="${tutorialWeights.SYG500}" class="custom-slider">
                    </div>

                    <!-- Total Weight Bar -->
                    <div style="margin-top:12px;">
                        <div style="display:flex; justify-content:space-between; font-size:11px; margin-bottom:4px;">
                            <span>Total Allocation:</span>
                            <strong id="val-total-weight" style="color:${totalWeight === 100 ? '#22c55e' : '#e55661'};">${totalWeight}% ${totalWeight === 100 ? '✓ Ready' : '(Must equal 100%)'}</strong>
                        </div>
                        <div class="gt-allocation-bar">
                            <div id="bar-stx40" style="width:${tutorialWeights.STX40}%; background:var(--accent); height:100%; transition:width 0.2s;"></div>
                            <div id="bar-syg500" style="width:${tutorialWeights.SYG500}%; background:var(--purple); height:100%; transition:width 0.2s;"></div>
                        </div>
                    </div>

                    <!-- Blended Real-Time Calculated Metrics -->
                    <div class="gt-metrics-summary-grid">
                        <div class="gt-stat-card">
                            <span class="stat-title">Weighted TER Fee</span>
                            <span class="stat-value" id="calc-weighted-ter" style="color:var(--accent);">${weightedTer}%</span>
                            <span class="stat-sub">Annual holding cost</span>
                        </div>
                        <div class="gt-stat-card">
                            <span class="stat-title">Est. Dividend Yield</span>
                            <span class="stat-value" id="calc-weighted-yield" style="color:#22c55e;">${weightedYield}%</span>
                            <span class="stat-sub">Trailing annual income</span>
                        </div>
                        <div class="gt-stat-card">
                            <span class="stat-title">Asset Diversification</span>
                            <span class="stat-value" id="calc-asset-mix" style="color:var(--text-primary); font-size:12px; line-height:1.4;">${tutorialWeights.STX40}% SA / ${tutorialWeights.SYG500}% Offshore</span>
                            <span class="stat-sub">Dual-engine growth</span>
                        </div>
                    </div>
                </div>
            `;
        }

        case 'mini-backtest': {
            return `
                <div class="gt-widget-box">
                    <div class="gt-widget-header">
                        <strong style="font-size:12px; color:var(--text-primary);">Backtest Simulation (R10,000 Baseline &bull; 3Y Horizon)</strong>
                        <span class="portfolio-badge" style="background:rgba(212, 168, 75,0.1); color:var(--accent); font-size:9.5px;">50% STX40 / 50% SYG500</span>
                    </div>

                    <div style="margin: 14px 0; text-align:center;">
                        <button type="button" class="gt-run-backtest-btn" id="btn-run-demo-backtest">
                            <i data-lucide="play" style="width:13px; height:13px;"></i> Run 3-Year Historical Simulation
                        </button>
                    </div>

                    <div id="gt-backtest-results" class="${tutorialBacktestRun ? '' : 'hide'}" style="margin-top:14px;">
                        <div class="gt-metrics-summary-grid">
                            <div class="gt-stat-card">
                                <span class="stat-title">Final Portfolio Value</span>
                                <span class="stat-value" style="color:#22c55e;">R15,820</span>
                                <span class="stat-sub">+58.2% Total Growth</span>
                            </div>
                            <div class="gt-stat-card">
                                <span class="stat-title">Compound Growth (CAGR)</span>
                                <span class="stat-value" style="color:var(--accent);">+16.5%</span>
                                <span class="stat-sub">Annualized return</span>
                            </div>
                            <div class="gt-stat-card">
                                <span class="stat-title">Sharpe Ratio</span>
                                <span class="stat-value" style="color:#f59e0b;">1.38</span>
                                <span class="stat-sub">Risk-adjusted efficiency</span>
                            </div>
                            <div class="gt-stat-card">
                                <span class="stat-title">Max Drawdown</span>
                                <span class="stat-value" style="color:#e55661;">-12.4%</span>
                                <span class="stat-sub">Tolerated peak-to-trough</span>
                            </div>
                        </div>
                        <div class="gt-chart-preview-box" style="margin-top:10px; background:rgba(0,0,0,0.25); border:1px solid var(--border-color); border-radius:var(--radius-sm); padding:10px; text-align:center;">
                            <span style="font-size:11px; color:var(--text-muted); display:block; margin-bottom:6px;">Simulated Performance Curve vs JSE Top 40 Benchmark</span>
                            <div style="display:flex; justify-content:space-around; font-size:11.5px; font-weight:700;">
                                <span style="color:var(--accent);">Custom 50/50: +58.2%</span>
                                <span style="color:var(--text-muted);">JSE Top 40: +39.1%</span>
                                <span style="color:#22c55e;">Outperformance: +19.1%</span>
                            </div>
                        </div>
                    </div>
                </div>
            `;
        }

        case 'migration-simulator': {
            return `
                <div class="gt-widget-box">
                    <div class="gt-widget-header">
                        <strong style="font-size:12px; color:var(--text-primary);">Zero-Data-Loss Migration Simulator</strong>
                        <span class="portfolio-badge" style="background:rgba(212, 168, 75,0.1); color:var(--purple); font-size:9.5px;">Cloud Vault Sync</span>
                    </div>

                    <div style="margin: 12px 0;">
                        <p style="font-size:12px; color:var(--text-secondary); margin:0 0 10px 0;">When clicking <em>"Sign In"</em> or <em>"Save to Cloud"</em>, the app inspects your active sandbox models and prompts you to preserve them in your new Supabase cloud vault:</p>
                        <button type="button" class="gt-action-btn" id="btn-simulate-migration" style="width:100%; justify-content:center; padding:10px; background:var(--purple-gradient); border:none; color:#fff; font-weight:800;">
                            <i data-lucide="cloud-upload" style="width:14px; height:14px;"></i> Trigger Simulated "Save Your Work" Prompt
                        </button>
                    </div>

                    <!-- Simulated Modal Card -->
                    <div id="gt-simulated-save-dialog" class="${tutorialMigrationComplete ? '' : 'hide'}" style="margin-top:14px; background:rgba(212, 168, 75,0.06); border:1px solid rgba(212, 168, 75,0.3); border-radius:var(--radius-sm); padding:14px;">
                        <div style="display:flex; align-items:center; gap:8px; margin-bottom:8px;">
                            <i data-lucide="shield-check" style="width:16px; height:16px; color:var(--purple);"></i>
                            <strong style="font-size:12.5px; color:var(--text-primary);">Save Your Work Before Creating Account</strong>
                        </div>
                        <p style="font-size:11.5px; color:var(--text-secondary); line-height:1.4; margin:0 0 10px 0;">We detected active portfolio data created in your guest sandbox. If you create an account now, this data will be automatically saved to your new Cloud Vault:</p>
                        <div style="background:rgba(0,0,0,0.3); border-radius:4px; padding:8px 12px; font-size:11px; margin-bottom:10px;">
                            <div>&bull; <strong>Custom Allocations:</strong> 2 ETFs (50% STX40, 50% SYG500)</div>
                            <div>&bull; <strong>Saved Watchlist:</strong> ${Object.keys(tutorialWatchlist).filter(k => tutorialWatchlist[k]).join(', ')}</div>
                            <div>&bull; <strong>Target Destination:</strong> Supabase Default Portfolio Vault</div>
                        </div>
                        <div style="display:flex; gap:10px; justify-content:flex-end;">
                            <button type="button" class="gt-pill-action" id="btn-confirm-migration-demo" style="background:#22c55e; color:#000; border:none; font-weight:800;">
                                &check; Migrate &amp; Save My Work &rarr;
                            </button>
                        </div>
                        <div id="gt-migration-success-msg" class="hide" style="margin-top:10px; font-size:11.5px; color:#22c55e; font-weight:700; text-align:center;">
                            ✓ Cloud Vault Created! Sandbox data synced with zero data loss.
                        </div>
                    </div>
                </div>
            `;
        }

        default:
            return '';
    }
}

/**
 * Attach Event Listeners to Step Widgets
 */
function attachWidgetListeners(type) {
    if (type === 'sandbox-checker') {
        const testBtn = document.getElementById('btn-test-sandbox');
        const output = document.getElementById('gt-sandbox-inspect-output');
        if (testBtn && output) {
            testBtn.addEventListener('click', () => {
                const snapshot = {
                    sessionType: 'Guest Sandbox',
                    storageTarget: 'window.localStorage',
                    customAllocations: JSON.parse(localStorage.getItem('jse_custom_allocations') || '{"STX40": 50, "SYG500": 50}'),
                    watchlist: JSON.parse(localStorage.getItem('jse_watchlist') || '["STX40", "SYG500"]'),
                    activeTheme: localStorage.getItem('jse-etf-analyzer-theme') || 'dark',
                    syncEngine: 'Local Browser (Supabase on demand)'
                };
                output.textContent = JSON.stringify(snapshot, null, 2);
                output.classList.remove('hide');
            });
        }
    } else if (type === 'mini-screener') {
        const starBtns = document.querySelectorAll('.gt-star-btn');
        starBtns.forEach(btn => {
            btn.addEventListener('click', () => {
                const ticker = btn.dataset.ticker;
                if (!ticker) return;
                tutorialWatchlist[ticker] = !tutorialWatchlist[ticker];

                const card = document.getElementById(`card-${ticker.toLowerCase()}`);
                if (card) {
                    card.classList.toggle('is-watched', tutorialWatchlist[ticker]);
                }
                btn.classList.toggle('active', tutorialWatchlist[ticker]);
                btn.textContent = tutorialWatchlist[ticker] ? '★ Saved' : '☆ Star';

                const summary = document.getElementById('gt-watchlist-status');
                if (summary) {
                    const active = Object.keys(tutorialWatchlist).filter(k => tutorialWatchlist[k]);
                    summary.innerHTML = `
                        <i data-lucide="bookmark" style="width:12px; height:12px; color:var(--accent);"></i>
                        <span>Saved to Browser Watchlist: <strong>${active.length > 0 ? active.join(', ') : 'None'}</strong></span>
                    `;
                    if (window.lucide) window.lucide.createIcons();
                }
            });
        });
    } else if (type === 'interactive-builder') {
        const sliderStx = document.getElementById('slider-stx40');
        const sliderSyg = document.getElementById('slider-syg500');
        const equalBtn = document.getElementById('btn-equal-weight');

        function updateBuilderCalculations() {
            const stx = parseInt(sliderStx.value, 10);
            const syg = parseInt(sliderSyg.value, 10);
            tutorialWeights.STX40 = stx;
            tutorialWeights.SYG500 = syg;

            const total = stx + syg;
            const weightedTer = ((stx * 0.12 + syg * 0.16) / 100).toFixed(2);
            const weightedYield = ((stx * 2.80 + syg * 1.20) / 100).toFixed(2);

            const valStx = document.getElementById('val-stx40');
            const valSyg = document.getElementById('val-syg500');
            if (valStx) valStx.textContent = `${stx}%`;
            if (valSyg) valSyg.textContent = `${syg}%`;

            const totalEl = document.getElementById('val-total-weight');
            if (totalEl) {
                totalEl.textContent = `${total}% ${total === 100 ? '✓ Ready' : '(Must equal 100%)'}`;
                totalEl.style.color = total === 100 ? '#22c55e' : '#e55661';
            }

            const barStx = document.getElementById('bar-stx40');
            const barSyg = document.getElementById('bar-syg500');
            if (barStx) barStx.style.width = `${stx}%`;
            if (barSyg) barSyg.style.width = `${syg}%`;

            const terEl = document.getElementById('calc-weighted-ter');
            const yieldEl = document.getElementById('calc-weighted-yield');
            const mixEl = document.getElementById('calc-asset-mix');

            if (terEl) terEl.textContent = `${weightedTer}%`;
            if (yieldEl) yieldEl.textContent = `${weightedYield}%`;
            if (mixEl) mixEl.textContent = `${stx}% SA / ${syg}% Offshore`;
        }

        if (sliderStx) sliderStx.addEventListener('input', updateBuilderCalculations);
        if (sliderSyg) sliderSyg.addEventListener('input', updateBuilderCalculations);

        if (equalBtn) {
            equalBtn.addEventListener('click', () => {
                if (sliderStx) sliderStx.value = 50;
                if (sliderSyg) sliderSyg.value = 50;
                updateBuilderCalculations();
            });
        }
    } else if (type === 'mini-backtest') {
        const runBtn = document.getElementById('btn-run-demo-backtest');
        const results = document.getElementById('gt-backtest-results');
        if (runBtn && results) {
            runBtn.addEventListener('click', () => {
                runBtn.innerHTML = '<span class="pulse-dot"></span> Simulating Historical Prices...';
                setTimeout(() => {
                    tutorialBacktestRun = true;
                    results.classList.remove('hide');
                    runBtn.innerHTML = '<i data-lucide="check" style="width:13px; height:13px;"></i> Simulation Complete';
                    runBtn.style.background = 'rgba(34,197,94,0.15)';
                    runBtn.style.color = '#22c55e';
                    runBtn.style.borderColor = 'rgba(34,197,94,0.3)';
                    if (window.lucide) window.lucide.createIcons();
                }, 400);
            });
        }
    } else if (type === 'migration-simulator') {
        const triggerBtn = document.getElementById('btn-simulate-migration');
        const dialog = document.getElementById('gt-simulated-save-dialog');
        const confirmBtn = document.getElementById('btn-confirm-migration-demo');
        const successMsg = document.getElementById('gt-migration-success-msg');

        if (triggerBtn && dialog) {
            triggerBtn.addEventListener('click', () => {
                dialog.classList.remove('hide');
                dialog.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            });
        }

        if (confirmBtn && successMsg) {
            confirmBtn.addEventListener('click', () => {
                confirmBtn.innerHTML = 'Migrating...';
                setTimeout(() => {
                    tutorialMigrationComplete = true;
                    confirmBtn.innerHTML = '✓ Cloud Vault Active';
                    confirmBtn.style.background = 'rgba(34,197,94,0.2)';
                    confirmBtn.style.color = '#22c55e';
                    successMsg.classList.remove('hide');
                }, 300);
            });
        }
    }
}

// Expose on window for easy HTML access
if (typeof window !== "undefined") {
    window.startGuestPortfolioTutorial = startGuestPortfolioTutorial;
    window.closeGuestPortfolioTutorial = closeGuestPortfolioTutorial;
}
