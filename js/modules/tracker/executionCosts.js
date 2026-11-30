/**
 * js/modules/tracker/executionCosts.js
 * Institutional JSE Share & ETF Execution Cost Engine for Portfolio Tracker & TFSA.
 *
 * Exact Cost Schedule:
 *   - Securities Transfer Tax (STT): 0.25% on BUY (0% on SELL or when STT-exempt ETF toggle is enabled)
 *   - Brokerage:                     0.20% of Gross Value, minimum R50.00
 *   - Strate Settlement Levy:        R13.50 flat per trade
 *   - VAT on Fees:                   15% on (Brokerage + Strate)
 *   - Modelled Market Impact:        10 bps (0.10%) of Gross Value (displayed as amber friction estimate)
 *   - Total Net Outlay (BUY):        Gross + STT + Brokerage + Strate + VAT
 *   - Total Net Proceeds (SELL):     Gross - (Brokerage + Strate + VAT)
 *
 * Innovative Portfolio Tracker + TFSA Capabilities:
 *   1. Closed-form Net-of-Fees Budget Solver: computes exact maximum units that fit a remaining
 *      SARS TFSA cap (R46k/yr / R500k lifetime) or available cash balance *after* all fees.
 *   2. Minimum-Brokerage Fee-Drag Efficiency Meter (R25,000 sweet-spot detector & multi-slice basket alert).
 *   3. Cross-Account TFSA Tax-Shield Recovery Calculator (months for 0% DWT to pay back upfront JSE fees).
 */

export const JSE_COST_SCHEDULE = Object.freeze({
    sttRate: 0.0025,            // 0.25% Securities Transfer Tax (BUY)
    brokerageRate: 0.0020,      // 0.20% Brokerage
    brokerageMinZar: 50.00,     // R50.00 minimum brokerage (breakeven at R25,000 gross)
    strateLevyZar: 13.50,       // R13.50 Strate settlement levy
    vatRate: 0.15,              // 15% VAT on Brokerage + Strate
    slippageBps: 10,            // 10 bps modelled market impact slippage
    slippageRate: 0.0010,
    minBrokerageThresholdZar: 25000 // R50 / 0.0020 = R25,000
});

function round2(v) {
    return Math.round((Number(v) || 0) * 100) / 100;
}

/**
 * Formats a ZAR figure with space thousands separator matching JSE institutional receipts.
 */
export function formatReceiptZar(value, decimals = 2) {
    const n = Number(value) || 0;
    const fixed = Math.abs(n).toFixed(decimals);
    const [intPart, decPart] = fixed.split(".");
    const spacedInt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, " ");
    return `${n < 0 ? "-" : ""}R${spacedInt}.${decPart}`;
}

/**
 * Calculates full itemized JSE execution costs for a single trade.
 *
 * @param {Object} params
 * @param {number} params.qty              - Number of shares / units
 * @param {number} params.price            - Price per share in ZAR
 * @param {string} [params.side="BUY"]     - "BUY" or "SELL"
 * @param {boolean} [params.applyStt=true] - Apply 0.25% STT on BUY (true for JSE Shares; false for STT-exempt ETF)
 * @param {boolean} [params.includeSlippageInOutlay=false] - Whether modelled 10 bps slippage is added to cash outlay
 */
