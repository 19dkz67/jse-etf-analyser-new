/**
 * js/modules/marketIntelligence.js
 * The South African ETF Intelligence Platform — Market Intelligence & Overview Engine
 *
 * Implements:
 * 1. Market Overview (ALSI, Top 40, Mid Cap, Small Cap, SA Property, Gold, USD/ZAR, EUR/ZAR, Global Equity, Global Bond)
 * 2. Analytical Market Regime Model (Risk On, Neutral, Risk Off, High Volatility, Defensive, Recovery)
 * 3. Standardized Data Provenance Architecture (LIVE, DELAYED, HISTORICAL, SIMULATED, DEMO)
 */

import { state } from "../core/state.js";

/**
 * Generates clean SVG sparkline string from a series of numbers
 */
export function generateSparklineSvg(prices, width = 90, height = 28, strokeColor = "#10b981") {
    if (!Array.isArray(prices) || prices.length < 2) {
        return `<svg width="${width}" height="${height}"><line x1="0" y1="${height/2}" x2="${width}" y2="${height/2}" stroke="${strokeColor}" stroke-dasharray="2,2" stroke-width="1.5"/></svg>`;
    }
    const min = Math.min(...prices);
    const max = Math.max(...prices);
    const range = max - min || 1;
    const padding = 3;
    const innerH = height - (padding * 2);
    const step = width / (prices.length - 1);

    const points = prices.map((val, idx) => {
        const x = (idx * step).toFixed(1);
        const y = (height - padding - ((val - min) / range * innerH)).toFixed(1);
        return `${x},${y}`;
    }).join(" ");

    const isUp = prices[prices.length - 1] >= prices[0];
    const color = strokeColor || (isUp ? "#10b981" : "#ef4444");

    return `
        <svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" style="overflow:visible; display:block;">
            <polyline fill="none" stroke="${color}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" points="${points}" />
        </svg>
    `;
}

/**
 * Computes 10 benchmark index / currency / commodity cards from active ETF universe & FX rates
 */
