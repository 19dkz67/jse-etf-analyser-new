/**
 * js/modules/etfRadar.js
 * JSE ETF Intelligence Platform — Interactive Multi-Factor ETF Radar
 *
 * Implements Requirement 12:
 * 6-axis quantitative radar comparison:
 * - Growth
 * - Income
 * - Risk (Inverted: Higher = lower risk / safer)
 * - Momentum
 * - Cost (Inverted: Higher = lower TER / cheaper)
 * - Diversification
 *
 * Presets:
 * - Growth Radar
 * - Income Radar
 * - Low Risk Radar
 * - Global Radar
 * - SA Radar
 * - Value Radar
 */

import { state } from "../core/state.js";
import { calculateEtfDna } from "./etfDna.js";

export const RADAR_PRESETS = [
    { id: "growth", label: "Growth Radar", tickers: ["SYG4IR", "STXNDQ", "SYG500", "STX40"], desc: "High capital appreciation tilt" },
    { id: "income", label: "Income Radar", tickers: ["STXDIV", "STXPRO", "STXILB", "STXGOV"], desc: "High historical distribution yield" },
    { id: "low_risk", label: "Low Risk Radar", tickers: ["STXTRA", "CSGOVI", "STXGVI", "GLD"], desc: "Capital preservation & low volatility" },
    { id: "global", label: "Global Radar", tickers: ["SYG500", "STXWDM", "STXEMG", "GLD"], desc: "Offshore international equity & hedge" },
    { id: "sa_core", label: "SA Radar", tickers: ["STX40", "STXDIV", "STXRES", "STXIND"], desc: "Domestic South African market leaders" },
    { id: "value", label: "Value Radar", tickers: ["STXDIV", "STX40", "STXPRO", "STXRES"], desc: "Attractive fundamentals & cash generation" }
];

export const RADAR_AXES = [
    { key: "growth", label: "Growth", angle: 0 },
    { key: "income", label: "Income", angle: 60 },
    { key: "momentum", label: "Momentum", angle: 120 },
    { key: "diversification", label: "Diversification", angle: 180 },
    { key: "costEfficiency", label: "Cost Efficiency", angle: 240 },
    { key: "defensive", label: "Low Risk / Defensive", angle: 300 }
];

export const RADAR_COLORS = ["#d4a84b", "#2ec282", "#f59e0b", "#ec4899", "#d4a84b", "#3b82f6"];

let activeRadarPresetId = "compare";
let activeRadarTickers = ["STX40", "SYG500", "GLD"];

/**
 * Calculates radar vector values (0-100) for a given ETF
 * @param {Object} etf 
 * @returns {number[]} 6 values aligned to RADAR_AXES
 */
export function getEtfRadarPoints(etf) {
    const dna = calculateEtfDna(etf) || {};
    return RADAR_AXES.map(axis => dna[axis.key] || 50);
}

/**
 * Generates an SVG polygon string from 6 normalized values
 * @param {number[]} values - Array of 6 values (0-100)
 * @param {number} cx - Center X
 * @param {number} cy - Center Y
 * @param {number} radius - Maximum radius
 * @returns {string} SVG points attribute string
 */
export function getRadarPolygonPoints(values, cx = 150, cy = 150, radius = 100) {
    return values.map((val, idx) => {
        const angleDeg = RADAR_AXES[idx].angle - 90; // Rotate so first axis is top
        const angleRad = (angleDeg * Math.PI) / 180;
        const r = (Math.max(10, Math.min(100, val)) / 100) * radius;
        const x = Number((cx + r * Math.cos(angleRad)).toFixed(1));
        const y = Number((cy + r * Math.sin(angleRad)).toFixed(1));
        return `${x},${y}`;
    }).join(" ");
}

/**
 * Renders complete interactive SVG Radar Chart HTML
 * @param {string[]} tickers - Array of ETF tickers to plot
 * @returns {string} HTML markup
 */
