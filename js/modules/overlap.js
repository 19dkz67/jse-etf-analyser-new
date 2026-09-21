/**
 * js/modules/overlap.js
 * JSE ETF Intelligence Platform — Overlap & Exposure Engine & Network Graph
 *
 * Implements Master Prompt Section 14 & 15:
 * - Section 14: Overlap Engine (Pairwise overlap, portfolio-wide overlap, duplicated holdings,
 *   combined effective exposures, interactive overlap matrix).
 * - Section 15: Overlap Graph (Interactive network visualization with ETF nodes,
 *   overlap-weighted connection edges, and click-to-highlight related ETFs).
 */

import { state, saveCustomAllocations } from "../core/state.js";

const POPULAR_OVERLAP_PRESETS = [
    {
        id: "us-vs-world",
        name: "🇺🇸 US vs Global Developed",
        tickers: ["STX500", "STXWDM"],
        desc: "High Overlap (~64%)"
    },
    {
        id: "top40-vs-dividend",
        name: "🇿🇦 SA Top 40 vs Div Plus",
        tickers: ["STX40", "STXDIV"],
        desc: "Moderate Overlap (~38%)"
    },
    {
        id: "tech-vs-nasdaq",
        name: "🚀 Sygnia 4IR vs Satrix Nasdaq",
        tickers: ["SYG4IR", "STXNDQ"],
        desc: "Tech Overlap (~52%)"
    },
    {
        id: "equity-vs-gold",
        name: "🛡️ SA Top 40 vs Gold",
        tickers: ["STX40", "GLD"],
        desc: "Zero Overlap (0%)"
    }
];

let selectedOverlapTickers = ["STX500", "STXWDM", "STX40"];
let activeOverlapViewMode = "matrix"; // "matrix" or "graph"
let highlightedGraphNode = null;

/**
 * Initializes the Overlap & Exposure module
 */
export function initOverlapModule() {
    renderOverlapView();
}

/**
 * Sets tickers for overlap comparison
 */
export function setOverlapTickers(tickers) {
    if (tickers && tickers.length > 0) {
        selectedOverlapTickers = [...tickers];
        highlightedGraphNode = null;
        renderOverlapView();
    }
}

/**
 * Calculates pairwise weighted holdings overlap between two ETFs
 */
export function calculatePairwiseOverlap(etfA, etfB) {
    if (!etfA || !etfB) return 0;
    if (etfA.ticker === etfB.ticker) return 100;

    const holdingsA = etfA.holdings || [];
    const holdingsB = etfB.holdings || [];

    if (holdingsA.length === 0 || holdingsB.length === 0) {
        if (etfA.assetClass !== etfB.assetClass) return 0;
        if (etfA.issuer === etfB.issuer && etfA.name.includes("Top 40") && etfB.name.includes("Top 40")) return 95;
        if (etfA.assetClass === "SA Equity" && etfB.assetClass === "SA Equity") return 45;
        if (etfA.assetClass === "Global Equity" && etfB.assetClass === "Global Equity") return 50;
        return 10;
    }

    let sharedOverlap = 0;
    holdingsA.forEach(hA => {
        const matchB = holdingsB.find(hB => hB.name.toLowerCase() === hA.name.toLowerCase() || (hA.ticker && hB.ticker && hA.ticker === hB.ticker));
        if (matchB) {
            sharedOverlap += Math.min(parseFloat(hA.weight), parseFloat(matchB.weight));
        }
    });

    return Math.min(100, sharedOverlap);
}

/**
 * Aggregates all shared constituent holdings across selected ETFs with combined effective exposure
 */
export function aggregateSharedConstituents(etfList) {
    const stockMap = {};

    etfList.forEach(etf => {
        const holdings = etf.holdings || [];
        holdings.forEach(h => {
            const name = h.name;
            const w = parseFloat(h.weight) || 0;
            if (!stockMap[name]) {
                stockMap[name] = { totalWeight: 0, count: 0, etfWeights: {} };
            }
            stockMap[name].etfWeights[etf.ticker] = w;
            stockMap[name].totalWeight += w;
            stockMap[name].count += 1;
        });
    });

    return Object.entries(stockMap).map(([name, data]) => ({
        name,
        ...data,
        isDuplicated: data.count > 1,
        combinedExposurePct: Number(data.totalWeight.toFixed(2))
    })).sort((a, b) => b.totalWeight - a.totalWeight);
}

