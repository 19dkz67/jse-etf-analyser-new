/**
 * js/core/taxonomyPicker.js
 * Institutional 2-Level Taxonomy Popover Picker for JSE ETF Analyzer.
 *
 * Adapted directly from the `TickerTaxonomyPicker` architecture in `jse_ai_agents`:
 *   - Non-destructive enhancement of native <select> elements (preserves DOM value & `change` events)
 *   - Fixed-position portal mounted on `document.body` (viewport-clamped, clears sidebar, auto-flips upward)
 *   - Live search with auto-broadening across the full taxonomy when scoped search returns 0 matches
 *   - Level 1 Taxonomy Tabs with live `(count)` badges
 *   - Level 2 Sub-Taxonomy Chips (wrapped & fully visible with live counts)
 *   - Grouped scrollable listbox with sticky section headers, counts, badges, and keyboard ↑↓ / Enter / Esc navigation
 */

import { classifyEtf } from "./etfTaxonomy.js";

const _pickerRegistry = new WeakMap();
let _activeOpenPicker = null;

function esc(v) {
    return String(v ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

function getUniverseEtfs(explicitEtfs = null) {
    if (Array.isArray(explicitEtfs) && explicitEtfs.length > 0) return explicitEtfs;
    if (typeof window !== "undefined" && Array.isArray(window.etfs) && window.etfs.length > 0) return window.etfs;
    return [];
}

function normalizeAssetBucket(etf) {
    const raw = String(etf?.assetClass || "").trim();
    const low = raw.toLowerCase();
    if (low === "sa equity" || low.includes("sa equity") || low.includes("local equity")) return "SA Equity";
    if (low === "global equity" || low.includes("global equity") || low.includes("offshore") || low.includes("international")) return "Global Equity";
    if (low.includes("real estate") || low.includes("property") || low.includes("reit")) return "Real Estate";
    if (low.includes("fixed income") || low.includes("bond") || low.includes("cash") || low.includes("money market")) return "Fixed Income";
    if (low.includes("commodit") || low.includes("gold") || low.includes("metal")) return "Commodities";
    if (low.includes("multi")) return "Multi-Asset";
    return raw || "SA Equity";
}

function getIssuerTier(issuer, etfsForIssuer = []) {
    const low = String(issuer || "").toLowerCase();
    const ametfCount = etfsForIssuer.filter(e => classifyEtf(e)?.isAmetf).length;
    if (["satrix", "sygnia", "10x", "10x / coreshares", "1nvest", "fnb", "newfunds", "absa", "stanlib", "ashburton"].some(k => low.includes(k))) {
        return "Core SA ETF Issuers";
    }
    if (low.includes("newgold") || low.includes("newplat") || low.includes("1nvest") || low.includes("krugerrand") || low.includes("africa")) {
        return "Commodity & Specialist";
    }
    if (ametfCount > 0 || low.includes("prescient") || low.includes("27four") || low.includes("ninety one") || low.includes("coronation") || low.includes("allan gray") || low.includes("easyetf") || low.includes("reitway") || low.includes("portfolio")) {
        return "Active AMETF & Specialist";
    }
    return "Other Issuers";
}

// ─── TAXONOMY OPTION BUILDERS ────────────────────────────────────────────────

/**
 * Builds rich taxonomy metadata for an Asset Class filter <select>.
 */
export function buildAssetClassTaxonomyConfig(etfs = null) {
    const universe = getUniverseEtfs(etfs);
    const classified = universe.map(e => ({ etf: e, tx: classifyEtf(e), bucket: normalizeAssetBucket(e) }));

    return {
        placeholder: "Search asset class, region, or exposure...",
        ariaLabel: "Filter by Asset Class Taxonomy",
        level1Label: "Core Asset Group",
        level2Label: "Geography",
        buildItems(selectEl) {
            const opts = Array.from(selectEl.options || []);
            return opts.map(opt => {
                const val = opt.value;
                const label = opt.textContent.trim();
                if (val === "all" || val === "") {
                    return {
                        value: val,
                        label: label || "All Asset Classes",
                        isSpecial: true,
                        group: "All Exposures",
                        level1: "all",
                        level1Label: "All",
                        level2: "All",
                        count: universe.length,
                        badge: `${universe.length} ETFs`,
                        subtitle: "Entire JSE ETF & AMETF universe"
                    };
                }
                const matches = classified.filter(x => x.etf.assetClass === val || x.bucket === val);
                const low = val.toLowerCase();
                let level1 = "equity";
                let level1Label = "Equity";
                let group = "Equity Markets";
                let geoLabel = "South Africa";
                if (low.includes("global") || low.includes("offshore") || low.includes("international")) {
                    level1 = "equity";
                    level1Label = "Equity";
                    group = "Global & Offshore";
                    geoLabel = "Global / Offshore";
                } else if (low.includes("fixed") || low.includes("bond") || low.includes("cash") || low.includes("income")) {
                    level1 = "income";
                    level1Label = "Fixed Income & Cash";
                    group = "Fixed Income & Cash";
                    geoLabel = "South Africa & Global";
                } else if (low.includes("real estate") || low.includes("property") || low.includes("reit")) {
                    level1 = "alternatives";
                    level1Label = "Property & Real Assets";
                    group = "Property & Real Assets";
                    geoLabel = "SA & Global REITs";
                } else if (low.includes("commodit") || low.includes("gold") || low.includes("metal")) {
                    level1 = "alternatives";
                    level1Label = "Property & Real Assets";
                    group = "Commodities & Metals";
                    geoLabel = "Global Commodities";
                } else if (low.includes("multi")) {
                    level1 = "multi";
                    level1Label = "Multi-Asset";
                    group = "Multi-Asset / Balanced";
                    geoLabel = "Diversified";
                }
                const ametfCount = matches.filter(x => x.tx?.isAmetf).length;
                const avgTer = matches.length > 0
                    ? (matches.reduce((s, x) => s + (Number(x.etf.ter) || 0), 0) / matches.length).toFixed(2)
                    : null;
                return {
                    value: val,
                    label,
                    group,
                    level1,
                    level1Label,
                    level2: geoLabel,
                    count: matches.length,
                    badge: `${matches.length} ETF${matches.length === 1 ? "" : "s"}`,
                    subtitle: [
                        avgTer ? `Avg TER ${avgTer}%` : "",
                        ametfCount > 0 ? `${ametfCount} AMETF` : ""
                    ].filter(Boolean).join(" · ") || geoLabel,
                    keywords: `${val} ${label} ${group} ${geoLabel} ${matches.slice(0, 6).map(m => m.etf.ticker).join(" ")}`
                };
            });
        }
    };
}

/**
 * Builds taxonomy metadata for Geography / Region filter <select>.
 */
export function buildGeographyTaxonomyConfig(etfs = null) {
    const universe = getUniverseEtfs(etfs);
    const classified = universe.map(e => ({ etf: e, tx: classifyEtf(e) }));
    const metaByGeo = {
        south_africa: { level1: "domestic", level1Label: "Domestic SA", group: "South Africa (ZAR Domestic)", level2: "ZAR Exposure", subtitle: "JSE-domiciled domestic equities, bonds, property & cash" },
        global: { level1: "developed", level1Label: "Global Developed", group: "Global & Developed Offshore", level2: "Hard Currency", subtitle: "MSCI World, ACWI & diversified global baskets" },
        usa: { level1: "developed", level1Label: "Global Developed", group: "Global & Developed Offshore", level2: "USD Exposure", subtitle: "S&P 500, Nasdaq-100 & US equity trackers" },
        europe: { level1: "developed", level1Label: "Global Developed", group: "Global & Developed Offshore", level2: "EUR / GBP", subtitle: "Euro Stoxx 50, FTSE 100 & developed Europe" },
        emerging_markets: { level1: "regional", level1Label: "Emerging & Regional", group: "Emerging & Regional Markets", level2: "EM Basket", subtitle: "MSCI Emerging Markets & developing economies" },
        asia_pacific: { level1: "regional", level1Label: "Emerging & Regional", group: "Emerging & Regional Markets", level2: "Asia / China / Japan", subtitle: "China, Japan, India & Asia-Pacific exposures" },
        africa_ex_sa: { level1: "regional", level1Label: "Emerging & Regional", group: "Emerging & Regional Markets", level2: "Pan-Africa", subtitle: "Africa ex-South Africa growth markets" }
    };

    return {
        placeholder: "Search region (South Africa, Global, US, Europe, Emerging, Asia)...",
        ariaLabel: "Filter by Geography & Region Taxonomy",
        buildItems(selectEl) {
            return Array.from(selectEl.options || []).map(opt => {
                const val = opt.value;
                const label = opt.textContent.trim();
                if (val === "all" || val === "") {
                    return {
                        value: val,
                        label: label || "All Regions",
                        isSpecial: true,
                        group: "All Geographies",
                        level1: "all",
                        level1Label: "All",
                        level2: "All",
                        count: universe.length,
                        badge: `${universe.length} ETFs`,
                        subtitle: "Domestic SA + all offshore & global markets"
                    };
                }
                const matches = classified.filter(x => x.tx?.geography?.id === val);
                const meta = metaByGeo[val] || {
                    level1: "other",
                    level1Label: "Other",
                    group: "Regional Markets",
                    level2: label,
                    subtitle: `${label} market exposure`
                };
                return {
                    value: val,
                    label,
                    group: meta.group,
                    level1: meta.level1,
                    level1Label: meta.level1Label,
                    level2: meta.level2,
                    count: matches.length,
                    badge: `${matches.length} ETF${matches.length === 1 ? "" : "s"}`,
                    subtitle: matches.length > 0
                        ? `${meta.subtitle} · ${matches.slice(0, 3).map(m => m.etf.ticker).join(", ")}`
                        : meta.subtitle,
                    keywords: `${val} ${label} ${meta.group} ${meta.level2} ${meta.subtitle} ${matches.slice(0, 6).map(m => m.etf.ticker).join(" ")}`
                };
            });
        }
    };
}

/**
 * Builds taxonomy metadata for Vehicle (ETF / AMETF) & Strategy filter <select>.
 */
export function buildVehicleStrategyTaxonomyConfig(etfs = null) {
    const universe = getUniverseEtfs(etfs);
    const classified = universe.map(e => ({ etf: e, tx: classifyEtf(e) }));
    const metaByVal = {
        "inst:ETF": { level1: "vehicle", level1Label: "Vehicle Type", group: "Investment Vehicle", level2: "Conventional ETF", subtitle: "Rules-based exchange-traded index funds" },
        "inst:AMETF": { level1: "vehicle", level1Label: "Vehicle Type", group: "Investment Vehicle", level2: "Active AMETF", subtitle: "Actively managed JSE-listed ETFs with discretionary mandates" },
        "strat:passive": { level1: "strategy", level1Label: "Mandate Strategy", group: "Index & Factor Strategy", level2: "Passive Index", subtitle: "Market-cap or benchmark-tracking index replication" },
        "strat:active_ametf": { level1: "strategy", level1Label: "Mandate Strategy", group: "Index & Factor Strategy", level2: "Active AMETF", subtitle: "Discretionary alpha-seeking active portfolio management" },
        "strat:smart_beta": { level1: "strategy", level1Label: "Mandate Strategy", group: "Index & Factor Strategy", level2: "Smart Beta", subtitle: "Quality, value, momentum, equal-weight & multi-factor tilts" },
        "strat:thematic": { level1: "strategy", level1Label: "Mandate Strategy", group: "Index & Factor Strategy", level2: "Thematic", subtitle: "Technology, 4IR, healthcare & structural megatrends" },
        "strat:dividend_focused": { level1: "strategy", level1Label: "Mandate Strategy", group: "Index & Factor Strategy", level2: "Income / Yield", subtitle: "High dividend yield & income-distributing screens" }
    };

    return {
        placeholder: "Search vehicle or strategy (ETF, AMETF, Passive, Smart Beta, Dividend)...",
        ariaLabel: "Filter by Vehicle and Strategy Taxonomy",
        buildItems(selectEl) {
            return Array.from(selectEl.options || []).map(opt => {
                const val = opt.value;
                const label = opt.textContent.trim();
                if (val === "all" || val === "") {
                    const etfCnt = classified.filter(x => x.tx && !x.tx.isAmetf).length;
                    const amCnt = classified.filter(x => x.tx && x.tx.isAmetf).length;
                    return {
                        value: val,
                        label: label || "All Vehicles & Strategies",
                        isSpecial: true,
                        group: "All Vehicles & Strategies",
                        level1: "all",
                        level1Label: "All",
                        level2: "All",
                        count: universe.length,
                        badge: `${etfCnt} ETF · ${amCnt} AMETF`,
                        subtitle: "Includes both conventional index ETFs and active AMETFs"
                    };
                }
                let matches = [];
                if (val.startsWith("inst:")) {
                    const inst = val.slice(5);
                    matches = classified.filter(x => x.tx?.instrumentType === inst);
                } else if (val.startsWith("strat:")) {
                    const strat = val.slice(6);
                    matches = classified.filter(x => x.tx?.strategy?.id === strat);
                }
                const meta = metaByVal[val] || {
                    level1: "strategy",
                    level1Label: "Strategy",
                    group: "Strategy",
                    level2: label,
                    subtitle: label
                };
                return {
                    value: val,
                    label,
                    group: meta.group,
                    level1: meta.level1,
                    level1Label: meta.level1Label,
                    level2: meta.level2,
                    count: matches.length,
                    badge: `${matches.length} ETF${matches.length === 1 ? "" : "s"}`,
                    subtitle: meta.subtitle,
                    keywords: `${val} ${label} ${meta.group} ${meta.level2} ${meta.subtitle}`
                };
            });
        }
    };
}

/**
 * Builds taxonomy metadata for Risk Level filter <select>.
 */
export function buildRiskTaxonomyConfig(etfs = null) {
    const universe = getUniverseEtfs(etfs);
    const metaByRisk = {
        Low: {
            level1: "defensive",
            level1Label: "Defensive",
            group: "Capital Preservation",
            level2: "Bonds & Cash",
            subtitle: "Lower drawdown · Bonds, money market & defensive income"
        },
        Medium: {
            level1: "balanced",
            level1Label: "Balanced",
            group: "Core Growth & Income",
            level2: "Diversified Core",
            subtitle: "Moderate volatility · Broad equity, balanced & multi-asset"
        },
        High: {
            level1: "growth",
            level1Label: "Growth / High Beta",
            group: "High-Conviction Equity & Commodities",
            level2: "Equity & Commodities",
            subtitle: "Higher volatility · Offshore, thematic, small-cap & metals"
        }
    };
    return {
        placeholder: "Search risk tier (Low, Medium, High, Defensive)...",
        ariaLabel: "Filter by Risk Level Taxonomy",
        buildItems(selectEl) {
            return Array.from(selectEl.options || []).map(opt => {
                const val = opt.value;
                const label = opt.textContent.trim();
                if (val === "all" || val === "") {
                    return {
                        value: val,
                        label: label || "All Risk Levels",
                        isSpecial: true,
                        group: "All Risk Tiers",
                        level1: "all",
                        level1Label: "All",
                        level2: "All",
                        count: universe.length,
                        badge: `${universe.length} ETFs`,
                        subtitle: "Show Low, Medium, and High risk funds"
                    };
                }
                const matches = universe.filter(e => String(e.risk || "") === val);
                const meta = metaByRisk[val] || {
                    level1: "other",
                    level1Label: "Other",
                    group: "Risk Profile",
                    level2: val,
                    subtitle: `${val} volatility profile`
                };
                return {
                    value: val,
                    label,
                    group: meta.group,
                    level1: meta.level1,
                    level1Label: meta.level1Label,
                    level2: meta.level2,
                    count: matches.length,
                    badge: `${matches.length} ETF${matches.length === 1 ? "" : "s"}`,
                    subtitle: meta.subtitle,
                    keywords: `${val} ${label} ${meta.group} ${meta.subtitle}`
                };
            });
        }
    };
}

/**
 * Builds taxonomy metadata for Fund Issuer filter <select>.
 */
export function buildIssuerTaxonomyConfig(etfs = null) {
    const universe = getUniverseEtfs(etfs);
    return {
        placeholder: "Search issuer (Satrix, Sygnia, 10X, 1nvest, FNB, AMETF)...",
        ariaLabel: "Filter by Fund Issuer Taxonomy",
        buildItems(selectEl) {
            return Array.from(selectEl.options || []).map(opt => {
                const val = opt.value;
                const label = opt.textContent.trim();
                if (val === "all" || val === "") {
                    return {
                        value: val,
                        label: label || "All Issuers",
                        isSpecial: true,
                        group: "All Issuers",
                        level1: "all",
                        level1Label: "All",
                        level2: "All",
                        count: universe.length,
                        badge: `${universe.length} ETFs`,
                        subtitle: "All JSE-listed ETF & AMETF providers"
                    };
                }
                const matches = universe.filter(e => String(e.issuer || "") === val);
                const tier = getIssuerTier(val, matches);
                const ametfCount = matches.filter(e => classifyEtf(e)?.isAmetf).length;
                const dominantClass = (() => {
                    const counts = new Map();
                    matches.forEach(e => {
                        const b = normalizeAssetBucket(e);
                        counts.set(b, (counts.get(b) || 0) + 1);
                    });
                    const sorted = Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
                    return sorted[0]?.[0] || "Multi-Asset";
                })();
                const level1 = tier === "Core SA ETF Issuers"
                    ? "core_sa"
                    : (tier === "Active AMETF & Specialist" ? "active_ametf" : (tier === "Commodity & Specialist" ? "specialist" : "other"));
                return {
                    value: val,
                    label,
                    group: tier,
                    level1,
                    level1Label: tier === "Core SA ETF Issuers" ? "Core Passive" : (tier === "Active AMETF & Specialist" ? "Active / AMETF" : "Specialist / Other"),
                    level2: dominantClass,
                    count: matches.length,
                    badge: ametfCount > 0 ? `${matches.length} (${ametfCount} AMETF)` : `${matches.length} ETF${matches.length === 1 ? "" : "s"}`,
                    subtitle: matches.length > 0
                        ? `Primary: ${dominantClass} · ${matches.slice(0, 3).map(e => e.ticker).join(", ")}`
                        : "Issuer filter",
                    keywords: `${val} ${label} ${tier} ${dominantClass} ${ametfCount > 0 ? "ametf active" : "passive"} ${matches.slice(0, 8).map(e => e.ticker).join(" ")}`
                };
            });
        }
    };
}

/**
 * Builds taxonomy metadata for Sort By <select>.
 */
export function buildSortTaxonomyConfig() {
    return {
        placeholder: "Search sort metric (Quality, TER, Yield, 1-Year, Volume)...",
        ariaLabel: "Sort ETFs by Metric Taxonomy",
        buildItems(selectEl) {
            return Array.from(selectEl.options || []).map(opt => {
                const val = opt.value;
                const label = opt.textContent.trim();
                const low = `${val} ${label}`.toLowerCase();
                let level1 = "identity";
                let level1Label = "Identity & Liquidity";
                let group = "Identity & Liquidity";
                let badge = "Sort";
                if (low.includes("quality") || low.includes("score")) {
                    level1 = "quality";
                    level1Label = "Quality Score";
                    group = "Quantitative Quality Score";
                    badge = "5-Pillar";
                } else if (low.includes("r30") || low.includes("r90") || low.includes("r180") || low.includes("ytd") || low.includes("r250") || low.includes("return") || low.includes("1-month") || low.includes("1-year")) {
                    level1 = "returns";
                    level1Label = "Returns";
                    group = "Historical Trailing Returns";
                    badge = val.endsWith("-desc") ? "High → Low" : "Low → High";
                } else if (low.includes("ter") || low.includes("yield") || low.includes("dividend") || low.includes("cost")) {
                    level1 = "cost_income";
                    level1Label = "Cost & Yield";
                    group = "Cost Efficiency & Income";
                    badge = low.includes("ter") ? "Fee" : "Yield";
                } else {
                    badge = low.includes("vol") ? "Liquidity" : "A–Z";
                }
                return {
                    value: val,
                    label,
                    group,
                    level1,
                    level1Label,
                    level2: val.endsWith("-desc") ? "Descending" : (val.endsWith("-asc") ? "Ascending" : "Default"),
                    badge,
                    subtitle: group,
                    keywords: `${val} ${label} ${group}`
                };
            });
        }
    };
}

/**
 * Builds taxonomy metadata for Screener Quality Tier filter <select> with live scoped counts.
 */
export function buildQualityTierTaxonomyConfig(etfs = null, tierCounts = null) {
    const universe = getUniverseEtfs(etfs);
    return {
        placeholder: "Search quality tier...",
        ariaLabel: "Filter by Quality Tier",
        disabledHint: "Select Asset Class first",
        buildItems(selectEl) {
            return Array.from(selectEl.options || []).map(opt => {
                const val = opt.value;
                const label = opt.textContent.trim();
                if (val === "all" || val === "") {
                    return {
                        value: val,
                        label: label || "All Quality Tiers",
                        isSpecial: true,
                        group: "All Tiers",
                        level1: "all",
                        level1Label: "All",
                        level2: "All",
                        count: universe.length,
                        badge: `${universe.length} ETFs`
                    };
                }
                const cnt = tierCounts && tierCounts[val] != null ? tierCounts[val] : null;
                return {
                    value: val,
                    label,
                    group: "Quality Tiers",
                    level1: "tier",
                    level1Label: "Tiers",
                    level2: "All",
                    count: cnt ?? 0,
                    badge: cnt != null ? `${cnt} ETF${cnt === 1 ? "" : "s"}` : ""
                };
            });
        }
    };
}

/**
 * Builds taxonomy metadata for Screener Regulation 28 filter <select> with live scoped counts.
 */
export function buildReg28TaxonomyConfig(etfs = null) {
    const universe = getUniverseEtfs(etfs);
    const isForeignEtf = (e) => {
        const ac = String(e?.assetClass || "").toLowerCase();
        const tk = String(e?.ticker || "").toUpperCase();
        return ac.includes("global") || tk.includes("500") || tk.includes("WDM") || tk.includes("4IR") || tk.includes("EM") || tk.includes("WORLD");
    };
    const foreignCnt = universe.filter(isForeignEtf).length;
    const domesticCnt = universe.length - foreignCnt;
    return {
        placeholder: "Search Regulation 28 status...",
        ariaLabel: "Filter by Regulation 28 Status",
        disabledHint: "Select Asset Class first",
        buildItems(selectEl) {
            return Array.from(selectEl.options || []).map(opt => {
                const val = opt.value;
                const label = opt.textContent.trim();
                if (val === "all" || val === "") {
                    return {
                        value: val,
                        label: label || "All Regulations",
                        isSpecial: true,
                        group: "All Regulations",
                        level1: "all",
                        level1Label: "All",
                        level2: "All",
                        count: universe.length,
                        badge: `${universe.length} ETFs`
                    };
                }
                const cnt = val === "foreign" ? foreignCnt : domesticCnt;
                return {
                    value: val,
                    label,
                    group: "Regulation 28 Classification",
                    level1: "reg28",
                    level1Label: "Reg 28",
                    level2: "All",
                    count: cnt,
                    badge: `${cnt} ETF${cnt === 1 ? "" : "s"}`
                };
            });
        }
    };
}

/**
 * Builds taxonomy metadata for Quality Tier / Reg 28 / generic grouped filter <select>.
 */
export function buildGenericFacetTaxonomyConfig(placeholder = "Filter options...", ariaLabel = "Select option") {
    return {
        placeholder,
        ariaLabel,
        buildItems(selectEl) {
            return Array.from(selectEl.options || []).map(opt => {
                const val = opt.value;
                const label = opt.textContent.trim();
                const optgroup = opt.parentElement && opt.parentElement.tagName === "OPTGROUP"
                    ? opt.parentElement.label
                    : "";
                const isSpecial = val === "all" || val === "";
                return {
                    value: val,
                    label,
                    isSpecial,
                    group: optgroup || (isSpecial ? "Default" : "Available Options"),
                    level1: isSpecial ? "all" : (optgroup || "options"),
                    level1Label: optgroup || "Options",
                    level2: "All",
                    badge: isSpecial ? "All" : "",
                    subtitle: optgroup || "",
                    keywords: `${val} ${label} ${optgroup}`
                };
            });
        }
    };
}

/**
 * Exact vanilla-JS equivalent of `TickerTaxonomyPicker.tsx` from `jse_ai_agents`:
 * Level 1: All / ETF / AMETF / SA Equity / Global Equity / Fixed Income / Property / Commodities
 * Level 2: Wrapped Geography chips with live counts
 * List: Grouped by Asset Class with Ticker, Fund Name, Price/TER, and ETF/AMETF badge.
 */
export function buildEtfTickerTaxonomyConfig(etfs = null) {
    const universe = getUniverseEtfs(etfs);
    const byTicker = new Map(universe.map(e => [String(e.ticker || "").toUpperCase(), e]));

    return {
        placeholder: "Search JSE ETF ticker, fund name, issuer, or region (e.g. STX40, SYG500, Gold)...",
        ariaLabel: "Select JSE ETF using Taxonomy",
        isTickerPicker: true,
        buildItems(selectEl) {
            return Array.from(selectEl.options || []).map(opt => {
                const rawVal = opt.value;
                const label = opt.textContent.trim();
                if (!rawVal || rawVal === "all") {
                    return {
                        value: rawVal,
                        label: label || "Select JSE ETF...",
                        isSpecial: true,
                        group: "All ETFs",
                        level1: "all",
                        level1Label: "All",
                        level2: "All",
                        badge: `${universe.length}`,
                        subtitle: "Browse full JSE ETF & AMETF taxonomy"
                    };
                }
                const tk = String(rawVal).toUpperCase().replace(/\.JO$/, "");
                const etf = byTicker.get(tk) || null;
                const tx = etf ? classifyEtf(etf) : null;
                const bucket = etf ? normalizeAssetBucket(etf) : "SA Equity";
                const geoLabel = tx?.geography ? `${tx.geography.flag} ${tx.geography.label}` : "🇿🇦 South Africa";
                const instType = tx?.instrumentType || "ETF";
                const priceNum = Number(etf?.price);
                const priceStr = Number.isFinite(priceNum) && priceNum > 0 ? `R${priceNum.toFixed(2)}` : "";
                const terStr = etf && etf.ter != null ? `TER ${Number(etf.ter).toFixed(2)}%` : "";
                return {
                    value: rawVal,
                    ticker: tk,
                    label: etf?.name || label,
                    triggerLabel: etf ? `${tk} · ${etf.name}` : label,
                    group: bucket,
                    level1: bucket,
                    level1Label: bucket,
                    extraLevel1Tags: [instType], // allows Level 1 tab for ETF vs AMETF too
                    level2: geoLabel,
                    badge: instType,
                    priceStr,
                    subtitle: [etf?.issuer, terStr, tx?.strategy?.label].filter(Boolean).join(" · "),
                    keywords: `${tk} ${etf?.name || label} ${etf?.issuer || ""} ${bucket} ${geoLabel} ${instType} ${tx?.strategy?.label || ""} ${tx?.purpose?.label || ""}`
                };
            });
        }
    };
}

// ─── CORE POPOVER ENGINE ─────────────────────────────────────────────────────

export function closeActiveTaxonomyPicker() {
    if (_activeOpenPicker) {
        _activeOpenPicker.close();
    }
}

/**
 * Enhances a native <select> element with the 2-level Taxonomy Popover Picker.
 * Safe to call repeatedly on the same <select> (will update config & refresh trigger).
 */
export function enhanceSelectWithTaxonomyPicker(selectEl, config = {}) {
    if (typeof document === "undefined" || !selectEl || selectEl.tagName !== "SELECT") return null;

    const existing = _pickerRegistry.get(selectEl);
    if (existing) {
        existing.updateConfig(config);
        existing.syncTrigger();
        return existing;
    }

    // Wrap / anchor trigger directly after the visually hidden native <select>
    selectEl.classList.add("tp-native-select-hidden");
    selectEl.setAttribute("tabindex", "-1");
    selectEl.setAttribute("aria-hidden", "true");

    const trigger = document.createElement("button");
    trigger.type = "button";
    trigger.className = `tp-trigger ${config.compact ? "tp-trigger-compact" : ""}`.trim();
    trigger.setAttribute("aria-haspopup", "listbox");
    trigger.setAttribute("aria-expanded", "false");
    trigger.setAttribute("aria-label", config.ariaLabel || selectEl.getAttribute("aria-label") || "Select option");
    if (selectEl.id) {
        trigger.dataset.tpFor = selectEl.id;
    }

    selectEl.insertAdjacentElement("afterend", trigger);

    let currentConfig = { ...config };
    let isOpen = false;
    let popoverEl = null;
    let query = "";
    let level1Filter = "all";
    let level2Filter = "All";
    let highlightIdx = 0;

    function getAllItems() {
        if (typeof currentConfig.buildItems === "function") {
            return currentConfig.buildItems(selectEl) || [];
        }
        return buildGenericFacetTaxonomyConfig(currentConfig.placeholder, currentConfig.ariaLabel).buildItems(selectEl);
    }

    function syncTrigger() {
        const items = getAllItems();
        const currentVal = selectEl.value;
        const isDisabled = Boolean(selectEl.disabled);
        const selected = items.find(it => String(it.value) === String(currentVal)) || items[0] || null;
        const selectedText = selected
            ? (selected.triggerLabel || selected.label)
            : (selectEl.options?.[selectEl.selectedIndex]?.textContent?.trim() || currentConfig.placeholder || "Select...");
        const badgeText = isDisabled
            ? (currentConfig.disabledHint || "Select Asset Class")
            : (selected && selected.badge ? selected.badge : "");
        const isFiltered = !isDisabled && selected && !selected.isSpecial && String(selected.value) !== "all" && String(selected.value) !== "";

        trigger.disabled = isDisabled;
        trigger.classList.toggle("is-disabled", isDisabled);
        trigger.classList.toggle("tp-trigger-active", Boolean(isFiltered));
        trigger.setAttribute("aria-disabled", isDisabled ? "true" : "false");
        trigger.title = isDisabled ? (currentConfig.disabledHint || "Select an Asset Class first to filter by this option") : "";
        if (isDisabled && isOpen) close();

        trigger.innerHTML = `
            <span class="tp-trigger-main">
                ${selected?.ticker && !isDisabled ? `<span class="tp-trigger-ticker">${esc(selected.ticker)}</span>` : ""}
                <span class="tp-trigger-label">${esc(selected?.ticker && !isDisabled ? selected.label : selectedText)}</span>
            </span>
            <span class="tp-trigger-right">
                ${badgeText ? `<span class="tp-trigger-badge ${isDisabled ? "tp-trigger-badge-disabled" : ""}">${esc(badgeText)}</span>` : ""}
                <svg class="tp-chevron" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"></polyline></svg>
            </span>
        `;
    }

    function resolveMode(items) {
        if (currentConfig.isTickerPicker) return "taxonomy";
        if (currentConfig.mode) return currentConfig.mode;
        const regCount = items.filter(i => !i.isSpecial).length;
        if (regCount <= 10) return "simple";
        return "searchable";
    }

    function positionPopover(mode = "simple") {
        if (!popoverEl || !trigger) return;
        const rect = trigger.getBoundingClientRect();
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const mainEl = trigger.closest("main") || document.querySelector("main") || document.querySelector(".main-content");
        const mainRect = mainEl ? mainEl.getBoundingClientRect() : null;
        const minLeft = mainRect && mainRect.left > 0 && vw >= 768 ? Math.max(12, mainRect.left + 8) : 12;
        const maxRight = vw - 12;
        const availW = Math.max(240, maxRight - minLeft);

        const desiredW = mode === "taxonomy"
            ? 500
            : (mode === "searchable" ? Math.max(rect.width, 320) : Math.max(rect.width, 260));
        const maxCapW = mode === "taxonomy" ? 520 : (mode === "searchable" ? 390 : 340);
        const width = Math.min(Math.max(rect.width, Math.min(desiredW, maxCapW)), availW);

        let left = rect.left;
        if (left < minLeft) left = minLeft;
        if (left + width > maxRight) left = Math.max(minLeft, maxRight - width);

        const spaceBelow = vh - rect.bottom - 12;
        const spaceAbove = rect.top - 12;
        const minBelowThreshold = mode === "simple" ? 190 : 250;
        const openUpward = spaceBelow < minBelowThreshold && spaceAbove > spaceBelow;

        popoverEl.style.position = "fixed";
        popoverEl.style.left = `${Math.round(left)}px`;
        popoverEl.style.width = `${Math.round(width)}px`;
        popoverEl.style.zIndex = "10050";

        if (openUpward) {
            const availH = Math.max(200, Math.min(460, spaceAbove));
            popoverEl.style.top = "auto";
            popoverEl.style.bottom = `${Math.round(vh - rect.top + 5)}px`;
            popoverEl.style.maxHeight = `${Math.round(availH)}px`;
        } else {
            const availH = Math.max(200, Math.min(480, spaceBelow));
            popoverEl.style.bottom = "auto";
            popoverEl.style.top = `${Math.round(rect.bottom + 5)}px`;
            popoverEl.style.maxHeight = `${Math.round(availH)}px`;
        }
    }

    function computeFilteredState(items) {
        const specialItem = items.find(i => i.isSpecial) || null;
        const regularItems = items.filter(i => !i.isSpecial);

        // Level 1 taxonomy tabs with counts
        const l1Map = new Map();
        l1Map.set("all", { key: "all", label: "All", count: regularItems.length });
        if (currentConfig.isTickerPicker) {
            const etfCount = regularItems.filter(i => i.extraLevel1Tags?.includes("ETF")).length;
            const ametfCount = regularItems.filter(i => i.extraLevel1Tags?.includes("AMETF")).length;
            if (etfCount > 0) l1Map.set("ETF", { key: "ETF", label: "ETF", count: etfCount });
            if (ametfCount > 0) l1Map.set("AMETF", { key: "AMETF", label: "AMETF", count: ametfCount });
        }
        regularItems.forEach(item => {
            const key = item.level1 || "other";
            const lbl = item.level1Label || key;
            if (!l1Map.has(key)) l1Map.set(key, { key, label: lbl, count: 0 });
            l1Map.get(key).count++;
        });
        const l1Tabs = Array.from(l1Map.values()).filter(t => t.key === "all" || t.count > 0);

        // Level 1 pool
        const l1Pool = level1Filter === "all"
            ? regularItems
            : regularItems.filter(i => i.level1 === level1Filter || (Array.isArray(i.extraLevel1Tags) && i.extraLevel1Tags.includes(level1Filter)));

        // Level 2 chips (wrapped & fully visible, sorted by count desc)
        const l2Map = new Map();
        l1Pool.forEach(item => {
            const l2 = item.level2 || "";
            if (!l2 || l2 === "All") return;
            l2Map.set(l2, (l2Map.get(l2) || 0) + 1);
        });
        const l2Chips = Array.from(l2Map.entries())
            .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
            .map(([name, count]) => ({ name, count }));

        if (level2Filter !== "All" && !l2Chips.some(c => c.name === level2Filter)) {
            level2Filter = "All";
        }

        let pool = l1Pool;
        if (level2Filter !== "All") {
            pool = pool.filter(i => i.level2 === level2Filter);
        }

        const q = query.trim().toLowerCase();
        let visibleItems = pool;
        let broadened = false;

        if (q) {
            const scoreList = (src) => {
                const scored = [];
                for (const it of src) {
                    const tk = String(it.ticker || "").toLowerCase();
                    const lb = String(it.label || "").toLowerCase();
                    const kw = String(it.keywords || "").toLowerCase();
                    let rank = 999;
                    if (tk && tk === q) rank = 0;
                    else if (tk && tk.startsWith(q)) rank = 1;
                    else if (lb.startsWith(q)) rank = 2;
                    else if (tk && tk.includes(q)) rank = 3;
                    else if (lb.includes(q)) rank = 4;
                    else if (kw.includes(q)) rank = 5;
                    if (rank < 999) scored.push({ it, rank });
                }
                scored.sort((a, b) => a.rank - b.rank || String(a.it.label).localeCompare(String(b.it.label)));
                return scored.map(s => s.it);
            };
            const scoped = scoreList(pool);
            if (scoped.length > 0 || (level1Filter === "all" && level2Filter === "All")) {
                visibleItems = scoped;
            } else {
                visibleItems = scoreList(regularItems);
                broadened = true;
            }
        }

        // Group visible items
        let sections = [];
        if (q) {
            sections = [{
                group: broadened ? `All matches (${visibleItems.length})` : `Search results (${visibleItems.length})`,
                items: visibleItems.slice(0, 80)
            }];
        } else {
            const gMap = new Map();
            visibleItems.forEach(it => {
                const grp = it.group || "Options";
                if (!gMap.has(grp)) gMap.set(grp, []);
                gMap.get(grp).push(it);
            });
            sections = Array.from(gMap.entries()).map(([group, list]) => ({ group, items: list }));
        }

        const flat = [];
        sections.forEach(s => s.items.forEach(i => flat.push(i)));

        return { specialItem, regularItems, l1Tabs, l1Pool, l2Chips, sections, flat, broadened };
    }

    function selectValue(val) {
        selectEl.value = val;
        syncTrigger();
        close();
        selectEl.dispatchEvent(new Event("change", { bubbles: true }));
    }

    function paintPopover() {
        if (!popoverEl) return;
        const items = getAllItems();
        const mode = resolveMode(items);
        const curVal = String(selectEl.value);
        const stateObj = computeFilteredState(items);
        if (highlightIdx >= stateObj.flat.length) highlightIdx = 0;

        popoverEl.classList.toggle("tp-popover-simple", mode === "simple");
        positionPopover(mode);

        const showSearch = mode !== "simple";
        const showL1 = mode !== "simple" && stateObj.l1Tabs.length > 2;
        const showL2 = mode === "taxonomy" && stateObj.l2Chips.length > 1;
        const showFooter = mode !== "simple";
        const showGroupHeaders = mode === "taxonomy"
            || (stateObj.sections.length > 1 && stateObj.sections.some(s => s.items.length > 1));

        const listHtml = stateObj.flat.length === 0
            ? `<div class="tp-empty">
                    <div>No options matched &ldquo;${esc(query)}&rdquo;.</div>
                    ${(level1Filter !== "all" || level2Filter !== "All") ? `<button type="button" class="tp-reset-scope-btn" data-tp-reset-scope="1">Show all ${stateObj.regularItems.length} options</button>` : ""}
               </div>`
            : stateObj.sections.map(sec => `
                <div class="tp-section">
                    ${showGroupHeaders ? `
                        <div class="tp-section-head">
                            <span>${esc(sec.group)}</span>
                            <span class="tp-section-count">${sec.items.length}</span>
                        </div>
                    ` : ""}
                    ${sec.items.map(item => {
                        const idx = stateObj.flat.indexOf(item);
                        const isSel = String(item.value) === curVal;
                        const isHi = idx === highlightIdx;
                        return `
                            <button type="button"
                                    role="option"
                                    aria-selected="${isSel ? "true" : "false"}"
                                    class="tp-option ${isSel ? "is-selected" : ""} ${isHi ? "is-hi" : ""}"
                                    data-tp-val="${esc(item.value)}"
                                    data-tp-idx="${idx}">
                                <div class="tp-opt-left">
                                    ${item.ticker ? `<span class="tp-opt-ticker">${esc(item.ticker)}</span>` : ""}
                                    <div class="tp-opt-text">
                                        <div class="tp-opt-label">${esc(item.label)}</div>
                                        ${mode !== "simple" && item.subtitle ? `<div class="tp-opt-sub">${esc(item.subtitle)}</div>` : ""}
                                    </div>
                                </div>
                                <div class="tp-opt-right">
                                    ${item.priceStr ? `<span class="tp-opt-price">${esc(item.priceStr)}</span>` : ""}
                                    ${item.badge ? `<span class="tp-opt-badge">${esc(item.badge)}</span>` : ""}
                                    ${isSel ? `<span class="tp-opt-check">✓</span>` : ""}
                                </div>
                            </button>
                        `;
                    }).join("")}
                </div>
            `).join("");

        popoverEl.innerHTML = `
            ${(showSearch || showL1 || showL2) ? `
                <div class="tp-pop-head">
                    ${showSearch ? `
                        <div class="tp-search-wrap">
                            <svg class="tp-search-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
                            <input type="text" class="tp-search-input" value="${esc(query)}" placeholder="${esc(currentConfig.placeholder || "Search...")}" autocomplete="off" spellcheck="false" />
                            ${query ? `<button type="button" class="tp-search-clear" aria-label="Clear search">&times;</button>` : ""}
                        </div>
                    ` : ""}
                    ${showL1 ? `
                        <div class="tp-l1-tabs" role="tablist">
                            ${stateObj.l1Tabs.map(t => `
                                <button type="button" class="tp-l1-tab ${level1Filter === t.key ? "active" : ""}" data-tp-l1="${esc(t.key)}">
                                    ${esc(t.label)} <span class="tp-tab-cnt">(${t.count})</span>
                                </button>
                            `).join("")}
                        </div>
                    ` : ""}
                    ${showL2 ? `
                        <div class="tp-l2-chips">
                            <button type="button" class="tp-l2-chip ${level2Filter === "All" ? "active" : ""}" data-tp-l2="All">All (${stateObj.l1Pool.length})</button>
                            ${stateObj.l2Chips.map(c => `
                                <button type="button" class="tp-l2-chip ${level2Filter === c.name ? "active" : ""}" data-tp-l2="${esc(c.name)}">${esc(c.name)} (${c.count})</button>
                            `).join("")}
                        </div>
                    ` : ""}
                </div>
            ` : ""}
            ${stateObj.specialItem && !query.trim() ? `
                <button type="button" class="tp-special-opt ${String(stateObj.specialItem.value) === curVal ? "is-selected" : ""}" data-tp-val="${esc(stateObj.specialItem.value)}">
                    <div>
                        <div class="tp-opt-label">${esc(stateObj.specialItem.label)}</div>
                    </div>
                    <div class="tp-opt-right">
                        ${stateObj.specialItem.badge ? `<span class="tp-opt-badge">${esc(stateObj.specialItem.badge)}</span>` : ""}
                        ${String(stateObj.specialItem.value) === curVal ? `<span class="tp-opt-check">✓</span>` : ""}
                    </div>
                </button>
            ` : ""}
            <div class="tp-listbox" role="listbox">${listHtml}</div>
            ${showFooter ? `
                <div class="tp-pop-foot">
                    <span>${stateObj.flat.length} of ${stateObj.regularItems.length} options</span>
                    <span>↑↓ navigate · Enter select · Esc close</span>
                </div>
            ` : ""}
        `;

        const searchInp = popoverEl.querySelector(".tp-search-input");
        if (searchInp) {
            searchInp.addEventListener("input", (e) => {
                query = e.target.value;
                highlightIdx = 0;
                const pos = e.target.selectionStart || query.length;
                paintPopover();
                const nextInp = popoverEl?.querySelector(".tp-search-input");
                if (nextInp) {
                    nextInp.focus();
                    try { nextInp.setSelectionRange(pos, pos); } catch (_) {}
                }
            });
            searchInp.addEventListener("keydown", (e) => {
                if (e.key === "ArrowDown") {
                    e.preventDefault();
                    if (stateObj.flat.length > 0) {
                        highlightIdx = (highlightIdx + 1) % stateObj.flat.length;
                        paintPopover();
                        popoverEl?.querySelector(".tp-option.is-hi")?.scrollIntoView({ block: "nearest" });
                        popoverEl?.querySelector(".tp-search-input")?.focus();
                    }
                } else if (e.key === "ArrowUp") {
                    e.preventDefault();
                    if (stateObj.flat.length > 0) {
                        highlightIdx = (highlightIdx - 1 + stateObj.flat.length) % stateObj.flat.length;
                        paintPopover();
                        popoverEl?.querySelector(".tp-option.is-hi")?.scrollIntoView({ block: "nearest" });
                        popoverEl?.querySelector(".tp-search-input")?.focus();
                    }
                } else if (e.key === "Enter") {
                    e.preventDefault();
                    const target = stateObj.flat[highlightIdx] || stateObj.flat[0];
                    if (target) selectValue(target.value);
                } else if (e.key === "Escape") {
                    e.preventDefault();
                    close();
                    trigger.focus();
                }
            });
        }

        popoverEl.querySelector(".tp-search-clear")?.addEventListener("click", (e) => {
            e.stopPropagation();
            query = "";
            highlightIdx = 0;
            paintPopover();
            popoverEl?.querySelector(".tp-search-input")?.focus();
        });

        popoverEl.querySelectorAll("[data-tp-l1]").forEach(btn => {
            btn.addEventListener("click", (e) => {
                e.stopPropagation();
                level1Filter = btn.dataset.tpL1 || "all";
                level2Filter = "All";
                highlightIdx = 0;
                paintPopover();
                popoverEl?.querySelector(".tp-search-input")?.focus();
            });
        });

        popoverEl.querySelectorAll("[data-tp-l2]").forEach(btn => {
            btn.addEventListener("click", (e) => {
                e.stopPropagation();
                const next = btn.dataset.tpL2 || "All";
                level2Filter = level2Filter === next ? "All" : next;
                highlightIdx = 0;
                paintPopover();
                popoverEl?.querySelector(".tp-search-input")?.focus();
            });
        });

        popoverEl.querySelector("[data-tp-reset-scope]")?.addEventListener("click", (e) => {
            e.stopPropagation();
            level1Filter = "all";
            level2Filter = "All";
            highlightIdx = 0;
            paintPopover();
        });

        popoverEl.querySelectorAll("[data-tp-val]").forEach(btn => {
            btn.addEventListener("click", (e) => {
                e.stopPropagation();
                selectValue(btn.dataset.tpVal);
            });
        });
    }

    const onDocMouseDown = (e) => {
        if (!isOpen) return;
        if (trigger.contains(e.target) || popoverEl?.contains(e.target)) return;
        close();
    };
    const onDocKeyDown = (e) => {
        if (isOpen && e.key === "Escape") {
            close();
            trigger.focus();
        }
    };
    const onReflow = () => {
        if (isOpen) positionPopover(resolveMode(getAllItems()));
    };

    function open() {
        if (isOpen || selectEl.disabled) return;
        if (_activeOpenPicker && _activeOpenPicker !== api) {
            _activeOpenPicker.close();
        }
        isOpen = true;
        _activeOpenPicker = api;
        query = "";
        level1Filter = "all";
        level2Filter = "All";
        highlightIdx = 0;
        trigger.setAttribute("aria-expanded", "true");
        trigger.classList.add("is-open");

        popoverEl = document.createElement("div");
        popoverEl.className = "tp-popover";
        document.body.appendChild(popoverEl);
        paintPopover();

        document.addEventListener("mousedown", onDocMouseDown);
        document.addEventListener("keydown", onDocKeyDown);
        window.addEventListener("resize", onReflow);
        window.addEventListener("scroll", onReflow, true);

        setTimeout(() => {
            const searchInp = popoverEl?.querySelector(".tp-search-input");
            if (searchInp) searchInp.focus();
            popoverEl?.querySelector(".tp-option.is-selected")?.scrollIntoView({ block: "nearest" });
        }, 10);
    }

    function close() {
        if (!isOpen) return;
        isOpen = false;
        if (_activeOpenPicker === api) _activeOpenPicker = null;
        trigger.setAttribute("aria-expanded", "false");
        trigger.classList.remove("is-open");
        if (popoverEl) {
            popoverEl.remove();
            popoverEl = null;
        }
        document.removeEventListener("mousedown", onDocMouseDown);
        document.removeEventListener("keydown", onDocKeyDown);
        window.removeEventListener("resize", onReflow);
        window.removeEventListener("scroll", onReflow, true);
    }

    trigger.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (isOpen) close();
        else open();
    });

    // Keep trigger in sync if code updates selectEl programmatically, toggles disabled, or repopulates <option>s
    selectEl.addEventListener("change", () => syncTrigger());
    let observer = null;
    if (typeof MutationObserver !== "undefined") {
        observer = new MutationObserver(() => {
            syncTrigger();
            if (isOpen) paintPopover();
        });
        observer.observe(selectEl, { childList: true, subtree: true, attributes: true, attributeFilter: ["disabled"] });
    }

    const api = {
        open,
        close,
        syncTrigger,
        updateConfig(nextCfg) {
            currentConfig = { ...currentConfig, ...nextCfg };
            if (isOpen) paintPopover();
        },
        destroy() {
            close();
            if (observer) observer.disconnect();
            trigger.remove();
            selectEl.classList.remove("tp-native-select-hidden");
            selectEl.removeAttribute("tabindex");
            selectEl.removeAttribute("aria-hidden");
            _pickerRegistry.delete(selectEl);
        }
    };

    _pickerRegistry.set(selectEl, api);
    syncTrigger();
    return api;
}

