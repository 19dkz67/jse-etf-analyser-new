/**
 * js/modules/tracker/tfsa.js
 * Pure South African SARS Tax-Free Savings Account (TFSA) compliance utilities:
 * - SA tax-year calculation (1 March – 28/29 February)
 * - Annual cap (R46,000) and lifetime cap (R500,000) tracking & validation
 * - Zero DOM dependencies for clean unit testing and cross-module reuse
 */

export const TFSA_ANNUAL_CAP_ZAR = 46000;
export const TFSA_LIFETIME_CAP_ZAR = 500000;

/**
 * Determines whether a saved portfolio object represents a TFSA account.
 */
export function isTfsaPortfolioObj(p) {
    if (!p || typeof p !== "object") return false;
    const pid = String(p.portfolio_id || p.id || "").toLowerCase();
    const pName = String(p.portfolio_name || p.name || "");
    return Boolean(
        p.is_tfsa === true ||
        String(p.account_type || "").toUpperCase() === "TFSA" ||
        pid === "tfsa" ||
        pid.startsWith("tfsa_") ||
        pid.startsWith("tfsa-") ||
        /\btfsa\b/i.test(pName) ||
        /tax[\s-]*free/i.test(pName)
    );
}

/**
 * Computes South African SARS financial year boundaries (1 Mar – 28/29 Feb) for a date.
 */
export function getSaTaxYearInfo(dateInput) {
    let d;
    if (dateInput && typeof dateInput === "string" && /^\d{4}-\d{2}-\d{2}/.test(dateInput.trim())) {
        const parts = dateInput.trim().split("T")[0].split("-").map(Number);
        d = new Date(parts[0], parts[1] - 1, parts[2] || 1);
    } else if (dateInput instanceof Date && !isNaN(dateInput.getTime())) {
        d = dateInput;
    } else {
        d = new Date();
    }
    const year = d.getFullYear();
    const month1 = d.getMonth() + 1; // 1 = Jan, 2 = Feb, 3 = Mar ...
    const startYear = month1 >= 3 ? year : (year - 1);
    const endYear = startYear + 1;
    const isLeapEnd = (endYear % 4 === 0 && endYear % 100 !== 0) || (endYear % 400 === 0);
    const endDay = isLeapEnd ? 29 : 28;
    const startIso = `${startYear}-03-01`;
    const endIso = `${endYear}-02-${String(endDay).padStart(2, "0")}`;
    const fyKey = `${startYear}/${endYear}`;
    return {
        startYear,
        endYear,
        endDay,
        startIso,
        endIso,
        fyKey,
        shortLabel: `FY ${startYear}/${endYear} (1 Mar ${startYear} – ${endDay} Feb ${endYear})`,
        fullLabel: `1 March ${startYear} – ${endDay} February ${endYear}`
    };
}

/**
 * Computes TFSA annual & lifetime purchase usage from a list of transactions.
 */
export function computeTfsaFyPurchaseSummary(transactions, dateInput, isTfsaEntryFn, excludeTxId = null) {
    const fy = getSaTaxYearInfo(dateInput);
    const allTxs = Array.isArray(transactions) ? transactions : [];
    const checkTfsa = typeof isTfsaEntryFn === "function" ? isTfsaEntryFn : (t => isTfsaPortfolioObj(t));
    const tfsaBuys = allTxs.filter(t =>
        t &&
        String(t.type || t.transaction_type || "").toUpperCase() === "BUY" &&
        checkTfsa(t) &&
        (!excludeTxId || String(t.transaction_id || t.id) !== String(excludeTxId))
    );

    let fyUsedZar = 0;
    let lifetimeUsedZar = 0;
    const fyTrades = [];
    tfsaBuys.forEach(t => {
        const qty = parseFloat(t.quantity || t.shares || t.qty || 0);
        const price = parseFloat(t.price_per_share || t.price || 0);
        const fees = parseFloat(t.brokerage_fees || t.fees || 0);
        const cost = (qty * price) + fees;
        lifetimeUsedZar += cost;
        const tDate = String(t.trade_date || t.date || "").split("T")[0];
        if (tDate >= fy.startIso && tDate <= fy.endIso) {
            fyUsedZar += cost;
            fyTrades.push({ ...t, cost, tDate });
        }
    });

    return {
        fy,
        fyUsedZar,
        fyRemainingZar: Math.max(0, TFSA_ANNUAL_CAP_ZAR - fyUsedZar),
        fyPct: Math.min(100, (fyUsedZar / TFSA_ANNUAL_CAP_ZAR) * 100),
        lifetimeUsedZar,
        lifetimeRemainingZar: Math.max(0, TFSA_LIFETIME_CAP_ZAR - lifetimeUsedZar),
        lifetimePct: Math.min(100, (lifetimeUsedZar / TFSA_LIFETIME_CAP_ZAR) * 100),
        fyTrades,
        allTfsaBuys: tfsaBuys
    };
}

/**
 * Validates whether a proposed TFSA purchase complies with SARS annual (R46k) & lifetime (R500k) caps.
 */
export function validateTfsaAllowance(summary, purchaseAmountZar, formatZarFn) {
    const fmt = typeof formatZarFn === "function"
        ? formatZarFn
        : (v) => `R ${Number(v || 0).toLocaleString("en-ZA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

    const projectedFy = summary.fyUsedZar + purchaseAmountZar;
    if (projectedFy > TFSA_ANNUAL_CAP_ZAR + 0.01) {
        const excess = projectedFy - TFSA_ANNUAL_CAP_ZAR;
        return {
            allowed: false,
            isTfsa: true,
            summary,
            excessZar: excess,
            message: `⚠️ TFSA Annual Limit Exceeded (Max R 46,000 per Financial Year)\n\n` +
                `• Financial Year: ${summary.fy.fullLabel}\n` +
                `• Annual TFSA Cap: R 46,000.00\n` +
                `• Already Purchased in ${summary.fy.fyKey}: ${fmt(summary.fyUsedZar)}\n` +
                `• Remaining Tax-Free Allowance: ${fmt(summary.fyRemainingZar)}\n` +
                `• Attempted Purchase: ${fmt(purchaseAmountZar)} (Exceeds cap by ${fmt(excess)})\n\n` +
                `SARS rules prohibit contributing/purchasing more than R 46,000 between 1 March ${summary.fy.startYear} and ${summary.fy.endDay} February ${summary.fy.endYear} (excess attracts a 40% SARS penalty). Please reduce the purchase amount to ${fmt(summary.fyRemainingZar)} or less, or log the excess into a Standard Portfolio.`
        };
    }

    const projectedLife = summary.lifetimeUsedZar + purchaseAmountZar;
    if (projectedLife > TFSA_LIFETIME_CAP_ZAR + 0.01) {
        const excessLife = projectedLife - TFSA_LIFETIME_CAP_ZAR;
        return {
            allowed: false,
            isTfsa: true,
            summary,
            excessZar: excessLife,
            message: `⚠️ TFSA Lifetime Limit Exceeded (Max R 500,000 Lifetime)\n\n` +
                `• Lifetime TFSA Cap: R 500,000.00\n` +
                `• Already Contributed: ${fmt(summary.lifetimeUsedZar)}\n` +
                `• Remaining Lifetime Allowance: ${fmt(summary.lifetimeRemainingZar)}\n` +
                `• Attempted Purchase: ${fmt(purchaseAmountZar)}`
        };
    }

    return { allowed: true, isTfsa: true, summary };
}