export function renderEtfRadarHtml(tickers = null) {
    const allEtfs = (state && Array.isArray(state.etfs) && state.etfs.length > 0) ? state.etfs : (window.etfs || []);

    if (tickers && Array.isArray(tickers) && tickers.length > 0) {
        activeRadarTickers = tickers;
    } else if (!activeRadarTickers || activeRadarTickers.length === 0) {
        activeRadarTickers = ["STX40", "SYG500", "GLD"];
    }

    const validTickers = activeRadarTickers.slice(0, 4); // Max 4 overlaid on radar for visual clarity

    const cx = 160;
    const cy = 160;
    const radius = 100;

    // Background concentric grid rings (20, 40, 60, 80, 100)
    const rings = [0.25, 0.5, 0.75, 1.0].map(scale => {
        const points = RADAR_AXES.map(axis => {
            const angleDeg = axis.angle - 90;
            const angleRad = (angleDeg * Math.PI) / 180;
            const r = radius * scale;
            const x = Number((cx + r * Math.cos(angleRad)).toFixed(1));
            const y = Number((cy + r * Math.sin(angleRad)).toFixed(1));
            return `${x},${y}`;
        }).join(" ");
        return `<polygon points="${points}" fill="none" stroke="rgba(255,255,255,0.08)" stroke-width="1" />`;
    }).join("");

    // Spokes from center
    const spokes = RADAR_AXES.map(axis => {
        const angleDeg = axis.angle - 90;
        const angleRad = (angleDeg * Math.PI) / 180;
        const x = Number((cx + radius * Math.cos(angleRad)).toFixed(1));
        const y = Number((cy + radius * Math.sin(angleRad)).toFixed(1));
        return `<line x1="${cx}" y1="${cy}" x2="${x}" y2="${y}" stroke="rgba(255,255,255,0.12)" stroke-width="1" stroke-dasharray="2,2" />`;
    }).join("");

    // Axis labels
    const labels = RADAR_AXES.map(axis => {
        const angleDeg = axis.angle - 90;
        const angleRad = (angleDeg * Math.PI) / 180;
        const labelRadius = radius + 24;
        const x = Number((cx + labelRadius * Math.cos(angleRad)).toFixed(1));
        const y = Number((cy + labelRadius * Math.sin(angleRad)).toFixed(1));
        return `
            <text x="${x}" y="${y}" text-anchor="middle" dominant-baseline="central" fill="var(--text-secondary, #94a3b8)" font-size="10" font-weight="600" font-family="system-ui">
                ${axis.label}
            </text>
        `;
    }).join("");

    // ETF overlay polygons
    const polygons = validTickers.map((ticker, idx) => {
        const etf = allEtfs.find(e => (e.ticker || "").toUpperCase() === ticker.toUpperCase());
        if (!etf) return "";
        const points = getEtfRadarPoints(etf);
        const polyPoints = getRadarPolygonPoints(points, cx, cy, radius);
        const color = RADAR_COLORS[idx % RADAR_COLORS.length];

        return `
            <polygon points="${polyPoints}" fill="${color}" fill-opacity="0.18" stroke="${color}" stroke-width="2" stroke-linejoin="round" />
        `;
    }).join("");

    // Legend items
    const legend = validTickers.map((ticker, idx) => {
        const etf = allEtfs.find(e => (e.ticker || "").toUpperCase() === ticker.toUpperCase());
        const color = RADAR_COLORS[idx % RADAR_COLORS.length];
        return `
            <div style="display:flex; align-items:center; gap:6px; font-size:11px; font-weight:700;">
                <span style="width:10px; height:10px; border-radius:3px; background:${color};"></span>
                <span>${ticker}</span>
                <span style="font-size:10px; color:var(--text-muted, #94a3b8); font-weight:normal;">${etf ? (etf.name || '').substring(0, 20) : ''}</span>
            </div>
        `;
    }).join("");

    // Available presets list with dynamic Compared Funds
    const allPresets = [
        { id: "compare", label: "Compared Funds", desc: "Active ETF comparison selection" },
        ...RADAR_PRESETS
    ];

    const activePreset = allPresets.find(p => p.id === activeRadarPresetId) || allPresets[0];

    // Preset buttons
    const presetButtons = allPresets.map(p => {
        const isActive = p.id === activeRadarPresetId;
        return `
            <button type="button" 
                    onclick="window.selectRadarPreset('${p.id}')"
                    class="action-btn"
                    style="padding:4px 10px; font-size:11px; font-weight:600; border-radius:6px; background:${isActive ? 'rgba(212, 168, 75,0.15)' : 'rgba(255,255,255,0.04)'}; border:1px solid ${isActive ? 'rgba(212, 168, 75,0.4)' : 'rgba(255,255,255,0.08)'}; color:${isActive ? 'var(--accent, #d4a84b)' : 'var(--text-secondary, #cbd5e1)'}; cursor:pointer; transition:all 0.2s ease;">
                ${p.label}
            </button>
        `;
    }).join("");

    return `
        <div class="etf-radar-card" style="background:var(--bg-surface, #0f172a); border:1px solid var(--border-color, rgba(255,255,255,0.1)); border-radius:14px; padding:18px;">
            <div style="display:flex; justify-content:space-between; align-items:flex-start; margin-bottom:12px; flex-wrap:wrap; gap:8px;">
                <div>
                    <div style="font-size:10px; font-weight:700; color:var(--accent, #d4a84b); text-transform:uppercase; letter-spacing:0.5px;">Multi-Dimensional Analysis &bull; ${activePreset.desc}</div>
                    <h4 style="margin:2px 0 0 0; font-size:16px; font-weight:800;">ETF Multi-Factor Radar</h4>
                </div>
                <div style="display:flex; gap:6px; flex-wrap:wrap;">
                    ${presetButtons}
                </div>
            </div>

            <div style="display:flex; justify-content:center; align-items:center; margin:10px 0;">
                <svg width="320" height="320" viewBox="0 0 320 320" style="overflow:visible;">
                    ${rings}
                    ${spokes}
                    ${polygons}
                    ${labels}
                </svg>
            </div>

            <div style="display:flex; justify-content:center; gap:16px; flex-wrap:wrap; margin-top:8px; border-top:1px solid rgba(255,255,255,0.06); padding-top:10px;">
                ${legend}
            </div>
        </div>
    `;
}

export function selectRadarPreset(presetId) {
    const container = document.getElementById("etf-radar-container") 
        || document.getElementById("compare-radar-wrapper")
        || document.querySelector(".etf-radar-card")?.parentElement;
    if (!container) return;

    activeRadarPresetId = presetId;

    if (presetId === "compare") {
        const compTickers = (window.selectedEtfs && window.selectedEtfs.length > 0)
            ? window.selectedEtfs
            : (window.getCompareList ? window.getCompareList() : (state && state.selectedEtfs && state.selectedEtfs.length > 0 ? state.selectedEtfs : ["STX40", "SYG500", "GLD"]));
        activeRadarTickers = compTickers;
    } else {
        const preset = RADAR_PRESETS.find(p => p.id === presetId);
        if (!preset) return;
        activeRadarTickers = preset.tickers;
    }

    container.innerHTML = renderEtfRadarHtml(activeRadarTickers);
    if (window.lucide && window.lucide.createIcons) {
        window.lucide.createIcons({ root: container });
    }
}

if (typeof window !== "undefined") {
    window.renderEtfRadarHtml = renderEtfRadarHtml;
    window.selectRadarPreset = selectRadarPreset;
}
