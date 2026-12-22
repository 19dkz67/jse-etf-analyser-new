/**
 * js/modules/scenarioBuilder.js
 * Multi-Portfolio Scenario Builder & Stress-Testing Studio
 * Evaluates Conservative vs Balanced vs Aggressive vs Custom under historical crisis shocks.
 */

import { state, setActiveUserPortfolio } from "../core/state.js";

const ARCHETYPES = [
  {
    id: "conservative",
    name: "Defensive Wealth Preservation",
    tagline: "High Fixed Income & Capital Stability",
    allocations: { "STXGVI": 40, "STXTRA": 30, "STXILB": 15, "STX40": 15 },
    expectedReturn: 0.082,
    volatility: 0.065,
    sharpe: 0.88,
    yield: 0.078,
    offshorePct: 5,
    stressShocks: {
      gfc2008: -6.4,
      covid2020: -8.2,
      inflation2022: -5.1
    }
  },
  {
    id: "balanced",
    name: "Institutional Balanced Core",
    tagline: "Equities, Offshore & Local Bonds",
    allocations: { "STX40": 35, "SYG500": 25, "STXGVI": 25, "GLD": 15 },
    expectedReturn: 0.115,
    volatility: 0.118,
    sharpe: 0.92,
    yield: 0.042,
    offshorePct: 40,
    stressShocks: {
      gfc2008: -18.5,
      covid2020: -14.2,
      inflation2022: -8.6
    }
  },
  {
    id: "aggressive",
    name: "Global High Growth",
    tagline: "Maximum Offshore & Technology Tilt",
    allocations: { "SYG500": 40, "STXWDM": 30, "SYG4IR": 20, "STX40": 10 },
    expectedReturn: 0.142,
    volatility: 0.168,
    sharpe: 0.82,
    yield: 0.018,
    offshorePct: 90,
    stressShocks: {
      gfc2008: -34.8,
      covid2020: -24.5,
      inflation2022: -19.4
    }
  }
];