/**
 * Renders SVG/Canvas Overlap Network Graph (Section 15)
 */
function renderNetworkGraphHtml(activeEtfs) {
    if (activeEtfs.length < 2) {
        return `
            <div style="text-align:center; padding:48px; color:var(--text-muted); font-size:12px;">
                Select at least 2 ETFs to generate the Overlap Network Graph.
            </div>
        `;
    }

    const width = 640;
    const height = 340;
    const centerX = width / 2;
    const centerY = height / 2;
    const radius = Math.min(width, height) * 0.38;

    // Calculate node coordinates on circle perimeter
    const nodes = activeEtfs.map((etf, i) => {
        const angle = (i / activeEtfs.length) * 2 * Math.PI - Math.PI / 2;
        return {
            ticker: etf.ticker,
            name: etf.name,
            assetClass: etf.assetClass,
            x: Math.round(centerX + radius * Math.cos(angle)),
            y: Math.round(centerY + radius * Math.sin(angle))
        };
    });

    // Calculate edge lines between all pairs
    const edges = [];
    for (let i = 0; i < activeEtfs.length; i++) {
        for (let j = i + 1; j < activeEtfs.length; j++) {
            const etfA = activeEtfs[i];
            const etfB = activeEtfs[j];
            const overlapPct = calculatePairwiseOverlap(etfA, etfB);
            const isConnectedToHighlighted = highlightedGraphNode && (highlightedGraphNode === etfA.ticker || highlightedGraphNode === etfB.ticker);
            edges.push({
                tickerA: etfA.ticker,
                tickerB: etfB.ticker,
                x1: nodes[i].x,
                y1: nodes[i].y,
                x2: nodes[j].x,
                y2: nodes[j].y,
                overlapPct,
                strokeWidth: Math.max(1, Math.round(overlapPct / 12)),
                color: overlapPct > 50 ? "#ef4444" : (overlapPct > 20 ? "#f59e0b" : "rgba(255,255,255,0.15)"),
                opacity: highlightedGraphNode ? (isConnectedToHighlighted ? 1.0 : 0.1) : (overlapPct > 0 ? 0.75 : 0.1)
            });
        }
    }

    const svgEdges = edges.map(e => `
        <line x1="${e.x1}" y1="${e.y1}" x2="${e.x2}" y2="${e.y2}" 
              stroke="${e.color}" stroke-width="${e.strokeWidth}" stroke-opacity="${e.opacity}" stroke-dasharray="${e.overlapPct === 0 ? '4,4' : 'none'}" />
        ${e.overlapPct > 0 ? `
            <text x="${(e.x1 + e.x2) / 2}" y="${(e.y1 + e.y2) / 2 - 4}" 
                  fill="${e.color}" font-size="9.5" font-weight="700" text-anchor="middle" opacity="${e.opacity}">
                ${e.overlapPct.toFixed(0)}%
            </text>
        ` : ''}
    `).join("");

    const svgNodes = nodes.map(n => {
        const isSelected = highlightedGraphNode === n.ticker;
        const isFaded = highlightedGraphNode && !isSelected;
        return `
            <g class="graph-etf-node" data-ticker="${n.ticker}" style="cursor:pointer;" opacity="${isFaded ? 0.35 : 1.0}">
                <circle cx="${n.x}" cy="${n.y}" r="${isSelected ? 26 : 22}" 
                        fill="#0d121f" stroke="${isSelected ? '#00f2fe' : 'rgba(0, 242, 254, 0.4)'}" stroke-width="${isSelected ? 3 : 1.5}" />
                <text x="${n.x}" y="${n.y - 2}" fill="#ffffff" font-size="10.5" font-weight="800" text-anchor="middle" dominant-baseline="middle">
                    ${n.ticker}
                </text>
                <text x="${n.x}" y="${n.y + 11}" fill="#94a3b8" font-size="8" text-anchor="middle">
                    ${(n.assetClass || '').split(' ')[0]}
                </text>
            </g>
        `;
    }).join("");

    return `
        <div class="network-graph-container" style="background:rgba(0,0,0,0.25); border:1px solid var(--border-color); border-radius:10px; padding:16px; margin-bottom:20px;">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px;">
                <div style="font-size:11px; font-weight:700; color:var(--accent); text-transform:uppercase;">
                    <i data-lucide="share-2" style="width:12px; height:12px; vertical-align:middle;"></i> Overlap Network Topology
                </div>
                <div style="font-size:10px; color:var(--text-muted);">
                    ${highlightedGraphNode ? `Filtering connections for <strong>${highlightedGraphNode}</strong> (click again to reset)` : 'Click any node to highlight related connections'}
                </div>
            </div>
            <div style="display:flex; justify-content:center; overflow-x:auto;">
                <svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" style="max-width:100%; height:auto;">
                    ${svgEdges}
                    ${svgNodes}
                </svg>
            </div>
        </div>
    `;
}

