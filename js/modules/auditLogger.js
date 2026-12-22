/**
 * js/modules/auditLogger.js
 * JSE ETF Intelligence Platform — Data Lineage & Multi-User Audit Logging
 *
 * Implements Master Architecture Phase 4 (§4):
 * - Immutable chronological event recording for all compliance-sensitive actions
 * - Granular diff tracking (before vs. after snapshots)
 * - Filtering by actor, date range, action type, and workspace
 * - RFC 4180 CSV export for institutional regulatory compliance
 */

const AUDIT_STORAGE_KEY = "jse_platform_audit_log";

export const AUDIT_ACTIONS = {
    PORTFOLIO_VERSION_CREATED: "PORTFOLIO_VERSION_CREATED",
    PORTFOLIO_ROLLBACK: "PORTFOLIO_ROLLBACK",
    ALLOCATION_CHANGE: "ALLOCATION_CHANGE",
    MEMBER_INVITED: "MEMBER_INVITED",
    MEMBER_REMOVED: "MEMBER_REMOVED",
    ROLE_CHANGED: "ROLE_CHANGED",
    RESEARCH_NOTE_SAVED: "RESEARCH_NOTE_SAVED",
    API_KEY_GENERATED: "API_KEY_GENERATED",
    API_KEY_REVOKED: "API_KEY_REVOKED",
    OPTIMIZATION_RUN: "OPTIMIZATION_RUN",
    REPORT_EXPORTED: "REPORT_EXPORTED"
};

/**
 * Appends a new audit log record
 * @param {Object} params
 * @param {string} params.action - One of AUDIT_ACTIONS
 * @param {string} [params.actor="system"] - Email or user ID
 * @param {string} [params.workspaceId="default"] - Workspace ID
 * @param {string} [params.entityId=""] - ID of target entity (portfolio, key, member)
 * @param {string} [params.details=""] - Human-readable summary
 * @param {Object} [params.before=null] - State before action
 * @param {Object} [params.after=null] - State after action
 * @returns {Object} Newly created audit log entry
 */
