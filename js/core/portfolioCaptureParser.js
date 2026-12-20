/**
 * js/core/portfolioCaptureParser.js
 * Pure parsing, normalisation, broker CSV import, SA wrapper blueprints,
 * and SARS TFSA / Regulation 28 compliance helpers for the Portfolio Capture Studio.
 *
 * Designed to be 100% deterministic and Node-testable (zero DOM dependencies).
 */

import { validateClientTfsaContribution, computeClientTfsaCompliance } from "./clientBookEngine.js";

export const SA_PORTFOLIO_BLUEPRINTS = Object.freeze([
    {
        id: "tfsa_global_compounder",
        name: "TFSA Offshore Growth Compounder",
        wrapper: "tfsa",
        badge: "TFSA · 0% CGT & DWT",
        tagline: "Maximise tax-free offshore compounding over 15+ years",
        suggestedAumZar: 46000,
        suggestedFyTfsaZar: 46000,
        allocations: { SYGWD: 55, SYG500: 35, STXEMG: 10 }
    },
    {
        id: "tfsa_tax_shield_income",
        name: "TFSA Dividend & REIT Tax Shield",
        wrapper: "tfsa",
        badge: "TFSA · Tax Shield",
        tagline: "Shield 20% local DWT and marginal REIT/bond interest inside TFSA",
        suggestedAumZar: 46000,
        suggestedFyTfsaZar: 46000,
        allocations: { STXDIV: 40, STXPRO: 30, STXGVI: 30 }
    },
    {
        id: "tfsa_core_balanced",
        name: "TFSA Core SA + Global 50/50",
        wrapper: "tfsa",
        badge: "TFSA · Core Balanced",
        tagline: "Diversified Rand-hedged JSE + MSCI World core for tax-free growth",
        suggestedAumZar: 36000,
        suggestedFyTfsaZar: 36000,
        allocations: { STXWDM: 45, STX40: 35, STXGVI: 10, GLD: 10 }
    },
    {
        id: "std_rand_hedge",
        name: "Discretionary Core Rand Hedge",
        wrapper: "standard",
        badge: "Discretionary · Global",
        tagline: "Offshore-tilted discretionary portfolio with JSE Top 40 & Gold anchor",
        suggestedAumZar: 250000,
        suggestedFyTfsaZar: 0,
        allocations: { STXWDM: 45, SYG500: 25, STX40: 20, GLD: 10 }
    },
    {
        id: "ra_reg28_balanced",
        name: "Regulation 28 Compliant Balanced RA",
        wrapper: "ra_reg28",
        badge: "Reg 28 · <=75% Eq / <=45% Offshore",
        tagline: "Structured within SA Pension Funds Act Reg 28 asset class limits",
        suggestedAumZar: 500000,
        suggestedFyTfsaZar: 0,
        allocations: { STX40: 30, SYGWD: 35, STXGVI: 25, GLD: 10 }
    },
    {
        id: "std_high_yield",
        name: "SA High-Yield Income Ladder",
        wrapper: "standard",
        badge: "Discretionary · Income",
        tagline: "Quarterly & monthly JSE dividend, sovereign bond, and cashflow stack",
        suggestedAumZar: 300000,
        suggestedFyTfsaZar: 0,
        allocations: { STXDIV: 35, STXGVI: 30, STXTRA: 20, STXPRO: 15 }
    }
]);

function normalizeTickerToken(raw) {
    return String(raw || "")
        .trim()
        .toUpperCase()
        .replace(/^JSE[:\s-]+/, "")
        .replace(/\.JO$/i, "")
        .replace(/\.JSE$/i, "")
        .replace(/[^A-Z0-9]/g, "");
}

function parseNumericToken(raw) {
    if (raw === null || raw === undefined) return NaN;
    const cleaned = String(raw)
        .trim()
        .replace(/^R\s*/i, "")
        .replace(/^ZAR\s*/i, "")
        .replace(/%$/, "")
        .replace(/\s+/g, "")
        .replace(/,(?=\d{3}(?:\D|$))/g, "")
        .replace(/,/g, ".");
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : NaN;
}

