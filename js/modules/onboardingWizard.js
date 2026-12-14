/**
 * js/modules/onboardingWizard.js
 * Phase 5 Commercial Customer Onboarding Wizard for JSE ETF Analyzer.
 * Captures SA investor mandate, experience level, and POPIA/FAIS acknowledgment,
 * persists to /api/user/onboarding, and routes the user to their tailored module.
 */

import { getAuthenticatedUser } from "../core/pricing.js";

const ONBOARDING_STORAGE_KEY = "jse_etf_phase5_onboarded";

const MANDATES = [
    {
        id: "core_tfsa",
        title: "SA Tax-Free (TFSA) Core Builder",
        desc: "Low-TER core JSE & global ETFs within the SARS R46,000/yr & R500,000 lifetime cap.",
        recommendedTab: "tfsa"
    },
    {
        id: "income_dividends",
        title: "ZAR Dividend & Income Portfolio",
        desc: "Track quarterly distributions, 20% SA DWT withholding tax, and sustainable yields.",
        recommendedTab: "dividends"
    },
    {
        id: "global_diversification",
        title: "Global Offshore & Rand Hedge",
        desc: "Analyse Look-Through X-Ray, USD/ZAR currency impact, and cross-ETF overlap.",
        recommendedTab: "xray"
    },
    {
        id: "quant_allocator",
        title: "Quantitative & Institutional Allocator",
        desc: "Markowitz MPT, Hierarchical Risk Parity (HRP), Black-Litterman & Reg 28 stress tests.",
        recommendedTab: "optimizer"
    }
];

function getActiveUserId() {
    const u = getAuthenticatedUser();
    return u?.id || localStorage.getItem("jse_guest_session_id") || "guest_sandbox";
}

