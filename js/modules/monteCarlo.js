/**
 * js/modules/monteCarlo.js
 * JSE ETF Intelligence Platform — Probabilistic Future Portfolio Simulator
 *
 * Implements dual-engine Monte Carlo simulation:
 * 1. Parametric Geometric Brownian Motion (GBM) with drift, volatility, and inflation adjustments.
 * 2. Historical Bootstrap Resampling (sampling empirical monthly return series with replacement
 *    to preserve non-normal market fat-tails and skewness).
 *
 * Computes:
 * - Percentile fan curves (10th, 25th, 50th Median, 75th, 90th)
 * - Target Goal Probability of Success (e.g. reaching R5,000,000)
 * - Capital Preservation Probability (P(Final Wealth >= Total Deposited))
 * - Drawdown Risk Probabilities (P(Drawdown > 20%), P(Drawdown > 30%))
 */

import { state } from "../core/state.js";
import { evaluatePortfolioPerformance } from "../core/calcEngine.js";

/**
 * Run Monte Carlo simulations for a portfolio
 * @param {Object} options - Simulation options
 * @param {number} options.initialCapital - Starting capital in ZAR (default: 100,000)
 * @param {number} options.monthlyContribution - Monthly DCA contribution in ZAR (default: 5,000)
 * @param {number} options.years - Investment horizon in years (default: 15)
 * @param {number} options.expectedReturn - Annual expected return (default: 0.11 or 11%)
 * @param {number} options.volatility - Annual standard deviation (default: 0.15 or 15%)
 * @param {number} options.targetGoal - Target wealth goal in ZAR (default: 3,000,000)
 * @param {number} options.numSimulations - Number of simulation runs (default: 1,000)
 * @param {'parametric' | 'bootstrap'} options.mode - Simulation method
 * @param {number[]} options.historicalMonthlyReturns - Optional empirical monthly returns for bootstrap
 * @returns {Object} Simulation results with percentile curves, probabilities, and summaries
 */