function buildEtfLookup(etfUniverse = []) {
    const map = new Map();
    (etfUniverse || []).forEach(e => {
        if (!e || !e.ticker) return;
        const tk = normalizeTickerToken(e.ticker);
        if (tk) map.set(tk, e);
    });
    return map;
}

function getEtfPrice(etf) {
    if (!etf) return 100;
    const p = Number(etf.latestPrice || etf.price || (Array.isArray(etf.history) && etf.history.length ? etf.history[etf.history.length - 1] : 0));
    return Number.isFinite(p) && p > 0 ? p : 100;
}

/**
 * Normalize an arbitrary ticker->number map so integer/1-decimal weights sum to exactly 100.
 */
export function normalizeAllocationsTo100(rawMap) {
    const entries = Object.entries(rawMap || {})
        .map(([k, v]) => [normalizeTickerToken(k), Number(v)])
        .filter(([k, v]) => k && Number.isFinite(v) && v > 0);
    if (entries.length === 0) return {};

    const total = entries.reduce((s, [, v]) => s + v, 0);
    if (total <= 0) return {};

    const out = {};
    let running = 0;
    entries.forEach(([tk, v], idx) => {
        if (idx === entries.length - 1) {
            out[tk] = Math.max(0.1, Number((100 - running).toFixed(2)));
        } else {
            const pct = Number(((v / total) * 100).toFixed(2));
            out[tk] = pct;
            running += pct;
        }
    });

    // Clean rounding to whole numbers when all inputs are essentially whole percentages
    const sumRounded = Object.values(out).reduce((s, v) => s + Math.round(v), 0);
    const maxRoundingErr = Math.max(...Object.values(out).map(v => Math.abs(v - Math.round(v))));
    if (maxRoundingErr <= 0.15 && sumRounded === 100) {
        Object.keys(out).forEach(k => { out[k] = Math.round(out[k]); });
    }
    return out;
}

/**
 * Smart Natural-Language & Broker Snippet Parser.
 * Supports:
 *  - Percentages:  "STX40 40%, SYG500 35%, STXGVI 15%, GLD 10%"
 *  - Colon syntax: "STX40: 40, SYG500: 60"
 *  - ZAR amounts:  "R25000 SYGWD, R21000 SYG500" or "SYGWD R25,000; SYG500 R21,000"
 *  - Units @Price: "120 STX40 @ R109.50, STXDIV 450 units @ 2.95"
 *  - Bare tickers: "STX40 SYG500 STXGVI GLD" (equal-weighted automatically!)
 */