export function calculateJseTradeCosts({
    qty = 0,
    price = 0,
    side = "BUY",
    applyStt = true,
    includeSlippageInOutlay = false
} = {}) {
    const cleanQty = Math.max(0, Number(qty) || 0);
    const cleanPrice = Math.max(0, Number(price) || 0);
    const isBuy = String(side || "BUY").toUpperCase() !== "SELL";
    const gross = cleanQty * cleanPrice;

    if (gross <= 0) {
        return {
            qty: cleanQty,
            price: cleanPrice,
            side: isBuy ? "BUY" : "SELL",
            applyStt: Boolean(applyStt),
            gross: 0,
            stt: 0,
            brokerage: 0,
            strate: 0,
            vat: 0,
            slippage: 0,
            statutoryFees: 0,
            totalNetOutlay: 0,
            allInWithSlippage: 0,
            feeDragPct: 0,
            allInDragPct: 0,
            minBrokerageActive: false,
            shortfallToSweetSpot: JSE_COST_SCHEDULE.minBrokerageThresholdZar,
            efficiencyTier: "neutral"
        };
    }

    const stt = (isBuy && applyStt) ? gross * JSE_COST_SCHEDULE.sttRate : 0;
    const rawBrokerage = gross * JSE_COST_SCHEDULE.brokerageRate;
    const brokerage = Math.max(JSE_COST_SCHEDULE.brokerageMinZar, rawBrokerage);
    const minBrokerageActive = rawBrokerage < JSE_COST_SCHEDULE.brokerageMinZar - 1e-6;
    const strate = JSE_COST_SCHEDULE.strateLevyZar;
    const vat = (brokerage + strate) * JSE_COST_SCHEDULE.vatRate;
    const slippage = gross * JSE_COST_SCHEDULE.slippageRate;

    const statutoryFees = stt + brokerage + strate + vat;
    const totalNetOutlay = isBuy
        ? gross + statutoryFees + (includeSlippageInOutlay ? slippage : 0)
        : Math.max(0, gross - statutoryFees - (includeSlippageInOutlay ? slippage : 0));
    const allInWithSlippage = isBuy
        ? gross + statutoryFees + slippage
        : Math.max(0, gross - statutoryFees - slippage);

    const feeDragPct = (statutoryFees / gross) * 100;
    const allInDragPct = ((statutoryFees + slippage) / gross) * 100;
    const shortfallToSweetSpot = Math.max(0, JSE_COST_SCHEDULE.minBrokerageThresholdZar - gross);

    let efficiencyTier = "optimal";
    if (feeDragPct > 1.50) efficiencyTier = "high_drag";
    else if (feeDragPct > 0.65 || minBrokerageActive) efficiencyTier = "moderate_drag";

    return {
        qty: cleanQty,
        price: cleanPrice,
        side: isBuy ? "BUY" : "SELL",
        applyStt: Boolean(applyStt),
        gross: round2(gross),
        grossExact: gross,
        stt: round2(stt),
        brokerage: round2(brokerage),
        strate: round2(strate),
        vat: round2(vat),
        slippage: round2(slippage),
        statutoryFees: round2(statutoryFees),
        totalNetOutlay: round2(totalNetOutlay),
        totalNetOutlayExact: totalNetOutlay,
        allInWithSlippage: round2(allInWithSlippage),
        feeDragPct: Number(feeDragPct.toFixed(2)),
        allInDragPct: Number(allInDragPct.toFixed(2)),
        minBrokerageActive,
        shortfallToSweetSpot: round2(shortfallToSweetSpot),
        efficiencyTier
    };
}

/**
 * Closed-form Net-of-Fees Budget Solver.
 * Given a hard net cash budget (e.g. remaining SARS TFSA cap or available cash balance)
 * and a share price, computes the exact maximum gross investment & unit count such that:
 *   Gross + STT + Brokerage(0.20%, min R50) + Strate(R13.50) + 15% VAT <= netBudgetZar.
 */