export function runMonteCarloSimulation({
  initialCapital = 100000,
  monthlyContribution = 5000,
  years = 15,
  expectedReturn = 0.11,
  volatility = 0.15,
  targetGoal = 3000000,
  numSimulations = 1000,
  mode = "parametric",
  historicalMonthlyReturns = null
} = {}) {
  const months = Math.round(years * 12);
  const monthlyDrift = (expectedReturn - 0.5 * Math.pow(volatility, 2)) / 12;
  const monthlyVol = volatility / Math.sqrt(12);

  const finalValues = new Float64Array(numSimulations);
  const yearlySnapshots = Array.from({ length: years + 1 }, () => new Float64Array(numSimulations));
  const maxDrawdowns = new Float64Array(numSimulations);

  const useBootstrap = mode === "bootstrap" && Array.isArray(historicalMonthlyReturns) && historicalMonthlyReturns.length >= 12;
  const histLen = useBootstrap ? historicalMonthlyReturns.length : 0;

  let rngSeed = 54321;
  function prng() {
    rngSeed = (rngSeed * 1664525 + 1013904223) % 4294967296;
    return (rngSeed / 4294967296) || 1e-7;
  }

  // Run simulations
  for (let s = 0; s < numSimulations; s++) {
    let wealth = initialCapital;
    let peakWealth = initialCapital;
    let simMaxDd = 0;
    yearlySnapshots[0][s] = wealth;

    for (let m = 1; m <= months; m++) {
      let monthlyReturn = 0;

      if (useBootstrap) {
        // Bootstrap resampling: pick random historical month
        const randIdx = Math.floor(prng() * histLen);
        monthlyReturn = historicalMonthlyReturns[randIdx];
      } else {
        // Box-Muller transform for standard normal random variable Z
        const u1 = prng();
        const u2 = prng();
        const z = Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
        monthlyReturn = Math.exp(monthlyDrift + monthlyVol * z) - 1;
      }

      wealth = (wealth + monthlyContribution) * (1 + monthlyReturn);
      if (wealth < 0) wealth = 0;

      // Track peak and drawdown
      if (wealth > peakWealth) peakWealth = wealth;
      if (peakWealth > 0) {
        const dd = (peakWealth - wealth) / peakWealth;
        if (dd > simMaxDd) simMaxDd = dd;
      }

      if (m % 12 === 0) {
        const yr = m / 12;
        yearlySnapshots[yr][s] = wealth;
      }
    }

    finalValues[s] = wealth;
    maxDrawdowns[s] = simMaxDd;
  }

  // Percentiles for each year
  const p10 = new Array(years + 1);
  const p25 = new Array(years + 1);
  const p50 = new Array(years + 1);
  const p75 = new Array(years + 1);
  const p90 = new Array(years + 1);

  for (let yr = 0; yr <= years; yr++) {
    const arr = Array.from(yearlySnapshots[yr]).sort((a, b) => a - b);
    p10[yr] = Math.round(arr[Math.floor(numSimulations * 0.10)]);
    p25[yr] = Math.round(arr[Math.floor(numSimulations * 0.25)]);
    p50[yr] = Math.round(arr[Math.floor(numSimulations * 0.50)]); // Median
    p75[yr] = Math.round(arr[Math.floor(numSimulations * 0.75)]);
    p90[yr] = Math.round(arr[Math.floor(numSimulations * 0.90)]);
  }

  // Calculate probabilities
  let goalHits = 0;
  let capitalPreserved = 0;
  let dd20Count = 0;
  let dd30Count = 0;

  const totalDeposited = initialCapital + monthlyContribution * months;

  for (let s = 0; s < numSimulations; s++) {
    if (finalValues[s] >= targetGoal) goalHits++;
    if (finalValues[s] >= totalDeposited) capitalPreserved++;
    if (maxDrawdowns[s] >= 0.20) dd20Count++;
    if (maxDrawdowns[s] >= 0.30) dd30Count++;
  }

  const probabilityOfSuccess = Math.round((goalHits / numSimulations) * 100);
  const capitalPreservationProbability = Math.round((capitalPreserved / numSimulations) * 100);
  const probDrawdown20 = Math.round((dd20Count / numSimulations) * 100);
  const probDrawdown30 = Math.round((dd30Count / numSimulations) * 100);

  return {
    mode: useBootstrap ? "bootstrap" : "parametric",
    years,
    initialCapital,
    monthlyContribution,
    totalDeposited,
    targetGoal,
    probabilityOfSuccess,
    capitalPreservationProbability,
    probDrawdown20,
    probDrawdown30,
    percentiles: {
      p10,
      p25,
      p50,
      p75,
      p90
    },
    labels: Array.from({ length: years + 1 }, (_, i) => `Yr ${i}`),
    finalSummary: {
      p10: p10[years],
      p25: p25[years],
      median: p50[years],
      p75: p75[years],
      p90: p90[years]
    }
  };
}

/**
 * Runs Monte Carlo simulation using the user's active portfolio from state
 */
export function simulateActivePortfolioMonteCarlo(options = {}) {
  const alloc = (state && state.customAllocations) ? state.customAllocations : { "STX40": 50, "SYG500": 50 };
  const allEtfs = window.etfs || [];
  const priceHistoryMap = {};
  allEtfs.forEach(e => {
    if (e.history && e.history.length > 0) {
      priceHistoryMap[e.ticker] = e.history;
    }
  });

  const perf = evaluatePortfolioPerformance(alloc, priceHistoryMap);
  const expectedReturn = perf ? (perf.cagr / 100) : 0.115;
  const volatility = perf ? (perf.annualizedVol / 100) : 0.145;

  return runMonteCarloSimulation({
    expectedReturn,
    volatility,
    ...options
  });
}

/**
 * Open interactive Monte Carlo Simulation Drawer
 * @param {Object} defaultParams 
 */