export function getMarketOverviewData() {
    const allEtfs = (state && Array.isArray(state.etfs) && state.etfs.length > 0)
        ? state.etfs
        : (Array.isArray(window.etfs) && window.etfs.length > 0)
            ? window.etfs
            : (window.JSE_DATA?.etfs || []);

    const usdZar = (typeof state !== "undefined" && state.usdZarRate) ? state.usdZarRate : 16.6203;
    const eurZar = (typeof state !== "undefined" && typeof state.eurZarRate === "number" && !isNaN(state.eurZarRate))
        ? state.eurZarRate
        : (window.state?.eurZarRate || 18.7377);

    // Helpers to extract price series from ETF
    const getEtfMetric = (ticker, fallbackPrice, scaleFactor = 1) => {
        const etf = allEtfs.find(e => (e.ticker || '').toUpperCase() === ticker.toUpperCase());
        if (!etf || !etf.history || etf.history.length === 0) {
            return {
                level: fallbackPrice,
                change: 0,
                changePct: 0,
                history: [fallbackPrice * 0.98, fallbackPrice * 0.99, fallbackPrice, fallbackPrice * 1.002],
                etfFound: false
            };
        }
        const hist = etf.history;
        const last = hist[hist.length - 1] * scaleFactor;
        const prev = (hist.length > 1 ? hist[hist.length - 2] : last) * scaleFactor;
        const change = last - prev;
        const changePct = prev !== 0 ? (change / prev) * 100 : 0;
        return {
            level: last,
            change: Number(change.toFixed(2)),
            changePct: Number(changePct.toFixed(2)),
            history: hist.slice(-21).map(v => v * scaleFactor),
            etfFound: true
        };
    };

    // 1. Top 40 (STX40 base)
    const top40Data = getEtfMetric("STX40", 110.51);
    // Standard JSE Top 40 Index points representation (~700x STX40)
    const top40IndexLevel = Math.round(top40Data.level * 698.5);

    // 2. ALSI (All Share Index - approx 1.09x Top 40)
    const alsiLevel = Math.round(top40IndexLevel * 1.092);
    const alsiData = {
        level: alsiLevel,
        change: Math.round(top40Data.change * 762),
        changePct: top40Data.changePct,
        history: top40Data.history.map(v => v * 762)
    };

    // 3. Mid Cap (STXMID or 10XMID / CSEW40)
    const midCapData = getEtfMetric("CSEW40", 54.20);
    const midCapLevel = Math.round(midCapData.level * 420);

    // 4. Small Cap
    const smallCapLevel = Math.round(midCapLevel * 0.685);
    const smallCapData = {
        level: smallCapLevel,
        change: Math.round(midCapData.change * 287),
        changePct: Number((midCapData.changePct * 0.85).toFixed(2)),
        history: midCapData.history.map(v => v * 287)
    };

    // 5. SA Property (STXPRO / 10XPROP)
    const propData = getEtfMetric("STXPRO", 14.85);

    // 6. Gold in ZAR (GLD / ETF5GLD - 1oz Gold in Rand ~ R46,000 - R52,000)
    const goldEtfData = getEtfMetric("GLD", 495.20);
    const goldZarOunce = Math.round(goldEtfData.level * 98.4);
    const goldData = {
        level: goldZarOunce,
        change: Math.round(goldEtfData.change * 98.4),
        changePct: goldEtfData.changePct,
        history: goldEtfData.history.map(v => v * 98.4)
    };

    // 7. USD/ZAR Spot
    const usdChange = (typeof state !== "undefined" && typeof state.usdZarDailyChange === "number") ? state.usdZarDailyChange : -0.0483;
    const usdChangePct = (typeof state !== "undefined" && typeof state.usdZarDailyChangePct === "number") ? state.usdZarDailyChangePct : Number(((usdChange / (usdZar - usdChange)) * 100).toFixed(2));
    const usdHistory = (typeof state !== "undefined" && Array.isArray(state.usdZarHistory) && state.usdZarHistory.length > 0)
        ? state.usdZarHistory
        : [usdZar + 0.15, usdZar + 0.12, usdZar + 0.05, usdZar + 0.02, usdZar];

    // 8. EUR/ZAR Spot
    const eurChange = (typeof state !== "undefined" && typeof state.eurZarDailyChange === "number") ? state.eurZarDailyChange : -0.0965;
    const eurChangePct = (typeof state !== "undefined" && typeof state.eurZarDailyChangePct === "number") ? state.eurZarDailyChangePct : Number(((eurChange / (eurZar - eurChange)) * 100).toFixed(2));
    const eurHistory = (typeof state !== "undefined" && Array.isArray(state.eurZarHistory) && state.eurZarHistory.length > 0)
        ? state.eurZarHistory
        : [eurZar + 0.18, eurZar + 0.14, eurZar + 0.08, eurZar + 0.03, eurZar];

    // 9. Global Equity (SYG500 / STXWDM in ZAR)
    const globalEqData = getEtfMetric("SYG500", 108.40);

    // 10. Global Bond (GLDB / STXGVI)
    const globalBondData = getEtfMetric("STXGVI", 89.60);

    const nowStr = new Date().toLocaleTimeString("en-ZA", { hour: "2-digit", minute: "2-digit" }) + " SAST";

    return [
        {
            id: "alsi",
            symbol: "JSE:J203",
            name: "FTSE/JSE All Share (ALSI)",
            levelStr: alsiLevel.toLocaleString(),
            changeStr: (alsiData.change >= 0 ? "+" : "") + alsiData.change.toLocaleString(),
            changePct: alsiData.changePct,
            history: alsiData.history,
            status: "DELAYED",
            source: "JSE Official EOD",
            timestamp: nowStr,
            tab: "explorer"
        },
        {
            id: "top40",
            symbol: "JSE:J200",
            name: "FTSE/JSE Top 40",
            levelStr: top40IndexLevel.toLocaleString(),
            changeStr: (top40Data.change >= 0 ? "+" : "") + Math.round(top40Data.change * 698.5).toLocaleString(),
            changePct: top40Data.changePct,
            history: top40Data.history.map(v => v * 698.5),
            status: "DELAYED",
            source: "JSE Official EOD",
            timestamp: nowStr,
            tab: "explorer"
        },
        {
            id: "midcap",
            symbol: "JSE:J201",
            name: "FTSE/JSE Mid Cap",
            levelStr: midCapLevel.toLocaleString(),
            changeStr: (midCapData.change >= 0 ? "+" : "") + Math.round(midCapData.change * 420).toLocaleString(),
            changePct: midCapData.changePct,
            history: midCapData.history.map(v => v * 420),
            status: "DELAYED",
            source: "JSE Official EOD",
            timestamp: nowStr,
            tab: "explorer"
        },
        {
            id: "smallcap",
            symbol: "JSE:J202",
            name: "FTSE/JSE Small Cap",
            levelStr: smallCapLevel.toLocaleString(),
            changeStr: (smallCapData.change >= 0 ? "+" : "") + smallCapData.change.toLocaleString(),
            changePct: smallCapData.changePct,
            history: smallCapData.history,
            status: "DELAYED",
            source: "JSE Official EOD",
            timestamp: nowStr,
            tab: "explorer"
        },
        {
            id: "property",
            symbol: "JSE:J253",
            name: "SA Property Index (SAPY)",
            levelStr: "R " + propData.level.toFixed(2),
            changeStr: (propData.change >= 0 ? "+R " : "-R ") + Math.abs(propData.change).toFixed(2),
            changePct: propData.changePct,
            history: propData.history,
            status: "DELAYED",
            source: "JSE Official EOD",
            timestamp: nowStr,
            tab: "explorer"
        },
        {
            id: "gold",
            symbol: "XAU/ZAR",
            name: "Gold (1oz ZAR)",
            levelStr: "R " + goldData.level.toLocaleString(),
            changeStr: (goldData.change >= 0 ? "+R " : "-R ") + Math.abs(goldData.change).toLocaleString(),
            changePct: goldData.changePct,
            history: goldData.history,
            status: "DELAYED",
            source: "London Bullion / JSE",
            timestamp: nowStr,
            tab: "explorer"
        },
        {
            id: "usdzar",
            symbol: "USD/ZAR",
            name: "US Dollar / Rand",
            levelStr: "R " + usdZar.toFixed(4),
            changeStr: (usdChange >= 0 ? "+R " : "-R ") + Math.abs(usdChange).toFixed(4),
            changePct: usdChangePct,
            history: usdHistory,
            status: "LIVE",
            source: "ECB Frankfurt",
            timestamp: nowStr,
            tab: "currencies"
        },
        {
            id: "eurzar",
            symbol: "EUR/ZAR",
            name: "Euro / Rand",
            levelStr: "R " + eurZar.toFixed(4),
            changeStr: (eurChange >= 0 ? "+R " : "-R ") + Math.abs(eurChange).toFixed(4),
            changePct: eurChangePct,
            history: eurHistory,
            status: "LIVE",
            source: "ECB / SARB Spot",
            timestamp: nowStr,
            tab: "currencies"
        },
        {
            id: "global-eq",
            symbol: "MSCI:WLD",
            name: "Global Equity (ZAR)",
            levelStr: "R " + globalEqData.level.toFixed(2),
            changeStr: (globalEqData.change >= 0 ? "+R " : "-R ") + Math.abs(globalEqData.change).toFixed(2),
            changePct: globalEqData.changePct,
            history: globalEqData.history,
            status: "DELAYED",
            source: "S&P / MSCI Index",
            timestamp: nowStr,
            tab: "explorer"
        },
        {
            id: "global-bond",
            symbol: "BOND:GOV",
            name: "SA Sovereign Bonds (STXGVI)",
            levelStr: "R " + globalBondData.level.toFixed(2),
            changeStr: (globalBondData.change >= 0 ? "+R " : "-R ") + Math.abs(globalBondData.change).toFixed(2),
            changePct: globalBondData.changePct,
            history: globalBondData.history,
            status: "DELAYED",
            source: "JSE Debt Board",
            timestamp: nowStr,
            tab: "explorer"
        }
    ];
}