export function parseSmartPortfolioText(rawText, etfUniverse = []) {
    const text = String(rawText || "").trim();
    const etfMap = buildEtfLookup(etfUniverse);
    if (!text) {
        return {
            ok: false,
            mode: "empty",
            items: [],
            allocations: {},
            inferredAumZar: 0,
            unknownTickers: [],
            warnings: ["Paste ETF tickers with %, ZAR amounts, or units @ price."]
        };
    }

    // Split on newlines, semicolons, pipes, or commas that separate entries (not commas inside R25,000)
    const segments = text
        .split(/[\n;|]+|,(?=\s*(?:R\s*\d|[A-Za-z]{2,}|\d+\s*(?:x|units?|sh)?\s+[A-Za-z]))/i)
        .map(s => s.trim())
        .filter(Boolean);

    // If single line space-separated bare tickers like "STX40 SYG500 GLD"
    const wsTokens = segments.length === 1 ? segments[0].split(/\s+/).filter(Boolean) : [];
    const isBareTickerList = wsTokens.length >= 2 && wsTokens.every(tok => /^(?:JSE[:])?[A-Za-z][A-Za-z0-9.]{1,11}$/i.test(tok));
    const effectiveSegments = isBareTickerList ? wsTokens : segments;

    const rawItems = [];
    const unknownTickers = [];
    let sawAmounts = false;
    let sawUnits = false;
    let sawPct = false;

    for (const seg of effectiveSegments) {
        // Pattern 1: Units & price — e.g. "STX40 120 units @ R109.50" or "120 STX40 @ 109.5" or "JSE:SYG500 50 units @ 128.90"
        const mUnitsTickerFirst = seg.match(/^((?:JSE[:\s-]+)?[A-Za-z0-9.]{2,12})\s*[:=-]?\s*(\d+(?:[.,]\d+)?)\s*(?:units?|shares?|sh|x)?\s*@\s*R?\s*(\d+(?:[,\s]\d{3})*(?:[.,]\d+)?)/i);
        const mUnitsQtyFirst = seg.match(/^(\d+(?:[.,]\d+)?)\s*(?:units?|shares?|sh|x)?\s+((?:JSE[:\s-]+)?[A-Za-z0-9.]{2,12})\s*@\s*R?\s*(\d+(?:[,\s]\d{3})*(?:[.,]\d+)?)/i);
        if (mUnitsTickerFirst || mUnitsQtyFirst) {
            const tk = normalizeTickerToken(mUnitsTickerFirst ? mUnitsTickerFirst[1] : mUnitsQtyFirst[2]);
            const qty = parseNumericToken(mUnitsTickerFirst ? mUnitsTickerFirst[2] : mUnitsQtyFirst[1]);
            const price = parseNumericToken(mUnitsTickerFirst ? mUnitsTickerFirst[3] : mUnitsQtyFirst[3]);
            if (tk && qty > 0 && price > 0) {
                sawUnits = true;
                const valueZar = qty * price;
                rawItems.push({ ticker: tk, units: qty, price, valueZar, weightInput: valueZar, basis: "units" });
                continue;
            }
        }

        // Pattern 2: ZAR amount first — e.g. "R25,000 SYGWD" or "ZAR 25000 STX40"
        const mZarFirst = seg.match(/^(?:R|ZAR)\s*(\d+(?:[,\s]\d{3})*(?:[.,]\d+)?)\s+(?:in\s+|of\s+)?((?:JSE[:\s-]+)?[A-Za-z0-9.]{2,12})$/i);
        if (mZarFirst) {
            const amt = parseNumericToken(mZarFirst[1]);
            const tk = normalizeTickerToken(mZarFirst[2]);
            if (tk && amt > 0) {
                sawAmounts = true;
                rawItems.push({ ticker: tk, valueZar: amt, weightInput: amt, basis: "zar" });
                continue;
            }
        }

        // Pattern 3: Ticker + ZAR amount — e.g. "SYGWD R25,000" or "SYGWD: R25000"
        const mTickerZar = seg.match(/^((?:JSE[:\s-]+)?[A-Za-z0-9.]{2,12})\s*[:=-]?\s*(?:R|ZAR)\s*(\d+(?:[,\s]\d{3})*(?:[.,]\d+)?)$/i);
        if (mTickerZar) {
            const tk = normalizeTickerToken(mTickerZar[1]);
            const amt = parseNumericToken(mTickerZar[2]);
            if (tk && amt > 0) {
                sawAmounts = true;
                rawItems.push({ ticker: tk, valueZar: amt, weightInput: amt, basis: "zar" });
                continue;
            }
        }

        // Pattern 4: Ticker + % (or plain weight number) — e.g. "STX40 40%" or "STX40: 40" or "40% STX40"
        const mTickerPct = seg.match(/^((?:JSE[:\s-]+)?[A-Za-z0-9.]{2,12})\s*[:=-]?\s*(\d+(?:[.,]\d+)?)\s*%?$/i);
        const mPctTicker = seg.match(/^(\d+(?:[.,]\d+)?)\s*%\s+((?:JSE[:\s-]+)?[A-Za-z0-9.]{2,12})$/i);
        if (mTickerPct || mPctTicker) {
            const tk = normalizeTickerToken(mTickerPct ? mTickerPct[1] : mPctTicker[2]);
            const num = parseNumericToken(mTickerPct ? mTickerPct[2] : mPctTicker[1]);
            if (tk && num > 0) {
                // Heuristic: if no % sign and number >= 500, treat as ZAR amount
                if (mTickerPct && !seg.includes("%") && num >= 500) {
                    sawAmounts = true;
                    rawItems.push({ ticker: tk, valueZar: num, weightInput: num, basis: "zar" });
                } else {
                    sawPct = true;
                    rawItems.push({ ticker: tk, valueZar: 0, weightInput: num, basis: "pct" });
                }
                continue;
            }
        }

        // Pattern 5: Bare ticker — equal weight
        const mBare = seg.match(/^([A-Za-z][A-Za-z0-9.]{1,11})$/);
        if (mBare) {
            const tk = normalizeTickerToken(mBare[1]);
            if (tk) {
                rawItems.push({ ticker: tk, valueZar: 0, weightInput: 1, basis: "equal" });
            }
        }
    }

    // Deduplicate / aggregate repeated tickers
    const aggMap = new Map();
    for (const item of rawItems) {
        const prev = aggMap.get(item.ticker);
        if (prev) {
            prev.weightInput += item.weightInput;
            prev.valueZar += item.valueZar || 0;
            prev.units = (prev.units || 0) + (item.units || 0);
        } else {
            aggMap.set(item.ticker, { ...item });
        }
    }

    const merged = Array.from(aggMap.values());
    if (merged.length === 0) {
        return {
            ok: false,
            mode: "unparsed",
            items: [],
            allocations: {},
            inferredAumZar: 0,
            unknownTickers: [],
            warnings: ["Could not recognise any JSE ETF tickers. Try e.g. 'STX40 40%, SYG500 35%, STXGVI 25%'."]
        };
    }

    const rawWeights = {};
    let inferredAumZar = 0;
    const enrichedItems = merged.map(it => {
        const etf = etfMap.get(it.ticker) || null;
        if (etfMap.size > 0 && !etf) unknownTickers.push(it.ticker);
        const livePrice = getEtfPrice(etf);
        if (it.valueZar > 0) inferredAumZar += it.valueZar;
        rawWeights[it.ticker] = it.weightInput;
        return {
            ticker: it.ticker,
            name: etf?.name || it.ticker,
            assetClass: etf?.assetClass || etf?.category || "ETF",
            ter: Number(etf?.ter ?? 0.25),
            yieldPct: Number(etf?.yield ?? etf?.dividendYield ?? 0),
            livePrice,
            units: it.units || (it.valueZar > 0 && livePrice > 0 ? Number((it.valueZar / livePrice).toFixed(4)) : 0),
            valueZar: it.valueZar || 0,
            known: etfMap.size === 0 ? true : Boolean(etf)
        };
    });

    const allocations = normalizeAllocationsTo100(rawWeights);
    enrichedItems.forEach(it => {
        it.weightPct = allocations[it.ticker] || 0;
    });

    const warnings = [];
    if (unknownTickers.length > 0) {
        warnings.push(`Not found in JSE catalog: ${unknownTickers.join(", ")} (kept so you can still track custom JSE shares/REITs).`);
    }

    const mode = sawUnits ? "units" : (sawAmounts ? "zar" : (sawPct ? "weights" : "equal"));
    return {
        ok: true,
        mode,
        items: enrichedItems,
        allocations,
        inferredAumZar: Math.round(inferredAumZar),
        unknownTickers,
        warnings
    };
}