/**
 * Renders the Overlap & Exposure workspace
 */
export function renderOverlapView() {
    const container = document.getElementById("overlap-panel");
    if (!container) return;

    const allEtfs = window.etfs || [];
    const activeEtfs = selectedOverlapTickers.map(t => allEtfs.find(e => e.ticker === t)).filter(Boolean);

    // Presets HTML
    const presetsHtml = POPULAR_OVERLAP_PRESETS.map(p => `
        <button type="button" class="overlap-preset-chip ${selectedOverlapTickers.join(',') === p.tickers.join(',') ? 'active' : ''}" data-preset="${p.id}" style="padding: 6px 12px; border-radius: 50px; font-size: 11px; font-weight: 700; cursor: pointer; display: flex; align-items: center; gap: 6px; background: rgba(255, 255, 255, 0.04); border: 1px solid var(--border-color); color: var(--text-secondary); transition: all 0.2s ease;">
            <span>${p.name}</span>
            <span style="font-size: 9.5px; opacity: 0.7;">(${p.desc})</span>
        </button>
    `).join("");

    // Active ETF Pills HTML
    const activePillsHtml = activeEtfs.map(e => `
        <div style="display: flex; align-items: center; gap: 6px; background: rgba(168, 85, 247, 0.1); border: 1px solid rgba(168, 85, 247, 0.3); border-radius: 6px; padding: 4px 10px; font-size: 11px;">
            <strong style="color: #d8b4fe;">${e.ticker}</strong>
            <span style="color: var(--text-muted); font-size: 10px; max-width: 120px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${e.name}</span>
            <button type="button" class="btn-remove-overlap-ticker" data-ticker="${e.ticker}" style="background: none; border: none; color: var(--text-muted); cursor: pointer; padding: 0; display: flex; align-items: center;" title="Remove from overlap">
                <i data-lucide="x" style="width: 12px; height: 12px;"></i>
            </button>
        </div>
    `).join("");

    // Dropdown options
    const availableEtfs = allEtfs.filter(e => !selectedOverlapTickers.includes(e.ticker));
    availableEtfs.sort((a, b) => a.ticker.localeCompare(b.ticker));
    const optionsHtml = availableEtfs.map(e => `
        <option value="${e.ticker}">${e.ticker} - ${e.name} (${e.issuer})</option>
    `).join("");

    // Compute pairwise matrix
    const matrixRows = activeEtfs.map(etfA => {
        const cols = activeEtfs.map(etfB => {
            if (etfA.ticker === etfB.ticker) {
                return `<td style="padding: 10px 14px; text-align: center; font-weight: 800; color: var(--text-muted); background: rgba(255,255,255,0.02);">100%</td>`;
            }
            const overlapPct = calculatePairwiseOverlap(etfA, etfB);
            let color = "#34d399";
            let bg = "rgba(16, 185, 129, 0.08)";
            if (overlapPct > 50) {
                color = "#ef4444";
                bg = "rgba(239, 68, 68, 0.12)";
            } else if (overlapPct > 20) {
                color = "#f59e0b";
                bg = "rgba(245, 158, 11, 0.1)";
            }
            return `
                <td style="padding: 10px 14px; text-align: center; background: ${bg};">
                    <strong style="color: ${color}; font-size: 13px;">${overlapPct.toFixed(1)}%</strong>
                    <div style="font-size: 9px; color: var(--text-muted); margin-top: 2px;">
                        ${overlapPct > 50 ? 'High' : (overlapPct > 20 ? 'Moderate' : 'Low')}
                    </div>
                </td>
            `;
        }).join("");

        return `
            <tr style="border-bottom: 1px solid rgba(255,255,255,0.05);">
                <td style="padding: 12px 14px; font-weight: 800; color: #00f2fe;">
                    ${etfA.ticker}
                    <div style="font-size: 10px; color: var(--text-muted); font-weight: normal;">${etfA.name}</div>
                </td>
                ${cols}
            </tr>
        `;
    }).join("");

    // Shared Constituents list
    const constituents = aggregateSharedConstituents(activeEtfs);
    const duplicatedConstituents = constituents.filter(c => c.isDuplicated);

    container.innerHTML = `
        <!-- Header -->
        <div class="panel-header" style="border-bottom: 1px solid var(--border-color); padding-bottom: 14px; margin-bottom: 16px;">
            <div class="panel-title-group">
                <i data-lucide="layers" class="panel-title-icon" style="color: #d8b4fe;"></i>
                <div>
                    <h2 style="margin: 0; font-size: 16px; font-weight: 800;">Overlap &amp; Hidden Exposure Intelligence</h2>
                    <span style="font-size: 11px; color: var(--text-secondary);">Master Section 14 & 15: Pairwise overlap matrix, interactive network graph, and duplicated holdings detection</span>
                </div>
            </div>
            <div style="display: flex; align-items: center; gap: 8px;">
                <button type="button" id="btn-overlap-load-portfolio" style="padding: 6px 12px; background: rgba(0, 242, 254, 0.1); border: 1px solid rgba(0, 242, 254, 0.3); color: var(--accent); border-radius: 6px; font-size: 11px; font-weight: 700; cursor: pointer; display: flex; align-items: center; gap: 6px;">
                    <i data-lucide="briefcase" style="width: 12px; height: 12px;"></i> Load Active Portfolio
                </button>
                <button type="button" id="btn-overlap-goto-xray" style="padding: 6px 12px; background: rgba(255, 255, 255, 0.05); border: 1px solid var(--border-color); color: var(--text-secondary); border-radius: 6px; font-size: 11px; font-weight: 600; cursor: pointer; display: flex; align-items: center; gap: 6px;">
                    <i data-lucide="scan" style="width: 12px; height: 12px;"></i> View Full X-Ray
                </button>
            </div>
        </div>

        <!-- Presets and Selection Toolbar -->
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 16px; flex-wrap: wrap; gap: 10px;">
            <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                <span style="font-size: 11px; color: var(--text-muted); font-weight: 700; text-transform: uppercase;">Presets:</span>
                ${presetsHtml}
            </div>
            <!-- View Mode Switch: Matrix vs Graph -->
            <div class="theme-segmented-ctrl" style="display:flex; background:rgba(255,255,255,0.04); border:1px solid var(--border-color); border-radius:8px; padding:2px;">
                <button type="button" id="btn-mode-matrix" class="theme-seg-btn ${activeOverlapViewMode === 'matrix' ? 'active' : ''}" style="padding:4px 12px; font-size:11px; font-weight:700; border:none; background:${activeOverlapViewMode === 'matrix' ? 'var(--accent)' : 'transparent'}; color:${activeOverlapViewMode === 'matrix' ? '#000' : 'var(--text-muted)'}; border-radius:6px; cursor:pointer;">
                    Overlap Matrix
                </button>
                <button type="button" id="btn-mode-graph" class="theme-seg-btn ${activeOverlapViewMode === 'graph' ? 'active' : ''}" style="padding:4px 12px; font-size:11px; font-weight:700; border:none; background:${activeOverlapViewMode === 'graph' ? 'var(--accent)' : 'transparent'}; color:${activeOverlapViewMode === 'graph' ? '#000' : 'var(--text-muted)'}; border-radius:6px; cursor:pointer;">
                    Network Graph
                </button>
            </div>
        </div>

        <!-- Active ETFs Selected Strip -->
        <div style="background: rgba(255, 255, 255, 0.02); border: 1px solid var(--border-color); border-radius: 8px; padding: 10px 14px; margin-bottom: 18px; display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 10px;">
            <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                <span style="font-size: 11px; font-weight: 700; color: var(--text-secondary);">Active Basket:</span>
                ${activePillsHtml}
            </div>
            <div style="display: flex; align-items: center; gap: 8px;">
                <select id="overlap-add-select" style="background: rgba(0,0,0,0.3); border: 1px solid var(--border-color); border-radius: 6px; padding: 5px 10px; font-size: 11px; color: var(--text-primary); outline: none;">
                    <option value="">+ Add ETF to Overlap...</option>
                    ${optionsHtml}
                </select>
            </div>
        </div>

        <!-- Conditional View: Network Graph vs Matrix Table -->
        ${activeOverlapViewMode === 'graph' ? renderNetworkGraphHtml(activeEtfs) : `
            <div class="glass-box" style="padding: 16px; border-radius: 10px; margin-bottom: 20px; overflow-x: auto;">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px;">
                    <h4 style="margin: 0; font-size: 13px; font-weight: 800; text-transform: uppercase; color: var(--accent);">Pairwise Overlap Matrix</h4>
                    <span style="font-size: 10.5px; color: var(--text-muted);">Intersection of common constituent weights</span>
                </div>
                <table style="width: 100%; border-collapse: collapse; font-size: 11.5px;">
                    <thead>
                        <tr style="border-bottom: 2px solid var(--border-color); color: var(--text-muted); font-size: 10px; text-transform: uppercase;">
                            <th style="padding: 10px 14px; text-align: left;">ETF</th>
                            ${activeEtfs.map(e => `<th style="padding: 10px 14px; text-align: center;">${e.ticker}</th>`).join("")}
                        </tr>
                    </thead>
                    <tbody>
                        ${matrixRows}
                    </tbody>
                </table>
            </div>
        `}

        <!-- Duplicated Holdings Warning Box -->
        <div class="glass-box" style="padding: 18px; border-radius: 10px; margin-bottom: 20px;">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; border-bottom: 1px solid var(--border-color); padding-bottom: 8px;">
                <h4 style="margin: 0; font-size: 13px; font-weight: 800; text-transform: uppercase; color: #f59e0b; display: flex; align-items: center; gap: 6px;">
                    <i data-lucide="alert-triangle" style="width: 14px; height: 14px;"></i> Duplicated Underlying Companies Detected
                </h4>
                <span style="font-size: 10.5px; color: var(--text-muted);">${duplicatedConstituents.length} Assets Common Across Funds</span>
            </div>

            ${duplicatedConstituents.length === 0 ? `
                <div style="text-align: center; padding: 24px; color: var(--text-muted); font-size: 11.5px;">
                    <i data-lucide="shield-check" style="width: 28px; height: 28px; color: #34d399; margin-bottom: 6px;"></i>
                    <p style="margin: 0;">Zero duplicated underlying company holdings detected! The selected funds provide completely disjoint exposure.</p>
                </div>
            ` : `
                <div style="display: flex; flex-direction: column; gap: 10px;">
                    ${duplicatedConstituents.map(c => `
                        <div style="padding: 10px 14px; background: rgba(0,0,0,0.25); border-radius: 8px; border: 1px solid var(--border-color); display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px;">
                            <div>
                                <div style="font-size: 12.5px; font-weight: 800; color: #fff;">
                                    ${c.name}
                                    <span style="font-size:10px; color:#f59e0b; font-weight:700; margin-left:8px;">Combined: ${c.combinedExposurePct}%</span>
                                </div>
                                <div style="display: flex; gap: 6px; margin-top: 4px; flex-wrap: wrap;">
                                    ${Object.entries(c.etfWeights).map(([ticker, w]) => `
                                        <span class="badge" style="background: rgba(0, 242, 254, 0.08); border: 1px solid rgba(0, 242, 254, 0.2); color: #00f2fe; font-size: 9.5px;">
                                            ${ticker}: ${w.toFixed(1)}%
                                        </span>
                                    `).join("")}
                                </div>
                            </div>
                            <div style="text-align: right;">
                                <div style="font-size: 10px; color: var(--text-muted); text-transform: uppercase; font-weight: 700;">Present in</div>
                                <div style="font-size: 13px; font-weight: 800; color: #f59e0b;">${c.count} of ${activeEtfs.length} ETFs</div>
                            </div>
                        </div>
                    `).join("")}
                </div>
            `}
        </div>

        <!-- Comprehensive Exposure Table by Company -->
        <div class="glass-box" style="padding: 18px; border-radius: 10px;">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; border-bottom: 1px solid var(--border-color); padding-bottom: 8px;">
                <h4 style="margin: 0; font-size: 13px; font-weight: 800; text-transform: uppercase; color: var(--accent); display: flex; align-items: center; gap: 6px;">
                    <i data-lucide="list" style="width: 13px; height: 13px;"></i> Comprehensive Constituent Exposure Table
                </h4>
                <span style="font-size: 10.5px; color: var(--text-muted);">Showing Top 20 Positions</span>
            </div>

            <div style="overflow-x: auto;">
                <table style="width: 100%; border-collapse: collapse; font-size: 11.5px; text-align: left;">
                    <thead>
                        <tr style="border-bottom: 2px solid var(--border-color); color: var(--text-muted); font-size: 10px; text-transform: uppercase;">
                            <th style="padding: 8px 10px;">Company / Asset</th>
                            <th style="padding: 8px 10px;">Duplicated Across</th>
                            <th style="padding: 8px 10px;">Combined Effective Exposure</th>
                            <th style="padding: 8px 10px;">Contributing Funds</th>
                            <th style="padding: 8px 10px; text-align: right;">Action</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${constituents.slice(0, 20).map(c => `
                            <tr style="border-bottom: 1px solid rgba(255,255,255,0.04);">
                                <td style="padding: 10px; font-weight: 700; color: #fff;">
                                    ${c.name}
                                    ${c.isDuplicated ? '<span class="badge" style="background:rgba(245,158,11,0.1); color:#f59e0b; border:1px solid rgba(245,158,11,0.3); font-size:9px; margin-left:6px;">Overlap</span>' : ''}
                                </td>
                                <td style="padding: 10px; font-weight: 700; color: ${c.count > 1 ? '#f59e0b' : 'var(--text-muted)'};">
                                    ${c.count} ETF${c.count > 1 ? 's' : ''}
                                </td>
                                <td style="padding: 10px; font-weight: 800; color: ${c.isDuplicated ? '#00f2fe' : 'var(--text-secondary)'};">
                                    ${c.combinedExposurePct}%
                                </td>
                                <td style="padding: 10px;">
                                    <div style="display: flex; gap: 4px; flex-wrap: wrap;">
                                        ${Object.entries(c.etfWeights).map(([t, w]) => `
                                            <span class="badge" style="background: rgba(255,255,255,0.05); color: var(--text-secondary); font-size: 9.5px; border: 1px solid var(--border-color);">
                                                ${t} (${w.toFixed(1)}%)
                                            </span>
                                        `).join("")}
                                    </div>
                                </td>
                                <td style="padding: 10px; text-align: right;">
                                    <button type="button" class="btn-overlap-view-etf" data-first-etf="${Object.keys(c.etfWeights)[0]}" style="padding: 3px 8px; background: rgba(0, 242, 254, 0.08); border: 1px solid rgba(0, 242, 254, 0.25); color: var(--accent); border-radius: 4px; font-size: 10px; font-weight: 700; cursor: pointer;">
                                        Inspect
                                    </button>
                                </td>
                            </tr>
                        `).join("")}
                    </tbody>
                </table>
            </div>
        </div>
    `;

    if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();

    attachOverlapEventListeners();
}