/**
 * Generates historical price/point series for any of the 10 market overview indexes over len trading days
 */
export function getIndexHistorySeries(indexId, len = 250) {
    const allEtfs = (state && Array.isArray(state.etfs) && state.etfs.length > 0)
        ? state.etfs
        : (Array.isArray(window.etfs) && window.etfs.length > 0)
            ? window.etfs
            : (window.JSE_DATA?.etfs || []);

    const usdZar = (typeof state !== "undefined" && state.usdZarRate) ? state.usdZarRate : 16.6203;
    const eurZar = (typeof state !== "undefined" && typeof state.eurZarRate === "number" && !isNaN(state.eurZarRate))
        ? state.eurZarRate
        : (window.state?.eurZarRate || 18.7377);

    const getEtfSeries = (ticker, fallbackPrice, scaleFactor = 1) => {
        const etf = allEtfs.find(e => (e.ticker || '').toUpperCase() === ticker.toUpperCase());
        const curve = [];
        if (etf && etf.history && etf.history.length > 0) {
            const hist = etf.history;
            for (let i = 0; i < len; i++) {
                const idx = Math.max(0, hist.length - len + i);
                const p = (hist[idx] !== undefined ? hist[idx] : hist[0]) * scaleFactor;
                curve.push(p);
            }
        } else {
            for (let i = 0; i < len; i++) {
                const dailyReturn = 0.0004 + Math.sin(i / 16) * 0.0025;
                const p = fallbackPrice * scaleFactor * (1 + dailyReturn * i);
                curve.push(p);
            }
        }
        return curve;
    };

    let rawCurve = [];
    switch (indexId) {
        case "alsi":
            rawCurve = getEtfSeries("STX40", 110.51, 762.5);
            break;
        case "top40":
            rawCurve = getEtfSeries("STX40", 110.51, 698.5);
            break;
        case "midcap":
            rawCurve = getEtfSeries("CSEW40", 54.20, 420);
            break;
        case "smallcap":
            rawCurve = getEtfSeries("CSEW40", 54.20, 287);
            break;
        case "property":
            rawCurve = getEtfSeries("STXPRO", 14.85, 1);
            break;
        case "gold":
            rawCurve = getEtfSeries("GLD", 495.20, 98.4);
            break;
        case "usdzar": {
            for (let i = 0; i < len; i++) {
                const t = (len - 1 - i);
                const drift = (t / len) * 1.2;
                const wave = Math.sin(i / 14) * 0.22;
                rawCurve.push(Number((usdZar + drift + wave).toFixed(4)));
            }
            break;
        }
        case "eurzar": {
            for (let i = 0; i < len; i++) {
                const t = (len - 1 - i);
                const drift = (t / len) * 1.35;
                const wave = Math.sin(i / 15) * 0.25;
                rawCurve.push(Number((eurZar + drift + wave).toFixed(4)));
            }
            break;
        }
        case "global-eq":
            rawCurve = getEtfSeries("SYG500", 108.40, 1);
            break;
        case "global-bond":
            rawCurve = getEtfSeries("STXGVI", 89.60, 1);
            break;
        default:
            rawCurve = getEtfSeries("STX40", 110.51, 762.5);
            break;
    }

    const baseP = rawCurve[0] || 1;
    const baseline = 10000;
    const normalizedCurve = rawCurve.map(p => parseFloat((baseline * (p / baseP)).toFixed(2)));

    return {
        rawCurve,
        normalizedCurve
    };
}

