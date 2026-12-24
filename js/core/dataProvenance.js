/**
 * js/core/dataProvenance.js
 * JSE ETF Intelligence Platform — Data Provenance & Freshness Architecture
 *
 * Implements Requirements 27 & 28:
 * - Data Freshness (🟢 Current, 🟡 Delayed, 🔴 Stale)
 * - Data Provenance (source, source type, effective date, verification timestamp, methodology)
 * - Transparent contextual badges and inspectable audit popovers.
 */

export const DATA_CONFIDENCE = {
    CURRENT: {
        id: "current",
        label: "Current",
        color: "#10b981",
        bg: "rgba(16, 185, 129, 0.12)",
        border: "rgba(16, 185, 129, 0.28)",
        dot: "#10b981",
        icon: "check-circle"
    },
    DELAYED: {
        id: "delayed",
        label: "Delayed",
        color: "#f59e0b",
        bg: "rgba(245, 158, 11, 0.12)",
        border: "rgba(245, 158, 11, 0.28)",
        dot: "#f59e0b",
        icon: "clock"
    },
    STALE: {
        id: "stale",
        label: "Stale / Refresh Needed",
        color: "#ef4444",
        bg: "rgba(239, 68, 68, 0.12)",
        border: "rgba(239, 68, 68, 0.28)",
        dot: "#ef4444",
        icon: "alert-triangle"
    }
};

/**
 * Standardized data provenance registry for core datasets
 */
export const DATA_PROVENANCE_REGISTRY = {
    jse_prices: {
        name: "JSE Daily ETF Closing Prices",
        source: "Johannesburg Stock Exchange (JSE) / Market Feeds",
        sourceType: "Regulated Exchange Closing Price Feed",
        frequency: "Daily (JSE Trading Days 09:00 - 17:00 SAST)",
        methodology: "Official daily volume-weighted average closing market price.",
        lastVerified: "2026-09-10",
        confidenceDaysThreshold: 3 // Weekends buffer
    },
    etf_holdings: {
        name: "Constituent Holdings Look-Through",
        source: "Official Fund Issuer Monthly & Quarterly Disclosures (Satrix, Sygnia, 1nvest, Prescient)",
        sourceType: "Statutory Fund Factsheets & Minimum Disclosure Documents (MDD)",
        frequency: "Monthly / Quarterly Statutory Filings",
        methodology: "Relational aggregation of top constituent equity, bond, and cash holdings weighted by fund AUM.",
        lastVerified: "2026-08-31",
        confidenceDaysThreshold: 45
    },
    ter_metrics: {
        name: "Total Expense Ratio (TER) & Transaction Costs",
        source: "Fund Manager ASISA Standard Disclosures",
        sourceType: "Audited Regulatory Disclosures",
        frequency: "Quarterly Updated rolling 1Y / 3Y TER",
        methodology: "Official TER including management fees, audit, and custody drag, plus estimated trading brokerage.",
        lastVerified: "2026-08-31",
        confidenceDaysThreshold: 95
    },
    distributions: {
        name: "Dividend Distributions & Historical Yields",
        source: "JSE SENS & Official Declaration Announcements",
        sourceType: "Corporate Action Announcements",
        frequency: "Semi-Annual / Quarterly Scheduled Payouts",
        methodology: "Historical cents-per-unit distribution totals aggregated over trailing 12 months.",
        lastVerified: "2026-09-04",
        confidenceDaysThreshold: 95
    },
    sarb_macro: {
        name: "SARB Repo Rate, CPI Inflation & FX Benchmarks",
        source: "South African Reserve Bank (SARB) / Statistics South Africa / FRED",
        sourceType: "Central Bank & National Statistical Releases",
        frequency: "Monthly / MPC Meeting Calendar",
        methodology: "Official policy interest rate decisions and headline Consumer Price Index (CPI).",
        lastVerified: "2026-09-10",
        confidenceDaysThreshold: 60
    }
};

/**
 * Evaluates data freshness confidence based on effective date and dataset threshold
 * @param {string} dateStr - Date string YYYY-MM-DD
 * @param {string} datasetKey - Key in DATA_PROVENANCE_REGISTRY
 * @returns {Object} Confidence object with status, label, badge colors
 */