export function solveMaxUnitsForNetBudget({
    netBudgetZar = 0,
    price = 0,
    applyStt = true,
    wholeSharesOnly = false
} = {}) {
    const budget = Math.max(0, Number(netBudgetZar) || 0);
    const p = Number(price) || 0;
    if (budget <= 0 || p <= 0) {
        return { maxUnits: 0, gross: 0, costs: calculateJseTradeCosts({ qty: 0, price: p, applyStt }) };
    }

    const sttR = applyStt ? JSE_COST_SCHEDULE.sttRate : 0;
    const brokR = JSE_COST_SCHEDULE.brokerageRate;
    const vatMult = 1 + JSE_COST_SCHEDULE.vatRate; // 1.15
    const strateVat = JSE_COST_SCHEDULE.strateLevyZar * vatMult; // R15.525
    const minBrokVat = JSE_COST_SCHEDULE.brokerageMinZar * vatMult; // R57.50

    // Case A: Gross >= R25,000 (percentage brokerage applies: 0.20% * 1.15 = 0.23%)
    const grossAboveThreshold = (budget - strateVat) / (1 + sttR + brokR * vatMult);

    let targetGross = 0;
    if (grossAboveThreshold >= JSE_COST_SCHEDULE.minBrokerageThresholdZar) {
        targetGross = grossAboveThreshold;
    } else {
        // Case B: Gross < R25,000 (fixed R50 min brokerage + R13.50 Strate + 15% VAT = R73.025)
        targetGross = (budget - strateVat - minBrokVat) / (1 + sttR);
    }

    if (targetGross <= 0) {
        return { maxUnits: 0, gross: 0, costs: calculateJseTradeCosts({ qty: 0, price: p, applyStt }) };
    }

    let units = targetGross / p;
    if (wholeSharesOnly) {
        units = Math.floor(units);
    } else {
        units = Math.floor(units * 10000) / 10000; // floor to 4 decimals so we NEVER breach TFSA cap by R0.01
    }

    // Safety micro-guard: ensure rounded totalNetOutlay never exceeds budget
    let costs = calculateJseTradeCosts({ qty: units, price: p, side: "BUY", applyStt });
    while (units > 0 && costs.totalNetOutlay > budget + 0.001) {
        units = wholeSharesOnly ? Math.max(0, units - 1) : Math.max(0, Math.floor((units - 0.0001) * 10000) / 10000);
        costs = calculateJseTradeCosts({ qty: units, price: p, side: "BUY", applyStt });
    }

    return { maxUnits: units, gross: costs.gross, costs };
}

/**
 * Aggregates JSE execution costs across a multi-slice portfolio basket.
 */
export function calculateBasketJseCosts(slices = [], { side = "BUY", applyStt = true } = {}) {
    let gross = 0;
    let stt = 0;
    let brokerage = 0;
    let strate = 0;
    let vat = 0;
    let slippage = 0;
    let statutoryFees = 0;
    let totalNetOutlay = 0;
    let minBrokSlices = 0;

    const itemized = slices.map(s => {
        const c = calculateJseTradeCosts({ qty: s.qty, price: s.price, side, applyStt });
        gross += c.gross;
        stt += c.stt;
        brokerage += c.brokerage;
        strate += c.strate;
        vat += c.vat;
        slippage += c.slippage;
        statutoryFees += c.statutoryFees;
        totalNetOutlay += c.totalNetOutlay;
        if (c.minBrokerageActive) minBrokSlices++;
        return { ...s, costs: c };
    });

    const feeDragPct = gross > 0 ? Number(((statutoryFees / gross) * 100).toFixed(2)) : 0;
    return {
        sliceCount: itemized.length,
        minBrokSlices,
        gross: round2(gross),
        stt: round2(stt),
        brokerage: round2(brokerage),
        strate: round2(strate),
        vat: round2(vat),
        slippage: round2(slippage),
        statutoryFees: round2(statutoryFees),
        totalNetOutlay: round2(totalNetOutlay),
        allInWithSlippage: round2(side === "BUY" ? totalNetOutlay + slippage : Math.max(0, totalNetOutlay - slippage)),
        feeDragPct,
        itemized
    };
}

/**
 * Computes innovative cross-account TFSA Tax-Shield vs Standard Account fee recovery insight.
 * In SA, Standard taxable accounts pay 20% Dividends Withholding Tax (DWT); TFSA pays 0%.
 */