export function renderScenarioBuilderModal() {
  const modalId = "scenario-builder-modal";
  let modal = document.getElementById(modalId);
  if (!modal) {
    modal = document.createElement("div");
    modal.id = modalId;
    modal.className = "command-palette-overlay";
    document.body.appendChild(modal);
  }

  // Get custom allocations stats
  const customAlloc = (state && state.customAllocations) ? state.customAllocations : {};
  const customCount = Object.keys(customAlloc).length;

  const scenariosHtml = ARCHETYPES.map(arch => `
    <div style="background:rgba(255,255,255,0.03); border:1px solid rgba(255,255,255,0.08); border-radius:10px; padding:16px; display:flex; flex-direction:column; justify-content:space-between;">
      <div>
        <div style="display:flex; justify-content:space-between; align-items:flex-start; margin-bottom:8px;">
          <div>
            <h4 style="margin:0; font-size:14px; font-weight:800; color:var(--text-primary);">${arch.name}</h4>
            <div style="font-size:11px; color:var(--text-muted);">${arch.tagline}</div>
          </div>
          <span style="font-size:11px; font-weight:700; color:var(--accent); background:rgba(212, 168, 75,0.1); padding:2px 8px; border-radius:4px;">
            ${arch.offshorePct}% Offshore
          </span>
        </div>

        <div style="display:grid; grid-template-columns:repeat(2, 1fr); gap:8px; margin:12px 0;">
          <div style="background:rgba(0,0,0,0.25); padding:8px; border-radius:6px;">
            <div style="font-size:9.5px; color:var(--text-muted); text-transform:uppercase;">Expected Return</div>
            <div style="font-size:14px; font-weight:800; color:#2ec282;">+${(arch.expectedReturn * 100).toFixed(1)}%</div>
          </div>
          <div style="background:rgba(0,0,0,0.25); padding:8px; border-radius:6px;">
            <div style="font-size:9.5px; color:var(--text-muted); text-transform:uppercase;">Volatility</div>
            <div style="font-size:14px; font-weight:800; color:#38bdf8;">${(arch.volatility * 100).toFixed(1)}%</div>
          </div>
          <div style="background:rgba(0,0,0,0.25); padding:8px; border-radius:6px;">
            <div style="font-size:9.5px; color:var(--text-muted); text-transform:uppercase;">Est. Yield</div>
            <div style="font-size:14px; font-weight:800; color:#e2bc69;">${(arch.yield * 100).toFixed(1)}%</div>
          </div>
          <div style="background:rgba(0,0,0,0.25); padding:8px; border-radius:6px;">
            <div style="font-size:9.5px; color:var(--text-muted); text-transform:uppercase;">Sharpe Ratio</div>
            <div style="font-size:14px; font-weight:800; color:#f59e0b;">${arch.sharpe.toFixed(2)}</div>
          </div>
        </div>

        <!-- Stress Test Resilience -->
        <div style="border-top:1px solid rgba(255,255,255,0.06); padding-top:10px; margin-top:8px;">
          <div style="font-size:10px; font-weight:700; color:var(--text-muted); text-transform:uppercase; margin-bottom:6px;">Historical Stress Testing</div>
          <div style="display:flex; justify-content:space-between; font-size:11px; margin-bottom:3px;">
            <span style="color:var(--text-secondary);">2008 Subprime GFC:</span>
            <span style="color:#e55661; font-weight:700;">${arch.stressShocks.gfc2008}%</span>
          </div>
          <div style="display:flex; justify-content:space-between; font-size:11px; margin-bottom:3px;">
            <span style="color:var(--text-secondary);">2020 Covid Shock:</span>
            <span style="color:#e55661; font-weight:700;">${arch.stressShocks.covid2020}%</span>
          </div>
          <div style="display:flex; justify-content:space-between; font-size:11px;">
            <span style="color:var(--text-secondary);">2022 Inflation Surge:</span>
            <span style="color:#e55661; font-weight:700;">${arch.stressShocks.inflation2022}%</span>
          </div>
        </div>
      </div>

      <div style="margin-top:16px;">
        <button class="btn-apply-scenario action-btn primary" data-id="${arch.id}" style="width:100%; background:var(--accent-gradient); color:#000; font-weight:700; padding:8px; border-radius:6px; border:none; cursor:pointer; font-size:11px;">
          Apply ${arch.name.split(' ')[0]} to Builder
        </button>
      </div>
    </div>
  `).join("");

  modal.innerHTML = `
    <div class="command-palette-modal" style="max-width:860px; padding:24px; max-height:90vh; overflow-y:auto;">
      <div style="display:flex; justify-content:space-between; align-items:flex-start; margin-bottom:16px;">
        <div>
          <div style="font-size:11px; font-weight:700; color:var(--accent); text-transform:uppercase; letter-spacing:0.5px;">Scenario Analysis &amp; Stress Testing</div>
          <h3 style="margin:4px 0 0 0; font-size:20px; font-weight:800; color:var(--text-primary);">Macro Scenario &amp; Stress-Testing Studio</h3>
        </div>
        <button id="btn-close-scenario-modal" style="background:none; border:none; color:var(--text-muted); cursor:pointer; font-size:20px; padding:4px;">✕</button>
      </div>

      <p style="margin:0 0 20px 0; font-size:12px; color:var(--text-secondary); line-height:1.5;">
        Evaluate institutional asset allocation archetypes under simulated risk conditions and major historical market shocks before deploying capital.
      </p>

      <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(240px, 1fr)); gap:16px; margin-bottom:20px;">
        ${scenariosHtml}
      </div>
    </div>
  `;

  modal.classList.remove("hide");

  const closeBtn = document.getElementById("btn-close-scenario-modal");
  if (closeBtn) closeBtn.onclick = () => modal.classList.add("hide");

  modal.querySelectorAll(".btn-apply-scenario").forEach(btn => {
    btn.onclick = () => {
      const id = btn.dataset.id;
      const arch = ARCHETYPES.find(a => a.id === id);
      if (arch && state) {
        state.customAllocations = { ...arch.allocations };
        if (typeof window.saveCustomAllocations === "function") {
          window.saveCustomAllocations(state.customAllocations);
        }
        modal.classList.add("hide");
        if (typeof window.activateTabAndPanel === "function") {
          window.activateTabAndPanel("portfolios");
          history.pushState({ tab: "portfolios" }, "", "portfolios.html");
        } else {
          window.location.href = "portfolios.html";
        }
      }
    };
  });

  modal.onclick = (e) => {
    if (e.target === modal) modal.classList.add("hide");
  };
}

window.renderScenarioBuilderModal = renderScenarioBuilderModal;