/**
 * Enhances all primary Explorer, Screener, Builder, Optimizer & Tracker dropdowns
 * with the 2-level Taxonomy Picker system. Safe to call after data hydration / re-renders.
 */
let _lastScopedOptions = {};

export function enhanceWorkspaceTaxonomyDropdowns(etfs = null, options = null) {
    if (typeof document === "undefined") return;
    const universe = getUniverseEtfs(etfs);
    if (options && typeof options === "object") {
        _lastScopedOptions = { ..._lastScopedOptions, ...options };
    }
    const mergedOpts = _lastScopedOptions;

    // Fallback live scoping if called without explicit pools while an Asset Class is selected
    const expClassVal = document.getElementById("class-select")?.value || "all";
    const expFallbackPool = expClassVal !== "all" ? universe.filter(e => e.assetClass === expClassVal) : universe;
    const scrClassVal = document.getElementById("screener-class-select")?.value || "all";
    const scrFallbackPool = scrClassVal !== "all" ? universe.filter(e => e.assetClass === scrClassVal) : universe;

    const explorerGeoPool = Array.isArray(mergedOpts.explorerGeoPool) ? mergedOpts.explorerGeoPool : expFallbackPool;
    const explorerStratPool = Array.isArray(mergedOpts.explorerStratPool) ? mergedOpts.explorerStratPool : explorerGeoPool;
    const explorerRiskPool = Array.isArray(mergedOpts.explorerRiskPool) ? mergedOpts.explorerRiskPool : explorerStratPool;
    const explorerIssuerPool = Array.isArray(mergedOpts.explorerIssuerPool) ? mergedOpts.explorerIssuerPool : explorerRiskPool;
    const screenerScopedPool = Array.isArray(mergedOpts.screenerScopedPool) ? mergedOpts.screenerScopedPool : scrFallbackPool;
    const screenerTierCounts = mergedOpts.screenerTierCounts || null;

    const mount = (id, cfg) => {
        const el = document.getElementById(id);
        if (el && el.tagName === "SELECT") {
            enhanceSelectWithTaxonomyPicker(el, cfg);
        }
    };

    // 1. ETF Explorer & Report Dropdowns (dependent dropdowns receive cascaded scoped ETF pools)
    mount("class-select", buildAssetClassTaxonomyConfig(universe));
    mount("taxonomy-geo-select", { ...buildGeographyTaxonomyConfig(explorerGeoPool), disabledHint: "Select Asset Class" });
    mount("taxonomy-strategy-select", { ...buildVehicleStrategyTaxonomyConfig(explorerStratPool), disabledHint: "Select Asset Class" });
    mount("risk-select", { ...buildRiskTaxonomyConfig(explorerRiskPool), disabledHint: "Select Asset Class" });
    mount("issuer-select", { ...buildIssuerTaxonomyConfig(explorerIssuerPool), disabledHint: "Select Asset Class" });
    mount("sort-select", buildSortTaxonomyConfig());
    mount("pulse-sort-select", { ...buildSortTaxonomyConfig(), compact: true });
    mount("turnover-asset-class-select", { ...buildAssetClassTaxonomyConfig(universe), compact: true });
    mount("top10-asset-class-select", { ...buildAssetClassTaxonomyConfig(universe), compact: true });

    // 2. ETF Screener & Opportunity Scanner Dropdowns (dependent dropdowns scoped to active Asset Class)
    mount("screener-class-select", buildAssetClassTaxonomyConfig(universe));
    mount("screener-issuer-select", { ...buildIssuerTaxonomyConfig(screenerScopedPool), disabledHint: "Select Asset Class" });
    mount("screener-sort-select", buildSortTaxonomyConfig());
    mount("screener-quality-tier-select", buildQualityTierTaxonomyConfig(screenerScopedPool, screenerTierCounts));
    mount("screener-reg28-select", buildReg28TaxonomyConfig(screenerScopedPool));
    mount("sc-f-asset", buildAssetClassTaxonomyConfig(universe));
    mount("sc-f-issuer", buildIssuerTaxonomyConfig(universe));

    // 3. Portfolio Builder, Optimizer & Multi-Model Lab Dropdowns
    mount("builder-issuer-filter", buildIssuerTaxonomyConfig(universe));
    mount("builder-add-select", buildEtfTickerTaxonomyConfig(universe));
    mount("opt-issuer-filter", buildIssuerTaxonomyConfig(universe));
    mount("opt-class-filter", buildAssetClassTaxonomyConfig(universe));
    mount("opt-geo-select", buildGenericFacetTaxonomyConfig("Search geography / region...", "Filter by Geography"));
    mount("opt-add-candidate-select", buildEtfTickerTaxonomyConfig(universe));
    mount("mmopt-add-ticker", buildEtfTickerTaxonomyConfig(universe));

    // 4. Analytics, Compare, Overlap, Research, Stress Lab, Tracker, Dividends & Quant Pickers
    mount("analytics-ticker-select", buildEtfTickerTaxonomyConfig(universe));
    mount("compare-add-select", buildEtfTickerTaxonomyConfig(universe));
    mount("overlap-add-select", buildEtfTickerTaxonomyConfig(universe));
    mount("rd-ticker-select", buildEtfTickerTaxonomyConfig(universe));
    mount("research-ticker-select", buildEtfTickerTaxonomyConfig(universe));
    mount("slab-hypo-add-select", buildEtfTickerTaxonomyConfig(universe));
    mount("divi-fc-add-etf", buildEtfTickerTaxonomyConfig(universe));
    mount("bt-add-asset-select", buildEtfTickerTaxonomyConfig(universe));
    mount("trade-ticker", buildEtfTickerTaxonomyConfig(universe));
    mount("div-form-ticker", buildEtfTickerTaxonomyConfig(universe));
    mount("bl-asset-a", buildEtfTickerTaxonomyConfig(universe));
    mount("bl-asset-b", buildEtfTickerTaxonomyConfig(universe));
    mount("qbl-asset-a", buildEtfTickerTaxonomyConfig(universe));
    mount("qbl-asset-b", buildEtfTickerTaxonomyConfig(universe));
    mount("input-alert-ticker", buildEtfTickerTaxonomyConfig(universe));
    mount("dqc-master-class", { ...buildAssetClassTaxonomyConfig(universe), compact: true });
    mount("dqc-schema-ticker", { ...buildEtfTickerTaxonomyConfig(universe), compact: true });
    mount("hmm-asset-select", buildEtfTickerTaxonomyConfig(universe));
    mount("wl-add-ticker-select", buildEtfTickerTaxonomyConfig(universe));
    mount("hub-inline-add-wl", buildEtfTickerTaxonomyConfig(universe));
}