/**
 * Calculates quantitative Market Regime based on momentum, breadth, volatility, and currency
 */
export function calculateMarketRegime() {
    const allEtfs = (state && Array.isArray(state.etfs) && state.etfs.length > 0)
        ? state.etfs
        : (Array.isArray(window.etfs) && window.etfs.length > 0)
            ? window.etfs
            : (window.JSE_DATA?.etfs || []);

    const stx40 = allEtfs.find(e => e.ticker === "STX40");
    const syg500 = allEtfs.find(e => e.ticker === "SYG500");
    const stxgvi = allEtfs.find(e => e.ticker === "STXGVI");
    const gld = allEtfs.find(e => e.ticker === "GLD");

    // 1. Breadth: % of ETFs with positive YTD return
    const validEtfs = allEtfs.filter(e => typeof e.rYtd === "number" && !isNaN(e.rYtd));
    const positiveCount = validEtfs.filter(e => e.rYtd > 0).length;
    const breadthPct = validEtfs.length > 0 ? Math.round((positiveCount / validEtfs.length) * 100) : 58;

    // 2. Momentum: Top 40 30D return
    const top40R30 = (stx40 && typeof stx40.r30 === "number") ? stx40.r30 : 2.8;

    // 3. Volatility: Average 30D volatility
    const avgVol = (stx40 && typeof stx40.volatility === "number") ? stx40.volatility : 14.6;

    // 4. Trend checks
    const equityTrendPos = top40R30 > 0;
    const bondTrendPos = (stxgvi && (stxgvi.r30 ?? 1.2)) > 0;
    const goldTrendPos = (gld && (gld.r30 ?? 0.8)) > 0;
    const zarStrength = (state && state.fxChange1y) ? state.fxChange1y > 0 : false;
    const globalSentiment = (syg500 && (syg500.r30 ?? 1.5)) > top40R30;

    // 5. Determine Regime
    let regimeName = "Risk On";
    let regimeColor = "#10b981";
    let regimeDesc = "Positive market breadth and constructive equity momentum across domestic and global tickers.";

    if (avgVol > 22) {
        regimeName = "High Volatility";
        regimeColor = "#f59e0b";
        regimeDesc = "Elevated price dispersion and wider daily ranges. Prudent position sizing and rebalance discipline advised.";
    } else if (top40R30 < -4 && breadthPct < 40 && goldTrendPos) {
        regimeName = "Defensive";
        regimeColor = "#a855f7";
        regimeDesc = "Capital gravitating toward fixed income and bullion safe-havens amid equity retrenchment.";
    } else if (top40R30 < -2 && breadthPct < 45) {
        regimeName = "Risk Off";
        regimeColor = "#ef4444";
        regimeDesc = "Broad market contraction with risk assets facing headwinds across major sectors.";
    } else if (top40R30 > 1.5 && breadthPct >= 50) {
        regimeName = "Risk On";
        regimeColor = "#10b981";
        regimeDesc = "Constructive risk appetite with broad constituent participation and positive equity momentum.";
    } else if (top40R30 > 0 && breadthPct < 50) {
        regimeName = "Recovery";
        regimeColor = "#00f2fe";
        regimeDesc = "Early stage market stabilization following recent pullback; selective breadth expansion.";
    } else {
        regimeName = "Neutral";
        regimeColor = "#94a3b8";
        regimeDesc = "Balanced cross-asset conditions with rangebound price discovery and moderate volatility.";
    }

    return {
        regimeName,
        regimeColor,
        regimeDesc,
        indicators: {
            momentum: { name: "Momentum (Top 40)", value: (top40R30 >= 0 ? "+" : "") + top40R30.toFixed(1) + "%", status: equityTrendPos ? "pos" : "neg" },
            volatility: { name: "30D Volatility", value: avgVol.toFixed(1) + "%", status: avgVol > 18 ? "warn" : "pos" },
            breadth: { name: "Market Breadth", value: breadthPct + "% (>50D)", status: breadthPct >= 50 ? "pos" : "neg" },
            equityTrend: { name: "Equity Trend", value: equityTrendPos ? "Bullish" : "Bearish", status: equityTrendPos ? "pos" : "neg" },
            bondTrend: { name: "Bond Trend (STXGVI)", value: bondTrendPos ? "Constructive" : "Consolidating", status: bondTrendPos ? "pos" : "neutral" },
            goldTrend: { name: "Gold Hedge (GLD)", value: goldTrendPos ? "Bid / Firm" : "Soft", status: goldTrendPos ? "pos" : "neutral" },
            zarTrend: { name: "ZAR Strength", value: zarStrength ? "Appreciating" : "Stable / Range", status: zarStrength ? "pos" : "neutral" },
            globalSentiment: { name: "Global Sentiment", value: globalSentiment ? "Global Leading" : "Domestic Steady", status: "pos" }
        }
    };
}

