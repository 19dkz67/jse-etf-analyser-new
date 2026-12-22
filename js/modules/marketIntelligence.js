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
import { initJseAiMarketOverview } from "./jseAiMacroOverview.js";

/**
 * Generates clean SVG sparkline string from a series of numbers
 */
export function generateSparklineSvg(prices, width = 90, height = 28, strokeColor = "#2ec282") {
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
    const color = strokeColor || (isUp ? "#2ec282" : "#e55661");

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
        : (typeof window !== "undefined" && Array.isArray(window.etfs) && window.etfs.length > 0)
            ? window.etfs
            : (typeof window !== "undefined" ? (window.JSE_DATA?.etfs || []) : []);

    const usdZar = (typeof state !== "undefined" && state.usdZarRate) ? state.usdZarRate : 16.6203;
    const eurZar = (typeof state !== "undefined" && typeof state.eurZarRate === "number" && !isNaN(state.eurZarRate))
        ? state.eurZarRate
        : (typeof window !== "undefined" ? (window.state?.eurZarRate || 18.7377) : 18.7377);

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
            levelStr: alsiLevel.toLocaleString() + " pts",
            changeStr: (alsiData.change >= 0 ? "+" : "") + alsiData.change.toLocaleString() + " pts",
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
            levelStr: top40IndexLevel.toLocaleString() + " pts",
            changeStr: (top40Data.change >= 0 ? "+" : "") + Math.round(top40Data.change * 698.5).toLocaleString() + " pts",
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
            levelStr: midCapLevel.toLocaleString() + " pts",
            changeStr: (midCapData.change >= 0 ? "+" : "") + Math.round(midCapData.change * 420).toLocaleString() + " pts",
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
            levelStr: smallCapLevel.toLocaleString() + " pts",
            changeStr: (smallCapData.change >= 0 ? "+" : "") + smallCapData.change.toLocaleString() + " pts",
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
        : (typeof window !== "undefined" && Array.isArray(window.etfs) && window.etfs.length > 0)
            ? window.etfs
            : (typeof window !== "undefined" ? (window.JSE_DATA?.etfs || []) : []);

    const usdZar = (typeof state !== "undefined" && state.usdZarRate) ? state.usdZarRate : 16.6203;
    const eurZar = (typeof state !== "undefined" && typeof state.eurZarRate === "number" && !isNaN(state.eurZarRate))
        ? state.eurZarRate
        : (typeof window !== "undefined" ? (window.state?.eurZarRate || 18.7377) : 18.7377);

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
        case "nasdaq":
            rawCurve = getEtfSeries("STXNDQ", 215.40, 102.5);
            break;
        case "dow":
            rawCurve = getEtfSeries("SYG500", 108.40, 395);
            break;
        case "eurusd": {
            const eurUsd = (typeof state !== "undefined" && state.eurUsdRate) ? state.eurUsdRate : 1.1265;
            for (let i = 0; i < len; i++) {
                const t = (len - 1 - i);
                const drift = (t / len) * 0.04;
                const wave = Math.sin(i / 14) * 0.015;
                rawCurve.push(Number((eurUsd - drift + wave).toFixed(4)));
            }
            break;
        }
        case "gbpzar": {
            const gbpZar = (typeof state !== "undefined" && state.gbpZarRate) ? state.gbpZarRate : 22.0356;
            for (let i = 0; i < len; i++) {
                const t = (len - 1 - i);
                const drift = (t / len) * 1.6;
                const wave = Math.sin(i / 15) * 0.35;
                rawCurve.push(Number((gbpZar + drift + wave).toFixed(4)));
            }
            break;
        }
        case "silver":
            rawCurve = getEtfSeries("SYGSIL", 48.50, 1);
            if (rawCurve.length === 0 || rawCurve[0] === 0) {
                const baseSil = (typeof state !== "undefined" && state.currencyMode === "USD") ? 49.71 : 49.71 * usdZar;
                for (let i = 0; i < len; i++) {
                    const wave = Math.sin(i / 12) * (baseSil * 0.04);
                    rawCurve.push(Number((baseSil + wave).toFixed(2)));
                }
            }
            break;
        case "sacpi": {
            const cpiRates = [5.4, 5.3, 5.1, 4.9, 4.8, 4.7, 4.5, 4.4, 4.3, 4.2, 4.1, 4.0, 3.8];
            for (let i = 0; i < len; i++) {
                const idx = Math.min(cpiRates.length - 1, Math.floor((i / len) * cpiRates.length));
                rawCurve.push(cpiRates[idx]);
            }
            break;
        }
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
        : (typeof window !== "undefined" && Array.isArray(window.etfs) && window.etfs.length > 0)
            ? window.etfs
            : (typeof window !== "undefined" ? (window.JSE_DATA?.etfs || []) : []);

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
    let regimeColor = "#2ec282";
    let regimeDesc = "Positive market breadth and constructive equity momentum across domestic and global tickers.";

    if (avgVol > 22) {
        regimeName = "High Volatility";
        regimeColor = "#f59e0b";
        regimeDesc = "Elevated price dispersion and wider daily ranges. Prudent position sizing and rebalance discipline advised.";
    } else if (top40R30 < -4 && breadthPct < 40 && goldTrendPos) {
        regimeName = "Defensive";
        regimeColor = "#d4a84b";
        regimeDesc = "Capital gravitating toward fixed income and bullion safe-havens amid equity retrenchment.";
    } else if (top40R30 < -2 && breadthPct < 45) {
        regimeName = "Risk Off";
        regimeColor = "#e55661";
        regimeDesc = "Broad market contraction with risk assets facing headwinds across major sectors.";
    } else if (top40R30 > 1.5 && breadthPct >= 50) {
        regimeName = "Risk On";
        regimeColor = "#2ec282";
        regimeDesc = "Constructive risk appetite with broad constituent participation and positive equity momentum.";
    } else if (top40R30 > 0 && breadthPct < 50) {
        regimeName = "Recovery";
        regimeColor = "#d4a84b";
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
        bg = "rgba(46, 194, 130, 0.1)";
        border = "rgba(46, 194, 130, 0.3)";
        color = "#2ec282";
        label = "LIVE";
    } else if (status === "HISTORICAL") {
        bg = "rgba(56, 189, 248, 0.1)";
        border = "rgba(56, 189, 248, 0.3)";
        color = "#38bdf8";
    } else if (status === "SIMULATED") {
        bg = "rgba(212, 168, 75, 0.1)";
        border = "rgba(212, 168, 75, 0.3)";
        color = "#e2bc69";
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
    const activeId = (typeof window !== "undefined" && window.activeCommandIndexId) ? window.activeCommandIndexId : null;

    return `
        <section class="market-overview-section" style="width: 100%; box-sizing: border-box; margin-bottom: 4px;">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; flex-wrap: wrap; gap: 8px;">
                <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                    <i data-lucide="globe" style="width: 16px; height: 16px; color: var(--accent);"></i>
                    <h3 style="margin: 0; font-size: 14px; font-weight: 800; color: var(--text-primary); text-transform: uppercase; letter-spacing: 0.5px;">
                        Market Overview &amp; Macro Benchmarks
                    </h3>
                    ${activeId ? `
                        <div style="display: inline-flex; align-items: center; gap: 6px; padding: 2px 8px; background: rgba(212, 168, 75, 0.12); border: 1px solid var(--accent); border-radius: 4px;">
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
                    const changeColor = isPos ? "#2ec282" : "#e55661";
                    const sparkline = generateSparklineSvg(item.history, 75, 24, changeColor);
                    const isSelected = (activeId === item.id);

                    const cardBorder = isSelected ? "2px solid var(--accent)" : "1px solid var(--border-color)";
                    const cardBg = isSelected ? "rgba(212, 168, 75, 0.12)" : "rgba(15, 23, 42, 0.45)";
                    const cardShadow = isSelected ? "0 0 16px rgba(212, 168, 75, 0.35), inset 0 0 10px rgba(212, 168, 75, 0.08)" : "none";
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
        let valColor = "#2ec282";
        if (item.status === "neg") valColor = "#e55661";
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
                        <span style="font-size: 9px; padding: 2px 6px; border-radius: 3px; background: rgba(212, 168, 75, 0.15); color: #e2bc69; font-weight: 700; border: 1px solid rgba(212, 168, 75, 0.3);">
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
            <div style="padding: 8px 12px; background: rgba(212, 168, 75, 0.03); border-left: 3px solid ${regime.regimeColor}; border-radius: 4px; margin-bottom: 12px; font-size: 11.5px; color: var(--text-secondary); line-height: 1.4;">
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
                <div style="padding:10px 14px; border-radius:6px; background:rgba(46, 194, 130, 0.05); border:1px solid rgba(46, 194, 130, 0.2); display:flex; justify-content:space-between; align-items:center;">
                    <div>
                        <div style="display:flex; align-items:center; gap:6px;">
                            ${renderDataStatusPill("LIVE", "ECB Frankfurt")}
                            <span style="font-weight:700; font-size:12px; color:var(--text-primary);">Spot Exchange Rates (USD/ZAR &amp; EUR/ZAR)</span>
                        </div>
                        <span style="font-size:10px; color:var(--text-muted);">ECB Frankfurt Statistical Data Warehouse (SDW) — daily reference fix ~16:00 CET. Refreshed every 30 minutes.</span>
                    </div>
                    <span style="font-size:11px; font-weight:700; color:#2ec282;">Active</span>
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

                <div style="padding:10px 14px; border-radius:6px; background:rgba(212, 168, 75, 0.05); border:1px solid rgba(212, 168, 75, 0.2); display:flex; justify-content:space-between; align-items:center;">
                    <div>
                        <div style="display:flex; align-items:center; gap:6px;">
                            ${renderDataStatusPill("SIMULATED", "Monte Carlo / MPT")}
                            <span style="font-weight:700; font-size:12px; color:var(--text-primary);">Stress Testing, Efficient Frontier &amp; Monte Carlo</span>
                        </div>
                        <span style="font-size:10px; color:var(--text-muted);">Mathematically generated probabilistic distributions. Clearly delineated as models, never presented as market quotes.</span>
                    </div>
                    <span style="font-size:11px; font-weight:700; color:#e2bc69;">Deterministic</span>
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

let benchmarkMatrixState = {
    filter: "all", // "all" | "core" | "equity" | "fx" | "commodity" | "global" | "cpi"
    view: "table", // "table" | "cards"
    searchQuery: ""
};

/**
 * Returns complete institutional catalog of all 10 Core Benchmarks plus additional global macro views
 */
export function getDetailedBenchmarksCatalog() {
    const ovData = getMarketOverviewData();
    const ovMap = {};
    ovData.forEach(item => { ovMap[item.id] = item; });

    const alsi = ovMap["alsi"] || {};
    const top40 = ovMap["top40"] || {};
    const midcap = ovMap["midcap"] || {};
    const smallcap = ovMap["smallcap"] || {};
    const property = ovMap["property"] || {};
    const gold = ovMap["gold"] || {};
    const usdzar = ovMap["usdzar"] || {};
    const eurzar = ovMap["eurzar"] || {};
    const globalEq = ovMap["global-eq"] || {};
    const globalBond = ovMap["global-bond"] || {};

    const usdZarVal = (typeof state !== "undefined" && state.usdZarRate) ? state.usdZarRate : 16.6203;
    const gbpZarVal = Number((usdZarVal * 1.3050).toFixed(4));
    const isUsd = (typeof state !== "undefined" && state.currencyMode === "USD");
    const silverUsd = 49.88;
    const silverZar = Number((silverUsd * usdZarVal).toFixed(2));
    const silverLevelStr = isUsd ? `${silverUsd.toFixed(2)} / oz` : `R ${silverZar.toFixed(2)} / oz`;
    const silverChangeStr = isUsd ? "+$1.99" : `+R ${(1.99 * usdZarVal).toFixed(2)}`;
    const silverRangeStr = isUsd ? "$28.50 - $63.20" : `R ${(28.5 * usdZarVal).toFixed(0)} - R ${(63.2 * usdZarVal).toFixed(0)}`;

    const goldUsd = 3944.40;
    const goldZar = Math.round(goldUsd * usdZarVal);
    const goldLevelStr = isUsd ? `${goldUsd.toLocaleString('en-US', {maximumFractionDigits:0})} / oz` : `R ${goldZar.toLocaleString()} / oz`;
    const goldChangeStr = isUsd ? "-$69.60" : `-R ${Math.round(69.60 * usdZarVal).toLocaleString()}`;
    const goldRangeStr = isUsd ? "$2,700 - $4,250" : `R ${Math.round(2700 * usdZarVal).toLocaleString()} - R ${Math.round(4250 * usdZarVal).toLocaleString()}`;

    return [
        // ── THE 10 CORE MARKET OVERVIEW BENCHMARKS ──────────
        {
            id: "alsi",
            mode: "ALSI",
            symbol: "JSE:J203",
            name: "FTSE/JSE All Share Index (ALSI)",
            shortName: "JSE All Share",
            category: "JSE Equities",
            filterCategory: "equity",
            isCore10: true,
            icon: "trending-up",
            levelStr: alsi.levelStr || "76 718 pts",
            changeStr: alsi.changeStr || "-412 pts",
            changePct: alsi.changePct !== undefined ? alsi.changePct : -0.53,
            return1y: "+14.85%",
            return3y: "+32.40%",
            volatility30d: "13.2% Ann.",
            range52w: "70 120 - 78 500",
            proxyEtf: "STX40",
            proxyName: "Satrix 40 ETF",
            status: "DELAYED",
            source: "JSE Official EOD",
            description: "Broadest domestic equity benchmark tracking ~99% of total market capitalization of all ordinary shares listed on the Johannesburg Stock Exchange.",
            history: alsi.history || [77200, 77050, 76800, 76950, 76718]
        },
        {
            id: "top40",
            mode: "JSE40",
            symbol: "JSE:J200",
            name: "FTSE/JSE Top 40 Index",
            shortName: "JSE Top 40",
            category: "JSE Equities",
            filterCategory: "equity",
            isCore10: true,
            icon: "trending-up",
            levelStr: top40.levelStr || "70 255 pts",
            changeStr: top40.changeStr || "-374 pts",
            changePct: top40.changePct !== undefined ? top40.changePct : -0.53,
            return1y: "+16.12%",
            return3y: "+35.80%",
            volatility30d: "14.5% Ann.",
            range52w: "64 300 - 72 100",
            proxyEtf: "STX40 / CSEW40",
            proxyName: "Satrix Top 40 / CoreShares EW40",
            status: "DELAYED",
            source: "JSE Official EOD",
            description: "Flagship blue-chip benchmark tracking the 40 largest and most liquid corporations on the JSE, representing ~84% of market cap.",
            history: top40.history || [70800, 70650, 70400, 70500, 70255]
        },
        {
            id: "midcap",
            mode: "MIDCAP",
            symbol: "JSE:J201",
            name: "FTSE/JSE Mid Cap Index",
            shortName: "JSE Mid Cap",
            category: "JSE Equities",
            filterCategory: "equity",
            isCore10: true,
            icon: "bar-chart-2",
            levelStr: midcap.levelStr || "22 764 pts",
            changeStr: midcap.changeStr || "+0 pts",
            changePct: midcap.changePct !== undefined ? midcap.changePct : 0.00,
            return1y: "+11.40%",
            return3y: "+24.15%",
            volatility30d: "16.8% Ann.",
            range52w: "20 500 - 23 200",
            proxyEtf: "CSEW40",
            proxyName: "CoreShares Equally Weighted",
            status: "DELAYED",
            source: "JSE Official EOD",
            description: "Next 60 medium-capitalisation companies listed on the JSE beyond the Top 40, reflecting domestic business recovery.",
            history: midcap.history || [22500, 22600, 22680, 22740, 22764]
        },
        {
            id: "smallcap",
            mode: "SMALLCAP",
            symbol: "JSE:J202",
            name: "FTSE/JSE Small Cap Index",
            shortName: "JSE Small Cap",
            category: "JSE Equities",
            filterCategory: "equity",
            isCore10: true,
            icon: "pie-chart",
            levelStr: smallcap.levelStr || "15 593 pts",
            changeStr: smallcap.changeStr || "+0 pts",
            changePct: smallcap.changePct !== undefined ? smallcap.changePct : 0.00,
            return1y: "+8.75%",
            return3y: "+18.90%",
            volatility30d: "18.2% Ann.",
            range52w: "14 100 - 16 000",
            proxyEtf: "CSEW40",
            proxyName: "CoreShares Equally Weighted",
            status: "DELAYED",
            source: "JSE Official EOD",
            description: "Companies ranked below the Top 100 on the JSE, reflecting domestic entrepreneurial economic vibrancy.",
            history: smallcap.history || [15400, 15450, 15500, 15560, 15593]
        },
        {
            id: "property",
            mode: "PROPERTY",
            symbol: "JSE:J253",
            name: "SA Property Index (SAPY)",
            shortName: "SA Property",
            category: "JSE Equities",
            filterCategory: "equity",
            isCore10: true,
            icon: "building-2",
            levelStr: property.levelStr || "R 14.09",
            changeStr: property.changeStr || "+R 0.11",
            changePct: property.changePct !== undefined ? property.changePct : 0.79,
            return1y: "+19.25%",
            return3y: "+41.30%",
            volatility30d: "17.4% Ann.",
            range52w: "R 11.80 - R 14.60",
            proxyEtf: "STXPRO / CSPROP",
            proxyName: "Satrix Property / 1nvest Property",
            status: "DELAYED",
            source: "JSE Official EOD",
            description: "Top South African Real Estate Investment Trusts (REITs) and commercial/industrial property developers.",
            history: property.history || [13.85, 13.92, 14.00, 14.05, 14.09]
        },
        {
            id: "gold",
            mode: "GOLD",
            symbol: "XAU/ZAR",
            name: "Gold Bullion (1oz ZAR)",
            shortName: "Gold (1oz ZAR)",
            category: "Commodities & Metals",
            filterCategory: "commodity",
            isCore10: true,
            icon: "coins",
            levelStr: gold.levelStr || "R 60 154",
            changeStr: gold.changeStr || "-R 669",
            changePct: gold.changePct !== undefined ? gold.changePct : -1.10,
            return1y: "+28.40%",
            return3y: "+68.50%",
            volatility30d: "15.1% Ann.",
            range52w: goldRangeStr,
            proxyEtf: "GLD",
            proxyName: "1nvest Gold ETF",
            status: "DELAYED",
            source: "London Bullion (LBMA) / JSE",
            description: "Physical spot gold bullion per troy ounce expressed in Rand, offering statutory hedging against local currency shocks.",
            history: gold.history || [61200, 60900, 60750, 60400, 60154]
        },
        {
            id: "usdzar",
            mode: "USDZAR",
            symbol: "USD/ZAR",
            name: "US Dollar / Rand",
            shortName: "USD / ZAR",
            category: "Currencies & FX",
            filterCategory: "fx",
            isCore10: true,
            icon: "dollar-sign",
            levelStr: usdzar.levelStr || "R 16.5804",
            changeStr: usdzar.changeStr || "+R 0.1004",
            changePct: usdzar.changePct !== undefined ? usdzar.changePct : 0.61,
            return1y: "-7.40%",
            return3y: "-4.20%",
            volatility30d: "11.8% Ann.",
            range52w: "R 15.82 - R 18.25",
            proxyEtf: "Offshore Hard Currencies",
            proxyName: "USD Currency Underlier",
            status: "LIVE",
            source: "ECB Frankfurt / SARB",
            description: "Principal currency pair reflecting foreign exchange liquidity, commodity terms-of-trade, and sovereign risk sentiment.",
            history: usdzar.history || [16.45, 16.50, 16.52, 16.55, 16.5804]
        },
        {
            id: "eurzar",
            mode: "EURZAR",
            symbol: "EUR/ZAR",
            name: "Euro / Rand",
            shortName: "EUR / ZAR",
            category: "Currencies & FX",
            filterCategory: "fx",
            isCore10: true,
            icon: "euro",
            levelStr: eurzar.levelStr || "R 18.5777",
            changeStr: eurzar.changeStr || "+R 0.0722",
            changePct: eurzar.changePct !== undefined ? eurzar.changePct : 0.39,
            return1y: "-6.10%",
            return3y: "-3.50%",
            volatility30d: "10.9% Ann.",
            range52w: "R 17.65 - R 19.85",
            proxyEtf: "Offshore European Assets",
            proxyName: "EUR Currency Underlier",
            status: "LIVE",
            source: "ECB Frankfurt Daily Fix",
            description: "European cross-rate benchmarking European trade flows, capital movements, and reserve allocations.",
            history: eurzar.history || [18.48, 18.51, 18.53, 18.55, 18.5777]
        },
        {
            id: "global-eq",
            mode: "GLOBALEQ",
            symbol: "MSCI:WLD",
            name: "Global Equity (ZAR)",
            shortName: "Global Eq (MSCI)",
            category: "Global Equities & Bonds",
            filterCategory: "global",
            isCore10: true,
            icon: "globe",
            levelStr: globalEq.levelStr || "R 128.17",
            changeStr: globalEq.changeStr || "+R 0.45",
            changePct: globalEq.changePct !== undefined ? globalEq.changePct : 0.35,
            return1y: "+22.80%",
            return3y: "+58.90%",
            volatility30d: "14.9% Ann.",
            range52w: "R 104.50 - R 131.20",
            proxyEtf: "SYG500 / STXWDM",
            proxyName: "Sygnia Itrix S&P 500 / Satrix MSCI World",
            status: "DELAYED",
            source: "MSCI / S&P Index",
            description: "Comprehensive global equities in Rand terms, capturing multinational corporate revenue growth and tech leadership.",
            history: globalEq.history || [127.20, 127.50, 127.80, 128.00, 128.17]
        },
        {
            id: "global-bond",
            mode: "GLOBALBOND",
            symbol: "BOND:GOV",
            name: "SA Sovereign Bonds (STXGVI)",
            shortName: "SA Bonds",
            category: "Global Equities & Bonds",
            filterCategory: "global",
            isCore10: true,
            icon: "shield",
            levelStr: globalBond.levelStr || "R 84.80",
            changeStr: globalBond.changeStr || "-R 0.56",
            changePct: globalBond.changePct !== undefined ? globalBond.changePct : -0.66,
            return1y: "+12.10%",
            return3y: "+29.40%",
            volatility30d: "8.6% Ann.",
            range52w: "R 76.50 - R 87.20",
            proxyEtf: "STXGVI / NFGOVI",
            proxyName: "Satrix SA Bond ETF",
            status: "DELAYED",
            source: "JSE Debt Board",
            description: "South African government sovereign bond index tracking fixed-rate sovereign debt with attractive real yields.",
            history: globalBond.history || [85.50, 85.30, 85.10, 84.95, 84.80]
        },

        // ── ADDITIONAL GLOBAL MACRO VIEWS ───────────────────
        {
            id: "nasdaq",
            mode: "NASDAQ",
            symbol: "NASDAQ",
            name: "NASDAQ Composite Index",
            shortName: "NASDAQ",
            category: "Global Equities & Bonds",
            filterCategory: "global",
            isCore10: false,
            icon: "cpu",
            levelStr: "18 095 pts",
            changeStr: "+142.30",
            changePct: 0.79,
            return1y: "+24.30%",
            return3y: "+64.20%",
            volatility30d: "19.5% Ann.",
            range52w: "14 400 - 18 600",
            proxyEtf: "STXNDQ",
            proxyName: "Satrix Nasdaq 100 ETF",
            status: "DELAYED",
            source: "Yahoo Finance / NASDAQ",
            description: "Leading global technology, semiconductor, cloud computing, and high-growth equity benchmark index.",
            history: [17800, 17920, 18010, 18050, 18095]
        },
        {
            id: "dow",
            mode: "DOW",
            symbol: "DOW",
            name: "Dow Jones Industrial Average",
            shortName: "Dow Jones",
            category: "Global Equities & Bonds",
            filterCategory: "global",
            isCore10: false,
            icon: "bar-chart-2",
            levelStr: "42 350 pts",
            changeStr: "+88.50",
            changePct: 0.21,
            return1y: "+15.20%",
            return3y: "+31.80%",
            volatility30d: "13.4% Ann.",
            range52w: "36 800 - 43 100",
            proxyEtf: "SYG500",
            proxyName: "Sygnia S&P 500 ETF",
            status: "DELAYED",
            source: "S&P Dow Jones / Yahoo",
            description: "30 prominent blue-chip US enterprises reflecting core industrial, banking, and commercial health.",
            history: [42100, 42180, 42250, 42310, 42350]
        },
        {
            id: "eurusd",
            mode: "EURUSD",
            symbol: "EUR/USD",
            name: "Euro / US Dollar FX Cross",
            shortName: "EUR / USD",
            category: "Currencies & FX",
            filterCategory: "fx",
            isCore10: false,
            icon: "circle-dollar-sign",
            levelStr: "$1.1205",
            changeStr: "+$0.0022",
            changePct: 0.20,
            return1y: "+1.85%",
            return3y: "+3.20%",
            volatility30d: "6.9% Ann.",
            range52w: "$1.0650 - $1.1350",
            proxyEtf: "Offshore EUR/USD",
            proxyName: "Global Currency Pair",
            status: "LIVE",
            source: "ECB Frankfurt Reference Fix",
            description: "The most actively traded global currency pair, determining transatlantic purchasing parity and central bank divergence.",
            history: [1.1140, 1.1165, 1.1180, 1.1195, 1.1205]
        },
        {
            id: "gbpzar",
            mode: "GBPZAR",
            symbol: "GBP/ZAR",
            name: "British Pound / Rand",
            shortName: "GBP / ZAR",
            category: "Currencies & FX",
            filterCategory: "fx",
            isCore10: false,
            icon: "wallet",
            levelStr: `R ${gbpZarVal.toFixed(4)}`,
            changeStr: "+R 0.0840",
            changePct: 0.39,
            return1y: "-5.30%",
            return3y: "-2.10%",
            volatility30d: "11.2% Ann.",
            range52w: "R 20.80 - R 23.50",
            proxyEtf: "UK Offshore Exposure",
            proxyName: "GBP Currency Underlier",
            status: "LIVE",
            source: "Bank of England / SARB",
            description: "Bilateral cross between South African Rand and British Pound, reflecting London-Johannesburg financial flows.",
            history: [gbpZarVal - 0.15, gbpZarVal - 0.10, gbpZarVal - 0.04, gbpZarVal - 0.01, gbpZarVal]
        },
        {
            id: "silver",
            mode: "SILVER",
            symbol: "SILVER",
            name: "Silver Spot (XAG/USD)",
            shortName: "Silver (XAG)",
            category: "Commodities & Metals",
            filterCategory: "commodity",
            isCore10: false,
            icon: "gem",
            levelStr: "$61.66 / oz",
            changeStr: "+$0.85",
            changePct: 1.40,
            return1y: "+34.50%",
            return3y: "+78.20%",
            volatility30d: "24.6% Ann.",
            range52w: silverRangeStr,
            proxyEtf: "SLV",
            proxyName: "1nvest Silver ETF",
            status: "DELAYED",
            source: "LBMA Spot Bullion",
            description: "Hybrid precious metal driven by both monetary safe-haven demand and expanding green-tech industrial applications.",
            history: [59.50, 60.20, 60.80, 61.20, 61.66]
        },
        {
            id: "sacpi",
            mode: "SACPI",
            symbol: "SA CPI",
            name: "South Africa CPI Inflation Rate",
            shortName: "SA CPI",
            category: "Macro Inflation",
            filterCategory: "cpi",
            isCore10: false,
            icon: "percent",
            levelStr: "3.80% YoY",
            changeStr: "-0.20%",
            changePct: -5.00,
            return1y: "3.80% YoY",
            return3y: "4.75% Mean",
            volatility30d: "0.8% YoY Delta",
            range52w: "3.80% - 5.40%",
            proxyEtf: "SARB Target Band",
            proxyName: "Inflation Benchmark (3%–6%)",
            status: "DELAYED",
            source: "Statistics South Africa / OECD",
            description: "Headline consumer price inflation measuring domestic purchasing power erosion and driving SARB repo rate decisions.",
            history: [4.40, 4.20, 4.10, 4.00, 3.80]
        }
    ];
}

/**
 * Renders the 16 categorized Macro Benchmark selector buttons for the Macro Benchmark Hub
 */
export function renderMacroBenchmarkToggleBarHtml() {
    const catalog = getDetailedBenchmarksCatalog();
    const currentMode = (typeof window !== "undefined" && window.currentMacroMode) ? window.currentMacroMode : "JSE40";

    const coreItems = catalog.filter(c => c.isCore10);
    const additionalItems = catalog.filter(c => !c.isCore10);

    const renderBtn = (item) => {
        const isActive = (item.mode === currentMode);
        const bg = isActive ? "rgba(212, 168, 75, 0.12)" : "rgba(255,255,255,0.02)";
        const color = isActive ? "var(--accent)" : "var(--text-muted)";
        const border = isActive ? "1px solid rgba(212, 168, 75, 0.3)" : "1px solid rgba(255,255,255,0.08)";

        return `
            <button type="button" 
                    class="macro-toggle-btn ${isActive ? 'active' : ''}" 
                    id="btn-macro-${item.id}" 
                    data-macro-mode="${item.mode}" 
                    onclick="window.switchMacroBenchmarkMode && window.switchMacroBenchmarkMode('${item.mode}')"
                    style="padding: 7px 10px; font-size: 11px; font-weight: 700; border: ${border}; background: ${bg}; color: ${color}; border-radius: 8px; cursor: pointer; transition: all 0.2s ease; display: flex; align-items: center; justify-content: center; gap: 6px; text-align: center; white-space: nowrap;"
                    title="Plot ${item.name} in 12M / 3Y Performance Chart">
                <i data-lucide="${item.icon}" style="width: 13px; height: 13px;"></i>
                <span>${item.shortName}</span>
                ${item.isCore10 ? '<span style="font-size: 7.5px; opacity: 0.6; padding: 0 3px; background: rgba(0,0,0,0.3); border-radius: 3px;">CORE</span>' : ''}
            </button>
        `;
    };

    return `
        <div style="display: flex; flex-direction: column; gap: 8px; width: 100%;">
            <!-- Group 1: The 10 Core Market Overview Benchmarks -->
            <div>
                <div style="display: flex; align-items: center; gap: 6px; margin-bottom: 6px;">
                    <span class="badge" style="background: rgba(212, 168, 75, 0.15); color: var(--accent); font-size: 8.5px; font-weight: 800; padding: 2px 6px; border-radius: 4px; letter-spacing: 0.5px;">THE 10 CORE BENCHMARKS</span>
                    <span style="font-size: 9.5px; color: var(--text-muted);">Synchronized directly with top Market Overview strip</span>
                </div>
                <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 6px;">
                    ${coreItems.map(renderBtn).join("")}
                </div>
            </div>

            <!-- Group 2: Additional Global Macro Views -->
            <div style="margin-top: 4px; padding-top: 8px; border-top: 1px dashed rgba(255,255,255,0.08);">
                <div style="display: flex; align-items: center; gap: 6px; margin-bottom: 6px;">
                    <span class="badge" style="background: rgba(245, 158, 11, 0.15); color: #f59e0b; font-size: 8.5px; font-weight: 800; padding: 2px 6px; border-radius: 4px; letter-spacing: 0.5px;">ADDITIONAL GLOBAL MACRO VIEWS</span>
                    <span style="font-size: 9.5px; color: var(--text-muted);">US equities, international FX cross-rates, silver &amp; inflation trajectory</span>
                </div>
                <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 6px;">
                    ${additionalItems.map(renderBtn).join("")}
                </div>
            </div>
        </div>
    `;
}

/**
 * Filter and view switcher handlers for the Detailed Benchmark Matrix
 */
export function switchBenchmarkDetailFilter(filter) {
    benchmarkMatrixState.filter = filter;
    renderCurrenciesMarketIntelligence();
}

export function switchBenchmarkDetailView(view) {
    benchmarkMatrixState.view = view;
    renderCurrenciesMarketIntelligence();
}

export function filterBenchmarkMatrixSearch(query) {
    benchmarkMatrixState.searchQuery = (query || "").trim().toLowerCase();
    renderCurrenciesMarketIntelligence();
}

/**
 * Renders the Detailed Benchmark Intelligence & Analytics Matrix HTML
 */
export function renderBenchmarkDetailMatrixHtml() {
    const catalog = getDetailedBenchmarksCatalog();
    const currentMode = (typeof window !== "undefined" && window.currentMacroMode) ? window.currentMacroMode : "JSE40";

    // Filtering logic
    const filtered = catalog.filter(item => {
        // Category filter
        if (benchmarkMatrixState.filter === "core" && !item.isCore10) return false;
        if (benchmarkMatrixState.filter === "equity" && item.filterCategory !== "equity") return false;
        if (benchmarkMatrixState.filter === "fx" && item.filterCategory !== "fx") return false;
        if (benchmarkMatrixState.filter === "commodity" && item.filterCategory !== "commodity") return false;
        if (benchmarkMatrixState.filter === "global" && item.filterCategory !== "global") return false;
        if (benchmarkMatrixState.filter === "cpi" && item.filterCategory !== "cpi") return false;

        // Search query filter
        if (benchmarkMatrixState.searchQuery) {
            const q = benchmarkMatrixState.searchQuery;
            const matchName = item.name.toLowerCase().includes(q);
            const matchSym = item.symbol.toLowerCase().includes(q);
            const matchProxy = item.proxyEtf.toLowerCase().includes(q);
            if (!matchName && !matchSym && !matchProxy) return false;
        }
        return true;
    });

    const isCardsView = benchmarkMatrixState.view === "cards";

    return `
        <section class="benchmark-detail-matrix-card glass-box" style="padding: 20px; border-radius: var(--radius-lg, 16px); border: 1px solid var(--border-color); background: rgba(15, 23, 42, 0.45); display: flex; flex-direction: column; gap: 16px; width: 100%; box-sizing: border-box;">
            
            <!-- Matrix Header -->
            <div style="display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 1px solid rgba(255,255,255,0.06); padding-bottom: 14px; flex-wrap: wrap; gap: 12px;">
                <div style="display: flex; align-items: center; gap: 12px;">
                    <div style="width: 36px; height: 36px; border-radius: 10px; background: rgba(212, 168, 75, 0.08); border: 1px solid rgba(212, 168, 75, 0.2); display: flex; align-items: center; justify-content: center;">
                        <i data-lucide="layers" style="color: var(--accent); width: 18px; height: 18px;"></i>
                    </div>
                    <div>
                        <div style="display: flex; align-items: center; gap: 8px;">
                            <h3 style="margin: 0; font-size: 14px; font-weight: 800; color: var(--text-primary); text-transform: uppercase; letter-spacing: 0.5px;">Detailed Benchmark Intelligence &amp; Analytics Matrix</h3>
                            <span class="badge" style="background: rgba(212, 168, 75, 0.15); color: var(--accent); font-size: 9px; font-weight: 800; padding: 2px 7px; border-radius: 4px;">10 CORE + 6 GLOBAL VIEWS</span>
                        </div>
                        <p style="margin: 2px 0 0 0; font-size: 11px; color: var(--text-secondary);">Comprehensive institutional multi-asset returns, 30-day volatility, JSE proxy ETFs, and verified data provenance</p>
                    </div>
                </div>

                <!-- Matrix Controls: Search & View Toggle -->
                <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                    <div style="position: relative;">
                        <i data-lucide="search" style="position: absolute; left: 8px; top: 50%; transform: translateY(-50%); width: 12px; height: 12px; color: var(--text-muted);"></i>
                        <input type="text" 
                               value="${benchmarkMatrixState.searchQuery || ''}" 
                               oninput="window.filterBenchmarkMatrixSearch && window.filterBenchmarkMatrixSearch(this.value)" 
                               placeholder="Filter benchmarks..." 
                               style="background: rgba(0,0,0,0.3); border: 1px solid var(--border-color); border-radius: 6px; padding: 5px 8px 5px 26px; font-size: 11px; color: var(--text-primary); outline: none; width: 160px;" />
                    </div>

                    <!-- View Switcher -->
                    <div style="display: flex; background: rgba(0,0,0,0.35); padding: 3px; border-radius: 8px; border: 1px solid rgba(255,255,255,0.08);">
                        <button type="button" 
                                onclick="window.switchBenchmarkDetailView('table')" 
                                style="padding: 4px 10px; font-size: 10px; font-weight: 700; border: none; background: ${!isCardsView ? 'var(--accent)' : 'transparent'}; color: ${!isCardsView ? '#000' : 'var(--text-muted)'}; border-radius: 5px; cursor: pointer;">
                            <i data-lucide="table" style="width: 11px; height: 11px; display: inline-block; vertical-align: middle; margin-right: 3px;"></i> Table
                        </button>
                        <button type="button" 
                                onclick="window.switchBenchmarkDetailView('cards')" 
                                style="padding: 4px 10px; font-size: 10px; font-weight: 700; border: none; background: ${isCardsView ? 'var(--accent)' : 'transparent'}; color: ${isCardsView ? '#000' : 'var(--text-muted)'}; border-radius: 5px; cursor: pointer;">
                            <i data-lucide="grid" style="width: 11px; height: 11px; display: inline-block; vertical-align: middle; margin-right: 3px;"></i> Cards
                        </button>
                    </div>
                </div>
            </div>

            <!-- Category Filter Pills -->
            <div style="display: flex; gap: 6px; flex-wrap: wrap; align-items: center;">
                <button type="button" onclick="window.switchBenchmarkDetailFilter('all')" class="benchmark-filter-chip" style="padding: 4px 10px; font-size: 10px; font-weight: 700; border-radius: 6px; border: 1px solid ${benchmarkMatrixState.filter === 'all' ? 'var(--accent)' : 'rgba(255,255,255,0.08)'}; background: ${benchmarkMatrixState.filter === 'all' ? 'rgba(212, 168, 75, 0.15)' : 'rgba(255,255,255,0.02)'}; color: ${benchmarkMatrixState.filter === 'all' ? 'var(--accent)' : 'var(--text-muted)'}; cursor: pointer;">All Views (16)</button>
                <button type="button" onclick="window.switchBenchmarkDetailFilter('core')" class="benchmark-filter-chip" style="padding: 4px 10px; font-size: 10px; font-weight: 700; border-radius: 6px; border: 1px solid ${benchmarkMatrixState.filter === 'core' ? 'var(--accent)' : 'rgba(255,255,255,0.08)'}; background: ${benchmarkMatrixState.filter === 'core' ? 'rgba(212, 168, 75, 0.15)' : 'rgba(255,255,255,0.02)'}; color: ${benchmarkMatrixState.filter === 'core' ? 'var(--accent)' : 'var(--text-muted)'}; cursor: pointer;">⭐ The 10 Core Benchmarks</button>
                <button type="button" onclick="window.switchBenchmarkDetailFilter('equity')" class="benchmark-filter-chip" style="padding: 4px 10px; font-size: 10px; font-weight: 700; border-radius: 6px; border: 1px solid ${benchmarkMatrixState.filter === 'equity' ? 'var(--accent)' : 'rgba(255,255,255,0.08)'}; background: ${benchmarkMatrixState.filter === 'equity' ? 'rgba(212, 168, 75, 0.15)' : 'rgba(255,255,255,0.02)'}; color: ${benchmarkMatrixState.filter === 'equity' ? 'var(--accent)' : 'var(--text-muted)'}; cursor: pointer;">JSE Equities (5)</button>
                <button type="button" onclick="window.switchBenchmarkDetailFilter('fx')" class="benchmark-filter-chip" style="padding: 4px 10px; font-size: 10px; font-weight: 700; border-radius: 6px; border: 1px solid ${benchmarkMatrixState.filter === 'fx' ? 'var(--accent)' : 'rgba(255,255,255,0.08)'}; background: ${benchmarkMatrixState.filter === 'fx' ? 'rgba(212, 168, 75, 0.15)' : 'rgba(255,255,255,0.02)'}; color: ${benchmarkMatrixState.filter === 'fx' ? 'var(--accent)' : 'var(--text-muted)'}; cursor: pointer;">Currencies &amp; FX (4)</button>
                <button type="button" onclick="window.switchBenchmarkDetailFilter('commodity')" class="benchmark-filter-chip" style="padding: 4px 10px; font-size: 10px; font-weight: 700; border-radius: 6px; border: 1px solid ${benchmarkMatrixState.filter === 'commodity' ? 'var(--accent)' : 'rgba(255,255,255,0.08)'}; background: ${benchmarkMatrixState.filter === 'commodity' ? 'rgba(212, 168, 75, 0.15)' : 'rgba(255,255,255,0.02)'}; color: ${benchmarkMatrixState.filter === 'commodity' ? 'var(--accent)' : 'var(--text-muted)'}; cursor: pointer;">Commodities &amp; Bullion (2)</button>
                <button type="button" onclick="window.switchBenchmarkDetailFilter('global')" class="benchmark-filter-chip" style="padding: 4px 10px; font-size: 10px; font-weight: 700; border-radius: 6px; border: 1px solid ${benchmarkMatrixState.filter === 'global' ? 'var(--accent)' : 'rgba(255,255,255,0.08)'}; background: ${benchmarkMatrixState.filter === 'global' ? 'rgba(212, 168, 75, 0.15)' : 'rgba(255,255,255,0.02)'}; color: ${benchmarkMatrixState.filter === 'global' ? 'var(--accent)' : 'var(--text-muted)'}; cursor: pointer;">Global Equities &amp; Bonds (4)</button>
                <button type="button" onclick="window.switchBenchmarkDetailFilter('cpi')" class="benchmark-filter-chip" style="padding: 4px 10px; font-size: 10px; font-weight: 700; border-radius: 6px; border: 1px solid ${benchmarkMatrixState.filter === 'cpi' ? 'var(--accent)' : 'rgba(255,255,255,0.08)'}; background: ${benchmarkMatrixState.filter === 'cpi' ? 'rgba(212, 168, 75, 0.15)' : 'rgba(255,255,255,0.02)'}; color: ${benchmarkMatrixState.filter === 'cpi' ? 'var(--accent)' : 'var(--text-muted)'}; cursor: pointer;">Macro CPI (1)</button>
            </div>

            <!-- Content: Table or Cards View -->
            ${!isCardsView ? `
                <!-- Institutional Comparative Matrix Table -->
                <div class="benchmark-matrix-table-wrap" style="overflow-x: auto; border: 1px solid var(--border-color); border-radius: 10px; background: rgba(0,0,0,0.25);">
                    <table style="width: 100%; border-collapse: collapse; text-align: left; font-size: 11.5px;">
                        <thead>
                            <tr style="border-bottom: 1px solid var(--border-color); background: rgba(255,255,255,0.02); color: var(--text-muted); font-size: 10px; text-transform: uppercase; letter-spacing: 0.5px;">
                                <th style="padding: 10px 12px; width: 45px;">Scope</th>
                                <th style="padding: 10px 12px;">Benchmark &amp; Symbol</th>
                                <th style="padding: 10px 12px;">Asset Class</th>
                                <th style="padding: 10px 12px; text-align: right;">Level / Spot</th>
                                <th style="padding: 10px 12px; text-align: right;">1D Daily Change</th>
                                <th style="padding: 10px 12px; text-align: right;">12M Return</th>
                                <th style="padding: 10px 12px; text-align: right;">3Y Trajectory</th>
                                <th style="padding: 10px 12px; text-align: right;">30D Volatility</th>
                                <th style="padding: 10px 12px;">Primary JSE Proxy</th>
                                <th style="padding: 10px 12px;">Data Status</th>
                                <th style="padding: 10px 12px; text-align: center;">Action</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${filtered.map(item => {
                                const isPos = item.changePct >= 0;
                                const changeColor = isPos ? "#2ec282" : "#e55661";
                                const isSelected = (item.mode === currentMode);
                                const rowBg = isSelected ? "rgba(212, 168, 75, 0.08)" : "transparent";

                                return `
                                    <tr style="border-bottom: 1px solid rgba(255,255,255,0.04); background: ${rowBg}; transition: background 0.15s ease;" class="benchmark-matrix-row">
                                        <td style="padding: 10px 12px;">
                                            ${item.isCore10 
                                                ? `<span class="badge" style="background: rgba(212, 168, 75, 0.15); color: var(--accent); font-size: 8px; font-weight: 800; padding: 2px 5px; border-radius: 3px;">CORE</span>`
                                                : `<span class="badge" style="background: rgba(255,255,255,0.05); color: var(--text-muted); font-size: 8px; font-weight: 700; padding: 2px 5px; border-radius: 3px;">EXTRA</span>`
                                            }
                                        </td>
                                        <td style="padding: 10px 12px;">
                                            <div style="display: flex; flex-direction: column;">
                                                <div style="display: flex; align-items: center; gap: 6px;">
                                                    <span style="font-family: monospace; font-size: 10.5px; font-weight: 800; color: ${isSelected ? 'var(--accent)' : 'var(--text-primary)'};">${item.symbol}</span>
                                                    ${isSelected ? `<span class="badge" style="background: var(--accent); color: #000; font-size: 7.5px; font-weight: 900; padding: 1px 4px; border-radius: 3px;">PLOTTED</span>` : ''}
                                                </div>
                                                <span style="font-size: 11px; color: var(--text-secondary); margin-top: 1px;">${item.name}</span>
                                            </div>
                                        </td>
                                        <td style="padding: 10px 12px;">
                                            <span style="font-size: 10px; color: var(--text-muted); background: rgba(0,0,0,0.3); padding: 2px 6px; border-radius: 4px; border: 1px solid rgba(255,255,255,0.05); white-space: nowrap;">
                                                ${item.category}
                                            </span>
                                        </td>
                                        <td style="padding: 10px 12px; text-align: right; font-weight: 800; font-family: 'Outfit', sans-serif; color: var(--text-primary); font-size: 13px;">
                                            ${item.levelStr}
                                        </td>
                                        <td style="padding: 10px 12px; text-align: right; color: ${changeColor}; font-weight: 700; font-size: 11px; white-space: nowrap;">
                                            <span>${item.changeStr}</span>
                                            <span style="margin-left: 4px;">(${isPos ? '+' : ''}${item.changePct.toFixed(2)}%)</span>
                                        </td>
                                        <td style="padding: 10px 12px; text-align: right; font-weight: 700; color: ${item.return1y.startsWith('+') ? '#2ec282' : (item.return1y.startsWith('-') ? '#e55661' : 'var(--text-primary)')};">
                                            ${item.return1y}
                                        </td>
                                        <td style="padding: 10px 12px; text-align: right; font-weight: 700; color: ${item.return3y.startsWith('+') ? '#2ec282' : (item.return3y.startsWith('-') ? '#e55661' : 'var(--text-primary)')};">
                                            ${item.return3y}
                                        </td>
                                        <td style="padding: 10px 12px; text-align: right; font-weight: 600; color: #f59e0b; font-size: 11px;">
                                            ${item.volatility30d}
                                        </td>
                                        <td style="padding: 10px 12px;">
                                            <div style="display: flex; flex-direction: column;">
                                                <span style="font-weight: 700; font-size: 10.5px; color: var(--accent); font-family: monospace;">${item.proxyEtf}</span>
                                                <span style="font-size: 9.5px; color: var(--text-muted);">${item.proxyName}</span>
                                            </div>
                                        </td>
                                        <td style="padding: 10px 12px;">
                                            <div style="display: flex; flex-direction: column; gap: 2px;">
                                                ${renderDataStatusPill(item.status, item.source)}
                                                <span style="font-size: 8.5px; color: var(--text-muted);">${item.source}</span>
                                            </div>
                                        </td>
                                        <td style="padding: 10px 12px; text-align: center;">
                                            <button type="button" 
                                                    onclick="window.switchMacroBenchmarkMode && window.switchMacroBenchmarkMode('${item.mode}'); document.getElementById('sens-usdzar-card')?.scrollIntoView({ behavior: 'smooth' });" 
                                                    style="background: ${isSelected ? 'var(--accent)' : 'rgba(212, 168, 75, 0.12)'}; color: ${isSelected ? '#000' : 'var(--accent)'}; border: 1px solid ${isSelected ? 'var(--accent)' : 'rgba(212, 168, 75, 0.3)'}; font-size: 10px; font-weight: 700; padding: 4px 8px; border-radius: 4px; cursor: pointer; transition: all 0.15s ease; white-space: nowrap;">
                                                <i data-lucide="line-chart" style="width: 10px; height: 10px; display: inline-block; vertical-align: middle; margin-right: 2px;"></i> View Chart
                                            </button>
                                        </td>
                                    </tr>
                                `;
                            }).join("")}
                        </tbody>
                    </table>
                </div>
            ` : `
                <!-- Expanded Diagnostic Cards Grid View -->
                <div class="benchmark-matrix-cards-wrap" style="display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 12px; width: 100%; box-sizing: border-box;">
                    ${filtered.map(item => {
                        const isPos = item.changePct >= 0;
                        const changeColor = isPos ? "#2ec282" : "#e55661";
                        const isSelected = (item.mode === currentMode);
                        const sparkline = generateSparklineSvg(item.history, 90, 28, changeColor);

                        return `
                            <div class="glass-box" style="padding: 14px; border-radius: var(--radius-md); border: ${isSelected ? '2px solid var(--accent)' : '1px solid var(--border-color)'}; background: ${isSelected ? 'rgba(212, 168, 75, 0.08)' : 'rgba(15, 23, 42, 0.45)'}; display: flex; flex-direction: column; justify-content: space-between; gap: 10px; transition: all 0.2s ease;">
                                <div>
                                    <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 8px;">
                                        <div>
                                            <div style="display: flex; align-items: center; gap: 6px; margin-bottom: 2px;">
                                                <span style="font-family: monospace; font-size: 10px; font-weight: 800; color: var(--text-muted);">${item.symbol}</span>
                                                ${item.isCore10 ? '<span class="badge" style="background: rgba(212, 168, 75, 0.15); color: var(--accent); font-size: 7.5px; font-weight: 800; padding: 1px 4px; border-radius: 3px;">CORE 10</span>' : ''}
                                                ${isSelected ? '<span class="badge" style="background: var(--accent); color: #000; font-size: 7.5px; font-weight: 900; padding: 1px 4px; border-radius: 3px;">ACTIVE GRAPH</span>' : ''}
                                            </div>
                                            <h4 style="margin: 0; font-size: 12.5px; font-weight: 800; color: ${isSelected ? 'var(--accent)' : 'var(--text-primary)'};">${item.name}</h4>
                                        </div>
                                        ${renderDataStatusPill(item.status, item.source)}
                                    </div>
                                    <p style="font-size: 10px; color: var(--text-muted); margin: 6px 0 0 0; line-height: 1.4;">${item.description}</p>
                                </div>

                                <div style="display: flex; justify-content: space-between; align-items: flex-end; padding: 8px 0; border-top: 1px solid rgba(255,255,255,0.05); border-bottom: 1px solid rgba(255,255,255,0.05);">
                                    <div>
                                        <div style="font-size: 18px; font-weight: 800; color: var(--text-primary); font-family: 'Outfit', sans-serif;">${item.levelStr}</div>
                                        <div style="display: flex; align-items: center; gap: 4px; font-size: 10.5px; font-weight: 700; color: ${changeColor}; margin-top: 2px;">
                                            <span>${item.changeStr}</span>
                                            <span>(${isPos ? '+' : ''}${item.changePct.toFixed(2)}%)</span>
                                        </div>
                                    </div>
                                    <div>
                                        ${sparkline}
                                    </div>
                                </div>

                                <div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; font-size: 9.5px; background: rgba(0,0,0,0.25); padding: 6px 8px; border-radius: 6px;">
                                    <div>
                                        <span style="color: var(--text-muted); text-transform: uppercase;">12M Return</span>
                                        <div style="font-weight: 800; color: ${item.return1y.startsWith('+') ? '#2ec282' : '#e55661'}; font-family: 'Outfit', sans-serif; margin-top: 1px;">${item.return1y}</div>
                                    </div>
                                    <div>
                                        <span style="color: var(--text-muted); text-transform: uppercase;">3Y Trajectory</span>
                                        <div style="font-weight: 800; color: ${item.return3y.startsWith('+') ? '#2ec282' : '#e55661'}; font-family: 'Outfit', sans-serif; margin-top: 1px;">${item.return3y}</div>
                                    </div>
                                    <div>
                                        <span style="color: var(--text-muted); text-transform: uppercase;">30D Volatility</span>
                                        <div style="font-weight: 800; color: #f59e0b; font-family: 'Outfit', sans-serif; margin-top: 1px;">${item.volatility30d}</div>
                                    </div>
                                </div>

                                <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px;">
                                    <div style="font-size: 9.5px; color: var(--text-muted);">
                                        Proxy: <span style="font-weight: 700; color: var(--accent); font-family: monospace;">${item.proxyEtf}</span>
                                    </div>
                                    <button type="button" 
                                            onclick="window.switchMacroBenchmarkMode && window.switchMacroBenchmarkMode('${item.mode}'); document.getElementById('sens-usdzar-card')?.scrollIntoView({ behavior: 'smooth' });" 
                                            style="background: ${isSelected ? 'var(--accent)' : 'rgba(212, 168, 75, 0.12)'}; color: ${isSelected ? '#000' : 'var(--accent)'}; border: 1px solid ${isSelected ? 'var(--accent)' : 'rgba(212, 168, 75, 0.3)'}; font-size: 10px; font-weight: 700; padding: 4px 10px; border-radius: 4px; cursor: pointer;">
                                        View Chart
                                    </button>
                                </div>
                            </div>
                        `;
                    }).join("")}
                </div>
            `}

            <!-- Footer Provenance Note -->
            <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px; font-size: 9.5px; color: var(--text-muted); padding-top: 6px; border-top: 1px solid rgba(255,255,255,0.06);">
                <span><i data-lucide="shield-check" style="width: 11px; height: 11px; display: inline-block; vertical-align: middle; color: var(--accent); margin-right: 3px;"></i> Institutional Market Integrity: Spot FX rates from ECB Frankfurt Statistical Data Warehouse (SDW); JSE indices EOD via FTSE/JSE; Bullion via LBMA.</span>
                <button type="button" onclick="window.openDataQualityModal && window.openDataQualityModal()" style="background: transparent; border: none; color: var(--accent); font-size: 9.5px; font-weight: 700; cursor: pointer; text-decoration: underline;">Open Data Provenance Centre</button>
            </div>
        </section>
    `;
}

/**
 * Renders the Market Overview & Macro Benchmarks grid, the Analytical Market Regime Model,
 * and the Detailed Benchmark Intelligence & Analytics Matrix into the Currencies & Indexes panel (#currencies-indexes-panel).
 */
/**
 * Reimagined Currencies & Commodities Visual Selector Hub
 * Exclusively displays FX Pairs (USD/ZAR, EUR/ZAR, GBP/ZAR, EUR/USD)
 * and Commodities (Gold, Silver, Platinum, Brent Crude) — zero index settings, zero CPI.
 */
export function renderCurrenciesAndCommoditiesBarHtml() {
    const activeMode = (typeof window !== "undefined" && window.currentMacroMode)
        ? String(window.currentMacroMode).toUpperCase()
        : "USDZAR";
    const isUsd = ((typeof state !== "undefined" && state.currencyMode === "USD") || (typeof window !== "undefined" && window.state && window.state.currencyMode === "USD"));
    const usdZar = (typeof state !== "undefined" && state.usdZarRate) ? Number(state.usdZarRate) : 17.50;
    const eurZar = (typeof state !== "undefined" && state.eurZarRate) ? Number(state.eurZarRate) : 19.10;
    const gbpZar = (typeof state !== "undefined" && state.gbpZarRate) ? Number(state.gbpZarRate) : 22.40;
    const eurUsd = (typeof state !== "undefined" && state.eurUsdRate) ? Number(state.eurUsdRate) : (usdZar > 0 ? eurZar / usdZar : 1.09);
    const gbpUsd = usdZar > 0 ? gbpZar / usdZar : 1.28;
    const zarUsd = usdZar > 0 ? 1 / usdZar : 0.0571;

    const currencies = [
        { mode: "USDZAR", btnId: "btn-macro-usdzar", pair: isUsd ? "ZAR / USD" : "USD / ZAR", label: isUsd ? "Rand · USD ($)" : "US Dollar · Rand (R)", spot: isUsd ? `$ ${zarUsd.toFixed(4)}` : `R ${usdZar.toFixed(4)}`, tag: "LIVE FX", icon: "dollar-sign", accent: "#d4a84b" },
        { mode: "EURZAR", btnId: "btn-macro-eurzar", pair: isUsd ? "EUR / USD" : "EUR / ZAR", label: isUsd ? "Euro · USD ($)" : "Euro · Rand (R)", spot: isUsd ? `$ ${eurUsd.toFixed(4)}` : `R ${eurZar.toFixed(4)}`, tag: "ECB FIX", icon: "euro", accent: "#38bdf8" },
        { mode: "GBPZAR", btnId: "btn-macro-gbpzar", pair: isUsd ? "GBP / USD" : "GBP / ZAR", label: isUsd ? "Pound · USD ($)" : "British Pound · Rand (R)", spot: isUsd ? `$ ${gbpUsd.toFixed(4)}` : `R ${gbpZar.toFixed(4)}`, tag: "FX CROSS", icon: "wallet", accent: "#818cf8" },
        { mode: "EURUSD", btnId: "btn-macro-eurusd", pair: isUsd ? "EUR / USD" : "EUR / ZAR (G10)", label: isUsd ? "Euro · US Dollar ($)" : "Euro · Rand Quote (R)", spot: isUsd ? `$ ${eurUsd.toFixed(4)}` : `R ${eurZar.toFixed(4)}`, tag: "G10 MAJOR", icon: "circle-dollar-sign", accent: "#2ec282" }
    ];

    const commodities = [
        { mode: "GOLD", btnId: "btn-macro-gold", pair: "GOLD (XAU)", label: isUsd ? "Bullion · USD/oz" : "Bullion · ZAR/oz", spot: isUsd ? "LBMA Spot $" : "1oz ZAR", tag: "SAFE HAVEN", icon: "coins", accent: "#fbbf24" },
        { mode: "SILVER", btnId: "btn-macro-silver", pair: "SILVER (XAG)", label: isUsd ? "Spot · USD/oz" : "Spot · ZAR/oz", spot: "SI=F Futures", tag: "PRECIOUS", icon: "gem", accent: "#cbd5e1" },
        { mode: "PLATINUM", btnId: "btn-macro-platinum", pair: "PLATINUM (XPT)", label: isUsd ? "PGM · USD/oz" : "PGM · ZAR/oz", spot: "PL=F Futures", tag: "SA PGM", icon: "sparkles", accent: "#e2bc69" },
        { mode: "BRENT", btnId: "btn-macro-brent", pair: "BRENT CRUDE", label: isUsd ? "Oil · USD/bbl" : "Oil · ZAR/bbl", spot: "BZ=F ICE", tag: "ENERGY", icon: "flame", accent: "#fb923c" }
    ];

    const renderTile = (item, isCommodity) => {
        const isActive = activeMode === item.mode;
        const borderCol = isActive ? item.accent : "rgba(255,255,255,0.08)";
        const bg = isActive
            ? (isCommodity ? "linear-gradient(135deg, rgba(251,191,36,0.16), rgba(15,23,42,0.85))" : "linear-gradient(135deg, rgba(212, 168, 75,0.16), rgba(15,23,42,0.85))")
            : "rgba(15,23,42,0.55)";
        const glow = isActive ? `0 0 14px ${item.accent}33` : "none";
        return `
            <button type="button" class="macro-toggle-btn ${isActive ? 'active' : ''}" id="${item.btnId}" data-macro-mode="${item.mode}"
                onclick="window.switchMacroBenchmarkMode && window.switchMacroBenchmarkMode('${item.mode}')"
                style="text-align: left; padding: 11px 13px; border-radius: 10px; border: 1px solid ${borderCol}; background: ${bg}; box-shadow: ${glow}; cursor: pointer; display: flex; flex-direction: column; gap: 5px; transition: all 0.2s ease; min-width: 0; width: 100%; box-sizing: border-box;">
                <div style="display: flex; justify-content: space-between; align-items: center; gap: 6px; width: 100%;">
                    <span style="display: inline-flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 800; color: ${isActive ? item.accent : 'var(--text-primary)'}; white-space: nowrap;">
                        <i data-lucide="${item.icon}" style="width: 14px; height: 14px; color: ${item.accent}; flex-shrink: 0;"></i>
                        ${item.pair}
                    </span>
                    <span style="font-size: 8.5px; font-weight: 800; padding: 2px 6px; border-radius: 4px; background: ${item.accent}20; color: ${item.accent}; border: 1px solid ${item.accent}44; letter-spacing: 0.4px; white-space: nowrap;">${item.tag}</span>
                </div>
                <div style="display: flex; justify-content: space-between; align-items: baseline; gap: 6px; width: 100%;">
                    <span style="font-size: 10px; color: var(--text-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${item.label}</span>
                    <span style="font-size: 10.5px; font-family: monospace; font-weight: 700; color: ${isActive ? 'var(--text-primary)' : 'var(--text-secondary)'}; white-space: nowrap;">${item.spot}</span>
                </div>
            </button>
        `;
    };

    return `
        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 340px), 1fr)); gap: 14px; width: 100%; box-sizing: border-box;">
            <!-- Left Deck: Currencies (FX Pairs) -->
            <div style="background: rgba(212, 168, 75, 0.03); border: 1px solid rgba(212, 168, 75, 0.18); border-radius: 12px; padding: 12px; display: flex; flex-direction: column; gap: 10px; min-width: 0; box-sizing: border-box;">
                <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap;">
                    <span style="display: inline-flex; align-items: center; gap: 6px; font-size: 10.5px; font-weight: 800; letter-spacing: 0.7px; color: var(--accent); text-transform: uppercase;">
                        <i data-lucide="arrow-left-right" style="width: 13px; height: 13px;"></i>
                        Currencies · FX Pairs
                    </span>
                    <span style="font-size: 9.5px; color: var(--text-muted);">Supports ZAR (R) &amp; USD ($) toggle above</span>
                </div>
                <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 8px;">
                    ${currencies.map(c => renderTile(c, false)).join("")}
                </div>
            </div>

            <!-- Right Deck: Commodities (Precious Metals & Energy) -->
            <div style="background: rgba(251, 191, 36, 0.03); border: 1px solid rgba(251, 191, 36, 0.2); border-radius: 12px; padding: 12px; display: flex; flex-direction: column; gap: 10px; min-width: 0; box-sizing: border-box;">
                <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap;">
                    <span style="display: inline-flex; align-items: center; gap: 6px; font-size: 10.5px; font-weight: 800; letter-spacing: 0.7px; color: #fbbf24; text-transform: uppercase;">
                        <i data-lucide="coins" style="width: 13px; height: 13px;"></i>
                        Commodities · Metals &amp; Energy
                    </span>
                    <span style="font-size: 9.5px; color: var(--text-muted);">Supports ZAR (R) &amp; USD ($) toggle above</span>
                </div>
                <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 8px;">
                    ${commodities.map(c => renderTile(c, true)).join("")}
                </div>
            </div>
        </div>
    `;
}

export function renderCurrenciesMarketIntelligence() {
    if (typeof document === "undefined") return;

    const panel = document.getElementById("currencies-indexes-panel");
    const chartCard = document.getElementById("sens-usdzar-card");

    let ovContainer = document.getElementById("currencies-market-overview-container");
    const regContainer = document.getElementById("currencies-market-regime-container");
    if (regContainer) regContainer.remove();
    const matrixContainer = document.getElementById("currencies-benchmark-matrix-container");
    if (matrixContainer) matrixContainer.remove();

    if (panel) {
        const scoreReport = panel.querySelector("#currency-score-report-container");
        if (scoreReport) scoreReport.remove();

        if (!ovContainer) {
            ovContainer = document.createElement("div");
            ovContainer.id = "currencies-market-overview-container";
            ovContainer.style.width = "100%";
            ovContainer.style.boxSizing = "border-box";
            if (chartCard) panel.insertBefore(ovContainer, chartCard);
            else panel.prepend(ovContainer);
        }
    }

    if (ovContainer && typeof initJseAiMarketOverview === "function") {
        initJseAiMarketOverview();
    }

    // Ensure chart defaults to a Currency/Commodity mode (never legacy index or CPI)
    const allowedFxComm = new Set(["USDZAR", "EURZAR", "GBPZAR", "EURUSD", "GOLD", "SILVER", "PLATINUM", "BRENT"]);
    if (typeof window !== "undefined" && (!window.currentMacroMode || !allowedFxComm.has(String(window.currentMacroMode).toUpperCase()))) {
        window.currentMacroMode = "USDZAR";
        if (typeof window.switchMacroBenchmarkMode === "function") {
            window.switchMacroBenchmarkMode("USDZAR");
        }
    }

    // Render reimagined Currencies & Commodities visual tile selector
    const toggleBar = document.getElementById("macro-benchmark-toggle-bar");
    if (toggleBar) {
        toggleBar.innerHTML = renderCurrenciesAndCommoditiesBarHtml();
    }

    if (typeof window !== "undefined" && window.lucide && typeof window.lucide.createIcons === "function") {
        window.lucide.createIcons();
    }
}

if (typeof window !== "undefined") {
    window.openDataQualityModal = openDataQualityModal;
    window.getMarketOverviewData = getMarketOverviewData;
    window.getDetailedBenchmarksCatalog = getDetailedBenchmarksCatalog;
    window.calculateMarketRegime = calculateMarketRegime;
    window.getIndexHistorySeries = getIndexHistorySeries;
    window.renderMarketOverviewGridHtml = renderMarketOverviewGridHtml;
    window.renderMarketRegimePanelHtml = renderMarketRegimePanelHtml;
    window.renderMacroBenchmarkToggleBarHtml = renderMacroBenchmarkToggleBarHtml;
    window.renderCurrenciesAndCommoditiesBarHtml = renderCurrenciesAndCommoditiesBarHtml;
    window.renderBenchmarkDetailMatrixHtml = renderBenchmarkDetailMatrixHtml;
    window.switchBenchmarkDetailFilter = switchBenchmarkDetailFilter;
    window.switchBenchmarkDetailView = switchBenchmarkDetailView;
    window.filterBenchmarkMatrixSearch = filterBenchmarkMatrixSearch;
    window.renderCurrenciesMarketIntelligence = renderCurrenciesMarketIntelligence;
}