export function openOnboardingWizard(force = true) {
    if (typeof document === "undefined") return;
    if (!force && localStorage.getItem(ONBOARDING_STORAGE_KEY) === "1") return;

    const existing = document.getElementById("phase5-onboarding-modal");
    if (existing) existing.remove();

    let selectedMandate = "core_tfsa";
    let selectedExperience = "investor";
    let popiaAccepted = true;

    const overlay = document.createElement("div");
    overlay.id = "phase5-onboarding-modal";
    overlay.style.cssText =
        "position:fixed;inset:0;z-index:10050;background:rgba(4,7,12,0.82);backdrop-filter:blur(8px);display:flex;align-items:center;justify-content:center;padding:16px;overflow-y:auto;";

    const renderContent = () => {
        overlay.innerHTML = `
            <div style="width:100%;max-width:640px;background:var(--bg-panel,#0f131a);border:1px solid var(--border-hover,rgba(212,168,75,0.45));border-radius:14px;padding:24px;box-shadow:0 24px 64px rgba(0,0,0,0.75);color:var(--text-primary,#f3f5f8);box-sizing:border-box;">
                <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:12px;margin-bottom:16px;">
                    <div>
                        <div style="font-size:11px;font-weight:800;letter-spacing:0.8px;text-transform:uppercase;color:var(--accent,#d4a84b);">
                            JSE ETF Intelligence &bull; Quick Setup
                        </div>
                        <h2 style="margin:4px 0 0 0;font-size:21px;font-weight:800;letter-spacing:-0.02em;">
                            Tailor Your South African ETF Workstation
                        </h2>
                    </div>
                    <button type="button" id="btn-close-onboarding" aria-label="Close onboarding" style="background:transparent;border:1px solid var(--border-color);color:var(--text-muted);width:30px;height:30px;border-radius:8px;cursor:pointer;font-size:16px;line-height:1;">&times;</button>
                </div>

                <div style="margin-bottom:16px;">
                    <div style="font-size:12px;font-weight:700;color:var(--text-secondary);margin-bottom:8px;">1. Choose your primary JSE ETF objective</div>
                    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:10px;">
                        ${MANDATES.map(m => {
                            const active = selectedMandate === m.id;
                            return `
                                <button type="button" class="onb-mandate-card" data-mandate="${m.id}" style="text-align:left;padding:12px;border-radius:10px;cursor:pointer;border:1px solid ${active ? "var(--accent,#d4a84b)" : "var(--border-color)"};background:${active ? "var(--accent-soft,rgba(212,168,75,0.12))" : "var(--bg-card,rgba(255,255,255,0.03))"};color:var(--text-primary);transition:all 150ms ease;">
                                    <div style="font-size:13px;font-weight:700;color:${active ? "var(--accent,#d4a84b)" : "var(--text-primary)"};">${m.title}</div>
                                    <div style="font-size:11.5px;color:var(--text-secondary);margin-top:4px;line-height:1.45;">${m.desc}</div>
                                </button>
                            `;
                        }).join("")}
                    </div>
                </div>

                <div style="margin-bottom:16px;">
                    <div style="font-size:12px;font-weight:700;color:var(--text-secondary);margin-bottom:8px;">2. Select your workstation profile</div>
                    <div style="display:flex;gap:10px;flex-wrap:wrap;">
                        ${[
                            { id: "investor", label: "Individual SA Investor (Plain English & TFSA)" },
                            { id: "professional", label: "Quant / Financial Advisor (MPT, HRP & Reg 28)" }
                        ].map(exp => {
                            const active = selectedExperience === exp.id;
                            return `
                                <button type="button" class="onb-exp-btn" data-exp="${exp.id}" style="flex:1;min-width:220px;padding:10px 12px;border-radius:8px;cursor:pointer;font-size:12.5px;font-weight:700;border:1px solid ${active ? "var(--accent,#d4a84b)" : "var(--border-color)"};background:${active ? "var(--accent-soft)" : "var(--bg-card)"};color:${active ? "var(--accent,#d4a84b)" : "var(--text-secondary)"};">
                                    ${exp.label}
                                </button>
                            `;
                        }).join("")}
                    </div>
                </div>

                <label style="display:flex;align-items:flex-start;gap:10px;padding:12px;border-radius:8px;border:1px solid var(--border-color);background:var(--bg-card);font-size:12px;color:var(--text-secondary);margin-bottom:18px;cursor:pointer;">
                    <input type="checkbox" id="chk-onb-popia" ${popiaAccepted ? "checked" : ""} style="margin-top:2px;accent-color:var(--accent,#d4a84b);">
                    <span>
                        I acknowledge the <strong style="color:var(--text-primary);">POPIA (Act 4 of 2013)</strong> privacy notice and confirm that JSE ETF Analyzer provides investment research and analytical tools — not regulated financial advice under the South African <strong style="color:var(--text-primary);">FAIS Act</strong>.
                    </span>
                </label>

                <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
                    <button type="button" id="btn-onb-skip" style="padding:9px 14px;border-radius:8px;background:transparent;border:1px solid var(--border-color);color:var(--text-muted);font-size:12.5px;font-weight:600;cursor:pointer;">
                        Skip for now
                    </button>
                    <button type="button" id="btn-onb-complete" style="padding:10px 20px;border-radius:8px;background:var(--accent,#d4a84b);border:none;color:#0b0d10;font-size:13px;font-weight:800;cursor:pointer;">
                        Save Preferences &amp; Launch
                    </button>
                </div>
            </div>
        `;

        overlay.querySelectorAll(".onb-mandate-card").forEach(btn => {
            btn.addEventListener("click", () => {
                selectedMandate = btn.dataset.mandate;
                renderContent();
            });
        });

        overlay.querySelectorAll(".onb-exp-btn").forEach(btn => {
            btn.addEventListener("click", () => {
                selectedExperience = btn.dataset.exp;
                renderContent();
            });
        });

        const chk = overlay.querySelector("#chk-onb-popia");
        if (chk) {
            chk.addEventListener("change", () => {
                popiaAccepted = chk.checked;
            });
        }

        const close = () => overlay.remove();
        overlay.querySelector("#btn-close-onboarding")?.addEventListener("click", close);
        overlay.querySelector("#btn-onb-skip")?.addEventListener("click", () => {
            localStorage.setItem(ONBOARDING_STORAGE_KEY, "1");
            close();
        });

        overlay.querySelector("#btn-onb-complete")?.addEventListener("click", async () => {
            const btn = overlay.querySelector("#btn-onb-complete");
            if (btn) {
                btn.disabled = true;
                btn.textContent = "Saving...";
            }
            try {
                await fetch("/api/user/onboarding", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        user_id: getActiveUserId(),
                        mandate: selectedMandate,
                        experience: selectedExperience,
                        popia_accepted: popiaAccepted,
                        completed: true
                    })
                });
            } catch (_) {
                // Non-blocking fallback
            }
            localStorage.setItem(ONBOARDING_STORAGE_KEY, "1");
            const chosen = MANDATES.find(m => m.id === selectedMandate);
            close();
            if (chosen?.recommendedTab && typeof window.switchTabTo === "function") {
                window.switchTabTo(chosen.recommendedTab);
            }
        });
    };

    renderContent();
    document.body.appendChild(overlay);
}

if (typeof window !== "undefined") {
    window.openOnboardingWizard = openOnboardingWizard;
}