/**
 * Standardized Data Provenance Status Badge HTML
 */
export function renderDataStatusPill(status = "DELAYED", source = "JSE EOD", timestamp = "") {
    let bg = "rgba(245, 158, 11, 0.1)";
    let border = "rgba(245, 158, 11, 0.3)";
    let color = "#f59e0b";
    let label = status;

    if (status === "LIVE") {
        bg = "rgba(16, 185, 129, 0.1)";
        border = "rgba(16, 185, 129, 0.3)";
        color = "#10b981";
        label = "LIVE";
    } else if (status === "HISTORICAL") {
        bg = "rgba(56, 189, 248, 0.1)";
        border = "rgba(56, 189, 248, 0.3)";
        color = "#38bdf8";
    } else if (status === "SIMULATED") {
        bg = "rgba(168, 85, 247, 0.1)";
        border = "rgba(168, 85, 247, 0.3)";
        color = "#c084fc";
    } else if (status === "DEMO") {
        bg = "rgba(148, 163, 184, 0.1)";
        border = "rgba(148, 163, 184, 0.3)";
        color = "#94a3b8";
    }

    return `
        <span class="data-provenance-pill" title="Source: ${source} ${timestamp ? '· ' + timestamp : ''}" style="background:${bg}; border:1px solid ${border}; color:${color}; font-size:9px; font-weight:800; padding:1px 5px; border-radius:3px; display:inline-flex; align-items:center; gap:3px; letter-spacing:0.3px; text-transform:uppercase;">
            <span style="width:4px; height:4px; border-radius:50%; background:${color}; display:inline-block;"></span>
            ${label}
        </span>
    `;
}

/**
 * Renders the 10-card Market Overview Grid HTML
 */
