/**
 * js/modules/monteCarlo.js
 * Probabilistic Future Portfolio Simulation Engine (1,000 runs)
 * Uses Geometric Brownian Motion with drift and volatility to forecast 5-30 year wealth paths.
 */

import { state } from "../core/state.js";

/**
 * Run 1,000 Monte Carlo simulations for a portfolio
 * @param {Object} options - Simulation options
 * @param {number} options.initialCapital - Starting capital in ZAR (default: 100,000)
 * @param {number} options.monthlyContribution - Monthly DCA contribution in ZAR (default: 5,000)
 * @param {number} options.years - Investment horizon in years (default: 15)
 * @param {number} options.expectedReturn - Annual expected return (default: 0.11 or 11%)
 * @param {number} options.volatility - Annual standard deviation (default: 0.15 or 15%)
 * @param {number} options.targetGoal - Target wealth goal in ZAR (default: 3,000,000)
 * @param {number} options.numSimulations - Number of simulation runs (default: 1,000)
 * @returns {Object} Simulation results with percentile curves and goal probability
 */
export function runMonteCarloSimulation({
  initialCapital = 100000,
  monthlyContribution = 5000,
  years = 15,
  expectedReturn = 0.11,
  volatility = 0.15,
  targetGoal = 3000000,
  numSimulations = 1000
} = {}) {
  const months = Math.round(years * 12);
  const monthlyDrift = (expectedReturn - 0.5 * Math.pow(volatility, 2)) / 12;
  const monthlyVol = volatility / Math.sqrt(12);

  // Array to store final wealth for each simulation
  const finalValues = new Float64Array(numSimulations);

  // We store yearly snapshots for percentile fan chart
  const yearlySnapshots = Array.from({ length: years + 1 }, () => new Float64Array(numSimulations));

  // Run simulations
  for (let s = 0; s < numSimulations; s++) {
    let wealth = initialCapital;
    yearlySnapshots[0][s] = wealth;

    for (let m = 1; m <= months; m++) {
      // Box-Muller transform for standard normal random variable Z
      const u1 = Math.random() || 1e-7;
      const u2 = Math.random() || 1e-7;
      const z = Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);

      // GBM monthly return factor
      const returnFactor = Math.exp(monthlyDrift + monthlyVol * z);
      wealth = (wealth + monthlyContribution) * returnFactor;

      if (m % 12 === 0) {
        const yr = m / 12;
        yearlySnapshots[yr][s] = wealth;
      }
    }
    finalValues[s] = wealth;
  }

  // Sort each year's results to extract percentiles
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

  // Calculate probability of reaching target goal
  let goalHits = 0;
  for (let s = 0; s < numSimulations; s++) {
    if (finalValues[s] >= targetGoal) goalHits++;
  }
  const probabilityOfSuccess = Math.round((goalHits / numSimulations) * 100);

  const totalDeposited = initialCapital + monthlyContribution * months;

  return {
    years,
    initialCapital,
    monthlyContribution,
    totalDeposited,
    targetGoal,
    probabilityOfSuccess,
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

  const renderSimUI = (params) => {
    const res = runMonteCarloSimulation(params);

    modal.innerHTML = `
      <div class="command-palette-modal" style="max-width:780px; padding:24px; max-height:90vh; overflow-y:auto;">
        <div style="display:flex; justify-content:space-between; align-items:flex-start; margin-bottom:16px;">
          <div>
            <div style="font-size:11px; font-weight:700; color:var(--accent); text-transform:uppercase; letter-spacing:0.5px;">Quantitative Forecasting</div>
            <h3 style="margin:4px 0 0 0; font-size:20px; font-weight:800; color:var(--text-primary);">Monte Carlo Probabilistic Simulator</h3>
          </div>
          <button id="btn-close-mc-modal" style="background:none; border:none; color:var(--text-muted); cursor:pointer; font-size:20px; padding:4px;">✕</button>
        </div>

        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(140px, 1fr)); gap:12px; background:rgba(255,255,255,0.03); border:1px solid rgba(255,255,255,0.08); border-radius:10px; padding:16px; margin-bottom:20px;">
          <div>
            <label style="font-size:10px; font-weight:700; color:var(--text-muted); text-transform:uppercase;">Initial Capital (ZAR)</label>
            <input type="number" id="mc-input-cap" value="${params.initialCapital || 100000}" step="10000" style="background:rgba(0,0,0,0.3); border:1px solid rgba(255,255,255,0.1); border-radius:4px; color:var(--text-primary); font-size:13px; font-weight:700; width:100%; padding:6px 8px; margin-top:4px;" />
          </div>
          <div>
            <label style="font-size:10px; font-weight:700; color:var(--text-muted); text-transform:uppercase;">Monthly DCA (ZAR)</label>
            <input type="number" id="mc-input-dca" value="${params.monthlyContribution || 5000}" step="1000" style="background:rgba(0,0,0,0.3); border:1px solid rgba(255,255,255,0.1); border-radius:4px; color:var(--text-primary); font-size:13px; font-weight:700; width:100%; padding:6px 8px; margin-top:4px;" />
          </div>
          <div>
            <label style="font-size:10px; font-weight:700; color:var(--text-muted); text-transform:uppercase;">Horizon (Years)</label>
            <input type="number" id="mc-input-years" value="${params.years || 15}" min="3" max="30" style="background:rgba(0,0,0,0.3); border:1px solid rgba(255,255,255,0.1); border-radius:4px; color:var(--text-primary); font-size:13px; font-weight:700; width:100%; padding:6px 8px; margin-top:4px;" />
          </div>
          <div>
            <label style="font-size:10px; font-weight:700; color:var(--text-muted); text-transform:uppercase;">Goal Target (ZAR)</label>
            <input type="number" id="mc-input-goal" value="${params.targetGoal || 3000000}" step="500000" style="background:rgba(0,0,0,0.3); border:1px solid rgba(255,255,255,0.1); border-radius:4px; color:var(--text-primary); font-size:13px; font-weight:700; width:100%; padding:6px 8px; margin-top:4px;" />
          </div>
        </div>

        <!-- Success Probability Banner -->
        <div style="background:rgba(16,185,129,0.08); border:1px solid rgba(16,185,129,0.25); border-radius:10px; padding:14px 18px; margin-bottom:20px; display:flex; justify-content:space-between; align-items:center;">
          <div>
            <div style="font-size:11px; font-weight:700; color:#10b981; text-transform:uppercase;">Target Goal Success Rate (1,000 Runs)</div>
            <div style="font-size:24px; font-weight:800; color:var(--text-primary); margin-top:2px;">
              ${res.probabilityOfSuccess}% <span style="font-size:13px; font-weight:600; color:var(--text-secondary);">chance of reaching R ${(res.targetGoal / 1000000).toFixed(1)}M</span>
            </div>
          </div>
          <div style="text-align:right;">
            <div style="font-size:11px; color:var(--text-muted);">Total Contributions</div>
            <div style="font-size:15px; font-weight:700; color:var(--text-primary);">R ${res.totalDeposited.toLocaleString()}</div>
          </div>
        </div>

        <!-- Percentiles Grid -->
        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(120px, 1fr)); gap:10px; margin-bottom:20px;">
          <div style="background:rgba(239,68,68,0.08); border:1px solid rgba(239,68,68,0.2); border-radius:8px; padding:10px; text-align:center;">
            <div style="font-size:10px; font-weight:700; color:#ef4444;">10th Percentile (Pessimistic)</div>
            <div style="font-size:14px; font-weight:800; color:var(--text-primary); margin-top:4px;">R ${res.finalSummary.p10.toLocaleString()}</div>
          </div>
          <div style="background:rgba(245,158,11,0.08); border:1px solid rgba(245,158,11,0.2); border-radius:8px; padding:10px; text-align:center;">
            <div style="font-size:10px; font-weight:700; color:#f59e0b;">25th Percentile (Conservative)</div>
            <div style="font-size:14px; font-weight:800; color:var(--text-primary); margin-top:4px;">R ${res.finalSummary.p25.toLocaleString()}</div>
          </div>
          <div style="background:rgba(0,242,254,0.08); border:1px solid rgba(0,242,254,0.25); border-radius:8px; padding:10px; text-align:center;">
            <div style="font-size:10px; font-weight:700; color:var(--accent);">50th Percentile (Median Base)</div>
            <div style="font-size:15px; font-weight:800; color:var(--accent); margin-top:4px;">R ${res.finalSummary.median.toLocaleString()}</div>
          </div>
          <div style="background:rgba(16,185,129,0.08); border:1px solid rgba(16,185,129,0.2); border-radius:8px; padding:10px; text-align:center;">
            <div style="font-size:10px; font-weight:700; color:#10b981;">75th Percentile (Strong)</div>
            <div style="font-size:14px; font-weight:800; color:var(--text-primary); margin-top:4px;">R ${res.finalSummary.p75.toLocaleString()}</div>
          </div>
          <div style="background:rgba(168,85,247,0.08); border:1px solid rgba(168,85,247,0.2); border-radius:8px; padding:10px; text-align:center;">
            <div style="font-size:10px; font-weight:700; color:#c084fc;">90th Percentile (Bull Case)</div>
            <div style="font-size:14px; font-weight:800; color:var(--text-primary); margin-top:4px;">R ${res.finalSummary.p90.toLocaleString()}</div>
          </div>
        </div>

        <div style="display:flex; justify-content:flex-end;">
          <button id="btn-recalc-mc" class="action-btn primary" style="background:var(--accent-gradient); color:#000; font-weight:700; padding:8px 18px; border-radius:6px; border:none; cursor:pointer;">
            Re-Simulate 1,000 Iterations
          </button>
        </div>
      </div>
    `;

    modal.classList.remove("hide");

    // Event listeners
    const closeBtn = document.getElementById("btn-close-mc-modal");
    if (closeBtn) closeBtn.onclick = () => modal.classList.add("hide");

    const recalcBtn = document.getElementById("btn-recalc-mc");
    if (recalcBtn) {
      recalcBtn.onclick = () => {
        const nextParams = {
          initialCapital: parseFloat(document.getElementById("mc-input-cap").value) || 100000,
          monthlyContribution: parseFloat(document.getElementById("mc-input-dca").value) || 5000,
          years: parseInt(document.getElementById("mc-input-years").value, 10) || 15,
          targetGoal: parseFloat(document.getElementById("mc-input-goal").value) || 3000000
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

window.runMonteCarloSimulation = runMonteCarloSimulation;
window.openMonteCarloModal = openMonteCarloModal;