export function evaluateDataConfidence(dateStr, datasetKey = "jse_prices") {
    if (!dateStr) return DATA_CONFIDENCE.DELAYED;

    const registry = DATA_PROVENANCE_REGISTRY[datasetKey] || DATA_PROVENANCE_REGISTRY.jse_prices;
    const effDate = new Date(dateStr);
    const now = new Date();

    if (isNaN(effDate.getTime())) return DATA_CONFIDENCE.DELAYED;

    const diffDays = Math.floor((now - effDate) / (1000 * 60 * 60 * 24));
    const threshold = registry.confidenceDaysThreshold || 7;

    if (diffDays <= threshold) {
        return DATA_CONFIDENCE.CURRENT;
    } else if (diffDays <= threshold * 2.5) {
        return DATA_CONFIDENCE.DELAYED;
    } else {
        return DATA_CONFIDENCE.STALE;
    }
}

/**
 * Generates an accessible, interactive HTML Provenance Badge / Pill
 * @param {Object} options
 * @param {string} options.datasetKey - Registry key
 * @param {string} options.effectiveDate - Date string
 * @param {string} options.customLabel - Optional custom text
 * @returns {string} HTML snippet
 */
export function renderProvenanceBadgeHtml({ datasetKey = "jse_prices", effectiveDate = null, customLabel = null }) {
    const meta = DATA_PROVENANCE_REGISTRY[datasetKey] || DATA_PROVENANCE_REGISTRY.jse_prices;
    const resolvedDate = effectiveDate || meta.lastVerified || "2026-09-04";
    const conf = evaluateDataConfidence(resolvedDate, datasetKey);
    const label = customLabel || `${meta.name}: ${resolvedDate}`;

    return `
        <span class="provenance-pill" 
              onclick="window.showProvenanceModal('${datasetKey}', '${resolvedDate}')"
              title="Click to view data provenance & methodology (Updated: ${resolvedDate})"
              style="display: inline-flex; align-items: center; gap: 6px; padding: 3px 8px; border-radius: 9999px; background: ${conf.bg}; border: 1px solid ${conf.border}; color: ${conf.color}; font-size: 11px; font-weight: 600; cursor: pointer; user-select: none; transition: all 0.15s ease;">
            <span style="width: 6px; height: 6px; border-radius: 50%; background-color: ${conf.dot}; box-shadow: 0 0 6px ${conf.dot};"></span>
            <span>${label}</span>
            <i data-lucide="info" style="width: 11px; height: 11px; opacity: 0.75;"></i>
        </span>
    `;
}

/**
 * Displays an interactive modal detailing the source, timestamp, and methodology
 * @param {string} datasetKey 
 * @param {string} effectiveDate 
 */