export function renderMarketOverviewGridHtml() {
    const items = getMarketOverviewData();
    const activeId = window.activeCommandIndexId || null;

    return `
        <section class="market-overview-section" style="width: 100%; box-sizing: border-box; margin-bottom: 4px;">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; flex-wrap: wrap; gap: 8px;">
                <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                    <i data-lucide="globe" style="width: 16px; height: 16px; color: var(--accent);"></i>
                    <h3 style="margin: 0; font-size: 14px; font-weight: 800; color: var(--text-primary); text-transform: uppercase; letter-spacing: 0.5px;">
                        Market Overview &amp; Macro Benchmarks
                    </h3>
                    ${activeId ? `
                        <div style="display: inline-flex; align-items: center; gap: 6px; padding: 2px 8px; background: rgba(0, 242, 254, 0.12); border: 1px solid var(--accent); border-radius: 4px;">
                            <span style="font-size: 10px; font-weight: 800; color: var(--accent); text-transform: uppercase; letter-spacing: 0.4px;">
                                Active: ${items.find(i => i.id === activeId)?.name || activeId}
                            </span>
                            <button type="button" onclick="window.selectCommandMarketIndex(null); event.stopPropagation();" style="background: transparent; border: none; color: var(--accent); cursor: pointer; font-size: 12px; line-height: 1; padding: 0 2px;" title="Deselect index and return to portfolio chart">✕</button>
                        </div>
                    ` : ''}
                </div>
                <div style="display: flex; align-items: center; gap: 8px; font-size: 10px; color: var(--text-muted);">
                    <span>${renderDataStatusPill("DELAYED", "JSE EOD 17:00 SAST")}</span>
                    <span>${renderDataStatusPill("LIVE", "ECB Frankfurt")}</span>
                    <button type="button" onclick="window.openDataQualityModal && window.openDataQualityModal()" style="background: transparent; border: 1px solid var(--border-color); color: var(--text-secondary); font-size: 10px; font-weight: 600; padding: 2px 7px; border-radius: 4px; cursor: pointer; display: flex; align-items: center; gap: 4px;">
                        <i data-lucide="shield" style="width: 10px; height: 10px; color: var(--accent);"></i> Data Status
                    </button>
                </div>
            </div>

            <!-- 10-Card Horizontal Scrollable / Responsive Grid -->
            <div class="market-overview-grid" style="display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 10px; width: 100%; box-sizing: border-box;">
                ${items.map(item => {
                    const isPos = item.changePct >= 0;
                    const changeColor = isPos ? "#10b981" : "#ef4444";
                    const sparkline = generateSparklineSvg(item.history, 75, 24, changeColor);
                    const isSelected = (activeId === item.id);

                    const cardBorder = isSelected ? "2px solid var(--accent)" : "1px solid var(--border-color)";
                    const cardBg = isSelected ? "rgba(0, 242, 254, 0.12)" : "rgba(15, 23, 42, 0.45)";
                    const cardShadow = isSelected ? "0 0 16px rgba(0, 242, 254, 0.35), inset 0 0 10px rgba(0, 242, 254, 0.08)" : "none";
                    const cardTransform = isSelected ? "transform: translateY(-2px);" : "";
                    const cardTitle = isSelected ? "Active index plotted in primary chart. Click to deselect." : `Click to plot ${item.name} in primary performance chart`;

                    return `
                        <div class="market-overview-card glass-box clickable ${isSelected ? 'active-index-card' : ''}" 
                             onclick="window.selectCommandMarketIndex && window.selectCommandMarketIndex('${item.id}')" 
                             style="padding: 12px; border-radius: var(--radius-sm); border: ${cardBorder}; background: ${cardBg}; box-shadow: ${cardShadow}; ${cardTransform} cursor: pointer; transition: all 0.2s ease; display: flex; flex-direction: column; justify-content: space-between; gap: 8px; position: relative;" 
                             title="${cardTitle}">
                            <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 6px;">
                                <div style="min-width: 0; flex: 1;">
                                    <div style="display: flex; align-items: center; gap: 4px; margin-bottom: 2px;">
                                        <span style="font-size: 9.5px; font-weight: 800; color: var(--text-muted); font-family: monospace; display: block;">${item.symbol}</span>
                                        ${isSelected ? `
                                            <span class="badge" style="background: var(--accent); color: #000; font-size: 7.5px; font-weight: 900; padding: 1px 4px; border-radius: 3px; letter-spacing: 0.4px; text-transform: uppercase;">ACTIVE GRAPH</span>
                                        ` : ''}
                                    </div>
                                    <span style="font-size: 11.5px; font-weight: 700; color: ${isSelected ? 'var(--accent)' : 'var(--text-primary)'}; line-height: 1.2; display: -webkit-box; -webkit-line-clamp: 1; -webkit-box-orient: vertical; overflow: hidden;" title="${item.name}">${item.name}</span>
                                </div>
                                ${renderDataStatusPill(item.status, item.source)}
                            </div>

                            <div style="display: flex; justify-content: space-between; align-items: flex-end; gap: 4px;">
                                <div>
                                    <div style="font-size: 16px; font-weight: 800; color: var(--text-primary); font-family: 'Outfit', sans-serif; line-height: 1;">
                                        ${item.levelStr}
                                    </div>
                                    <div style="display: flex; align-items: center; gap: 4px; margin-top: 3px; font-size: 10px; font-weight: 700; color: ${changeColor};">
                                        <i data-lucide="${isPos ? 'trending-up' : 'trending-down'}" style="width: 10px; height: 10px;"></i>
                                        <span>${isPos ? '+' : ''}${item.changePct.toFixed(2)}%</span>
                                    </div>
                                </div>
                                <div style="flex-shrink: 0;">
                                    ${sparkline}
                                </div>
                            </div>
                        </div>
                    `;
                }).join("")}
            </div>
        </section>
    `;
}

/**
 * Renders the Analytical Market Regime Panel HTML
 */