/**
 * Parse broker CSV statements (EasyEquities, SatrixNOW, 10X, FNB, Standard Bank OST, or generic CSV).
 * Recognises columns for Ticker/Symbol/Code, Units/Quantity/Shares, Price/AvgPrice/MarketPrice,
 * Value/MarketValue/CurrentValue/Cost, or Weight/Allocation.
 */
export function parseBrokerCsvText(csvText, etfUniverse = []) {
    const raw = String(csvText || "").replace(/^\uFEFF/, "").trim();
    if (!raw) {
        return { ok: false, items: [], allocations: {}, inferredAumZar: 0, warnings: ["CSV input is empty."] };
    }

    const splitCsvLine = (line) => {
        const out = [];
        let cur = "";
        let inQuotes = false;
        for (let i = 0; i < line.length; i++) {
            const ch = line[i];
            if (ch === '"') {
                if (inQuotes && line[i + 1] === '"') {
                    cur += '"';
                    i++;
                } else {
                    inQuotes = !inQuotes;
                }
            } else if ((ch === "," || ch === ";" || ch === "\t") && !inQuotes) {
                out.push(cur.trim());
                cur = "";
            } else {
                cur += ch;
            }
        }
        out.push(cur.trim());
        return out;
    };

    const lines = raw.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    if (lines.length < 2) {
        // Fall back to smart text parser if single line
        return parseSmartPortfolioText(raw, etfUniverse);
    }

    const headers = splitCsvLine(lines[0]).map(h => h.toLowerCase().replace(/[^a-z0-9]+/g, ""));
    const findCol = (patterns) => headers.findIndex(h => patterns.some(p => h === p || h.includes(p)));

    const tickerCol = findCol(["ticker", "symbol", "sharecode", "code", "etf", "instrument", "security", "share"]);
    const valueCol = findCol(["marketvalue", "currentvalue", "valuezar", "value", "amount", "costbasis", "invested", "balance"]);
    const unitsCol = findCol(["units", "quantity", "qty", "shares", "holdings"]);
    const priceCol = findCol(["currentprice", "marketprice", "lastprice", "closeprice", "price", "avgcost", "avgprice"]);
    const weightCol = findCol(["weight", "allocation", "pct", "percent"]);

    if (tickerCol < 0) {
        return {
            ok: false,
            items: [],
            allocations: {},
            inferredAumZar: 0,
            warnings: ["Could not find a Ticker / Code / Symbol column in the CSV header."]
        };
    }

    const etfMap = buildEtfLookup(etfUniverse);
    const agg = new Map();
    const unknownTickers = [];

    for (let i = 1; i < lines.length; i++) {
        const cols = splitCsvLine(lines[i]);
        const tk = normalizeTickerToken(cols[tickerCol]);
        if (!tk || tk === "CASH" || tk === "ZAR" || tk === "TOTAL") continue;

        const etf = etfMap.get(tk) || null;
        if (etfMap.size > 0 && !etf && !unknownTickers.includes(tk)) unknownTickers.push(tk);

        const val = valueCol >= 0 ? parseNumericToken(cols[valueCol]) : NaN;
        const units = unitsCol >= 0 ? parseNumericToken(cols[unitsCol]) : NaN;
        const price = priceCol >= 0 ? parseNumericToken(cols[priceCol]) : NaN;
        const weight = weightCol >= 0 ? parseNumericToken(cols[weightCol]) : NaN;

        let valueZar = 0;
        if (Number.isFinite(val) && val > 0) {
            valueZar = val;
        } else if (Number.isFinite(units) && units > 0) {
            const px = (Number.isFinite(price) && price > 0) ? price : getEtfPrice(etf);
            valueZar = units * px;
        }

        const weightInput = valueZar > 0 ? valueZar : (Number.isFinite(weight) && weight > 0 ? weight : 0);
        if (weightInput <= 0) continue;

        const prev = agg.get(tk);
        if (prev) {
            prev.valueZar += valueZar;
            prev.units += Number.isFinite(units) ? units : 0;
            prev.weightInput += weightInput;
        } else {
            agg.set(tk, {
                ticker: tk,
                name: etf?.name || tk,
                assetClass: etf?.assetClass || etf?.category || "ETF",
                ter: Number(etf?.ter ?? 0.25),
                yieldPct: Number(etf?.yield ?? etf?.dividendYield ?? 0),
                livePrice: Number.isFinite(price) && price > 0 ? price : getEtfPrice(etf),
                units: Number.isFinite(units) ? units : 0,
                valueZar,
                weightInput,
                known: etfMap.size === 0 ? true : Boolean(etf)
            });
        }
    }

    const items = Array.from(agg.values());
    if (items.length === 0) {
        return {
            ok: false,
            items: [],
            allocations: {},
            inferredAumZar: 0,
            warnings: ["No valid ETF rows with positive value, units, or weight were found in the CSV."]
        };
    }

    const rawWeights = {};
    let inferredAumZar = 0;
    items.forEach(it => {
        rawWeights[it.ticker] = it.weightInput;
        inferredAumZar += it.valueZar || 0;
    });

    const allocations = normalizeAllocationsTo100(rawWeights);
    items.forEach(it => { it.weightPct = allocations[it.ticker] || 0; });

    const warnings = [];
    if (unknownTickers.length > 0) {
        warnings.push(`Custom/non-catalog tickers imported: ${unknownTickers.join(", ")}.`);
    }

    return {
        ok: true,
        mode: "csv",
        items,
        allocations,
        inferredAumZar: Math.round(inferredAumZar),
        unknownTickers,
        warnings
    };
}