export function computeTfsaFeeRecoveryInsight({
    gross = 0,
    statutoryFees = 0,
    annualYieldPct = 3.5,
    isTfsa = false,
    tfsaRemainingFyZar = 46000
} = {}) {
    const g = Math.max(0, Number(gross) || 0);
    const fees = Math.max(0, Number(statutoryFees) || 0);
    const yld = Math.max(0.5, Number(annualYieldPct) || 3.5);

    const annualGrossDividend = g * (yld / 100);
    const annualDwtSavedInTfsa = annualGrossDividend * 0.20; // 20% SA DWT saved
    const recoveryMonths = annualDwtSavedInTfsa > 0 ? Math.ceil((fees / annualDwtSavedInTfsa) * 12) : null;
    const capPctUsed = tfsaRemainingFyZar > 0 ? Number((((g + fees) / 46000) * 100).toFixed(1)) : 0;

    return {
        isTfsa,
        annualYieldPct: Number(yld.toFixed(2)),
        annualDwtSavedInTfsa: round2(annualDwtSavedInTfsa),
        recoveryMonths,
        capPctUsed
    };
}

/**
 * Renders the institutional JSE Execution Cost Breakdown receipt card HTML
 * (modeled directly on the user's screenshot, enhanced with Fee-Drag Efficiency Meter
 * and TFSA / Cash Net-of-Fees Smart Controls).
 */