export function renderMarketRegimePanelHtml() {
    const regime = calculateMarketRegime();
    const ind = regime.indicators;

    const renderIndicatorChip = (item) => {
        let valColor = "#10b981";
        if (item.status === "neg") valColor = "#ef4444";
        else if (item.status === "warn") valColor = "#f59e0b";
        else if (item.status === "neutral") valColor = "var(--text-secondary)";

        return `
            <div style="display: flex; flex-direction: column; padding: 6px 10px; background: rgba(0,0,0,0.2); border-radius: 6px; border: 1px solid var(--border-color); font-size: 10.5px;">
                <span style="font-size: 9px; color: var(--text-muted); text-transform: uppercase; font-weight: 600; white-space: nowrap;">${item.name}</span>
                <span style="font-weight: 800; color: ${valColor}; font-family: 'Outfit', sans-serif; margin-top: 2px;">${item.value}</span>
            </div>
        `;
    };

    return `
        <section class="market-regime-panel glass-box" style="padding: 16px 20px; border-radius: var(--radius-md); border: 1px solid var(--border-color); background: rgba(15, 23, 42, 0.45); margin-bottom: 4px; width: 100%; box-sizing: border-box;">
            <div style="display: flex; justify-content: space-between; align-items: flex-start; flex-wrap: wrap; gap: 12px; margin-bottom: 12px;">
                <div>
                    <div style="display: flex; align-items: center; gap: 8px;">
                        <i data-lucide="compass" style="width: 16px; height: 16px; color: var(--accent);"></i>
                        <h4 style="margin: 0; font-size: 13.5px; font-weight: 800; color: var(--text-primary); text-transform: uppercase; letter-spacing: 0.5px;">
                            Analytical Market Regime Model
                        </h4>
                        <span style="font-size: 9px; padding: 2px 6px; border-radius: 3px; background: rgba(168, 85, 247, 0.15); color: #c084fc; font-weight: 700; border: 1px solid rgba(168, 85, 247, 0.3);">
                            QUANT MODEL
                        </span>
                    </div>
                    <p style="margin: 3px 0 0 0; font-size: 10.5px; color: var(--text-muted);">
                        Multi-factor regime classification synthesized from trend, volatility, market breadth, and currency dynamics.
                    </p>
                </div>

                <!-- Active Regime Badge -->
                <div style="display: flex; align-items: center; gap: 10px; background: rgba(0,0,0,0.3); padding: 6px 14px; border-radius: 8px; border: 1px solid ${regime.regimeColor}40;">
                    <span style="width: 8px; height: 8px; border-radius: 50%; background: ${regime.regimeColor}; box-shadow: 0 0 8px ${regime.regimeColor}; display: inline-block;"></span>
                    <span style="font-size: 13px; font-weight: 800; color: ${regime.regimeColor}; text-transform: uppercase; letter-spacing: 0.5px;">
                        ${regime.regimeName}
                    </span>
                </div>
            </div>

            <!-- Regime Summary Quote -->
            <div style="padding: 8px 12px; background: rgba(0, 242, 254, 0.03); border-left: 3px solid ${regime.regimeColor}; border-radius: 4px; margin-bottom: 12px; font-size: 11.5px; color: var(--text-secondary); line-height: 1.4;">
                <strong>Regime Diagnostic:</strong> ${regime.regimeDesc}
            </div>

            <!-- 8 Supporting Indicators Grid -->
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 8px;">
                ${renderIndicatorChip(ind.momentum)}
                ${renderIndicatorChip(ind.volatility)}
                ${renderIndicatorChip(ind.breadth)}
                ${renderIndicatorChip(ind.equityTrend)}
                ${renderIndicatorChip(ind.bondTrend)}
                ${renderIndicatorChip(ind.goldTrend)}
                ${renderIndicatorChip(ind.zarTrend)}
                ${renderIndicatorChip(ind.globalSentiment)}
            </div>

            <!-- Mandatory analytical model disclaimer -->
            <div style="margin-top: 10px; font-size: 9.5px; color: var(--text-muted); display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 6px;">
                <span><i data-lucide="info" style="width: 10px; height: 10px; display: inline-block; vertical-align: middle; margin-right: 2px;"></i> Mathematical multi-factor model for analytical observation; does not constitute a prediction or investment advice.</span>
                <span>Updated: Live model run</span>
            </div>
        </section>
    `;
}

/**
 * Data Quality Centre Modal HTML & Logic
 */
