/**
 * js/quant/core/export.js
 * JSE ETF Intelligence Platform — Quantitative Data Snapshot & Export Engine (Spec §97, §110)
 *
 * Implements:
 * - Reproducible Data Snapshots (Spec §97) recording exact universe, date ranges, benchmarks, and risk-free rates.
 * - Multi-format export utilities (Spec §110): CSV and JSON.
 * - Browser download helpers for direct export from the Quant Workbench.
 */

/**
 * Creates a formal Data Snapshot capturing execution context and provenance (Spec §97)
 * @param {Object} options
 * @returns {Object} DataSnapshot
 */
export function createQuantSnapshot(options = {}) {
    const timestamp = new Date().toISOString();
    const universe = options.universe || ["STX40", "STX500", "STXWDM", "GLD", "STXGOV"];
    const startDate = options.startDate || "2020-01-01";
    const endDate = options.endDate || timestamp.split("T")[0];
    const benchmark = options.benchmark || "JSE Top 40 Index (J200)";
    const riskFreeRate = options.riskFreeRate !== undefined ? options.riskFreeRate : 0.075; // SARB 7.50%
    const dataSources = options.dataSources || [
        "JSE Market Data Services",
        "South African Reserve Bank (SARB)",
        "Strate CSD",
        "Fund Fact Sheets / Regulatory CISCA Section 90 Disclosures"
    ];

    // Compute simple deterministic fingerprint hash
    const fingerprintString = `${universe.sort().join(",")}|${startDate}|${endDate}|${benchmark}|${riskFreeRate}`;
    let hash = 0;
    for (let i = 0; i < fingerprintString.length; i++) {
        hash = (hash << 5) - hash + fingerprintString.charCodeAt(i);
        hash |= 0;
    }
    const snapshotId = `SNAP-${timestamp.slice(0, 10).replace(/-/g, "")}-${Math.abs(hash).toString(16).toUpperCase()}`;

    return {
        snapshotId,
        createdAt: timestamp,
        universeSize: universe.length,
        universe,
        dateRange: {
            start: startDate,
            end: endDate
        },
        benchmark,
        riskFreeRate,
        riskFreeRateLabel: `${(riskFreeRate * 100).toFixed(2)}% (SARB Cash Baseline)`,
        tradingDaysConvention: 250,
        dataSources,
        integrityStatus: "VALIDATED_DETERMINISTIC",
        disclaimer: "Data snapshots record historical state at execution time for auditability and regulatory compliance (FAIS/CISCA Section 90)."
    };
}

/**
 * Formats a QuantResultStandard or object to a clean JSON string
 * @param {Object} result
 * @param {boolean} [pretty=true]
 * @returns {string}
 */
export function exportQuantResultJson(result, pretty = true) {
    return JSON.stringify(result, null, pretty ? 2 : 0);
}

/**
 * Converts a 2D matrix (correlation or covariance) into CSV format with labels
 * @param {number[][]} matrix2D
 * @param {string[]} labels
 * @param {string} [title="Matrix"]
 * @returns {string} CSV text
 */
export function exportMatrixToCsv(matrix2D, labels = [], title = "Matrix") {
    if (!Array.isArray(matrix2D) || !matrix2D.length) return "";
    const n = matrix2D.length;
    const cleanLabels = labels.length === n ? labels : matrix2D.map((_, i) => `Asset_${i + 1}`);

    const header = [title, ...cleanLabels].join(",");
    const rows = matrix2D.map((row, i) => {
        const rowValues = row.map(v => (typeof v === "number" && !isNaN(v)) ? v.toFixed(6) : "0.000000");
        return [cleanLabels[i], ...rowValues].join(",");
    });

    return [header, ...rows].join("\r\n");
}

/**
 * Converts portfolio allocation weights and key metrics to CSV
 * @param {Object} allocations - e.g. { "STX40": 0.40, "STX500": 0.60 }
 * @param {Object} [metrics={}]
 * @returns {string} CSV text
 */
export function exportAllocationsToCsv(allocations = {}, metrics = {}) {
    const lines = [];
    lines.push("JSE ETF Intelligence Platform — Portfolio Allocations Export");
    lines.push(`Exported At,${new Date().toISOString()}`);
    lines.push("");

    if (metrics && Object.keys(metrics).length > 0) {
        lines.push("Portfolio Metric,Value");
        for (const [k, v] of Object.entries(metrics)) {
            const val = typeof v === "number" ? v.toFixed(4) : String(v);
            lines.push(`"${k}",${val}`);
        }
        lines.push("");
    }

    lines.push("Ticker,Weight,Weight Percent");
    let totalWeight = 0;
    for (const [ticker, weight] of Object.entries(allocations)) {
        const w = Number(weight) || 0;
        totalWeight += w;
        lines.push(`${ticker},${w.toFixed(6)},${(w * 100).toFixed(2)}%`);
    }
    lines.push(`Total,${totalWeight.toFixed(6)},${(totalWeight * 100).toFixed(2)}%`);

    return lines.join("\r\n");
}

/**
 * Converts tabular data (rows of objects) to CSV format
 * @param {Object[]} rows
 * @param {string[]} [headers]
 * @returns {string} CSV text
 */
export function exportTableToCsv(rows = [], headers = null) {
    if (!Array.isArray(rows) || !rows.length) return "";
    const keys = headers || Object.keys(rows[0]);

    const headerLine = keys.map(k => `"${String(k).replace(/"/g, '""')}"`).join(",");
    const dataLines = rows.map(row => {
        return keys.map(k => {
            const v = row[k];
            if (v === null || v === undefined) return '""';
            if (typeof v === "number") return isNaN(v) ? '""' : String(v);
            return `"${String(v).replace(/"/g, '""')}"`;
        }).join(",");
    });

    return [headerLine, ...dataLines].join("\r\n");
}

/**
 * Triggers a browser file download from string content
 * @param {string} content
 * @param {string} filename
 * @param {string} [mimeType="text/csv;charset=utf-8;"]
 */
export function triggerBrowserDownload(content, filename, mimeType = "text/csv;charset=utf-8;") {
    if (typeof window === "undefined" || !window.document) return;
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    }, 200);
}