export function openMonteCarloModal(defaultParams = {}) {
  const modalId = "monte-carlo-modal";
  let modal = document.getElementById(modalId);
  if (!modal) {
    modal = document.createElement("div");
    modal.id = modalId;
    modal.className = "command-palette-overlay";
    document.body.appendChild(modal);
  }

  let activeMode = defaultParams.mode || "parametric";

  const renderSimUI = (params) => {
    // If expectedReturn or volatility not passed, try active portfolio
    if (!params.expectedReturn || !params.volatility) {
      const alloc = (state && state.customAllocations) ? state.customAllocations : { "STX40": 50, "SYG500": 50 };
      const allEtfs = window.etfs || [];
      const priceHistoryMap = {};
      allEtfs.forEach(e => { if (e.history) priceHistoryMap[e.ticker] = e.history; });
      const perf = evaluatePortfolioPerformance(alloc, priceHistoryMap);
      if (perf) {
        params.expectedReturn = perf.cagr / 100;
        params.volatility = perf.annualizedVol / 100;
      } else {
        params.expectedReturn = 0.12;
        params.volatility = 0.14;
      }
    }

    const res = runMonteCarloSimulation({ ...params, mode: activeMode });

    modal.innerHTML = `
      <div class="command-palette-modal" style="max-width:820px; padding:24px; max-height:92vh; overflow-y:auto; background:var(--card-bg, #111827); border:1px solid var(--border-color, rgba(255,255,255,0.1)); border-radius:12px;">
        <div style="display:flex; justify-content:space-between; align-items:flex-start; margin-bottom:16px;">
          <div>
            <div style="display:flex; align-items:center; gap:8px;">
              <span style="font-size:11px; font-weight:700; color:var(--accent, #d4a84b); text-transform:uppercase; letter-spacing:0.5px;">POST-MVP 1 • Quantitative Engine</span>
              <span style="font-size:10px; font-weight:700; padding:2px 6px; border-radius:4px; background:rgba(212, 168, 75,0.12); color:var(--accent, #d4a84b); border:1px solid rgba(212, 168, 75,0.3);">
                ${res.mode === "bootstrap" ? "Historical Bootstrap" : "Parametric GBM"}
              </span>
            </div>
            <h3 style="margin:4px 0 0 0; font-size:20px; font-weight:800; color:var(--text-primary, #fff);">Stochastic Monte Carlo Simulator</h3>
          </div>
          <button id="btn-close-mc-modal" style="background:none; border:none; color:var(--text-muted, #9ca3af); cursor:pointer; font-size:22px; padding:4px;">✕</button>
        </div>

        <!-- Simulation Controls Form -->
        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(135px, 1fr)); gap:10px; background:rgba(255,255,255,0.03); border:1px solid rgba(255,255,255,0.08); border-radius:10px; padding:14px; margin-bottom:18px;">
          <div>
            <label style="font-size:10px; font-weight:700; color:var(--text-muted, #9ca3af); text-transform:uppercase;">Initial Capital (ZAR)</label>
            <input type="number" id="mc-input-cap" value="${params.initialCapital || 100000}" step="10000" style="background:rgba(0,0,0,0.35); border:1px solid rgba(255,255,255,0.15); border-radius:4px; color:var(--text-primary, #fff); font-size:13px; font-weight:700; width:100%; padding:6px 8px; margin-top:4px;" />
          </div>
          <div>
            <label style="font-size:10px; font-weight:700; color:var(--text-muted, #9ca3af); text-transform:uppercase;">Monthly DCA (ZAR)</label>
            <input type="number" id="mc-input-dca" value="${params.monthlyContribution || 5000}" step="1000" style="background:rgba(0,0,0,0.35); border:1px solid rgba(255,255,255,0.15); border-radius:4px; color:var(--text-primary, #fff); font-size:13px; font-weight:700; width:100%; padding:6px 8px; margin-top:4px;" />
          </div>
          <div>
            <label style="font-size:10px; font-weight:700; color:var(--text-muted, #9ca3af); text-transform:uppercase;">Horizon (Years)</label>
            <input type="number" id="mc-input-years" value="${params.years || 15}" min="3" max="35" style="background:rgba(0,0,0,0.35); border:1px solid rgba(255,255,255,0.15); border-radius:4px; color:var(--text-primary, #fff); font-size:13px; font-weight:700; width:100%; padding:6px 8px; margin-top:4px;" />
          </div>
          <div>
            <label style="font-size:10px; font-weight:700; color:var(--text-muted, #9ca3af); text-transform:uppercase;">Goal Target (ZAR)</label>
            <input type="number" id="mc-input-goal" value="${params.targetGoal || 3000000}" step="500000" style="background:rgba(0,0,0,0.35); border:1px solid rgba(255,255,255,0.15); border-radius:4px; color:var(--text-primary, #fff); font-size:13px; font-weight:700; width:100%; padding:6px 8px; margin-top:4px;" />
          </div>
          <div>
            <label style="font-size:10px; font-weight:700; color:var(--text-muted, #9ca3af); text-transform:uppercase;">Model Mode</label>
            <select id="mc-select-mode" style="background:rgba(0,0,0,0.35); border:1px solid rgba(255,255,255,0.15); border-radius:4px; color:var(--text-primary, #fff); font-size:12px; font-weight:700; width:100%; padding:6px 4px; margin-top:4px;">
              <option value="parametric" ${activeMode === "parametric" ? "selected" : ""}>Parametric (GBM)</option>
              <option value="bootstrap" ${activeMode === "bootstrap" ? "selected" : ""}>Historical Bootstrap</option>
            </select>
          </div>
        </div>

        <!-- KPI Probability Cards -->
        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(180px, 1fr)); gap:12px; margin-bottom:18px;">
          <div style="background:rgba(46, 194, 130,0.08); border:1px solid rgba(46, 194, 130,0.25); border-radius:8px; padding:12px;">
            <div style="font-size:10px; font-weight:700; color:#2ec282; text-transform:uppercase;">Goal Attainment (R ${(res.targetGoal / 1e6).toFixed(1)}M)</div>
            <div style="font-size:22px; font-weight:800; color:var(--text-primary, #fff); margin-top:3px;">
              ${res.probabilityOfSuccess}%
            </div>
            <div style="font-size:11px; color:var(--text-muted, #9ca3af); margin-top:2px;">Chance of hitting goal target</div>
          </div>

          <div style="background:rgba(59,130,246,0.08); border:1px solid rgba(59,130,246,0.25); border-radius:8px; padding:12px;">
            <div style="font-size:10px; font-weight:700; color:#60a5fa; text-transform:uppercase;">Capital Preservation</div>
            <div style="font-size:22px; font-weight:800; color:var(--text-primary, #fff); margin-top:3px;">
              ${res.capitalPreservationProbability}%
            </div>
            <div style="font-size:11px; color:var(--text-muted, #9ca3af); margin-top:2px;">Wealth >= Total Deposited</div>
          </div>

          <div style="background:rgba(229, 86, 97,0.08); border:1px solid rgba(229, 86, 97,0.25); border-radius:8px; padding:12px;">
            <div style="font-size:10px; font-weight:700; color:#e55661; text-transform:uppercase;">Drawdown Risk</div>
            <div style="font-size:22px; font-weight:800; color:var(--text-primary, #fff); margin-top:3px;">
              ${res.probDrawdown20}% <span style="font-size:12px; font-weight:600; color:var(--text-muted, #9ca3af);">>20% DD</span>
            </div>
            <div style="font-size:11px; color:var(--text-muted, #9ca3af); margin-top:2px;">${res.probDrawdown30}% chance of severe >30% crash</div>
          </div>

          <div style="background:rgba(212, 168, 75,0.08); border:1px solid rgba(212, 168, 75,0.25); border-radius:8px; padding:12px;">
            <div style="font-size:10px; font-weight:700; color:#e2bc69; text-transform:uppercase;">Total Principal Deposited</div>
            <div style="font-size:20px; font-weight:800; color:var(--text-primary, #fff); margin-top:3px;">
              R ${res.totalDeposited.toLocaleString()}
            </div>
            <div style="font-size:11px; color:var(--text-muted, #9ca3af); margin-top:2px;">R ${params.initialCapital.toLocaleString()} start + monthly DCA</div>
          </div>
        </div>

        <!-- Percentiles Grid -->
        <div style="margin-bottom:18px;">
          <div style="font-size:11px; font-weight:700; color:var(--text-muted, #9ca3af); text-transform:uppercase; margin-bottom:8px;">Terminal Wealth Distribution (1,000 Iterations)</div>
          <div style="display:grid; grid-template-columns:repeat(5, 1fr); gap:8px;">
            <div style="background:rgba(229, 86, 97,0.08); border:1px solid rgba(229, 86, 97,0.2); border-radius:6px; padding:10px; text-align:center;">
              <div style="font-size:10px; font-weight:700; color:#e55661;">10th % (Bear)</div>
              <div style="font-size:13px; font-weight:800; color:var(--text-primary, #fff); margin-top:4px;">R ${res.finalSummary.p10.toLocaleString()}</div>
            </div>
            <div style="background:rgba(245,158,11,0.08); border:1px solid rgba(245,158,11,0.2); border-radius:6px; padding:10px; text-align:center;">
              <div style="font-size:10px; font-weight:700; color:#f59e0b;">25th % (Conservative)</div>
              <div style="font-size:13px; font-weight:800; color:var(--text-primary, #fff); margin-top:4px;">R ${res.finalSummary.p25.toLocaleString()}</div>
            </div>
            <div style="background:rgba(212, 168, 75,0.1); border:1px solid rgba(212, 168, 75,0.3); border-radius:6px; padding:10px; text-align:center;">
              <div style="font-size:10px; font-weight:700; color:var(--accent, #d4a84b);">50th % (Median)</div>
              <div style="font-size:14px; font-weight:800; color:var(--accent, #d4a84b); margin-top:4px;">R ${res.finalSummary.median.toLocaleString()}</div>
            </div>
            <div style="background:rgba(46, 194, 130,0.08); border:1px solid rgba(46, 194, 130,0.2); border-radius:6px; padding:10px; text-align:center;">
              <div style="font-size:10px; font-weight:700; color:#2ec282;">75th % (Strong)</div>
              <div style="font-size:13px; font-weight:800; color:var(--text-primary, #fff); margin-top:4px;">R ${res.finalSummary.p75.toLocaleString()}</div>
            </div>
            <div style="background:rgba(212, 168, 75,0.08); border:1px solid rgba(212, 168, 75,0.2); border-radius:6px; padding:10px; text-align:center;">
              <div style="font-size:10px; font-weight:700; color:#e2bc69;">90th % (Bull)</div>
              <div style="font-size:13px; font-weight:800; color:var(--text-primary, #fff); margin-top:4px;">R ${res.finalSummary.p90.toLocaleString()}</div>
            </div>
          </div>
        </div>

        <div style="display:flex; justify-content:space-between; align-items:center; border-top:1px solid rgba(255,255,255,0.08); padding-top:14px;">
          <div style="font-size:11px; color:var(--text-muted, #9ca3af);">
            Calibrated against portfolio Expected Return: <b>${((params.expectedReturn || 0.11) * 100).toFixed(1)}%</b> | Volatility: <b>${((params.volatility || 0.15) * 100).toFixed(1)}%</b>
          </div>
          <button id="btn-recalc-mc" class="action-btn primary" style="background:var(--accent-gradient, linear-gradient(135deg, #d4a84b 0%, #b88b31 100%)); color:#000; font-weight:700; padding:8px 18px; border-radius:6px; border:none; cursor:pointer;">
            Run 1,000 Iterations
          </button>
        </div>
      </div>
    `;

    modal.classList.remove("hide");

    // Event listeners
    const closeBtn = document.getElementById("btn-close-mc-modal");
    if (closeBtn) closeBtn.onclick = () => modal.classList.add("hide");

    const modeSelect = document.getElementById("mc-select-mode");
    if (modeSelect) {
      modeSelect.onchange = () => {
        activeMode = modeSelect.value;
      };
    }

    const recalcBtn = document.getElementById("btn-recalc-mc");
    if (recalcBtn) {
      recalcBtn.onclick = () => {
        activeMode = document.getElementById("mc-select-mode")?.value || "parametric";
        const nextParams = {
          initialCapital: parseFloat(document.getElementById("mc-input-cap").value) || 100000,
          monthlyContribution: parseFloat(document.getElementById("mc-input-dca").value) || 5000,
          years: parseInt(document.getElementById("mc-input-years").value, 10) || 15,
          targetGoal: parseFloat(document.getElementById("mc-input-goal").value) || 3000000,
          mode: activeMode,
          expectedReturn: params.expectedReturn,
          volatility: params.volatility
        };
        renderSimUI(nextParams);
      };
    }
  };

  renderSimUI(defaultParams);

  modal.onclick = (e) => {
    if (e.target === modal) modal.classList.add("hide");
  };
}

if (typeof window !== "undefined") {
  window.runMonteCarloSimulation = runMonteCarloSimulation;
  window.simulateActivePortfolioMonteCarlo = simulateActivePortfolioMonteCarlo;
  window.openMonteCarloModal = openMonteCarloModal;
}