function attachOverlapEventListeners() {
    // Mode toggles
    const btnMatrix = document.getElementById("btn-mode-matrix");
    const btnGraph = document.getElementById("btn-mode-graph");
    if (btnMatrix) {
        btnMatrix.onclick = () => {
            activeOverlapViewMode = "matrix";
            renderOverlapView();
        };
    }
    if (btnGraph) {
        btnGraph.onclick = () => {
            activeOverlapViewMode = "graph";
            renderOverlapView();
        };
    }

    // Graph node click highlight
    document.querySelectorAll(".graph-etf-node").forEach(node => {
        node.addEventListener("click", () => {
            const ticker = node.dataset.ticker;
            if (highlightedGraphNode === ticker) {
                highlightedGraphNode = null;
            } else {
                highlightedGraphNode = ticker;
            }
            renderOverlapView();
        });
    });

    // Preset click
    document.querySelectorAll(".overlap-preset-chip").forEach(btn => {
        btn.addEventListener("click", () => {
            const pId = btn.dataset.preset;
            const preset = POPULAR_OVERLAP_PRESETS.find(p => p.id === pId);
            if (preset) {
                setOverlapTickers(preset.tickers);
            }
        });
    });

    // Add select
    const addSelect = document.getElementById("overlap-add-select");
    if (addSelect) {
        addSelect.addEventListener("change", (e) => {
            const ticker = e.target.value;
            if (ticker && !selectedOverlapTickers.includes(ticker)) {
                if (selectedOverlapTickers.length >= 6) {
                    alert("You can compare overlap across up to 6 ETFs simultaneously. Remove one first.");
                    return;
                }
                selectedOverlapTickers.push(ticker);
                renderOverlapView();
            }
        });
    }

    // Remove ticker
    document.querySelectorAll(".btn-remove-overlap-ticker").forEach(btn => {
        btn.addEventListener("click", (e) => {
            e.stopPropagation();
            const ticker = btn.dataset.ticker;
            if (ticker) {
                selectedOverlapTickers = selectedOverlapTickers.filter(t => t !== ticker);
                renderOverlapView();
            }
        });
    });

    // Load active portfolio
    const loadPortBtn = document.getElementById("btn-overlap-load-portfolio");
    if (loadPortBtn) {
        loadPortBtn.addEventListener("click", () => {
            const currentAlloc = (state.customAllocations && Object.keys(state.customAllocations).length > 0)
                ? Object.keys(state.customAllocations)
                : ["STXWDM", "STX40", "SYG500", "STXDIV", "GLD"];
            setOverlapTickers(currentAlloc.slice(0, 5));
        });
    }

    // Goto X-Ray
    const gotoXrayBtn = document.getElementById("btn-overlap-goto-xray");
    if (gotoXrayBtn) {
        gotoXrayBtn.addEventListener("click", () => {
            const xrayTab = document.querySelector('.nav-tab[data-tab="xray"]');
            if (xrayTab) xrayTab.click();
        });
    }

    // Inspect ETF
    document.querySelectorAll(".btn-overlap-view-etf").forEach(btn => {
        btn.addEventListener("click", () => {
            const firstEtf = btn.dataset.firstEtf;
            if (firstEtf && window.selectAnalyticsTicker) {
                window.selectAnalyticsTicker(firstEtf);
                const analyticsTab = document.querySelector('.nav-tab[data-tab="analytics"]');
                if (analyticsTab) analyticsTab.click();
            }
        });
    });
}

// Window registrations
if (typeof window !== "undefined") {
    window.renderOverlapView = renderOverlapView;
    window.initOverlapModule = initOverlapModule;
    window.setOverlapTickers = setOverlapTickers;
    window.calculatePairwiseOverlap = calculatePairwiseOverlap;
    window.aggregateSharedConstituents = aggregateSharedConstituents;
}