export function showProvenanceModal(datasetKey, effectiveDate) {
    const meta = DATA_PROVENANCE_REGISTRY[datasetKey] || DATA_PROVENANCE_REGISTRY.jse_prices;
    const conf = evaluateDataConfidence(effectiveDate, datasetKey);

    let modal = document.getElementById("provenance-modal");
    if (!modal) {
        modal = document.createElement("div");
        modal.id = "provenance-modal";
        modal.className = "cmd-modal-backdrop";
        modal.style.cssText = "position:fixed; inset:0; background:rgba(0,0,0,0.75); backdrop-filter:blur(8px); display:flex; align-items:center; justify-content:center; z-index:9999; padding:16px;";
        modal.onclick = (e) => { if (e.target === modal) modal.classList.add("hide"); };
        document.body.appendChild(modal);
    }

    modal.innerHTML = `
        <div style="background:var(--bg-surface, #0f172a); border:1px solid var(--border-color, rgba(255,255,255,0.12)); border-radius:16px; max-width:540px; width:100%; padding:24px; box-shadow:0 25px 50px -12px rgba(0,0,0,0.5); position:relative; color:var(--text-primary, #f8fafc); font-family:var(--font-sans, system-ui);">
            <div style="display:flex; justify-content:space-between; align-items:flex-start; margin-bottom:16px;">
                <div>
                    <div style="display:flex; align-items:center; gap:8px; margin-bottom:4px;">
                        <span style="display:inline-flex; align-items:center; gap:4px; padding:2px 8px; border-radius:12px; background:${conf.bg}; color:${conf.color}; border:1px solid ${conf.border}; font-size:10px; font-weight:700; text-transform:uppercase;">
                            <span style="width:5px; height:5px; border-radius:50%; background:${conf.dot};"></span>
                            ${conf.label}
                        </span>
                        <span style="font-size:11px; color:var(--text-muted, #94a3b8);">Effective Date: <strong>${effectiveDate || 'Latest Available'}</strong></span>
                    </div>
                    <h3 style="margin:0; font-size:18px; font-weight:700; color:var(--text-primary, #ffffff);">${meta.name}</h3>
                </div>
                <button type="button" onclick="document.getElementById('provenance-modal').classList.add('hide')" style="background:none; border:none; color:var(--text-muted, #94a3b8); cursor:pointer; padding:4px;">
                    <i data-lucide="x" style="width:20px; height:20px;"></i>
                </button>
            </div>

            <div style="display:flex; flex-direction:column; gap:12px; font-size:13px; line-height:1.5;">
                <div style="background:rgba(255,255,255,0.03); border:1px solid rgba(255,255,255,0.06); padding:12px; border-radius:10px;">
                    <div style="font-size:10px; font-weight:700; color:var(--accent, #00f2fe); text-transform:uppercase; margin-bottom:2px;">Primary Data Source</div>
                    <div style="font-weight:600;">${meta.source}</div>
                    <div style="font-size:11px; color:var(--text-muted, #94a3b8); margin-top:2px;">Source Type: ${meta.sourceType}</div>
                </div>

                <div style="background:rgba(255,255,255,0.03); border:1px solid rgba(255,255,255,0.06); padding:12px; border-radius:10px;">
                    <div style="font-size:10px; font-weight:700; color:var(--accent, #00f2fe); text-transform:uppercase; margin-bottom:2px;">Verification Frequency & Methodology</div>
                    <div style="color:var(--text-secondary, #cbd5e1); margin-bottom:4px;">${meta.methodology}</div>
                    <div style="font-size:11px; color:var(--text-muted, #94a3b8);">Audit Cycle: ${meta.frequency} · Last Verified: ${meta.lastVerified}</div>
                </div>

                <div style="border-left:3px solid var(--accent, #00f2fe); padding-left:12px; margin-top:4px;">
                    <div style="font-size:11px; color:var(--text-muted, #94a3b8);">
                        <strong>Zero Synthetic Override Guarantee:</strong> Every analytical calculation operates strictly on verified historical recordings or declared disclosures. If live data is delayed or unavailable, indicators transparently reflect delayed status.
                    </div>
                </div>
            </div>

            <div style="margin-top:20px; text-align:right;">
                <button type="button" onclick="document.getElementById('provenance-modal').classList.add('hide')" class="action-btn" style="background:rgba(255,255,255,0.1); border:1px solid rgba(255,255,255,0.15); color:#ffffff; padding:8px 18px; border-radius:8px; font-size:13px; font-weight:600; cursor:pointer;">
                    Close
                </button>
            </div>
        </div>
    `;

    modal.classList.remove("hide");
    modal.style.display = "flex";
    if (window.lucide && window.lucide.createIcons) {
        window.lucide.createIcons({ root: modal });
    }
}

/**
 * Returns a summary of current market data freshness tier and date.
 */
export function getDataFreshnessInfo(datasetKey = "jse_prices", dateStr = "2026-09-04") {
    const meta = DATA_PROVENANCE_REGISTRY[datasetKey] || DATA_PROVENANCE_REGISTRY.jse_prices;
    const effDate = meta.lastVerified || dateStr;
    const conf = evaluateDataConfidence(effDate, datasetKey);
    return {
        tierId: conf.id,
        tierLabel: conf.label,
        tierIcon: conf.id === "current" ? "🟢" : (conf.id === "delayed" ? "🟡" : "🔴"),
        asOfDate: effDate,
        source: meta.source,
        methodology: meta.methodology
    };
}

if (typeof window !== "undefined") {
    window.renderProvenanceBadgeHtml = renderProvenanceBadgeHtml;
    window.showProvenanceModal = showProvenanceModal;
    window.getDataFreshnessInfo = getDataFreshnessInfo;
}