let _globalTaxonomyObserverStarted = false;
let _globalTaxonomyTimer = null;

/**
 * Starts a lightweight global DOM observer so any dynamically rendered workspace <select>
 * (in Explorer reports, Compare, Scanner, Optimizer, Tracker, etc.) is automatically upgraded
 * to the 2-level Taxonomy Popover Picker.
 */
export function startAutoTaxonomyPickerObserver() {
    if (typeof document === "undefined" || typeof MutationObserver === "undefined" || _globalTaxonomyObserverStarted) return;
    _globalTaxonomyObserverStarted = true;

    const scheduleScan = () => {
        if (_globalTaxonomyTimer) clearTimeout(_globalTaxonomyTimer);
        _globalTaxonomyTimer = setTimeout(() => {
            _globalTaxonomyTimer = null;
            try { enhanceWorkspaceTaxonomyDropdowns(); } catch (_) {}
        }, 80);
    };

    const runInit = () => {
        try { enhanceWorkspaceTaxonomyDropdowns(); } catch (_) {}
        if (document.body) {
            const obs = new MutationObserver((mutations) => {
                for (const m of mutations) {
                    if (m.addedNodes && m.addedNodes.length > 0) {
                        for (const n of m.addedNodes) {
                            if (n.nodeType === 1 && !n.classList?.contains("tp-popover") && !n.classList?.contains("tp-trigger")) {
                                if (n.tagName === "SELECT" || (typeof n.querySelector === "function" && n.querySelector("select"))) {
                                    scheduleScan();
                                    return;
                                }
                            }
                        }
                    }
                }
            });
            obs.observe(document.body, { childList: true, subtree: true });
        }
    };

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", runInit, { once: true });
    } else {
        runInit();
    }
}

if (typeof window !== "undefined") {
    window.enhanceSelectWithTaxonomyPicker = enhanceSelectWithTaxonomyPicker;
    window.enhanceWorkspaceTaxonomyDropdowns = enhanceWorkspaceTaxonomyDropdowns;
    window.startAutoTaxonomyPickerObserver = startAutoTaxonomyPickerObserver;
    startAutoTaxonomyPickerObserver();
}