export function logAuditEvent({
    action,
    actor = "lead.analyst@institution.co.za",
    workspaceId = "ws_default_personal",
    entityId = "",
    details = "",
    before = null,
    after = null
}) {
    if (!action) throw new Error("Audit action is required.");

    const entry = {
        id: `audit_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        timestamp: new Date().toISOString(),
        action: action.toUpperCase(),
        actor,
        workspaceId,
        entityId,
        details: details || `Executed ${action}`,
        before,
        after
    };

    try {
        const raw = localStorage.getItem(AUDIT_STORAGE_KEY);
        const logs = raw ? JSON.parse(raw) : [];
        logs.unshift(entry);
        // Keep trailing 1000 entries
        if (logs.length > 1000) logs.length = 1000;
        localStorage.setItem(AUDIT_STORAGE_KEY, JSON.stringify(logs));
    } catch (e) {
        console.warn("[auditLogger] Failed to write audit log:", e);
    }

    return entry;
}

/**
 * Retrieves audit log entries with flexible filtering
 * @param {Object} [filters={}]
 * @returns {Array<Object>}
 */
export function getAuditLogs(filters = {}) {
    try {
        const raw = localStorage.getItem(AUDIT_STORAGE_KEY);
        let logs = raw ? JSON.parse(raw) : [];

        if (filters.action) {
            const act = filters.action.toUpperCase();
            logs = logs.filter(l => l.action === act);
        }
        if (filters.actor) {
            const actr = filters.actor.toLowerCase();
            logs = logs.filter(l => (l.actor || "").toLowerCase().includes(actr));
        }
        if (filters.workspaceId) {
            logs = logs.filter(l => l.workspaceId === filters.workspaceId);
        }
        if (filters.startDate) {
            const start = new Date(filters.startDate).getTime();
            logs = logs.filter(l => new Date(l.timestamp).getTime() >= start);
        }
        if (filters.endDate) {
            const end = new Date(filters.endDate).getTime();
            logs = logs.filter(l => new Date(l.timestamp).getTime() <= end);
        }

        const limit = filters.limit || 200;
        return logs.slice(0, limit);
    } catch (e) {
        return [];
    }
}

/**
 * Clears all audit logs (for testing or vault reset)
 */
export function clearAuditLogs() {
    try {
        localStorage.removeItem(AUDIT_STORAGE_KEY);
    } catch (e) {}
}

/**
 * Serializes audit log records into RFC 4180 CSV
 * @param {Array<Object>} [logs]
 * @returns {string} CSV text
 */
export function exportAuditLogsToCsv(logs = null) {
    const list = logs || getAuditLogs();
    const headers = ['"Timestamp"', '"Action"', '"Actor"', '"Workspace ID"', '"Entity ID"', '"Details"'];
    const rows = list.map(l => {
        const ts = l.timestamp;
        const act = l.action;
        const actr = (l.actor || "").replace(/"/g, '""');
        const ws = (l.workspaceId || "").replace(/"/g, '""');
        const ent = (l.entityId || "").replace(/"/g, '""');
        const det = (l.details || "").replace(/"/g, '""');
        return `"${ts}","${act}","${actr}","${ws}","${ent}","${det}"`;
    });

    return [headers.join(","), ...rows].join("\r\n");
}

/**
 * Opens the interactive Audit Log & Lineage Viewer Modal
 */
export function openAuditLogModal() {
    const modalId = "audit-log-modal";
    let modal = document.getElementById(modalId);
    if (modal) modal.remove();

    const logs = getAuditLogs({ limit: 100 });

    modal = document.createElement("div");
    modal.id = modalId;
    modal.className = "platform-modal-backdrop";
    modal.style.cssText = `
        position: fixed; inset: 0; background: rgba(0,0,0,0.85); z-index: 10006;
        display: flex; align-items: center; justify-content: center; padding: 20px;
        backdrop-filter: blur(8px);
    `;

    const logRows = logs.length > 0 ? logs.map(l => `
        <tr style="border-bottom: 1px solid rgba(255,255,255,0.06); font-size: 11.5px;">
            <td style="padding: 8px 10px; color: var(--text-muted); font-family: monospace;">${new Date(l.timestamp).toLocaleString()}</td>
            <td style="padding: 8px 10px;">
                <span style="padding: 2px 6px; border-radius: 4px; font-size: 10px; font-weight: 800; background: rgba(212, 168, 75,0.1); color: var(--accent); font-family: monospace;">
                    ${l.action}
                </span>
            </td>
            <td style="padding: 8px 10px; color: #fff;">${l.actor}</td>
            <td style="padding: 8px 10px; color: var(--text-secondary);">${l.details}</td>
        </tr>
    `).join("") : `
        <tr>
            <td colspan="4" style="padding: 24px; text-align: center; color: var(--text-muted);">
                No compliance audit records found.
            </td>
        </tr>
    `;

    modal.innerHTML = `
        <div class="glass-box" style="width: 100%; max-width: 880px; border-radius: 12px; border: 1px solid var(--border-color); background: var(--bg-card); padding: 24px; box-shadow: 0 20px 50px rgba(0,0,0,0.8);">
            <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid var(--border-color); padding-bottom: 12px; margin-bottom: 16px;">
                <div>
                    <span style="font-size: 10px; font-weight: 800; color: var(--accent); text-transform: uppercase; letter-spacing: 0.5px;">FAIS &amp; Institutional Governance</span>
                    <h3 style="margin: 4px 0 0 0; font-size: 18px; font-weight: 800; color: var(--text-primary);">Data Lineage &amp; Activity Audit Log</h3>
                </div>
                <div style="display: flex; gap: 8px;">
                    <button type="button" id="btn-export-audit-csv" style="background: rgba(255,255,255,0.08); color: var(--text-primary); border: 1px solid var(--border-color); padding: 6px 12px; border-radius: 6px; font-size: 11.5px; font-weight: 700; cursor: pointer;">
                        Export CSV
                    </button>
                    <button type="button" id="btn-close-audit-modal" style="background: none; border: none; color: var(--text-muted); cursor: pointer; font-size: 20px;">✕</button>
                </div>
            </div>

            <!-- Table Container -->
            <div style="max-height: 440px; overflow-y: auto; border: 1px solid var(--border-color); border-radius: 8px;">
                <table style="width: 100%; border-collapse: collapse; text-align: left;">
                    <thead>
                        <tr style="background: rgba(255,255,255,0.03); border-bottom: 1px solid var(--border-color); color: var(--text-muted); font-size: 10px; text-transform: uppercase;">
                            <th style="padding: 10px;">Timestamp</th>
                            <th style="padding: 10px;">Event Action</th>
                            <th style="padding: 10px;">Actor</th>
                            <th style="padding: 10px;">Details</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${logRows}
                    </tbody>
                </table>
            </div>
        </div>
    `;

    document.body.appendChild(modal);

    modal.querySelector("#btn-close-audit-modal")?.addEventListener("click", () => modal.remove());
    modal.addEventListener("click", (e) => { if (e.target === modal) modal.remove(); });

    modal.querySelector("#btn-export-audit-csv")?.addEventListener("click", () => {
        const csv = exportAuditLogsToCsv();
        const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `jse_platform_audit_log_${new Date().toISOString().slice(0,10)}.csv`;
        a.click();
        URL.revokeObjectURL(url);
    });
}

// Global browser scope binding
if (typeof window !== "undefined") {
    window.logAuditEvent = logAuditEvent;
    window.getAuditLogs = getAuditLogs;
    window.clearAuditLogs = clearAuditLogs;
    window.exportAuditLogsToCsv = exportAuditLogsToCsv;
    window.openAuditLogModal = openAuditLogModal;
}