/**
 * Computes live portfolio metrics (weighted TER, yield) and wrapper-specific SA compliance:
 *  - TFSA: Client-level SARS R46,000 annual & R500,000 lifetime cap validation
 *  - RA / Reg 28: Pension Funds Act 75% Equity / 45% Offshore / 25% Property check
 */
export function evaluateCaptureCompliance({
    wrapper = "standard",
    allocations = {},
    clientId = "",
    fyContributionZar = 0,
    etfUniverse = []
}) {
    const etfMap = buildEtfLookup(etfUniverse);
    const norm = normalizeAllocationsTo100(allocations);
    let weightedTer = 0;
    let weightedYield = 0;
    let equityPct = 0;
    let offshorePct = 0;
    let propertyPct = 0;

    Object.entries(norm).forEach(([tk, w]) => {
        const etf = etfMap.get(tk);
        const frac = w / 100;
        const ter = Number(etf?.ter ?? 0.25);
        const yld = Number(etf?.yield ?? etf?.dividendYield ?? 0);
        weightedTer += ter * frac;
        weightedYield += yld * frac;

        const ac = String(etf?.assetClass || etf?.category || "").toLowerCase();
        const geo = String(etf?.geography || etf?.region || "").toLowerCase();
        if (ac.includes("property") || ac.includes("reit") || tk.includes("PROP") || tk.includes("PRO")) {
            propertyPct += w;
        } else if (!ac.includes("bond") && !ac.includes("fixed") && !ac.includes("cash") && !ac.includes("money") && !ac.includes("commod") && !tk.includes("GOV") && !tk.includes("GVI") && !tk.includes("TRA") && !tk.includes("ILB") && tk !== "GLD") {
            equityPct += w;
        }
        if (geo.includes("global") || geo.includes("us") || geo.includes("offshore") || geo.includes("developed") || geo.includes("world") || ac.includes("global") || /SYG500|SYGWD|STXWDM|STX500|STXNDQ|STXEMG|SYGEMF|STXACW|ETF500/.test(tk)) {
            offshorePct += w;
        }
    });

    const result = {
        wrapper,
        weightedTer: Number(weightedTer.toFixed(2)),
        weightedYield: Number(weightedYield.toFixed(2)),
        equityPct: Number(equityPct.toFixed(1)),
        offshorePct: Number(offshorePct.toFixed(1)),
        propertyPct: Number(propertyPct.toFixed(1)),
        tfsaCheck: null,
        reg28Warnings: [],
        compliant: true
    };

    if (wrapper === "tfsa" && clientId) {
        const comp = computeClientTfsaCompliance();
        const check = validateClientTfsaContribution(clientId, Math.max(0, Number(fyContributionZar) || 0), comp);
        result.tfsaCheck = check;
        if (!check.allowed) result.compliant = false;
    }

    if (wrapper === "ra_reg28") {
        if (equityPct > 75.05) {
            result.reg28Warnings.push(`Equity weight (${equityPct.toFixed(1)}%) exceeds SA Regulation 28 75% limit.`);
            result.compliant = false;
        }
        if (offshorePct > 45.05) {
            result.reg28Warnings.push(`Offshore exposure (${offshorePct.toFixed(1)}%) exceeds SA Regulation 28 45% limit.`);
            result.compliant = false;
        }
        if (propertyPct > 25.05) {
            result.reg28Warnings.push(`Property exposure (${propertyPct.toFixed(1)}%) exceeds SA Regulation 28 25% limit.`);
            result.compliant = false;
        }
    }

    return result;
}