export function renderJseCostReceiptHtml(costs, {
    prefix = "pt-single",
    isTfsa = false,
    tfsaRemainingFyZar = 46000,
    tfsaFyLabel = "",
    availableCashZar = 0,
    annualYieldPct = 3.5,
    showFitButtons = true,
    manualOverride = false
} = {}) {
    const isBuy = costs.side !== "SELL";
    const qtyLabel = costs.qty > 0
        ? (Number.isInteger(costs.qty) ? costs.qty.toLocaleString("en-ZA") : costs.qty.toFixed(2))
        : "0";
    const priceLabel = formatReceiptZar(costs.price, 2);

    const dragColor = costs.efficiencyTier === "optimal"
        ? "#34d399"
        : (costs.efficiencyTier === "high_drag" ? "#f87171" : "#fbbf24");
    const dragLabel = costs.gross <= 0
        ? "Enter qty & price"
        : (costs.efficiencyTier === "optimal"
            ? `Optimal Fee Drag (${costs.feeDragPct}%)`
            : (costs.minBrokerageActive
                ? `Min R50 Brokerage Active (${costs.feeDragPct}% drag)`
                : `Fee Drag ${costs.feeDragPct}%`));

    const recovery = computeTfsaFeeRecoveryInsight({
        gross: costs.gross,
        statutoryFees: costs.statutoryFees,
        annualYieldPct,
        isTfsa,
        tfsaRemainingFyZar
    });

    const tfsaWillExceed = isTfsa && isBuy && costs.totalNetOutlay > (tfsaRemainingFyZar + 0.01);

    return `
        <div class="jse-cost-receipt" style="background: rgba(6, 11, 24, 0.92); border: 1px solid rgba(0, 242, 254, 0.22); border-radius: 8px; padding: 10px 12px; font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; font-size: 11px; color: #cbd5e1; display: flex; flex-direction: column; gap: 6px;">
            <!-- Top Control Strip: Instrument STT Toggle + Efficiency Badge -->
            <div style="display: flex; justify-content: space-between; align-items: center; gap: 6px; flex-wrap: wrap; padding-bottom: 5px; border-bottom: 1px dashed rgba(255,255,255,0.09); font-family: 'Outfit', sans-serif;">
                <div style="display: inline-flex; align-items: center; gap: 4px;">
                    <button type="button" class="${prefix}-stt-mode-btn" data-stt="true" style="padding: 2px 7px; border-radius: 4px; font-size: 9.5px; font-weight: 700; cursor: pointer; border: 1px solid ${costs.applyStt ? 'rgba(0,242,254,0.55)' : 'rgba(255,255,255,0.12)'}; background: ${costs.applyStt ? 'rgba(0,242,254,0.16)' : 'transparent'}; color: ${costs.applyStt ? '#00f2fe' : '#94a3b8'};" title="JSE Equities / Shares attract 0.25% statutory STT on BUY">
                        Shares (STT 0.25%)
                    </button>
                    <button type="button" class="${prefix}-stt-mode-btn" data-stt="false" style="padding: 2px 7px; border-radius: 4px; font-size: 9.5px; font-weight: 700; cursor: pointer; border: 1px solid ${!costs.applyStt ? 'rgba(16,185,129,0.55)' : 'rgba(255,255,255,0.12)'}; background: ${!costs.applyStt ? 'rgba(16,185,129,0.16)' : 'transparent'}; color: ${!costs.applyStt ? '#34d399' : '#94a3b8'};" title="JSE-listed ETFs (CIS) are exempt from 0.25% STT under SA law">
                        JSE ETF (0% STT)
                    </button>
                </div>
                <span style="font-size: 9.5px; font-weight: 800; color: ${dragColor}; padding: 1px 6px; border-radius: 4px; background: ${dragColor}1a; border: 1px solid ${dragColor}44;">
                    ${dragLabel}
                </span>
            </div>

            <!-- Exact Itemized Cost Rows (matching JSE execution ticket) -->
            <div style="display: flex; flex-direction: column; gap: 3px; line-height: 1.45;">
                <div style="display: flex; justify-content: space-between; gap: 8px;">
                    <span style="color: #cbd5e1;">Estimated Gross Value (${qtyLabel} × ${priceLabel}):</span>
                    <strong style="color: #f8fafc; font-weight: 800;">${formatReceiptZar(costs.gross)}</strong>
                </div>
                <div style="display: flex; justify-content: space-between; gap: 8px;">
                    <span style="color: #94a3b8;">Securities Transfer Tax (${isBuy && costs.applyStt ? "STT 0.25%" : (isBuy ? "ETF Exempt 0%" : "SELL 0%")}):</span>
                    <span style="color: #cbd5e1;">${formatReceiptZar(costs.stt)}</span>
                </div>
                <div style="display: flex; justify-content: space-between; gap: 8px;">
                    <span style="color: #94a3b8;">Brokerage (0.20%, min R50):</span>
                    <span style="color: ${costs.minBrokerageActive ? '#fbbf24' : '#cbd5e1'};">${formatReceiptZar(costs.brokerage)}</span>
                </div>
                <div style="display: flex; justify-content: space-between; gap: 8px;">
                    <span style="color: #94a3b8;">Strate Settlement Levy:</span>
                    <span style="color: #cbd5e1;">${formatReceiptZar(costs.strate)}</span>
                </div>
                <div style="display: flex; justify-content: space-between; gap: 8px;">
                    <span style="color: #94a3b8;">15% VAT on Fees:</span>
                    <span style="color: #cbd5e1;">${formatReceiptZar(costs.vat)}</span>
                </div>
                <div style="display: flex; justify-content: space-between; gap: 8px;">
                    <span style="color: #94a3b8;">Modelled Market Impact Slippage (10 bps):</span>
                    <span style="color: #fbbf24; font-weight: 700;">${formatReceiptZar(costs.slippage)}</span>
                </div>
            </div>

            <!-- Total Net Outlay / Proceeds Divider -->
            <div style="border-top: 1px solid rgba(255,255,255,0.14); padding-top: 6px; margin-top: 2px; display: flex; justify-content: space-between; align-items: baseline; gap: 8px;">
                <strong style="color: #f8fafc; font-size: 11.5px; font-family: 'Outfit', sans-serif;">${isBuy ? "Total Net Outlay:" : "Estimated Net Proceeds:"}</strong>
                <strong style="color: ${isBuy ? '#00f2fe' : '#34d399'}; font-size: 13px; font-weight: 900;">${formatReceiptZar(costs.totalNetOutlay)}</strong>
            </div>

            ${manualOverride ? `
                <div style="font-family: 'Outfit', sans-serif; font-size: 9.5px; color: #fbbf24;">
                    ✎ Manual fee override active — click either STT pill above to re-sync auto JSE fees.
                </div>
            ` : ""}

            <!-- Innovative TFSA & Cash Smart-Fit + Fee-Efficiency Advisor -->
            ${isBuy ? `
                <div style="font-family: 'Outfit', sans-serif; font-size: 10px; padding-top: 5px; border-top: 1px dashed rgba(255,255,255,0.08); display: flex; flex-direction: column; gap: 5px;">
                    ${isTfsa ? `
                        <div style="color: ${tfsaWillExceed ? '#f87171' : '#34d399'}; line-height: 1.4;">
                            ${tfsaWillExceed
                                ? `⚠️ <strong>Exceeds TFSA Cap (${tfsaFyLabel || "FY"})</strong>: Net outlay ${formatReceiptZar(costs.totalNetOutlay)} exceeds remaining ${formatReceiptZar(tfsaRemainingFyZar)} (40% SARS excess penalty risk).`
                                : `🛡️ <strong>TFSA Tax-Shield (${tfsaFyLabel || "FY"})</strong>: Uses <strong>${formatReceiptZar(costs.totalNetOutlay)}</strong> of ${formatReceiptZar(tfsaRemainingFyZar)} remaining (${formatReceiptZar(costs.statutoryFees)} fees).${recovery.recoveryMonths && costs.gross > 0 ? ` 0% DWT recovers fees in ~<strong>${recovery.recoveryMonths} mo</strong> vs Standard.` : ""}`}
                        </div>
                    ` : (costs.gross > 0 ? `
                        <div style="color: #94a3b8; line-height: 1.4;">
                            💡 <strong style="color:#cbd5e1;">TFSA Synergy:</strong> Buying inside TFSA saves ~<strong style="color:#34d399;">${formatReceiptZar(recovery.annualDwtSavedInTfsa)}/yr</strong> in 20% SA dividend tax${recovery.recoveryMonths ? ` (recovers ${formatReceiptZar(costs.statutoryFees)} JSE fees in ~<strong>${recovery.recoveryMonths} mo</strong>)` : ""}.
                        </div>
                    ` : "")}

                    ${costs.minBrokerageActive && costs.gross > 0 ? `
                        <div style="color: #fbbf24; line-height: 1.35;">
                            ⚖️ <strong>R50 Min Brokerage Tip:</strong> Orders under R25,000 pay fixed R50 brokerage. Add ${formatReceiptZar(costs.shortfallToSweetSpot)} (or batch DCA) to drop fee drag from <strong>${costs.feeDragPct}%</strong> to <strong>${costs.applyStt ? "0.54%" : "0.29%"}</strong>.
                        </div>
                    ` : ""}

                    ${showFitButtons && costs.price > 0 ? `
                        <div style="display: flex; gap: 6px; flex-wrap: wrap; margin-top: 1px;">
                            ${isTfsa && tfsaRemainingFyZar > 80 ? `
                                <button type="button" class="${prefix}-fit-tfsa-btn" style="flex: 1; padding: 4px 8px; border-radius: 5px; background: rgba(16, 185, 129, 0.16); border: 1px solid rgba(16, 185, 129, 0.45); color: #34d399; font-size: 10px; font-weight: 800; cursor: pointer;">
                                    ⚡ Fit Remaining TFSA Cap (${formatReceiptZar(tfsaRemainingFyZar)}) Net of Fees
                                </button>
                            ` : ""}
                            ${availableCashZar > 80 ? `
                                <button type="button" class="${prefix}-fit-cash-btn" style="flex: 1; padding: 4px 8px; border-radius: 5px; background: rgba(0, 242, 254, 0.12); border: 1px solid rgba(0, 242, 254, 0.35); color: #00f2fe; font-size: 10px; font-weight: 800; cursor: pointer;">
                                    ⚡ Fit Max Cash (${formatReceiptZar(availableCashZar)}) Net of Fees
                                </button>
                            ` : ""}
                        </div>
                    ` : ""}
                </div>
            ` : ""}
        </div>
    `;
}