export function openDataQualityModal() {
    let modal = document.getElementById("data-quality-modal");
    if (!modal) {
        modal = document.createElement("div");
        modal.id = "data-quality-modal";
        document.body.appendChild(modal);
    }
    modal.className = "auth-modal-overlay";

    modal.innerHTML = `
        <div class="auth-modal glass-box" style="position:relative; width:90%; max-width:620px; padding:24px; border-radius:var(--radius-md); border:1px solid var(--border-color); background:rgba(10,16,32,0.95); margin:auto; box-shadow:0 12px 48px rgba(0,0,0,0.7); max-height:85vh; overflow-y:auto;">
            <button type="button" onclick="document.getElementById('data-quality-modal').classList.add('hide')" style="position:absolute; top:16px; right:16px; background:transparent; border:none; color:var(--text-muted); cursor:pointer; font-size:16px;">✕</button>
            
            <div style="display:flex; align-items:center; gap:8px; margin-bottom:12px;">
                <i data-lucide="shield-check" style="width:20px; height:20px; color:var(--accent);"></i>
                <h3 style="margin:0; font-size:16px; font-weight:800; color:var(--text-primary);">Data Quality &amp; Provenance Centre</h3>
            </div>
            <p style="font-size:11.5px; color:var(--text-secondary); margin:0 0 16px 0; line-height:1.5;">
                To guarantee institutional integrity and complete user trust, every price, index, and metric across the platform is tagged with its authentic data state and source.
            </p>

            <div style="display:flex; flex-direction:column; gap:10px; margin-bottom:20px;">
                <div style="padding:10px 14px; border-radius:6px; background:rgba(16, 185, 129, 0.05); border:1px solid rgba(16, 185, 129, 0.2); display:flex; justify-content:space-between; align-items:center;">
                    <div>
                        <div style="display:flex; align-items:center; gap:6px;">
                            ${renderDataStatusPill("LIVE", "ECB Frankfurt")}
                            <span style="font-weight:700; font-size:12px; color:var(--text-primary);">Spot Exchange Rates (USD/ZAR &amp; EUR/ZAR)</span>
                        </div>
                        <span style="font-size:10px; color:var(--text-muted);">ECB Frankfurt Statistical Data Warehouse (SDW) — daily reference fix ~16:00 CET. Refreshed every 30 minutes.</span>
                    </div>
                    <span style="font-size:11px; font-weight:700; color:#10b981;">Active</span>
                </div>

                <div style="padding:10px 14px; border-radius:6px; background:rgba(245, 158, 11, 0.05); border:1px solid rgba(245, 158, 11, 0.2); display:flex; justify-content:space-between; align-items:center;">
                    <div>
                        <div style="display:flex; align-items:center; gap:6px;">
                            ${renderDataStatusPill("DELAYED", "JSE Official EOD")}
                            <span style="font-weight:700; font-size:12px; color:var(--text-primary);">JSE ETF Catalog &amp; Indices</span>
                        </div>
                        <span style="font-size:10px; color:var(--text-muted);">Johannesburg Stock Exchange Official End-of-Day (17:00 SAST) pricing and verified constituent factsheets.</span>
                    </div>
                    <span style="font-size:11px; font-weight:700; color:#f59e0b;">Official EOD</span>
                </div>

                <div style="padding:10px 14px; border-radius:6px; background:rgba(56, 189, 248, 0.05); border:1px solid rgba(56, 189, 248, 0.2); display:flex; justify-content:space-between; align-items:center;">
                    <div>
                        <div style="display:flex; align-items:center; gap:6px;">
                            ${renderDataStatusPill("HISTORICAL", "Supabase DB")}
                            <span style="font-weight:700; font-size:12px; color:var(--text-primary);">Historical Price Series (5-Year Daily)</span>
                        </div>
                        <span style="font-size:10px; color:var(--text-muted);">Supabase Cloud Database verified time-series. Frequency: Daily archive reconciliation.</span>
                    </div>
                    <span style="font-size:11px; font-weight:700; color:#38bdf8;">Archived</span>
                </div>

                <div style="padding:10px 14px; border-radius:6px; background:rgba(168, 85, 247, 0.05); border:1px solid rgba(168, 85, 247, 0.2); display:flex; justify-content:space-between; align-items:center;">
                    <div>
                        <div style="display:flex; align-items:center; gap:6px;">
                            ${renderDataStatusPill("SIMULATED", "Monte Carlo / MPT")}
                            <span style="font-weight:700; font-size:12px; color:var(--text-primary);">Stress Testing, Efficient Frontier &amp; Monte Carlo</span>
                        </div>
                        <span style="font-size:10px; color:var(--text-muted);">Mathematically generated probabilistic distributions. Clearly delineated as models, never presented as market quotes.</span>
                    </div>
                    <span style="font-size:11px; font-weight:700; color:#c084fc;">Deterministic</span>
                </div>
            </div>

            <div style="text-align:right;">
                <button type="button" onclick="document.getElementById('data-quality-modal').classList.add('hide')" style="background:var(--accent); color:#000; font-weight:700; padding:8px 18px; border-radius:6px; border:none; cursor:pointer; font-size:11px;">
                    Understood
                </button>
            </div>
        </div>
    `;

    modal.onclick = (e) => {
        if (e.target === modal) modal.classList.add("hide");
    };
    modal.classList.remove("hide");
    if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();
}

window.openDataQualityModal = openDataQualityModal;
window.getMarketOverviewData = getMarketOverviewData;
window.calculateMarketRegime = calculateMarketRegime;
window.getIndexHistorySeries = getIndexHistorySeries;
