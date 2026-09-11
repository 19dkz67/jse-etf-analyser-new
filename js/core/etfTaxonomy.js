/**
 * js/core/etfTaxonomy.js
 * JSE ETF Intelligence Platform — Institutional ETF Classification & Taxonomy
 *
 * Implements Requirement 9:
 * - Asset Class (Equity, Bond, Commodity, Property, Cash, Multi-Asset)
 * - Strategy (Passive Index, Active [AMETF], Smart Beta, Thematic, Factor)
 * - Geography (South Africa, Africa, Global, USA, Europe, Emerging Markets, Asia-Pacific, Other)
 * - Purpose (Growth, Income, Defensive, Diversification, Inflation Protection)
 * - Instrument Type: Conventional ETF vs AMETF (Actively Managed ETF)
 */

export const TAXONOMY_ASSET_CLASSES = [
    { id: "equity", label: "Equity", icon: "trending-up", color: "#00f2fe" },
    { id: "bond", label: "Fixed Income / Bonds", icon: "shield", color: "#3b82f6" },
    { id: "commodity", label: "Commodities / Metals", icon: "gem", color: "#f59e0b" },
    { id: "property", label: "Real Estate / Property", icon: "building", color: "#ec4899" },
    { id: "cash", label: "Cash & Money Market", icon: "dollar-sign", color: "#10b981" },
    { id: "multi_asset", label: "Multi-Asset / Balanced", icon: "pie-chart", color: "#8b5cf6" }
];

export const TAXONOMY_STRATEGIES = [
    { id: "passive", label: "Passive Index", desc: "Tracks market-cap or rules-based benchmark directly." },
    { id: "active_ametf", label: "Active AMETF", desc: "Actively managed with discretionary portfolio manager selection." },
    { id: "smart_beta", label: "Smart Beta / Multi-Factor", desc: "Alternative weighting based on quality, value, momentum, or size." },
    { id: "thematic", label: "Thematic / Megatrend", desc: "Focuses on structural technological, demographic, or resource themes." },
    { id: "dividend_focused", label: "Dividend / Yield Tilt", desc: "Screens for above-average sustainable historical yield." }
];

export const TAXONOMY_GEOGRAPHIES = [
    { id: "south_africa", label: "South Africa", flag: "🇿🇦" },
    { id: "global", label: "Global Developed & Broad", flag: "🌍" },
    { id: "usa", label: "United States (US)", flag: "🇺🇸" },
    { id: "europe", label: "Europe & UK", flag: "🇪🇺" },
    { id: "emerging_markets", label: "Emerging Markets", flag: "🌐" },
    { id: "asia_pacific", label: "Asia-Pacific / China / Japan", flag: "🇯🇵" },
    { id: "africa_ex_sa", label: "Africa ex-SA", flag: "🌍" }
];

export const TAXONOMY_PURPOSES = [
    { id: "growth", label: "Capital Growth", desc: "Long-term wealth compounding via equity exposure." },
    { id: "income", label: "Regular Cash Income", desc: "Distributing coupons, rental yields, and dividends." },
    { id: "defensive", label: "Defensive Capital Preservation", desc: "Mitigates equity drawdowns and preserves capital." },
    { id: "diversification", label: "Uncorrelated Diversifier", desc: "Non-correlated returns to domestic equity cycles." },
    { id: "inflation_hedge", label: "Inflation Protection", desc: "Protects purchasing power against currency depreciation and CPI." }
];

/**
 * Classifies an ETF object into structured taxonomy dimensions
 * @param {Object} etf - ETF object with ticker, name, issuer, assetClass, etc.
 * @returns {Object} Full classification metadata
 */
export function classifyEtf(etf) {
    if (!etf) return null;

    const ticker = (etf.ticker || "").toUpperCase();
    const name = (etf.name || "").toLowerCase();
    const issuer = (etf.issuer || "").toLowerCase();
    const rawClass = (etf.assetClass || "").toLowerCase();

    // 1. Instrument Type: Conventional ETF vs AMETF
    const isAmetf = name.includes("ametf") || 
                    name.includes("actively managed") || 
                    ticker.startsWith("27F") || 
                    ticker.startsWith("91D") || 
                    ticker === "GLODIV" || 
                    ticker === "KNDPRO" ||
                    name.includes("prescient feeder");

    const instrumentType = isAmetf ? "AMETF" : "ETF";
    const instrumentTypeLabel = isAmetf ? "Actively Managed ETF (AMETF)" : "Conventional Exchange Traded Fund";

    // 2. Asset Class
    let assetClassId = "equity";
    let assetClassLabel = "Equity";
    if (rawClass.includes("bond") || rawClass.includes("fixed income") || name.includes("gvi") || name.includes("bond") || name.includes("gov") || ticker.includes("ILB")) {
        assetClassId = "bond";
        assetClassLabel = "Fixed Income";
    } else if (rawClass.includes("commodity") || rawClass.includes("metals") || name.includes("gold") || name.includes("platinum") || name.includes("palladium") || name.includes("rhodium") || ticker === "GLD") {
        assetClassId = "commodity";
        assetClassLabel = "Commodities";
    } else if (rawClass.includes("property") || rawClass.includes("real estate") || name.includes("property") || name.includes("prop") || ticker.includes("PRO")) {
        assetClassId = "property";
        assetClassLabel = "Property";
    } else if (name.includes("traci") || name.includes("money market") || name.includes("cash") || ticker === "STXTRA") {
        assetClassId = "cash";
        assetClassLabel = "Cash / Money Market";
    } else if (name.includes("balanced") || name.includes("multi-asset") || name.includes("diversified income")) {
        assetClassId = "multi_asset";
        assetClassLabel = "Multi-Asset";
    }

    // 3. Geography
    let geographyId = "south_africa";
    let geographyLabel = "South Africa";
    let geographyFlag = "🇿🇦";

    if (name.includes("world") || name.includes("global") || name.includes("msci acwi") || ticker.includes("WDM") || ticker.includes("GLD") || ticker.includes("GLOBAL")) {
        geographyId = "global";
        geographyLabel = "Global Developed";
        geographyFlag = "🌍";
    } else if (name.includes("s&p 500") || name.includes("nasdaq") || name.includes("us ") || ticker.includes("500") || ticker.includes("NDQ") || ticker.includes("NDA")) {
        geographyId = "usa";
        geographyLabel = "United States";
        geographyFlag = "🇺🇸";
    } else if (name.includes("euro") || name.includes("stoxx") || name.includes("uk") || name.includes("ftse 100")) {
        geographyId = "europe";
        geographyLabel = "Europe & UK";
        geographyFlag = "🇪🇺";
    } else if (name.includes("emerging") || name.includes("msci em") || ticker.includes("EMG")) {
        geographyId = "emerging_markets";
        geographyLabel = "Emerging Markets";
        geographyFlag = "🌐";
    } else if (name.includes("china") || name.includes("india") || name.includes("japan") || name.includes("asia")) {
        geographyId = "asia_pacific";
        geographyLabel = "Asia-Pacific";
        geographyFlag = "🇯🇵";
    } else if (name.includes("africa") && !name.includes("south africa")) {
        geographyId = "africa_ex_sa";
        geographyLabel = "Africa ex-SA";
        geographyFlag = "🌍";
    }

    // 4. Strategy
    let strategyId = "passive";
    let strategyLabel = "Passive Index";
    if (isAmetf) {
        strategyId = "active_ametf";
        strategyLabel = "Active AMETF";
    } else if (name.includes("multi-factor") || name.includes("smart") || name.includes("momentum") || name.includes("quality") || name.includes("value") || name.includes("equal weight")) {
        strategyId = "smart_beta";
        strategyLabel = "Smart Beta";
    } else if (name.includes("4ir") || name.includes("tech") || name.includes("clean energy") || name.includes("health") || name.includes("crypto")) {
        strategyId = "thematic";
        strategyLabel = "Thematic / Tech";
    } else if (name.includes("div") || name.includes("yield") || name.includes("dividend") || ticker.includes("DIV")) {
        strategyId = "dividend_focused";
        strategyLabel = "Dividend Yield";
    }

    // 5. Purpose
    let purposeId = "growth";
    let purposeLabel = "Capital Growth";
    if (assetClassId === "bond" || assetClassId === "cash") {
        purposeId = "defensive";
        purposeLabel = "Defensive / Capital Preservation";
    } else if (assetClassId === "commodity" || ticker.includes("ILB")) {
        purposeId = "inflation_hedge";
        purposeLabel = "Inflation & Currency Hedge";
    } else if (strategyId === "dividend_focused" || assetClassId === "property") {
        purposeId = "income";
        purposeLabel = "Income Generation";
    } else if (geographyId !== "south_africa") {
        purposeId = "diversification";
        purposeLabel = "Global Diversification";
    }

    return {
        ticker,
        instrumentType, // "ETF" | "AMETF"
        instrumentTypeLabel,
        isAmetf,
        assetClass: {
            id: assetClassId,
            label: assetClassLabel
        },
        geography: {
            id: geographyId,
            label: geographyLabel,
            flag: geographyFlag
        },
        strategy: {
            id: strategyId,
            label: strategyLabel
        },
        purpose: {
            id: purposeId,
            label: purposeLabel
        },
        badgeHtml: `
            <span style="display:inline-flex; align-items:center; gap:4px; padding:2px 7px; border-radius:6px; font-size:10px; font-weight:700; ${isAmetf ? 'background:rgba(139,92,246,0.15); color:#a78bfa; border:1px solid rgba(139,92,246,0.3);' : 'background:rgba(0,242,254,0.12); color:#00f2fe; border:1px solid rgba(0,242,254,0.25);'}">
                ${instrumentType}
            </span>
        `
    };
}

export const classifyEtfInstrument = classifyEtf;

if (typeof window !== "undefined") {
    window.classifyEtf = classifyEtf;
    window.classifyEtfInstrument = classifyEtfInstrument;
}
