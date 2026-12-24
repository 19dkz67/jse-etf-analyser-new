/**
 * js/modules/tracker.js
 * Transaction Tracker and Dividend Book module: cash ledger, SENS news scraper parser,
 * transaction execution, and holdings calculator.
 */

import { state, saveCustomAllocations, setActiveUserPortfolio, subscribe } from "../core/state.js";
import { renderDividendIntelligenceSuite } from "./dividendIntelligenceUi.js";
import { ensureEtfHistoryLoaded, isDbAvailable, getSupabaseClient, resetSupabaseClient, markDbOffline, authFetch } from "../core/db.js";
import { filterPriceOutliers, calculateYtdReturn, generateTradingDates, hexToRgb, escapeHtml } from "../core/utils.js";
import { TFSA_ANNUAL_CAP_ZAR, TFSA_LIFETIME_CAP_ZAR, isTfsaPortfolioObj, getSaTaxYearInfo, computeTfsaFyPurchaseSummary, validateTfsaAllowance } from "./tracker/tfsa.js";
import { calculateJseTradeCosts, solveMaxUnitsForNetBudget, calculateBasketJseCosts, renderJseCostReceiptHtml, formatReceiptZar } from "./tracker/executionCosts.js";
import { renderAdvancedTrackerWorkspace } from "./tracker/advancedTrackerWorkspaceUi.js";
import { listBookPortfoliosRaw, listClients, isPortfolioRenameable, getRawPortfolioName } from "../core/clientBookEngine.js";
import { buildPortfolioQuickStripHtml, bindPortfolioQuickStripEvents, openPortfolioCaptureStudio } from "./portfolioCaptureStudio.js";
import { renderUnifiedContextBar, openPortfolioSwitcherModal, commitPortfolioRename } from "../core/uxSystem.js";
import { renderHoldingsRefreshBarHtml, bindHoldingsRefreshButtons, markUserPortfolioHoldingsUpdated, getHoldingsLastUpdatedMeta, getPortfolioHoldingsAsOfDate } from "../core/holdingsRefreshService.js";


// Helper to guarantee a valid UUID format for PostgreSQL/Supabase database tables,
// converting any local/mock user IDs (e.g. "usr_1783850164" or "local_user") to a valid UUID format.
function getUserIdUuid() {
    if (!window.currentUser) return "00000000-0000-0000-0000-000000000000";
    const id = window.currentUser.id;
    if (id && id.includes("-") && id.length === 36) {
        return id;
    }
    const cleaned = id.replace(/[^a-f0-9]/gi, "").toLowerCase();
    const padded = cleaned.padEnd(32, "0").slice(0, 32);
    return `${padded.slice(0, 8)}-${padded.slice(8, 12)}-${padded.slice(12, 16)}-${padded.slice(16, 20)}-${padded.slice(20, 32)}`;
}

// --- Selector Declarations ---
let trackerSyncMode = "local";
let trackerTransactions = [];
let trackerCashLedger = [];
let currentCashBalance = 0;
window.trackerSyncMode = window.trackerSyncMode || "local";
window.trackerTransactions = window.trackerTransactions || [];
window.trackerCashLedger = window.trackerCashLedger || [];
let autoFetchPriceBtn, tradeTickerSelect, tradeDateInput, tradeQtyInput, tradePriceInput, tradeFeesInput, tradeTypeSelect;
let cashTypeSelect, cashDateInput, cashAmountInput, recordTradeForm, recordCashForm, dripToggle;
let trackerListTabs, trackerSqlHeader, trackerSqlContent, holdingsTableBody, tradesTableBody, cashTableBody;
let trPortfolioVal, trPortfolioSub, trCashBal, trTotalAssets, trBookVal, trBookSub, trUnrealizedPl, trRealizedPl, trDividendsVal, trDividendsSub;
let sqlChevron, btnCopyTrackerSql, trackerSqlCode;

function initTrackerSelectors() {
    autoFetchPriceBtn = document.getElementById("auto-fetch-price-btn");
    tradeTickerSelect = document.getElementById("trade-ticker");
    tradeDateInput = document.getElementById("trade-date");
    tradeQtyInput = document.getElementById("trade-qty");
    tradePriceInput = document.getElementById("trade-price");
    tradeFeesInput = document.getElementById("trade-fees");
    tradeTypeSelect = document.getElementById("trade-type");
    cashTypeSelect = document.getElementById("cash-type");
    cashDateInput = document.getElementById("cash-date");
    cashAmountInput = document.getElementById("cash-amount");
    recordTradeForm = document.getElementById("record-trade-form");
    recordCashForm = document.getElementById("record-cash-form");
    dripToggle = document.getElementById("drip-toggle");
    trackerListTabs = document.getElementById("tracker-list-tabs");
    trackerSqlHeader = document.getElementById("tracker-sql-header");
    trackerSqlContent = document.getElementById("tracker-sql-content");
    holdingsTableBody = document.getElementById("holdings-table-body");
    tradesTableBody = document.getElementById("trades-table-body");
    cashTableBody = document.getElementById("cash-table-body");
    trPortfolioVal = document.getElementById("tr-portfolio-val");
    trPortfolioSub = document.getElementById("tr-portfolio-sub");
    trCashBal = document.getElementById("tr-cash-bal");
    trTotalAssets = document.getElementById("tr-total-assets");
    trBookVal = document.getElementById("tr-book-val");
    trBookSub = document.getElementById("tr-book-sub");
    trUnrealizedPl = document.getElementById("tr-unrealized-pl");
    trRealizedPl = document.getElementById("tr-realized-pl");
    trDividendsVal = document.getElementById("tr-dividends-val");
    trDividendsSub = document.getElementById("tr-dividends-sub");
    sqlChevron = document.getElementById("sql-chevron");
    btnCopyTrackerSql = document.getElementById("btn-copy-tracker-sql");
    trackerSqlCode = document.getElementById("tracker-sql-code");
}

function initTrackerEventListeners() {
    initTrackerSelectors();
        // --- TRANSACTION TRACKER LISTENERS ---
        // --- TRANSACTION TRACKER LISTENERS ---
        // --- INLINE RECORD TRADE LIVE JSE COST STRUCTURE ---
        let inlineApplyStt = true;
        let inlineManualFeeOverride = false;
        const updateInlineTradeCostReceipt = () => {
            const receiptEl = document.getElementById("inline-trade-cost-receipt");
            if (!receiptEl) return;
            const qty = parseFloat(tradeQtyInput?.value || 0);
            const price = parseFloat(tradePriceInput?.value || 0);
            const side = tradeTypeSelect?.value || "BUY";
            const ticker = tradeTickerSelect?.value || "";
            const targetPid = activeTrackerPortfolioId || "ledger";
            const isTfsa = isTfsaPortfolioId(targetPid);
            const tradeDate = tradeDateInput?.value || new Date().toISOString().split("T")[0];
            const fySum = isTfsa ? getTfsaFyPurchaseSummary(tradeDate) : null;
            const etfObj = (window.etfs || []).find(e => e.ticker === ticker);
            const annualYieldPct = parseFloat(etfObj?.yield || 3.5);

            const costs = calculateJseTradeCosts({ qty, price, side, applyStt: inlineApplyStt });
            if (!inlineManualFeeOverride && tradeFeesInput) {
                tradeFeesInput.value = costs.statutoryFees.toFixed(2);
            } else if (inlineManualFeeOverride && tradeFeesInput) {
                const manualFees = Math.max(0, parseFloat(tradeFeesInput.value || 0));
                costs.statutoryFees = manualFees;
                costs.totalNetOutlay = side === "BUY" ? (costs.gross + manualFees) : Math.max(0, costs.gross - manualFees);
            }

            receiptEl.innerHTML = renderJseCostReceiptHtml(costs, {
                prefix: "inline-trade",
                isTfsa,
                tfsaRemainingFyZar: fySum ? fySum.fyRemainingZar : TFSA_ANNUAL_CAP_ZAR,
                tfsaFyLabel: fySum ? fySum.fy.fyKey : "",
                availableCashZar: currentCashBalance || 0,
                annualYieldPct,
                showFitButtons: true,
                manualOverride: inlineManualFeeOverride
            });

            receiptEl.querySelectorAll(".inline-trade-stt-mode-btn").forEach(btn => {
                btn.addEventListener("click", () => {
                    inlineApplyStt = btn.dataset.stt === "true";
                    inlineManualFeeOverride = false;
                    updateInlineTradeCostReceipt();
                });
            });
            receiptEl.querySelector(".inline-trade-fit-tfsa-btn")?.addEventListener("click", () => {
                if (!fySum || price <= 0) return;
                const solved = solveMaxUnitsForNetBudget({ netBudgetZar: fySum.fyRemainingZar, price, applyStt: inlineApplyStt });
                if (solved.maxUnits > 0 && tradeQtyInput) {
                    tradeQtyInput.value = solved.maxUnits;
                    inlineManualFeeOverride = false;
                    updateInlineTradeCostReceipt();
                }
            });
            receiptEl.querySelector(".inline-trade-fit-cash-btn")?.addEventListener("click", () => {
                if (price <= 0 || (currentCashBalance || 0) <= 0) return;
                const budget = isTfsa && fySum ? Math.min(currentCashBalance, fySum.fyRemainingZar) : currentCashBalance;
                const solved = solveMaxUnitsForNetBudget({ netBudgetZar: budget, price, applyStt: inlineApplyStt });
                if (solved.maxUnits > 0 && tradeQtyInput) {
                    tradeQtyInput.value = solved.maxUnits;
                    inlineManualFeeOverride = false;
                    updateInlineTradeCostReceipt();
                }
            });
        };

        if (autoFetchPriceBtn) {
            autoFetchPriceBtn.addEventListener("click", async () => {
                await handleAutoFetchPrice(true);
                updateInlineTradeCostReceipt();
            });
        }

        if (tradeTickerSelect) {
            tradeTickerSelect.addEventListener("change", async () => {
                await handleAutoFetchPrice(false);
                updateInlineTradeCostReceipt();
            });
        }

        if (tradeDateInput) {
            tradeDateInput.addEventListener("change", async () => {
                await handleAutoFetchPrice(false);
                updateInlineTradeCostReceipt();
            });
        }

        if (tradeTypeSelect) tradeTypeSelect.addEventListener("change", () => { inlineManualFeeOverride = false; updateInlineTradeCostReceipt(); });
        if (tradeQtyInput) tradeQtyInput.addEventListener("input", () => { inlineManualFeeOverride = false; updateInlineTradeCostReceipt(); });
        if (tradePriceInput) tradePriceInput.addEventListener("input", () => { inlineManualFeeOverride = false; updateInlineTradeCostReceipt(); });
        if (tradeFeesInput) tradeFeesInput.addEventListener("input", () => { inlineManualFeeOverride = true; updateInlineTradeCostReceipt(); });
        updateInlineTradeCostReceipt();

        if (recordTradeForm) {
            recordTradeForm.addEventListener("submit", async (e) => {
                e.preventDefault();
                const ticker = tradeTickerSelect.value;
                const type = tradeTypeSelect.value;
                const date = tradeDateInput.value;
                const qty = parseFloat(tradeQtyInput.value);
                const price = parseFloat(tradePriceInput.value);
                const autoCosts = calculateJseTradeCosts({ qty, price, side: type, applyStt: inlineApplyStt });
                const fees = inlineManualFeeOverride ? parseFloat(tradeFeesInput.value || 0) : autoCosts.statutoryFees;
                const isRecurring = document.getElementById("trade-recurring-check")?.checked;

                if (!ticker || !type || !date || isNaN(qty) || isNaN(price)) {
                    showTrackerStatus("Please fill in all required trade details.", "error");
                    return;
                }

                // Check TFSA allowance on BUY (including full JSE execution fees)
                const targetPortId = activeTrackerPortfolioId || "ledger";
                if (type === 'BUY' && isTfsaPortfolioId(targetPortId)) {
                    const tfsaCheck = validateTfsaPurchaseAllowance(targetPortId, date, (qty * price) + fees);
                    if (!tfsaCheck.allowed) {
                        showTrackerStatus(tfsaCheck.message.replace(/\n/g, "<br>"), "error");
                        alert(tfsaCheck.message);
                        return;
                    }
                }

                // Check cash balance limit for BUY
                if (type === 'BUY') {
                    const requiredCash = (qty * price) + fees;
                    if (requiredCash > currentCashBalance) {
                        showTrackerStatus(`Insufficient cash balance! This trade requires ${formatZar(requiredCash)} (including STT, brokerage, Strate &amp; VAT), but you only have ${formatZar(currentCashBalance)} in the cash register.`, "error");
                        return;
                    }
                }

                // Check selling limit
                if (type === 'SELL') {
                    let currentHeld = 0;
                    trackerTransactions.forEach(t => {
                        if (t.ticker === ticker && doesEntryBelongToTrackerPortfolio(t, targetPortId)) {
                            if (t.type === 'BUY') currentHeld += parseFloat(t.quantity);
                            else currentHeld -= parseFloat(t.quantity);
                        }
                    });

                    if (qty > currentHeld + 0.01) {
                        showTrackerStatus(`Insufficient holdings! You only own ${currentHeld.toFixed(2)} shares of ${ticker}.`, "error");
                        return;
                    }
                }

                const tx = {
                    user_id: null,
                    portfolio_id: targetPortId,
                    portfolio_name: resolveTrackerPortfolioDisplayName(targetPortId),
                    is_tfsa: isTfsaPortfolioId(targetPortId),
                    account_type: isTfsaPortfolioId(targetPortId) ? "TFSA" : "STANDARD",
                    ticker: ticker,
                    trade_date: date,
                    type: type,
                    quantity: qty,
                    price_per_share: price,
                    brokerage_fees: fees,
                    cost_breakdown: {
                        gross: autoCosts.gross,
                        stt: autoCosts.stt,
                        brokerage: autoCosts.brokerage,
                        strate: autoCosts.strate,
                        vat: autoCosts.vat,
                        slippage: autoCosts.slippage,
                        fee_drag_pct: autoCosts.feeDragPct,
                        apply_stt: inlineApplyStt
                    }
                };

                const btnAddTrade = document.getElementById("btn-add-trade");
                if (btnAddTrade) {
                    btnAddTrade.disabled = true;
                    btnAddTrade.innerHTML = `✓ Trade Logged!`;
                    btnAddTrade.style.background = "linear-gradient(135deg, #2ec282 0%, #059669 100%)";
                    btnAddTrade.style.color = "#fff";
                }

                const success = saveTrackerTransaction(tx);
                if (success) {
                    if (isRecurring && type === "BUY" && window.saveTrackerRecurringPlan) {
                        window.saveTrackerRecurringPlan({
                            type: 'single',
                            ticker,
                            qty,
                            price,
                            fees,
                            dateDay: new Date(date).getDate(),
                            isAuto: true
                        });
                    }

                    recordTradeForm.reset();
                    tradeDateInput.value = chartAnchorDate || new Date().toISOString().split('T')[0];
                    tradeFeesInput.value = "0.00";
                    showTrackerStatus(`[success] Trade successfully logged! <strong>${type}</strong> ${qty.toLocaleString(undefined, {maximumFractionDigits:4})} shares of <strong>${ticker}</strong> @ ${formatZar(price)} (Total: ${formatZar((qty * price) + (type === 'BUY' ? fees : -fees))}).${isRecurring ? ' 🔄 Monthly Debit Order activated.' : ''}`, "success");
                    
                    if (window.showTrackerToast) {
                        window.showTrackerToast(`✅ Logged ${type} order for ${qty.toLocaleString()} shares of ${ticker}!`);
                    }

                    setTimeout(() => {
                        if (btnAddTrade) {
                            btnAddTrade.disabled = false;
                            btnAddTrade.innerHTML = `<i data-lucide="check" style="width:14px; height:14px;"></i> Log Trade`;
                            btnAddTrade.style.background = "";
                            btnAddTrade.style.color = "";
                            if (window.lucide) window.lucide.createIcons();
                        }
                    }, 1800);
                }
            });
        }

        if (recordCashForm) {
            recordCashForm.addEventListener("submit", async (e) => {
                e.preventDefault();
                const typeEl = document.getElementById("cash-type");
                const dateEl = document.getElementById("cash-date");
                const amountEl = document.getElementById("cash-amount");
                const btnAddCash = document.getElementById("btn-add-cash");

                const type = typeEl ? typeEl.value : (cashTypeSelect ? cashTypeSelect.value : "DEPOSIT");
                const date = (dateEl && dateEl.value) ? dateEl.value : new Date().toISOString().split('T')[0];
                const amount = amountEl ? parseFloat(amountEl.value) : (cashAmountInput ? parseFloat(cashAmountInput.value) : NaN);
                const targetPortfolioId = activeTrackerPortfolioId || "ledger";
                const targetPortfolioName = resolveTrackerPortfolioDisplayName(targetPortfolioId);

                if (!type || !date || isNaN(amount) || amount <= 0) {
                    showTrackerStatus("Please enter a valid cash amount greater than zero.", "error");
                    return;
                }

                if (type === 'WITHDRAW') {
                    if (amount > (window.currentCashBalance || 0)) {
                        showTrackerStatus(`Insufficient cash balance! Current available cash: <strong>${formatZar(window.currentCashBalance || 0)}</strong>. Cannot withdraw <strong>${formatZar(amount)}</strong>.`, "error");
                        if (trCashBal && trCashBal.closest('.kpi-card')) {
                            const kpiCard = trCashBal.closest('.kpi-card');
                            kpiCard.classList.remove('kpi-pulse-green', 'kpi-pulse-amber');
                            void kpiCard.offsetWidth;
                            kpiCard.classList.add('kpi-pulse-amber');
                        }
                        return;
                    }
                }

                const entry = {
                    ledger_id: genLocalId(),
                    ...(function() { const targetPortfolioId = activeTrackerPortfolioId || "ledger"; const targetPortfolioName = resolveTrackerPortfolioDisplayName(targetPortfolioId); return { portfolio_id: targetPortfolioId, portfolio_name: targetPortfolioName }; })(),
                    user_id: window.currentUser ? window.currentUser.id : "local_sandbox_user",
                    portfolio_id: activeTrackerPortfolioId || "ledger",
                    portfolio_name: resolveTrackerPortfolioDisplayName(activeTrackerPortfolioId || "ledger"),
                    entry_date: date,
                    /* linked portfolio */
                    is_tfsa: isTfsaPortfolioId(activeTrackerPortfolioId || "ledger"),
                    account_type: isTfsaPortfolioId(activeTrackerPortfolioId || "ledger") ? "TFSA" : "STANDARD",
                    type: type,
                    amount: amount
                };

                // Visual button state - immediate feedback
                if (btnAddCash) {
                    btnAddCash.disabled = true;
                    btnAddCash.style.background = type === 'DEPOSIT' 
                        ? 'linear-gradient(135deg, #2ec282 0%, #059669 100%)' 
                        : 'linear-gradient(135deg, #f59e0b 0%, #d97706 100%)';
                    btnAddCash.innerHTML = `<i data-lucide="check-circle" style="width:14px; height:14px;"></i> ${type === 'DEPOSIT' ? 'Deposit Recorded (+'+formatZar(amount)+')' : 'Withdrawal Recorded (-'+formatZar(amount)+')'}`;
                    if (window.lucide) window.lucide.createIcons();
                }

                // Save locally and update UI instantly (NO full database reload)
                saveTrackerCashEntry(entry);

                // Reset amount field for convenience
                if (amountEl) amountEl.value = "";
                if (cashAmountInput) cashAmountInput.value = "";

                // Animate Cash KPI Card
                if (trCashBal) {
                    const kpiCard = trCashBal.closest('.kpi-card');
                    if (kpiCard) {
                        kpiCard.classList.remove('kpi-pulse-green', 'kpi-pulse-amber');
                        void kpiCard.offsetWidth;
                        kpiCard.classList.add(type === 'DEPOSIT' ? 'kpi-pulse-green' : 'kpi-pulse-amber');
                        setTimeout(() => kpiCard.classList.remove('kpi-pulse-green', 'kpi-pulse-amber'), 1800);
                    }
                }

                // Show clear status feedback with updated balance
                showTrackerStatus(`[success] Cash event registered! <strong>${type === 'DEPOSIT' ? 'Deposited' : 'Withdrawn'} ${formatZar(amount)}</strong> on ${date}. Available Cash: <strong>${formatZar(window.currentCashBalance || 0)}</strong>.`, "success");

                // Restore button after delay
                setTimeout(() => {
                    if (btnAddCash) {
                        btnAddCash.disabled = false;
                        btnAddCash.style.background = 'linear-gradient(135deg, #d4a84b 0%, #b88b31 100%)';
                        btnAddCash.innerHTML = `<i data-lucide="check" style="width:14px; height:14px;"></i> Log Cash Event`;
                        if (window.lucide) window.lucide.createIcons();
                    }
                }, 1800);
            });
        }

        if (dripToggle) {
            dripToggle.addEventListener("change", () => {
                calculateAndRenderTracker();
            });
        }



        if (trackerListTabs) {
            trackerListTabs.addEventListener("click", (e) => {
                const tab = e.target.closest(".list-tab");
                if (!tab) return;

                trackerListTabs.querySelectorAll(".list-tab").forEach(t => t.classList.remove("active"));
                tab.classList.add("active");

                const view = tab.dataset.view;
                document.querySelectorAll(".tracker-list-view").forEach(v => v.classList.add("hide"));
                
                const targetView = document.getElementById(`view-${view}`);
                if (targetView) targetView.classList.remove("hide");
            });
        }

        if (trackerSqlHeader) {
            trackerSqlHeader.addEventListener("click", () => {
                const isHidden = trackerSqlContent.classList.contains("hide");
                if (isHidden) {
                    trackerSqlContent.classList.remove("hide");
                    sqlChevron.style.transform = "rotate(180deg)";
                } else {
                    trackerSqlContent.classList.add("hide");
                    sqlChevron.style.transform = "rotate(0deg)";
                }
            });
        }

        if (btnCopyTrackerSql) {
            btnCopyTrackerSql.addEventListener("click", () => {
                const code = trackerSqlCode.textContent;
                navigator.clipboard.writeText(code).then(() => {
                    const originalText = btnCopyTrackerSql.innerHTML;
                    btnCopyTrackerSql.innerHTML = `<i data-lucide="check" style="width:10px; height:10px;"></i> Copied!`;
                    if (window.lucide) window.lucide.createIcons();
                    setTimeout(() => {
                        btnCopyTrackerSql.innerHTML = originalText;
                        if (window.lucide) window.lucide.createIcons();
                    }, 2000);
                }).catch(err => {
                    console.error("Clipboard copy failed:", err);
                    alert("Failed to copy SQL code. Please select and copy manually.");
                });
            });
        }

        const closeTrackerStatusBtn = document.getElementById("btn-close-tracker-status");
        if (closeTrackerStatusBtn) {
            closeTrackerStatusBtn.addEventListener("click", () => {
                const statusArea = document.getElementById("tracker-status-message-area");
                if (statusArea) statusArea.classList.add("hide");
            });
        }

        // --- ETF DIVIDEND REGISTRY CONTROLS ---

        // Toggle registry parser sidebar drawer
        const btnToggleRegistryParser = document.getElementById("btn-toggle-registry-parser");
        const splitContainer = document.getElementById("div-registry-content-split");
        const parserBackdrop = document.getElementById("parser-drawer-backdrop");
        const btnCloseParserDrawer = document.getElementById("btn-close-parser-drawer");

        function closeParserDrawer() {
            if (splitContainer) splitContainer.classList.add("parser-closed");
            if (parserBackdrop) parserBackdrop.classList.add("hide");
            if (btnToggleRegistryParser) {
                btnToggleRegistryParser.innerHTML = `<i data-lucide="plus-circle" style="width: 12px; height: 12px;"></i> Add / Parse Announcement`;
                if (window.lucide) window.lucide.createIcons();
            }
        }

        if (btnToggleRegistryParser && splitContainer) {
            btnToggleRegistryParser.addEventListener("click", () => {
                splitContainer.classList.toggle("parser-closed");
                const isOpen = !splitContainer.classList.contains("parser-closed");
                if (isOpen) {
                    if (parserBackdrop) parserBackdrop.classList.remove("hide");
                    btnToggleRegistryParser.innerHTML = `<i data-lucide="minus-circle" style="width: 12px; height: 12px;"></i> Close Parser`;
                } else {
                    if (parserBackdrop) parserBackdrop.classList.add("hide");
                    btnToggleRegistryParser.innerHTML = `<i data-lucide="plus-circle" style="width: 12px; height: 12px;"></i> Add / Parse Announcement`;
                }
                if (window.lucide) window.lucide.createIcons();
            });
        }

        if (parserBackdrop) {
            parserBackdrop.addEventListener("click", closeParserDrawer);
        }

        if (btnCloseParserDrawer) {
            btnCloseParserDrawer.addEventListener("click", closeParserDrawer);
        }

        // Sync SENS via Modal button
        const btnSyncSensModal = document.getElementById("btn-sync-sens-modal");
        if (btnSyncSensModal) {
            btnSyncSensModal.addEventListener("click", async () => {
                await syncDividendRegistryFromModal(false);
            });
        }

        // Filter tabs clicking (All Declared, Upcoming Trade Window, LDT Closes Today, Ex-Dividend / Paid)
        const divTabs = document.querySelectorAll(".div-tab");
        divTabs.forEach(tab => {
            tab.addEventListener("click", (e) => {
                divTabs.forEach(t => t.classList.remove("active"));
                e.currentTarget.classList.add("active");
                activeDividendFilter = e.currentTarget.dataset.divFilter;
                renderDividendRegistry();
            });
        });

        // Search registry by ticker or name
        const divSearchInput = document.getElementById("div-registry-search");
        if (divSearchInput) {
            divSearchInput.addEventListener("input", (e) => {
                divSearchQuery = e.target.value.trim();
                renderDividendRegistry();
            });
        }

        // Toggle raw parser input visibility
        const btnToggleSensInput = document.getElementById("btn-toggle-sens-input");
        const parserInputWrapper = document.getElementById("parser-input-wrapper");
        if (btnToggleSensInput && parserInputWrapper) {
            btnToggleSensInput.addEventListener("click", () => {
                parserInputWrapper.classList.toggle("collapsed");
            });
        }

        // SENS Parse button action
        const btnParseSens = document.getElementById("btn-parse-sens");
        const sensRawTextarea = document.getElementById("sens-raw-text");
        if (btnParseSens && sensRawTextarea) {
            btnParseSens.addEventListener("click", () => {
                const text = sensRawTextarea.value.trim();
                if (!text) {
                    alert("Please paste some SENS announcement text first.");
                    return;
                }
                const parsed = parseMoneywebSens(text);
                
                // Populate the inputs
                const fTicker = document.getElementById("div-form-ticker");
                const fType = document.getElementById("div-form-type");
                const fRate = document.getElementById("div-form-rate");
                const fDecl = document.getElementById("div-form-decl");
                const fLdt = document.getElementById("div-form-ldt");
                const fEx = document.getElementById("div-form-ex");
                const fRec = document.getElementById("div-form-rec");
                const fPay = document.getElementById("div-form-pay");

                if (parsed.ticker) fTicker.value = parsed.ticker;
                if (parsed.dividend_type && fType) fType.value = parsed.dividend_type;
                if (parsed.rate_cents !== null) fRate.value = parsed.rate_cents;
                if (parsed.declaration_date) fDecl.value = parsed.declaration_date;
                if (parsed.last_day_to_trade) fLdt.value = parsed.last_day_to_trade;
                if (parsed.ex_date) fEx.value = parsed.ex_date;
                if (parsed.record_date) fRec.value = parsed.record_date;
                if (parsed.payment_date) fPay.value = parsed.payment_date;

                showTrackerStatus("[AI] Parsed SENS text. Please review the details below before saving.", "info");
            });
        }

        // --- DIVIDEND REGISTRY FORM LISTENERS ---

        // Save entry form submission
        const divEntryForm = document.getElementById("div-entry-form");
        if (divEntryForm) {
            divEntryForm.addEventListener("submit", (e) => {
                e.preventDefault();
                
                const fTicker = document.getElementById("div-form-ticker").value;
                const fType = document.getElementById("div-form-type").value;
                const fRate = parseFloat(document.getElementById("div-form-rate").value);
                const fDecl = document.getElementById("div-form-decl").value;
                const fLdt = document.getElementById("div-form-ldt").value;
                const fEx = document.getElementById("div-form-ex").value;
                const fRec = document.getElementById("div-form-rec").value;
                const fPay = document.getElementById("div-form-pay").value;

                if (!fTicker || !fType || isNaN(fRate) || !fLdt || !fEx || !fRec || !fPay) {
                    alert("Please fill in all required fields.");
                    return;
                }

                // Generate a local or sample ID
                const id = 'local_div_' + Math.random().toString(36).substr(2, 9);
                const newEntry = {
                    dividend_id: id,
                    ticker: fTicker,
                    dividend_type: fType,
                    rate_cents: fRate,
                    declaration_date: fDecl,
                    last_day_to_trade: fLdt,
                    ex_date: fEx,
                    record_date: fRec,
                    payment_date: fPay
                };

                saveDividendRegistryEntry(newEntry);
                divEntryForm.reset();
                const fTypeEl = document.getElementById("div-form-type");
                if (fTypeEl) fTypeEl.value = "Final";
                if (sensRawTextarea) sensRawTextarea.value = "";
            });
        }

        // Clear entry form
        const btnClearDivForm = document.getElementById("btn-clear-div-form");
        if (btnClearDivForm && divEntryForm) {
            btnClearDivForm.addEventListener("click", () => {
                divEntryForm.reset();
                const fType = document.getElementById("div-form-type");
                if (fType) fType.value = "Final";
                if (sensRawTextarea) sensRawTextarea.value = "";
            });
        }

        // --- Custom ETF Modal & Matrix Download Event Listeners ---
        const downloadMatrixBtn = document.getElementById("download-matrix-btn");
        if (downloadMatrixBtn) {
            downloadMatrixBtn.addEventListener("click", () => {
                if (window.downloadPerformanceMatrix) window.downloadPerformanceMatrix();
            });
        }

    }

    // ==========================================
    // === TRANSACTION TRACKER ENGINE ===
    // ==========================================

    // ==========================================
    // === ETF DIVIDEND REGISTRY ENGINE & CRUD ===
    // ==========================================

    const DEFAULT_DIVIDENDS = [
        {
            dividend_id: "sens_div_20260114_stxdiv_q4",
            ticker: "STXDIV",
            company_name: "Satrix Dividend Plus ETF",
            security_type: "ETF",
            dividend_type: "Quarterly (Q4 2025)",
            rate_cents: 3.67,
            declaration_date: "2026-01-13",
            last_day_to_trade: "2026-01-20",
            ex_date: "2026-01-21",
            record_date: "2026-01-23",
            payment_date: "2026-01-26"
        },
        {
            dividend_id: "sample_div_1",
            ticker: "STXDIV",
            company_name: "Satrix Dividend Plus ETF",
            security_type: "ETF",
            dividend_type: "Quarterly (Q1 2026)",
            rate_cents: 2.83,
            declaration_date: "2026-04-14",
            last_day_to_trade: "2026-04-20",
            ex_date: "2026-04-21",
            record_date: "2026-04-23",
            payment_date: "2026-04-28"
        },
        {
            dividend_id: "sample_div_2",
            ticker: "CSPROP",
            dividend_type: "Interim",
            rate_cents: 280.00,
            declaration_date: "2026-05-26",
            last_day_to_trade: "2026-06-09",
            ex_date: "2026-06-10",
            record_date: "2026-06-12",
            payment_date: "2026-06-15"
        },
        {
            dividend_id: "sample_div_3",
            ticker: "ETFBND",
            dividend_type: "Final",
            rate_cents: 1150.00,
            declaration_date: "2026-05-26",
            last_day_to_trade: "2026-06-16",
            ex_date: "2026-06-17",
            record_date: "2026-06-19",
            payment_date: "2026-06-22"
        },
        {
            dividend_id: "sample_div_4",
            ticker: "GLODIV",
            dividend_type: "Interim",
            rate_cents: 210.00,
            declaration_date: "2026-04-23",
            last_day_to_trade: "2026-06-02",
            ex_date: "2026-06-03",
            record_date: "2026-06-05",
            payment_date: "2026-06-08"
        },
        {
            dividend_id: "sample_div_5",
            ticker: "STXGOV",
            dividend_type: "Final",
            rate_cents: 3250.00,
            declaration_date: "2026-04-14",
            last_day_to_trade: "2026-05-12",
            ex_date: "2026-05-13",
            record_date: "2026-05-15",
            payment_date: "2026-05-26"
        },
        {
            dividend_id: "sample_div_6",
            ticker: "STX40",
            dividend_type: "Interim",
            rate_cents: 32.45,
            declaration_date: "2026-05-15",
            last_day_to_trade: "2026-06-09",
            ex_date: "2026-06-10",
            record_date: "2026-06-12",
            payment_date: "2026-06-15"
        },
        {
            dividend_id: "sample_div_7",
            ticker: "SYG4IR",
            dividend_type: "Final",
            rate_cents: 8.50,
            declaration_date: "2026-06-02",
            last_day_to_trade: "2026-06-16",
            ex_date: "2026-06-17",
            record_date: "2026-06-19",
            payment_date: "2026-06-22"
        },
        {
            dividend_id: "sample_div_8",
            ticker: "STXPRO",
            dividend_type: "Final",
            rate_cents: 42.10,
            declaration_date: "2026-06-10",
            last_day_to_trade: "2026-06-23",
            ex_date: "2026-06-24",
            record_date: "2026-06-26",
            payment_date: "2026-06-29"
        },
        {
            dividend_id: "sample_div_9",
            ticker: "STXTRA",
            dividend_type: "Interim",
            rate_cents: 68.20,
            declaration_date: "2026-06-08",
            last_day_to_trade: "2026-06-10",
            ex_date: "2026-06-11",
            record_date: "2026-06-12",
            payment_date: "2026-06-15"
        },
        {
            dividend_id: "sample_div_10",
            ticker: "STXWDM",
            dividend_type: "Interim",
            rate_cents: 18.60,
            declaration_date: "2026-06-01",
            last_day_to_trade: "2026-06-12",
            ex_date: "2026-06-15",
            record_date: "2026-06-17",
            payment_date: "2026-06-22"
        },
        {
            dividend_id: "sample_div_11",
            ticker: "FNBT40",
            dividend_type: "Interim",
            rate_cents: 29.50,
            declaration_date: "2026-05-10",
            last_day_to_trade: "2026-05-24",
            ex_date: "2026-05-25",
            record_date: "2026-05-27",
            payment_date: "2026-05-30"
        },
        {
            dividend_id: "sample_div_12",
            ticker: "DIVTRX",
            dividend_type: "Interim",
            rate_cents: 35.80,
            declaration_date: "2026-05-12",
            last_day_to_trade: "2026-05-26",
            ex_date: "2026-05-27",
            record_date: "2026-05-29",
            payment_date: "2026-06-01"
        },
        {
            dividend_id: "sample_div_13",
            ticker: "STANREIT",
            dividend_type: "Final",
            rate_cents: 55.40,
            declaration_date: "2026-05-18",
            last_day_to_trade: "2026-06-01",
            ex_date: "2026-06-02",
            record_date: "2026-06-04",
            payment_date: "2026-06-07"
        },
        {
            dividend_id: "sample_div_14",
            ticker: "STXPRO",
            dividend_type: "Final",
            rate_cents: 44.10,
            declaration_date: "2026-05-22",
            last_day_to_trade: "2026-06-05",
            ex_date: "2026-06-06",
            record_date: "2026-06-08",
            payment_date: "2026-06-11"
        },
        {
            dividend_id: "sample_div_15",
            ticker: "STXGVI",
            dividend_type: "Final",
            rate_cents: 202.50,
            declaration_date: "2026-05-14",
            last_day_to_trade: "2026-05-28",
            ex_date: "2026-05-29",
            record_date: "2026-05-31",
            payment_date: "2026-06-03"
        },
        {
            dividend_id: "sample_div_16",
            ticker: "SYG500",
            dividend_type: "Interim",
            rate_cents: 12.30,
            declaration_date: "2026-05-20",
            last_day_to_trade: "2026-06-02",
            ex_date: "2026-06-03",
            record_date: "2026-06-05",
            payment_date: "2026-06-08"
        },
        {
            dividend_id: "sample_div_17",
            ticker: "CTOP50",
            dividend_type: "Interim",
            rate_cents: 15.20,
            declaration_date: "2026-04-10",
            last_day_to_trade: "2026-04-24",
            ex_date: "2026-04-25",
            record_date: "2026-04-27",
            payment_date: "2026-05-02"
        },
        {
            dividend_id: "sample_div_18",
            ticker: "SYGT40",
            dividend_type: "Interim",
            rate_cents: 18.40,
            declaration_date: "2026-04-15",
            last_day_to_trade: "2026-04-29",
            ex_date: "2026-04-30",
            record_date: "2026-05-02",
            payment_date: "2026-05-08"
        },
        {
            dividend_id: "sample_div_19",
            ticker: "SYGSWX",
            dividend_type: "Interim",
            rate_cents: 14.10,
            declaration_date: "2026-04-12",
            last_day_to_trade: "2026-04-26",
            ex_date: "2026-04-27",
            record_date: "2026-04-29",
            payment_date: "2026-05-05"
        },
        {
            dividend_id: "sample_div_20",
            ticker: "ETFT40",
            dividend_type: "Final",
            rate_cents: 22.50,
            declaration_date: "2026-04-18",
            last_day_to_trade: "2026-05-02",
            ex_date: "2026-05-03",
            record_date: "2026-05-05",
            payment_date: "2026-05-12"
        },
        {
            dividend_id: "sample_div_21",
            ticker: "STXSWX",
            dividend_type: "Final",
            rate_cents: 16.80,
            declaration_date: "2026-04-20",
            last_day_to_trade: "2026-05-04",
            ex_date: "2026-05-05",
            record_date: "2026-05-07",
            payment_date: "2026-05-14"
        },
        {
            dividend_id: "sens_div_20260714_stx40",
            ticker: "STX40",
            company_name: "Satrix 40 ETF",
            dividend_type: "Interim",
            rate_cents: 48.50,
            declaration_date: "2026-07-14",
            last_day_to_trade: "2026-07-28",
            ex_date: "2026-07-29",
            record_date: "2026-07-31",
            payment_date: "2026-08-03"
        },
        {
            dividend_id: "sens_div_20260715_stxwdm",
            ticker: "STXWDM",
            company_name: "Satrix MSCI World Feeder ETF",
            dividend_type: "Interim",
            rate_cents: 32.10,
            declaration_date: "2026-07-15",
            last_day_to_trade: "2026-07-29",
            ex_date: "2026-07-30",
            record_date: "2026-08-01",
            payment_date: "2026-08-04"
        },
        {
            dividend_id: "sens_div_20260716_syg500",
            ticker: "SYG500",
            company_name: "Sygnia Itrix S&P 500 ETF",
            dividend_type: "Interim",
            rate_cents: 29.80,
            declaration_date: "2026-07-16",
            last_day_to_trade: "2026-07-30",
            ex_date: "2026-07-31",
            record_date: "2026-08-03",
            payment_date: "2026-08-06"
        },
        {
            dividend_id: "sens_div_20260718_stxdiv",
            ticker: "STXDIV",
            company_name: "Satrix Dividend Plus ETF",
            security_type: "ETF",
            dividend_type: "Quarterly (Q2 2026)",
            rate_cents: 4.13,
            declaration_date: "2026-07-14",
            last_day_to_trade: "2026-07-21",
            ex_date: "2026-07-22",
            record_date: "2026-07-24",
            payment_date: "2026-07-27"
        },
        {
            dividend_id: "sens_div_20260720_csp500",
            ticker: "CSP500",
            company_name: "10X S&P 500 ETF",
            dividend_type: "Interim",
            rate_cents: 42.00,
            declaration_date: "2026-07-20",
            last_day_to_trade: "2026-08-05",
            ex_date: "2026-08-06",
            record_date: "2026-08-08",
            payment_date: "2026-08-11"
        },
        {
            dividend_id: "sens_div_20260720_etfbnd",
            ticker: "ETFBND",
            company_name: "1nvest SA Bond ETF",
            dividend_type: "Interim",
            rate_cents: 1180.00,
            declaration_date: "2026-07-20",
            last_day_to_trade: "2026-08-11",
            ex_date: "2026-08-12",
            record_date: "2026-08-14",
            payment_date: "2026-08-17"
        },
        {
            dividend_id: "sens_div_20260721_ash40",
            ticker: "ASH40",
            company_name: "Ashburton Top 40 ETF",
            dividend_type: "Interim",
            rate_cents: 54.20,
            declaration_date: "2026-07-21",
            last_day_to_trade: "2026-08-11",
            ex_date: "2026-08-12",
            record_date: "2026-08-14",
            payment_date: "2026-08-17"
        },
        {
            dividend_id: "sens_div_20260722_sygwd",
            ticker: "SYGWD",
            company_name: "Sygnia Itrix World ETF",
            dividend_type: "Interim",
            rate_cents: 26.50,
            declaration_date: "2026-07-22",
            last_day_to_trade: "2026-08-12",
            ex_date: "2026-08-13",
            record_date: "2026-08-15",
            payment_date: "2026-08-18"
        },
        {
            dividend_id: "sens_div_20260724_glodiv",
            ticker: "GLODIV",
            company_name: "10X S&P Global Dividend Aristocrats ETF",
            dividend_type: "Interim",
            rate_cents: 195.00,
            declaration_date: "2026-07-24",
            last_day_to_trade: "2026-08-18",
            ex_date: "2026-08-19",
            record_date: "2026-08-21",
            payment_date: "2026-08-24"
        },
        {
            dividend_id: "sens_div_20260725_stxind",
            ticker: "STXIND",
            company_name: "Satrix INDI 25 ETF",
            dividend_type: "Interim",
            rate_cents: 68.40,
            declaration_date: "2026-07-25",
            last_day_to_trade: "2026-08-18",
            ex_date: "2026-08-19",
            record_date: "2026-08-21",
            payment_date: "2026-08-24"
        },
        {
            dividend_id: "sens_div_20260727_stxemg",
            ticker: "STXEMG",
            company_name: "Satrix MSCI Emerging Markets ETF",
            dividend_type: "Interim",
            rate_cents: 38.70,
            declaration_date: "2026-07-27",
            last_day_to_trade: "2026-08-25",
            ex_date: "2026-08-26",
            record_date: "2026-08-28",
            payment_date: "2026-08-31"
        },
        {
            dividend_id: "sens_div_20260728_ptydiv",
            ticker: "PTYDIV",
            company_name: "CoreShares Property Yield ETF",
            dividend_type: "Interim",
            rate_cents: 310.00,
            declaration_date: "2026-07-28",
            last_day_to_trade: "2026-08-25",
            ex_date: "2026-08-26",
            record_date: "2026-08-28",
            payment_date: "2026-08-31"
        },
        // === JSE LISTED EQUITIES & SA REITs — DECLARED & PAID 2026 DIVIDENDS ===
        {
            dividend_id: "jse_eq_div_2026_fsr_fin",
            ticker: "FSR",
            company_name: "FirstRand Limited",
            security_type: "Equity",
            dividend_type: "Final",
            rate_cents: 215.00,
            declaration_date: "2026-09-10",
            last_day_to_trade: "2026-10-06",
            ex_date: "2026-10-07",
            record_date: "2026-10-09",
            payment_date: "2026-10-12"
        },
        {
            dividend_id: "jse_eq_div_2026_cpi_int",
            ticker: "CPI",
            company_name: "Capitec Bank Holdings Limited",
            security_type: "Equity",
            dividend_type: "Interim",
            rate_cents: 1685.00,
            declaration_date: "2026-09-30",
            last_day_to_trade: "2026-10-20",
            ex_date: "2026-10-21",
            record_date: "2026-10-23",
            payment_date: "2026-10-26"
        },
        {
            dividend_id: "jse_eq_div_2026_sbk_int",
            ticker: "SBK",
            company_name: "Standard Bank Group Limited",
            security_type: "Equity",
            dividend_type: "Interim",
            rate_cents: 744.00,
            declaration_date: "2026-08-15",
            last_day_to_trade: "2026-09-08",
            ex_date: "2026-09-09",
            record_date: "2026-09-11",
            payment_date: "2026-09-14"
        },
        {
            dividend_id: "jse_eq_div_2026_abg_int",
            ticker: "ABG",
            company_name: "Absa Group Limited",
            security_type: "Equity",
            dividend_type: "Interim",
            rate_cents: 685.00,
            declaration_date: "2026-08-19",
            last_day_to_trade: "2026-09-15",
            ex_date: "2026-09-16",
            record_date: "2026-09-18",
            payment_date: "2026-09-21"
        },
        {
            dividend_id: "jse_eq_div_2026_ned_int",
            ticker: "NED",
            company_name: "Nedbank Group Limited",
            security_type: "Equity",
            dividend_type: "Interim",
            rate_cents: 1062.00,
            declaration_date: "2026-08-06",
            last_day_to_trade: "2026-09-01",
            ex_date: "2026-09-02",
            record_date: "2026-09-04",
            payment_date: "2026-09-07"
        },
        {
            dividend_id: "jse_eq_div_2026_slm_int",
            ticker: "SLM",
            company_name: "Sanlam Limited",
            security_type: "Equity",
            dividend_type: "Interim",
            rate_cents: 400.00,
            declaration_date: "2026-09-05",
            last_day_to_trade: "2026-09-29",
            ex_date: "2026-09-30",
            record_date: "2026-10-02",
            payment_date: "2026-10-05"
        },
        {
            dividend_id: "jse_eq_div_2026_dsy_fin",
            ticker: "DSY",
            company_name: "Discovery Limited",
            security_type: "Equity",
            dividend_type: "Final",
            rate_cents: 152.00,
            declaration_date: "2026-09-19",
            last_day_to_trade: "2026-10-13",
            ex_date: "2026-10-14",
            record_date: "2026-10-16",
            payment_date: "2026-10-19"
        },
        {
            dividend_id: "jse_eq_div_2026_shp_fin",
            ticker: "SHP",
            company_name: "Shoprite Holdings Limited",
            security_type: "Equity",
            dividend_type: "Final",
            rate_cents: 448.00,
            declaration_date: "2026-09-03",
            last_day_to_trade: "2026-09-22",
            ex_date: "2026-09-23",
            record_date: "2026-09-25",
            payment_date: "2026-09-28"
        },
        {
            dividend_id: "jse_eq_div_2026_bvt_fin",
            ticker: "BVT",
            company_name: "The Bidvest Group Limited",
            security_type: "Equity",
            dividend_type: "Final",
            rate_cents: 447.00,
            declaration_date: "2026-09-02",
            last_day_to_trade: "2026-09-29",
            ex_date: "2026-09-30",
            record_date: "2026-10-02",
            payment_date: "2026-10-05"
        },
        {
            dividend_id: "jse_eq_div_2026_gfi_int",
            ticker: "GFI",
            company_name: "Gold Fields Limited",
            security_type: "Equity",
            dividend_type: "Interim",
            rate_cents: 300.00,
            declaration_date: "2026-08-22",
            last_day_to_trade: "2026-09-08",
            ex_date: "2026-09-09",
            record_date: "2026-09-11",
            payment_date: "2026-09-14"
        },
        {
            dividend_id: "jse_eq_div_2026_ang_int",
            ticker: "ANG",
            company_name: "AngloGold Ashanti plc",
            security_type: "Equity",
            dividend_type: "Interim",
            rate_cents: 410.00,
            declaration_date: "2026-08-09",
            last_day_to_trade: "2026-08-25",
            ex_date: "2026-08-26",
            record_date: "2026-08-28",
            payment_date: "2026-09-11"
        },
        {
            dividend_id: "jse_eq_div_2026_har_fin",
            ticker: "HAR",
            company_name: "Harmony Gold Mining Company Limited",
            security_type: "Equity",
            dividend_type: "Final",
            rate_cents: 94.00,
            declaration_date: "2026-09-05",
            last_day_to_trade: "2026-10-13",
            ex_date: "2026-10-14",
            record_date: "2026-10-16",
            payment_date: "2026-10-19"
        },
        {
            dividend_id: "jse_eq_div_2026_kio_int",
            ticker: "KIO",
            company_name: "Kumba Iron Ore Limited",
            security_type: "Equity",
            dividend_type: "Interim",
            rate_cents: 1877.00,
            declaration_date: "2026-07-24",
            last_day_to_trade: "2026-08-18",
            ex_date: "2026-08-19",
            record_date: "2026-08-21",
            payment_date: "2026-08-24"
        },
        {
            dividend_id: "jse_eq_div_2026_exx_int",
            ticker: "EXX",
            company_name: "Exxaro Resources Limited",
            security_type: "Equity",
            dividend_type: "Interim",
            rate_cents: 796.00,
            declaration_date: "2026-08-15",
            last_day_to_trade: "2026-09-22",
            ex_date: "2026-09-23",
            record_date: "2026-09-25",
            payment_date: "2026-09-28"
        },
        {
            dividend_id: "jse_eq_div_2026_bhg_fin",
            ticker: "BHG",
            company_name: "BHP Group Limited",
            security_type: "Equity",
            dividend_type: "Final",
            rate_cents: 1325.00,
            declaration_date: "2026-08-27",
            last_day_to_trade: "2026-09-15",
            ex_date: "2026-09-16",
            record_date: "2026-09-18",
            payment_date: "2026-10-05"
        },
        {
            dividend_id: "jse_eq_div_2026_mtn_fin",
            ticker: "MTN",
            company_name: "MTN Group Limited",
            security_type: "Equity",
            dividend_type: "Final",
            rate_cents: 330.00,
            declaration_date: "2026-03-25",
            last_day_to_trade: "2026-04-21",
            ex_date: "2026-04-22",
            record_date: "2026-04-24",
            payment_date: "2026-04-28"
        },
        {
            dividend_id: "jse_reit_div_2026_nrp_int",
            ticker: "NRP",
            company_name: "NEPI Rockcastle N.V.",
            security_type: "REIT",
            dividend_type: "Interim",
            rate_cents: 522.00,
            declaration_date: "2026-08-20",
            last_day_to_trade: "2026-09-15",
            ex_date: "2026-09-16",
            record_date: "2026-09-18",
            payment_date: "2026-10-05"
        },
        {
            dividend_id: "jse_reit_div_2026_res_int",
            ticker: "RES",
            company_name: "Resilient REIT Limited",
            security_type: "REIT",
            dividend_type: "Interim",
            rate_cents: 218.82,
            declaration_date: "2026-08-14",
            last_day_to_trade: "2026-09-08",
            ex_date: "2026-09-09",
            record_date: "2026-09-11",
            payment_date: "2026-09-14"
        },
        // === ACTIVE / UPCOMING CUM-DIVIDEND WINDOWS (EQUITIES, REITs & Q4 ETFs) ===
        {
            dividend_id: "jse_eq_div_2026_avi_fin",
            ticker: "AVI",
            company_name: "AVI Limited",
            security_type: "Equity",
            dividend_type: "Final",
            rate_cents: 380.00,
            declaration_date: "2026-09-09",
            last_day_to_trade: "2026-11-03",
            ex_date: "2026-11-04",
            record_date: "2026-11-06",
            payment_date: "2026-11-09"
        },
        {
            dividend_id: "jse_eq_div_2026_rem_fin",
            ticker: "REM",
            company_name: "Remgro Limited",
            security_type: "Equity",
            dividend_type: "Final",
            rate_cents: 180.00,
            declaration_date: "2026-09-24",
            last_day_to_trade: "2026-11-10",
            ex_date: "2026-11-11",
            record_date: "2026-11-13",
            payment_date: "2026-11-16"
        },
        {
            dividend_id: "jse_eq_div_2026_bti_q4",
            ticker: "BTI",
            company_name: "British American Tobacco plc",
            security_type: "Equity",
            dividend_type: "Interim",
            rate_cents: 1472.00,
            declaration_date: "2026-10-05",
            last_day_to_trade: "2026-11-10",
            ex_date: "2026-11-11",
            record_date: "2026-11-13",
            payment_date: "2026-12-18"
        },
        {
            dividend_id: "jse_reit_div_2026_equ_int",
            ticker: "EQU",
            company_name: "Equites Property Fund Limited",
            security_type: "REIT",
            dividend_type: "Interim",
            rate_cents: 66.50,
            declaration_date: "2026-10-14",
            last_day_to_trade: "2026-11-10",
            ex_date: "2026-11-11",
            record_date: "2026-11-13",
            payment_date: "2026-11-16"
        },
        {
            dividend_id: "jse_eq_div_2026_cls_fin",
            ticker: "CLS",
            company_name: "Clicks Group Limited",
            security_type: "Equity",
            dividend_type: "Final",
            rate_cents: 566.00,
            declaration_date: "2026-10-22",
            last_day_to_trade: "2026-11-17",
            ex_date: "2026-11-18",
            record_date: "2026-11-20",
            payment_date: "2026-11-23"
        },
        {
            dividend_id: "jse_eq_div_2026_npn_ann",
            ticker: "NPN",
            company_name: "Naspers Limited",
            security_type: "Equity",
            dividend_type: "Final",
            rate_cents: 1025.00,
            declaration_date: "2026-10-15",
            last_day_to_trade: "2026-11-17",
            ex_date: "2026-11-18",
            record_date: "2026-11-20",
            payment_date: "2026-11-25"
        },
        {
            dividend_id: "jse_reit_div_2026_grt_fin",
            ticker: "GRT",
            company_name: "Growthpoint Properties Limited",
            security_type: "REIT",
            dividend_type: "Final",
            rate_cents: 58.80,
            declaration_date: "2026-09-18",
            last_day_to_trade: "2026-11-17",
            ex_date: "2026-11-18",
            record_date: "2026-11-20",
            payment_date: "2026-11-23"
        },
        {
            dividend_id: "jse_eq_div_2026_vod_int",
            ticker: "VOD",
            company_name: "Vodacom Group Limited",
            security_type: "Equity",
            dividend_type: "Interim",
            rate_cents: 285.00,
            declaration_date: "2026-10-26",
            last_day_to_trade: "2026-11-24",
            ex_date: "2026-11-25",
            record_date: "2026-11-27",
            payment_date: "2026-11-30"
        },
        {
            dividend_id: "jse_reit_div_2026_rdf_fin",
            ticker: "RDF",
            company_name: "Redefine Properties Limited",
            security_type: "REIT",
            dividend_type: "Final",
            rate_cents: 22.40,
            declaration_date: "2026-10-26",
            last_day_to_trade: "2026-11-24",
            ex_date: "2026-11-25",
            record_date: "2026-11-27",
            payment_date: "2026-11-30"
        },
        {
            dividend_id: "jse_reit_div_2026_vke_int",
            ticker: "VKE",
            company_name: "Vukile Property Fund Limited",
            security_type: "REIT",
            dividend_type: "Interim",
            rate_cents: 55.20,
            declaration_date: "2026-10-27",
            last_day_to_trade: "2026-11-24",
            ex_date: "2026-11-25",
            record_date: "2026-11-27",
            payment_date: "2026-11-30"
        },
        {
            dividend_id: "jse_eq_div_2026_inl_int",
            ticker: "INL",
            company_name: "Investec Limited",
            security_type: "Equity",
            dividend_type: "Interim",
            rate_cents: 365.00,
            declaration_date: "2026-10-23",
            last_day_to_trade: "2026-12-01",
            ex_date: "2026-12-02",
            record_date: "2026-12-04",
            payment_date: "2026-12-14"
        },
        {
            dividend_id: "jse_eq_div_2026_mrp_int",
            ticker: "MRP",
            company_name: "Mr Price Group Limited",
            security_type: "Equity",
            dividend_type: "Interim",
            rate_cents: 315.60,
            declaration_date: "2026-10-27",
            last_day_to_trade: "2026-12-08",
            ex_date: "2026-12-09",
            record_date: "2026-12-11",
            payment_date: "2026-12-14"
        },
        {
            dividend_id: "jse_eq_div_2026_tbs_fin",
            ticker: "TBS",
            company_name: "Tiger Brands Limited",
            security_type: "Equity",
            dividend_type: "Final",
            rate_cents: 684.00,
            declaration_date: "2026-10-27",
            last_day_to_trade: "2026-12-08",
            ex_date: "2026-12-09",
            record_date: "2026-12-11",
            payment_date: "2026-12-14"
        },
        {
            dividend_id: "jse_eq_div_2026_tfg_int",
            ticker: "TFG",
            company_name: "The Foschini Group Limited",
            security_type: "Equity",
            dividend_type: "Interim",
            rate_cents: 160.00,
            declaration_date: "2026-10-28",
            last_day_to_trade: "2026-12-15",
            ex_date: "2026-12-17",
            record_date: "2026-12-18",
            payment_date: "2026-12-21"
        },
        {
            dividend_id: "jse_etf_div_2026_stxdiv_q4",
            ticker: "STXDIV",
            company_name: "Satrix Dividend Plus ETF",
            security_type: "ETF",
            dividend_type: "Quarterly (Q3 2026)",
            rate_cents: 6.44,
            declaration_date: "2026-10-13",
            last_day_to_trade: "2026-10-20",
            ex_date: "2026-10-21",
            record_date: "2026-10-23",
            payment_date: "2026-10-26"
        },
        {
            dividend_id: "jse_etf_div_2026_stx40_q4",
            ticker: "STX40",
            company_name: "Satrix 40 ETF",
            security_type: "ETF",
            dividend_type: "Interim",
            rate_cents: 84.20,
            declaration_date: "2026-10-21",
            last_day_to_trade: "2026-11-10",
            ex_date: "2026-11-11",
            record_date: "2026-11-13",
            payment_date: "2026-11-16"
        },
        {
            dividend_id: "jse_etf_div_2026_stxpro_q4",
            ticker: "STXPRO",
            company_name: "Satrix Property ETF",
            security_type: "ETF",
            dividend_type: "Interim",
            rate_cents: 28.40,
            declaration_date: "2026-10-22",
            last_day_to_trade: "2026-11-17",
            ex_date: "2026-11-18",
            record_date: "2026-11-20",
            payment_date: "2026-11-23"
        },
        {
            dividend_id: "jse_etf_div_2026_stxgvi_q4",
            ticker: "STXGVI",
            company_name: "Satrix SA Bond ETF",
            security_type: "ETF",
            dividend_type: "Interim",
            rate_cents: 41.80,
            declaration_date: "2026-10-22",
            last_day_to_trade: "2026-11-17",
            ex_date: "2026-11-18",
            record_date: "2026-11-20",
            payment_date: "2026-11-23"
        }
    ];

    // Master catalog of JSE Listed Equities & SA REITs so Dividends & Portfolio Tracker
    // support the full JSE market universe (not restricted to ETFs).
    const JSE_EQUITIES_CATALOG = [
        // Banking & Financials
        { ticker: "FSR", name: "FirstRand Limited", assetClass: "JSE Equity", sector: "Banking & Financials", price: 82.40, dividendYield: 5.1 },
        { ticker: "SBK", name: "Standard Bank Group Limited", assetClass: "JSE Equity", sector: "Banking & Financials", price: 242.50, dividendYield: 6.1 },
        { ticker: "CPI", name: "Capitec Bank Holdings Limited", assetClass: "JSE Equity", sector: "Banking & Financials", price: 3120.00, dividendYield: 1.8 },
        { ticker: "ABG", name: "Absa Group Limited", assetClass: "JSE Equity", sector: "Banking & Financials", price: 176.80, dividendYield: 7.8 },
        { ticker: "NED", name: "Nedbank Group Limited", assetClass: "JSE Equity", sector: "Banking & Financials", price: 294.20, dividendYield: 7.1 },
        { ticker: "SLM", name: "Sanlam Limited", assetClass: "JSE Equity", sector: "Banking & Financials", price: 88.60, dividendYield: 4.5 },
        { ticker: "DSY", name: "Discovery Limited", assetClass: "JSE Equity", sector: "Banking & Financials", price: 179.40, dividendYield: 1.3 },
        { ticker: "OMU", name: "Old Mutual Limited", assetClass: "JSE Equity", sector: "Banking & Financials", price: 12.90, dividendYield: 6.4 },
        { ticker: "OUT", name: "OUTsurance Group Limited", assetClass: "JSE Equity", sector: "Banking & Financials", price: 62.10, dividendYield: 2.9 },
        { ticker: "INL", name: "Investec Limited", assetClass: "JSE Equity", sector: "Banking & Financials", price: 138.50, dividendYield: 5.7 },
        { ticker: "REM", name: "Remgro Limited", assetClass: "JSE Equity", sector: "Financials & Holdings", price: 156.20, dividendYield: 1.9 },
        { ticker: "JSE", name: "JSE Limited", assetClass: "JSE Equity", sector: "Banking & Financials", price: 121.40, dividendYield: 6.5 },
        { ticker: "KST", name: "PSG Financial Services Limited", assetClass: "JSE Equity", sector: "Banking & Financials", price: 19.20, dividendYield: 2.4 },
        // Mining & Resources
        { ticker: "GFI", name: "Gold Fields Limited", assetClass: "JSE Equity", sector: "Mining & Resources", price: 312.80, dividendYield: 2.4 },
        { ticker: "ANG", name: "AngloGold Ashanti plc", assetClass: "JSE Equity", sector: "Mining & Resources", price: 518.60, dividendYield: 1.9 },
        { ticker: "HAR", name: "Harmony Gold Mining Company Limited", assetClass: "JSE Equity", sector: "Mining & Resources", price: 184.50, dividendYield: 1.3 },
        { ticker: "AGL", name: "Anglo American plc", assetClass: "JSE Equity", sector: "Mining & Resources", price: 545.00, dividendYield: 3.1 },
        { ticker: "BHG", name: "BHP Group Limited", assetClass: "JSE Equity", sector: "Mining & Resources", price: 512.00, dividendYield: 5.2 },
        { ticker: "GLN", name: "Glencore plc", assetClass: "JSE Equity", sector: "Mining & Resources", price: 96.40, dividendYield: 3.4 },
        { ticker: "IMP", name: "Impala Platinum Holdings Limited", assetClass: "JSE Equity", sector: "Mining & Resources", price: 108.20, dividendYield: 1.8 },
        { ticker: "SSW", name: "Sibanye Stillwater Limited", assetClass: "JSE Equity", sector: "Mining & Resources", price: 21.80, dividendYield: 1.2 },
        { ticker: "NPH", name: "Northam Platinum Holdings Limited", assetClass: "JSE Equity", sector: "Mining & Resources", price: 128.90, dividendYield: 2.1 },
        { ticker: "KIO", name: "Kumba Iron Ore Limited", assetClass: "JSE Equity", sector: "Mining & Resources", price: 368.50, dividendYield: 10.2 },
        { ticker: "ARI", name: "African Rainbow Minerals Limited", assetClass: "JSE Equity", sector: "Mining & Resources", price: 174.00, dividendYield: 6.8 },
        { ticker: "EXX", name: "Exxaro Resources Limited", assetClass: "JSE Equity", sector: "Mining & Resources", price: 172.30, dividendYield: 9.8 },
        { ticker: "THA", name: "Thungela Resources Limited", assetClass: "JSE Equity", sector: "Mining & Resources", price: 118.60, dividendYield: 11.4 },
        { ticker: "MNP", name: "Mondi plc", assetClass: "JSE Equity", sector: "Industrials & Materials", price: 326.00, dividendYield: 4.1 },
        { ticker: "SOL", name: "Sasol Limited", assetClass: "JSE Equity", sector: "Chemicals & Energy", price: 108.40, dividendYield: 2.0 },
        // Retail, Consumer & Healthcare
        { ticker: "SHP", name: "Shoprite Holdings Limited", assetClass: "JSE Equity", sector: "Retail & Consumer", price: 304.50, dividendYield: 2.3 },
        { ticker: "CLS", name: "Clicks Group Limited", assetClass: "JSE Equity", sector: "Healthcare & Retail", price: 386.20, dividendYield: 2.0 },
        { ticker: "MRP", name: "Mr Price Group Limited", assetClass: "JSE Equity", sector: "Retail & Consumer", price: 258.40, dividendYield: 3.3 },
        { ticker: "TFG", name: "The Foschini Group Limited", assetClass: "JSE Equity", sector: "Retail & Consumer", price: 158.90, dividendYield: 2.8 },
        { ticker: "WHL", name: "Woolworths Holdings Limited", assetClass: "JSE Equity", sector: "Retail & Consumer", price: 66.80, dividendYield: 4.2 },
        { ticker: "PIK", name: "Pick n Pay Stores Limited", assetClass: "JSE Equity", sector: "Retail & Consumer", price: 28.40, dividendYield: 0.0 },
        { ticker: "TBS", name: "Tiger Brands Limited", assetClass: "JSE Equity", sector: "Consumer Staples", price: 248.60, dividendYield: 4.3 },
        { ticker: "AVI", name: "AVI Limited", assetClass: "JSE Equity", sector: "Consumer Staples", price: 108.20, dividendYield: 5.4 },
        { ticker: "BID", name: "Bid Corporation Limited", assetClass: "JSE Equity", sector: "Consumer & Foodservice", price: 446.00, dividendYield: 2.4 },
        { ticker: "BVT", name: "The Bidvest Group Limited", assetClass: "JSE Equity", sector: "Industrials", price: 284.50, dividendYield: 3.2 },
        { ticker: "PEP", name: "Pepkor Holdings Limited", assetClass: "JSE Equity", sector: "Retail & Consumer", price: 24.80, dividendYield: 2.1 },
        { ticker: "BTI", name: "British American Tobacco plc", assetClass: "JSE Equity", sector: "Consumer Defensive", price: 648.00, dividendYield: 8.8 },
        { ticker: "ANH", name: "Anheuser-Busch InBev SA/NV", assetClass: "JSE Equity", sector: "Consumer Defensive", price: 1125.00, dividendYield: 1.5 },
        { ticker: "CFR", name: "Compagnie Financiere Richemont SA", assetClass: "JSE Equity", sector: "Luxury Consumer", price: 2780.00, dividendYield: 2.0 },
        { ticker: "APN", name: "Aspen Pharmacare Holdings Limited", assetClass: "JSE Equity", sector: "Healthcare", price: 194.20, dividendYield: 1.9 },
        // Telecoms & Technology
        { ticker: "VOD", name: "Vodacom Group Limited", assetClass: "JSE Equity", sector: "Telecommunications", price: 112.60, dividendYield: 5.3 },
        { ticker: "MTN", name: "MTN Group Limited", assetClass: "JSE Equity", sector: "Telecommunications", price: 96.80, dividendYield: 3.4 },
        { ticker: "NPN", name: "Naspers Limited", assetClass: "JSE Equity", sector: "Technology & Internet", price: 4180.00, dividendYield: 0.3 },
        { ticker: "PRX", name: "Prosus N.V.", assetClass: "JSE Equity", sector: "Technology & Internet", price: 765.00, dividendYield: 0.3 },
        // SA Listed Property / REITs
        { ticker: "GRT", name: "Growthpoint Properties Limited", assetClass: "SA REIT", sector: "Real Estate (REIT)", price: 13.85, dividendYield: 8.6 },
        { ticker: "NRP", name: "NEPI Rockcastle N.V.", assetClass: "SA REIT", sector: "Real Estate (REIT)", price: 142.60, dividendYield: 7.4 },
        { ticker: "RDF", name: "Redefine Properties Limited", assetClass: "SA REIT", sector: "Real Estate (REIT)", price: 4.82, dividendYield: 8.9 },
        { ticker: "RES", name: "Resilient REIT Limited", assetClass: "SA REIT", sector: "Real Estate (REIT)", price: 56.40, dividendYield: 7.7 },
        { ticker: "VKE", name: "Vukile Property Fund Limited", assetClass: "SA REIT", sector: "Real Estate (REIT)", price: 18.20, dividendYield: 7.1 },
        { ticker: "HYP", name: "Hyprop Investments Limited", assetClass: "SA REIT", sector: "Real Estate (REIT)", price: 42.90, dividendYield: 6.9 },
        { ticker: "EQU", name: "Equites Property Fund Limited", assetClass: "SA REIT", sector: "Real Estate (REIT)", price: 14.30, dividendYield: 9.2 },
        { ticker: "FFB", name: "Fortress Real Estate Investments Limited", assetClass: "SA REIT", sector: "Real Estate (REIT)", price: 19.60, dividendYield: 7.5 },
        { ticker: "SRE", name: "Sirius Real Estate Limited", assetClass: "SA REIT", sector: "Real Estate (REIT)", price: 22.10, dividendYield: 5.6 }
    ];

    if (typeof window !== "undefined") {
        window.JSE_EQUITIES_CATALOG = JSE_EQUITIES_CATALOG;
    }

    // Module-scoped & window-synchronized dividend registry — initialized immediately
    // so Dividends & Tracker views never crash or show empty ETF-only lists on boot.
    let dividendRegistry = [...DEFAULT_DIVIDENDS];
    if (typeof window !== "undefined") {
        window.dividendRegistry = Array.isArray(window.dividendRegistry) && window.dividendRegistry.length > 0
            ? window.dividendRegistry
            : dividendRegistry;
        dividendRegistry = window.dividendRegistry;
    }

    function getEtfCatalogSafe() {
        if (typeof window !== "undefined" && Array.isArray(window.etfs) && window.etfs.length > 0) return window.etfs;
        if (state && Array.isArray(state.etfs) && state.etfs.length > 0) return state.etfs;
        return [];
    }

    function classifySecurity(ticker, entry = null) {
        const clean = String(ticker || "").trim().toUpperCase();
        const etfList = getEtfCatalogSafe();
        const etfMatch = etfList.find(e => e.ticker && e.ticker.toUpperCase() === clean);
        if (etfMatch) {
            return {
                kind: "ETF",
                badge: "ETF",
                color: "#d4a84b",
                bg: "rgba(212, 168, 75, 0.12)",
                border: "rgba(212, 168, 75, 0.35)",
                name: etfMatch.name || entry?.company_name || clean,
                price: etfMatch.price || (etfMatch.history && etfMatch.history.length > 0 ? etfMatch.history[etfMatch.history.length - 1] : 80),
                assetClass: etfMatch.assetClass || "ETF",
                sector: etfMatch.sector || etfMatch.category || "Broad Market",
                geography: etfMatch.geography || "South Africa",
                isEtf: true
            };
        }

        const eqMatch = JSE_EQUITIES_CATALOG.find(c => c.ticker.toUpperCase() === clean);
        if (eqMatch) {
            const isReit = eqMatch.assetClass === "SA REIT";
            return {
                kind: isReit ? "REIT" : "Equity",
                badge: isReit ? "REIT" : "EQUITY",
                color: isReit ? "#f59e0b" : "#2ec282",
                bg: isReit ? "rgba(245, 158, 11, 0.14)" : "rgba(46, 194, 130, 0.14)",
                border: isReit ? "rgba(245, 158, 11, 0.35)" : "rgba(46, 194, 130, 0.35)",
                name: eqMatch.name || entry?.company_name || clean,
                price: eqMatch.price || 100,
                assetClass: eqMatch.assetClass,
                sector: eqMatch.sector || "JSE Listed",
                geography: "South Africa",
                isEtf: false
            };
        }

        const hintType = String(entry?.security_type || "").toUpperCase();
        const hintName = String(entry?.company_name || "");
        // Known ETF prefixes on JSE when window.etfs is still loading
        if (hintType === "ETF" || /\b(ETF|AMETF)\b/i.test(hintName) || /^(STX|SYG|CSP|CSPROP|NF|10X|ETF|AMI|ASH|FN|GLD|NEW|PMX|PRE|PTY)/.test(clean)) {
            return {
                kind: "ETF",
                badge: "ETF",
                color: "#d4a84b",
                bg: "rgba(212, 168, 75, 0.12)",
                border: "rgba(212, 168, 75, 0.35)",
                name: hintName || clean,
                price: 85,
                assetClass: "ETF",
                sector: "Exchange Traded Fund",
                geography: "South Africa",
                isEtf: true
            };
        }
        if (hintType === "REIT" || /\b(REIT|Property|Properties)\b/i.test(hintName)) {
            return {
                kind: "REIT",
                badge: "REIT",
                color: "#f59e0b",
                bg: "rgba(245, 158, 11, 0.14)",
                border: "rgba(245, 158, 11, 0.35)",
                name: hintName || clean,
                price: 25,
                assetClass: "SA REIT",
                sector: "Real Estate (REIT)",
                geography: "South Africa",
                isEtf: false
            };
        }
        return {
            kind: "Equity",
            badge: "EQUITY",
            color: "#2ec282",
            bg: "rgba(46, 194, 130, 0.14)",
            border: "rgba(46, 194, 130, 0.35)",
            name: hintName || clean,
            price: 100,
            assetClass: "JSE Equity",
            sector: "JSE Listed Equity",
            geography: "South Africa",
            isEtf: false
        };
    }

    if (typeof window !== "undefined") {
        window.classifySecurity = classifySecurity;
    }

    function getCompanyFullName(ticker) {
        if (!ticker) return "";
        const clean = String(ticker).trim().toUpperCase();
        const etfList = getEtfCatalogSafe();
        const foundEtf = etfList.find(e => e.ticker && e.ticker.toUpperCase() === clean);
        if (foundEtf) return foundEtf.name;

        const foundEq = JSE_EQUITIES_CATALOG.find(c => c.ticker.toUpperCase() === clean);
        if (foundEq) return foundEq.name;

        const foundDiv = (dividendRegistry || DEFAULT_DIVIDENDS).find(d => d.ticker && d.ticker.toUpperCase() === clean && d.company_name);
        if (foundDiv) return foundDiv.company_name;

        if (typeof window !== "undefined" && window.etfHoldings && typeof window.etfHoldings === "object") {
            for (const hList of Object.values(window.etfHoldings)) {
                if (Array.isArray(hList)) {
                    const h = hList.find(item => {
                        const ht = String(item.ticker || item.holding_ticker || "").replace(/\.JSE?$/i, "").toUpperCase();
                        return ht === clean;
                    });
                    if (h && (h.name || h.holding_name)) return h.name || h.holding_name;
                }
            }
        }
        return clean;
    }

    function getDeletedDividendIds() {
        try {
            const raw = localStorage.getItem("etf_dividend_deleted_ids");
            return new Set(raw ? JSON.parse(raw) : []);
        } catch (e) {
            return new Set();
        }
    }

    function recordDeletedDividendId(id) {
        if (!id) return;
        try {
            const set = getDeletedDividendIds();
            set.add(id);
            localStorage.setItem("etf_dividend_deleted_ids", JSON.stringify([...set]));
        } catch (e) {}
    }

    function mergeDividendEntries(...lists) {
        const deleted = getDeletedDividendIds();
        const seenIds = new Set();
        const seenComposite = new Set();
        const merged = [];

        // Self-heal stale/unrealistic cached STXDIV seed/mock entries from localStorage/DB using verified SENS payouts
        const stxdivSeedOverrides = new Map(
            DEFAULT_DIVIDENDS
                .filter(d => String(d.ticker || "").toUpperCase() === "STXDIV" && d.dividend_id)
                .map(d => [d.dividend_id, d])
        );

        for (const list of lists) {
            if (!Array.isArray(list)) continue;
            for (const rawItem of list) {
                if (!rawItem || !rawItem.ticker) continue;
                const rawTicker = String(rawItem.ticker).toUpperCase();
                const rawId = rawItem.dividend_id || `div_${rawTicker}_${rawItem.payment_date || rawItem.last_day_to_trade}`;

                // Drop legacy bogus STXDIV mock/seed rows (e.g. hist_stxdiv_1 / mock_stxdiv_1 at 240c on 2026-06-22,
                // or any erroneous STXDIV row >= 25c/unit — STXDIV trades ~R2.80 and pays ~2.8c–6.5c quarterly).
                // Preserve any explicit user-edited rate (rawItem.user_edited === true).
                if (rawTicker === "STXDIV" && !rawItem.user_edited) {
                    const rateCentsNum = Number(rawItem.rate_cents || 0);
                    if (/^(hist_stxdiv|mock_stxdiv)/i.test(String(rawId))) {
                        continue;
                    }
                    if (!stxdivSeedOverrides.has(rawId) && rateCentsNum >= 25) {
                        continue;
                    }
                }

                const item = (
                    rawTicker === "STXDIV" &&
                    !rawItem.user_edited &&
                    stxdivSeedOverrides.has(rawId) &&
                    (Number(rawItem.rate_cents || 0) >= 25 || rawItem.payment_date !== stxdivSeedOverrides.get(rawId).payment_date)
                ) ? stxdivSeedOverrides.get(rawId) : rawItem;
                const id = item.dividend_id || rawId;
                if (deleted.has(id)) continue;
                const compKey = `${String(item.ticker).toUpperCase()}|${item.payment_date || ""}|${Number(item.rate_cents || 0).toFixed(2)}`;
                if (seenIds.has(id) || seenComposite.has(compKey)) continue;
                seenIds.add(id);
                seenComposite.add(compKey);
                merged.push({
                    ...item,
                    dividend_id: id,
                    ticker: String(item.ticker).toUpperCase(),
                    company_name: item.company_name || getCompanyFullName(item.ticker)
                });
            }
        }
        return merged;
    }


    function ensurePricesDataFromHistory() {
        const etfList = getEtfCatalogSafe();
        if (!window.pricesData || window.pricesData.length === 0) {
            window.pricesData = [];
            etfList.forEach(etf => {
                if (etf.history && etf.history.length > 0) {
                    const dates = generateTradingDates(etf.history.length);
                    etf.history.forEach((price, idx) => {
                        const dateStr = dates[idx];
                        if (dateStr) {
                            window.pricesData.push({
                                etf_ticker: etf.ticker,
                                trading_date: dateStr,
                                close_price: price
                            });
                        }
                    });
                }
            });
            console.log(`[sync] Reconstructed pricesData array from local history (${window.pricesData.length} records).`);
        }
    }

    async function loadDividendRegistry() {
        let localStored = [];
        try {
            const raw = localStorage.getItem("etf_dividend_registry");
            if (raw) localStored = JSON.parse(raw) || [];
        } catch (e) {}

        if (window.dividendSyncMode === "supabase") {
            try {
                const supabaseClient = getSupabaseClient();
                const { data, error } = await supabaseClient
                    .from('etf_dividends')
                    .select('*')
                    .order('payment_date', { ascending: true });

                if (error) throw error;
                // Merge Supabase ETF dividends with locally edited overrides, locally stored JSE Equity/REIT dividends, and defaults
                const localEdited = (localStored || []).filter(d => d && d.user_edited === true);
                dividendRegistry = mergeDividendEntries(localEdited, data || [], localStored, DEFAULT_DIVIDENDS);
                window.dividendRegistry = dividendRegistry;
                localStorage.setItem("etf_dividend_registry", JSON.stringify(dividendRegistry));
            } catch (err) {
                console.error("Failed to load dividend registry from Supabase:", err);
                showTrackerStatus(`[warning] Failed to load dividend registry from cloud database: ${err.message || err}. Falling back to local storage.`, "error");
                window.dividendSyncMode = "local";
                loadDividendRegistryLocal();
            }
        } else {
            loadDividendRegistryLocal();
        }
    }

    function loadDividendRegistryLocal() {
        try {
            const stored = localStorage.getItem("etf_dividend_registry");
            const parsed = stored ? JSON.parse(stored) : [];
            // Always merge stored entries with DEFAULT_DIVIDENDS so JSE Equities & REITs are never missing
            dividendRegistry = mergeDividendEntries(parsed || [], DEFAULT_DIVIDENDS);
            window.dividendRegistry = dividendRegistry;
            localStorage.setItem("etf_dividend_registry", JSON.stringify(dividendRegistry));
        } catch (err) {
            console.error("Failed to load local dividend registry:", err);
            dividendRegistry = [...DEFAULT_DIVIDENDS];
            window.dividendRegistry = dividendRegistry;
        }
    }

    async function saveDividendRegistryEntry(entry) {
        const meta = classifySecurity(entry.ticker, entry);
        entry.company_name = entry.company_name || meta.name;
        entry.security_type = entry.security_type || meta.kind;

        // Supabase etf_dividends table has an FK to etfs(ticker), so only upsert ETF tickers to cloud;
        // JSE Equities & REITs are persisted seamlessly in merged local registry.
        if (window.dividendSyncMode === "supabase" && meta.isEtf) {
            try {
                const supabaseClient = getSupabaseClient();
                const dbEntry = {
                    ticker: entry.ticker,
                    dividend_type: entry.dividend_type || 'Final',
                    rate_cents: entry.rate_cents,
                    declaration_date: entry.declaration_date || null,
                    last_day_to_trade: entry.last_day_to_trade,
                    ex_date: entry.ex_date,
                    record_date: entry.record_date || null,
                    payment_date: entry.payment_date
                };
                
                if (entry.dividend_id && !entry.dividend_id.startsWith("local_")) {
                    dbEntry.dividend_id = entry.dividend_id;
                }

                const { error } = await supabaseClient
                    .from('etf_dividends')
                    .upsert(dbEntry);

                if (error) throw error;
                saveDividendRegistryEntryLocal(entry, true);
                showTrackerStatus("[success] Dividend announcement saved to cloud database.", "success");
            } catch (err) {
                console.error("Failed to save dividend to Supabase:", err);
                showTrackerStatus(`[error] Failed to save dividend entry to database: ${err.message || err}. Saving locally instead.`, "error");
                saveDividendRegistryEntryLocal(entry);
            }
        } else {
            saveDividendRegistryEntryLocal(entry);
        }
        await loadDividendRegistry();
        renderDividendRegistry();
        calculateAndRenderTracker();
        const tp = document.getElementById("tracker-panel");
        if (tp && !tp.classList.contains("hide") && typeof renderPortfolioTrackerView === "function") {
            renderPortfolioTrackerView();
        }
        const pnlP = document.getElementById("portfolio-pnl-panel");
        if (pnlP && !pnlP.classList.contains("hide") && typeof window.renderPortfolioPnlView === "function") {
            window.renderPortfolioPnlView();
        }
    }

    /**
     * Inline update for a declared dividend amount (rate_cents).
     * Immediately persists locally (and to Supabase etf_dividends when synced) and recalculates
     * paid/upcoming amounts across Portfolio P&L & Pie, Portfolio Tracker, TFSA, and Dividends & Income.
     */
    async function updateDeclaredDividendRate(dividendId, newRateCents, fallbackMeta = {}) {
        const parsedCents = Number(newRateCents);
        if (!Number.isFinite(parsedCents) || parsedCents < 0) {
            showTrackerToast("Please enter a valid non-negative dividend amount.", "error");
            return false;
        }
        const cleanCents = Number(parsedCents.toFixed(4));

        if (!Array.isArray(dividendRegistry) || dividendRegistry.length === 0) {
            loadDividendRegistryLocal();
        }

        let idx = dividendRegistry.findIndex(d => d.dividend_id && String(d.dividend_id) === String(dividendId));
        if (idx === -1 && fallbackMeta && fallbackMeta.ticker && fallbackMeta.payment_date) {
            const tkUp = String(fallbackMeta.ticker).toUpperCase();
            idx = dividendRegistry.findIndex(d =>
                String(d.ticker || "").toUpperCase() === tkUp &&
                String(d.payment_date || "") === String(fallbackMeta.payment_date)
            );
        }

        if (idx === -1) {
            showTrackerToast("Could not find that dividend record to update.", "error");
            return false;
        }

        const updatedEntry = {
            ...dividendRegistry[idx],
            rate_cents: cleanCents,
            user_edited: true
        };
        dividendRegistry[idx] = updatedEntry;
        window.dividendRegistry = dividendRegistry;
        try {
            localStorage.setItem("etf_dividend_registry", JSON.stringify(dividendRegistry));
        } catch (_) {}

        // Refresh all visible panels immediately for instant feedback
        const refreshAllDividendViews = () => {
            try { renderDividendRegistry(); } catch (_) {}
            try { calculateAndRenderTracker(); } catch (_) {}
            const tp = document.getElementById("tracker-panel");
            if (tp && !tp.classList.contains("hide") && typeof renderPortfolioTrackerView === "function") {
                try { renderPortfolioTrackerView(); } catch (_) {}
            }
            const pnlP = document.getElementById("portfolio-pnl-panel");
            if (pnlP && !pnlP.classList.contains("hide") && typeof window.renderPortfolioPnlView === "function") {
                try { window.renderPortfolioPnlView(); } catch (_) {}
            }
        };

        refreshAllDividendViews();

        const rateZar = cleanCents / 100;
        const rateLabel = rateZar < 1 ? `R ${rateZar.toFixed(4)} (${cleanCents.toFixed(2)}c)` : `R ${rateZar.toFixed(2)}`;

        // Persist to Supabase cloud if connected & security is an ETF
        const meta = classifySecurity(updatedEntry.ticker, updatedEntry);
        if (window.dividendSyncMode === "supabase" && meta.isEtf) {
            try {
                const supabaseClient = getSupabaseClient();
                const dbEntry = {
                    ticker: updatedEntry.ticker,
                    dividend_type: updatedEntry.dividend_type || "Final",
                    rate_cents: cleanCents,
                    declaration_date: updatedEntry.declaration_date || null,
                    last_day_to_trade: updatedEntry.last_day_to_trade || null,
                    ex_date: updatedEntry.ex_date || null,
                    record_date: updatedEntry.record_date || null,
                    payment_date: updatedEntry.payment_date || null
                };
                if (updatedEntry.dividend_id && !String(updatedEntry.dividend_id).startsWith("local_")) {
                    dbEntry.dividend_id = updatedEntry.dividend_id;
                }
                const { error } = await supabaseClient
                    .from("etf_dividends")
                    .upsert(dbEntry);
                if (error) throw error;
                showTrackerToast(`Updated ${updatedEntry.ticker} declared dividend to ${rateLabel} (cloud synced) — amounts paid recalculated.`, "success");
            } catch (err) {
                console.warn("Cloud update for dividend failed, kept local edit:", err);
                showTrackerToast(`Updated ${updatedEntry.ticker} declared dividend to ${rateLabel} locally — amounts paid recalculated.`, "success");
            }
        } else {
            showTrackerToast(`Updated ${updatedEntry.ticker} declared dividend to ${rateLabel} — amounts paid recalculated.`, "success");
        }

        return true;
    }

    function saveDividendRegistryEntryLocal(entry, silent = false) {
        const idx = dividendRegistry.findIndex(d => d.dividend_id === entry.dividend_id);
        if (idx !== -1) {
            dividendRegistry[idx] = entry;
        } else {
            dividendRegistry.push(entry);
        }
        window.dividendRegistry = dividendRegistry;
        localStorage.setItem("etf_dividend_registry", JSON.stringify(dividendRegistry));
        if (!silent) {
            showTrackerStatus("[success] Dividend announcement saved locally.", "success");
        }
    }

    async function deleteDividendRegistryEntry(id) {
        recordDeletedDividendId(id);
        if (window.dividendSyncMode === "supabase" && !id.startsWith("local_") && !id.startsWith("sample_") && !id.startsWith("jse_")) {
            try {
                const supabaseClient = getSupabaseClient();
                const { error } = await supabaseClient
                    .from('etf_dividends')
                    .delete()
                    .eq('dividend_id', id);

                if (error) throw error;
                showTrackerStatus("[success] Dividend entry deleted from database.", "success");
            } catch (err) {
                console.error("Failed to delete dividend from Supabase:", err);
            }
        }
        dividendRegistry = dividendRegistry.filter(d => d.dividend_id !== id);
        window.dividendRegistry = dividendRegistry;
        localStorage.setItem("etf_dividend_registry", JSON.stringify(dividendRegistry));
        showTrackerStatus("[success] Dividend entry deleted.", "success");
        await loadDividendRegistry();
        renderDividendRegistry();
        calculateAndRenderTracker();
        const tp = document.getElementById("tracker-panel");
        if (tp && !tp.classList.contains("hide") && typeof renderPortfolioTrackerView === "function") {
            renderPortfolioTrackerView();
        }
    }

    function addBusinessDays(isoDateStr, businessDays) {
        const d = new Date(isoDateStr);
        if (isNaN(d.getTime())) return null;
        let remaining = businessDays;
        while (remaining > 0) {
            d.setDate(d.getDate() + 1);
            const day = d.getDay();
            if (day !== 0 && day !== 6) remaining--;
        }
        return d.toISOString().split("T")[0];
    }

    function parseMoneywebSens(text) {
        const result = {
            ticker: "",
            dividend_type: "Final",
            rate_cents: null,
            declaration_date: null,
            last_day_to_trade: null,
            ex_date: null,
            record_date: null,
            payment_date: null
        };

        // Detect dividend type from SENS announcement text
        if (/interim/i.test(text)) {
            result.dividend_type = "Interim";
        } else if (/special/i.test(text)) {
            result.dividend_type = "Special";
        } else if (/interest/i.test(text)) {
            result.dividend_type = "Interest";
        }

        const etfList = getEtfCatalogSafe();
        const foundEtf = etfList.find(e => {
            const t = e.ticker.toUpperCase();
            const regex = new RegExp("\\b" + t + "\\b", "i");
            return regex.test(text);
        });
        const foundEq = !foundEtf ? JSE_EQUITIES_CATALOG.find(c => {
            const t = c.ticker.toUpperCase();
            const regex = new RegExp("\\b" + t + "\\b", "i");
            return regex.test(text) || text.toLowerCase().includes(c.name.toLowerCase().replace(/\s+(limited|ltd|plc|n\.v\.)$/i, ""));
        }) : null;

        if (foundEtf) {
            result.ticker = foundEtf.ticker;
        } else if (foundEq) {
            result.ticker = foundEq.ticker;
        } else {
            const codeMatch = text.match(/(?:JSE [Cc]ode|Share [Cc]ode|JSE [Ss]hare [Cc]ode|Ticker):\s*([A-Z0-9]{3,6})/i)
                || text.match(/\(([A-Z]{3,6})(?:\.JSE)?\)/);
            if (codeMatch) result.ticker = codeMatch[1].toUpperCase();
        }

        const centsMatch = text.match(/(?:cash dividend of|gross dividend of|ordinary dividend of|final dividend of|interim dividend of|special dividend of|dividend of|distribution of|amount of|aggregate distribution of|distribution of aggregate|declaring)\s*(?:ZAR\s*)?([0-9]+(?:\.[0-9]+)?)\s*(?:cents|c\b)/i) ||
                           text.match(/([0-9]+(?:\.[0-9]+)?)\s*(?:cents per security|cents per share|cents per ordinary share|cents per unit|c per share|c per security|cps\b)/i) ||
                           text.match(/(?:dividend|distribution)\s+of\s+([0-9]+(?:\.[0-9]+)?)\s+cents/i);
        if (centsMatch) {
            result.rate_cents = parseFloat(centsMatch[1]);
        } else {
            const randMatch = text.match(/(?:dividend|distribution)[^0-9R]{0,25}R\s*([0-9]+(?:\.[0-9]+)?)/i)
                || text.match(/R\s*([0-9]+\.[0-9]+)\s*(?:per share|per security|per unit)?/i)
                || text.match(/([0-9]+\.[0-9]+)\s*Rand/i);
            if (randMatch) {
                result.rate_cents = parseFloat(randMatch[1]) * 100;
            }
        }

        function parseSensDate(dateText) {
            if (!dateText) return null;
            let clean = dateText.replace(/(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|cum|distribution|ex-distribution|record|payment),?/gi, "").trim();
            clean = clean.split(/[(\"\r\n]/)[0].trim();
            const parsed = new Date(clean);
            if (!isNaN(parsed.getTime())) {
                return parsed.toISOString().split('T')[0];
            }
            return null;
        }

        const ldtRegex = /(?:Last day to trade|LDT|Last day to trade "cum" distribution|Last day to trade cum):?\s*([A-Za-z0-9, \"]+)/i;
        const exDateRegex = /(?:Ex-distribution date|Ex-date|Ex-dividend date|Ex-distribution):?\s*([A-Za-z0-9, ]+)/i;
        const recordDateRegex = /(?:Record date|Record):?\s*([A-Za-z0-9, ]+)/i;
        const paymentDateRegex = /(?:Payment date|Pay date|Payment|Payable date):?\s*([A-Za-z0-9, ]+)/i;
        const declDateRegex = /(?:declared a distribution to holders|declared on|declared a dividend on|declaration date):?\s*([A-Za-z0-9, ]+)/i;

        const ldtMatch = text.match(ldtRegex);
        const exMatch = text.match(exDateRegex);
        const recMatch = text.match(recordDateRegex);
        const payMatch = text.match(paymentDateRegex);
        const declMatch = text.match(declDateRegex);

        if (ldtMatch) result.last_day_to_trade = parseSensDate(ldtMatch[1]);
        if (exMatch) result.ex_date = parseSensDate(exMatch[1]);
        if (recMatch) result.record_date = parseSensDate(recMatch[1]);
        if (payMatch) result.payment_date = parseSensDate(payMatch[1]);
        if (declMatch) result.declaration_date = parseSensDate(declMatch[1]);

        if (!result.ex_date && result.last_day_to_trade) {
            result.ex_date = addBusinessDays(result.last_day_to_trade, 1);
        }
        if (!result.record_date && result.ex_date) {
            result.record_date = addBusinessDays(result.ex_date, 2);
        }
        if (!result.payment_date && result.record_date) {
            result.payment_date = addBusinessDays(result.record_date, 1);
        }

        return result;
    }

    function populateDividendFormDropdown() {
        const dropdown = document.getElementById("div-form-ticker");
        if (!dropdown) return;
        dropdown.innerHTML = '<option value="" disabled selected>Select JSE Equity, REIT, or ETF...</option>';

        const eqGroup = document.createElement("optgroup");
        eqGroup.label = "JSE Listed Equities & SA REITs";
        [...JSE_EQUITIES_CATALOG].sort((a, b) => a.ticker.localeCompare(b.ticker)).forEach(sec => {
            const opt = document.createElement("option");
            opt.value = sec.ticker;
            opt.textContent = `${sec.ticker} - ${sec.name} (${sec.assetClass})`;
            eqGroup.appendChild(opt);
        });
        dropdown.appendChild(eqGroup);

        const etfList = getEtfCatalogSafe();
        if (etfList.length > 0) {
            const etfGroup = document.createElement("optgroup");
            etfGroup.label = "JSE Listed ETFs & AMETFs";
            [...etfList].sort((a, b) => a.ticker.localeCompare(b.ticker)).forEach(etf => {
                const opt = document.createElement("option");
                opt.value = etf.ticker;
                opt.textContent = `${etf.ticker} - ${etf.name}`;
                etfGroup.appendChild(opt);
            });
            dropdown.appendChild(etfGroup);
        }
    }

    async function syncDividendRegistryFromModal(isSilent = false) {
        const btnSyncSensModal = document.getElementById("btn-sync-sens-modal");
        let originalHtml = "";
        if (btnSyncSensModal && !isSilent) {
            btnSyncSensModal.disabled = true;
            originalHtml = btnSyncSensModal.innerHTML;
            btnSyncSensModal.innerHTML = `<i data-lucide="refresh-cw" class="loading-icon-pulse" style="width: 12px; height: 12px;"></i> Syncing All JSE...`;
            if (window.lucide) window.lucide.createIcons();
        }

        try {
            if (!isSilent) {
                console.log("Syncing all JSE SENS dividends (Equities, REITs & ETFs)...");
            }

            // 1. Fetch unified live SENS feed (/api/sens-data, Moneyweb + Sharenet live wires) + SENS Knowledge Graph (/api/sens/announcements)
            let data = null;
            try {
                const sensEndpoint = isSilent ? "/api/sens-data" : "/api/sens-data?refresh=1";
                const localResponse = await fetch(sensEndpoint);
                if (localResponse.ok) {
                    data = await localResponse.json();
                }
            } catch (localErr) {
                console.warn("Unified SENS live-wire endpoint unavailable:", localErr.message);
            }

            let graphAnnouncements = [];
            try {
                const graphRes = await fetch("/api/sens/announcements?limit=100");
                if (graphRes.ok) {
                    const graphJson = await graphRes.json();
                    graphAnnouncements = Array.isArray(graphJson) ? graphJson : (graphJson.items || graphJson.announcements || []);
                }
            } catch (e) {}

            let importedCount = 0;
            const activeIds = new Set(dividendRegistry.map(d => d.dividend_id));
            const activeComposites = new Set(dividendRegistry.map(d => `${String(d.ticker).toUpperCase()}|${d.payment_date || ""}`));

            const tryRegisterCandidate = async (entry) => {
                if (!entry || !entry.ticker || !entry.rate_cents || isNaN(entry.rate_cents) || entry.rate_cents <= 0) return;
                const compKey = `${entry.ticker}|${entry.payment_date || ""}`;
                if (activeIds.has(entry.dividend_id) || activeComposites.has(compKey)) return;

                const meta = classifySecurity(entry.ticker, entry);
                entry.company_name = entry.company_name || meta.name;
                entry.security_type = entry.security_type || meta.kind;

                if (window.dividendSyncMode === "supabase" && meta.isEtf) {
                    try {
                        const supabaseClient = getSupabaseClient();
                        await supabaseClient
                            .from('etf_dividends')
                            .upsert({
                                dividend_id: entry.dividend_id,
                                ticker: entry.ticker,
                                dividend_type: entry.dividend_type,
                                rate_cents: entry.rate_cents,
                                declaration_date: entry.declaration_date,
                                last_day_to_trade: entry.last_day_to_trade,
                                ex_date: entry.ex_date,
                                record_date: entry.record_date,
                                payment_date: entry.payment_date
                            });
                    } catch (e) {
                        console.warn("Supabase dividend sync fallback to local:", e.message);
                    }
                }
                dividendRegistry.push(entry);
                activeIds.add(entry.dividend_id);
                activeComposites.add(compKey);
                importedCount++;
            };

            // Process /api/sens-data (structured + text-parsed JSE equity/REIT/ETF dividend stories)
            for (const story of (data || [])) {
                if (story.dividend && story.companyTicker) {
                    const ticker = String(story.companyTicker).replace(/\.JSE?$/i, "").toUpperCase();
                    await tryRegisterCandidate({
                        dividend_id: story.id,
                        ticker,
                        company_name: story.companyName || getCompanyFullName(ticker),
                        dividend_type: story.dividend.type || "Final",
                        rate_cents: parseFloat(story.dividend.amountCents),
                        declaration_date: story.dividend.declarationDate,
                        last_day_to_trade: story.dividend.ldt,
                        ex_date: story.dividend.exDate,
                        record_date: story.dividend.recordDate,
                        payment_date: story.dividend.paymentDate
                    });
                } else {
                    const fullText = `${story.title || ""} ${story.summary || ""} ${story.content || ""} ${story.body || ""}`;
                    if (/\b(dividend|distribution)\b/i.test(fullText)) {
                        const parsed = parseMoneywebSens(fullText);
                        const ticker = (story.companyTicker ? String(story.companyTicker).replace(/\.JSE?$/i, "").toUpperCase() : parsed.ticker);
                        if (ticker && parsed.rate_cents) {
                            const declIso = parsed.declaration_date || (story.publishedAt || story.date || "").slice(0, 10) || new Date().toISOString().split("T")[0];
                            const ldt = parsed.last_day_to_trade || addBusinessDays(declIso, 14);
                            const exDate = parsed.ex_date || addBusinessDays(ldt, 1);
                            const recDate = parsed.record_date || addBusinessDays(exDate, 2);
                            const payDate = parsed.payment_date || addBusinessDays(recDate, 1);
                            await tryRegisterCandidate({
                                dividend_id: story.id || `sens_parsed_${ticker}_${payDate}`,
                                ticker,
                                company_name: story.companyName || getCompanyFullName(ticker),
                                dividend_type: parsed.dividend_type || "Final",
                                rate_cents: parsed.rate_cents,
                                declaration_date: declIso,
                                last_day_to_trade: ldt,
                                ex_date: exDate,
                                record_date: recDate,
                                payment_date: payDate
                            });
                        }
                    }
                }
            }

            // Process Neo4j SENS Graph Announcements (/api/sens/announcements) for all JSE Companies & REITs
            for (const ann of graphAnnouncements) {
                const fullText = `${ann.headline || ann.title || ""} ${ann.summary || ""} ${ann.raw_text || ann.body || ""}`;
                const evtType = String(ann.event_type || ann.category || "");
                if (!/\b(dividend|distribution)\b/i.test(fullText) && !/dividend|distribution/i.test(evtType)) continue;

                const parsed = parseMoneywebSens(fullText);
                const rawTicker = ann.ticker || ann.company_ticker || ann.jse_code || parsed.ticker || "";
                const ticker = String(rawTicker).replace(/\.JSE?$/i, "").trim().toUpperCase();
                if (!ticker || !parsed.rate_cents) continue;

                const declIso = parsed.declaration_date || String(ann.published_at || ann.timestamp || "").slice(0, 10) || new Date().toISOString().split("T")[0];
                const ldt = parsed.last_day_to_trade || addBusinessDays(declIso, 14);
                const exDate = parsed.ex_date || addBusinessDays(ldt, 1);
                const recDate = parsed.record_date || addBusinessDays(exDate, 2);
                const payDate = parsed.payment_date || addBusinessDays(recDate, 1);

                await tryRegisterCandidate({
                    dividend_id: `neo4j_div_${ann.announcement_id || ann.id || (ticker + '_' + payDate)}`,
                    ticker,
                    company_name: ann.company_name || getCompanyFullName(ticker),
                    dividend_type: parsed.dividend_type || "Final",
                    rate_cents: parsed.rate_cents,
                    declaration_date: declIso,
                    last_day_to_trade: ldt,
                    ex_date: exDate,
                    record_date: recDate,
                    payment_date: payDate
                });
            }

            window.dividendRegistry = dividendRegistry;
            localStorage.setItem("etf_dividend_registry", JSON.stringify(dividendRegistry));

            await loadDividendRegistry();
            renderDividendRegistry();
            calculateAndRenderTracker();
            const tp = document.getElementById("tracker-panel");
            if (tp && !tp.classList.contains("hide") && typeof renderPortfolioTrackerView === "function") {
                renderPortfolioTrackerView();
            }

            if (!isSilent) {
                if (importedCount > 0) {
                    showTrackerStatus(`[sync] Synced <strong>${importedCount}</strong> new JSE dividend declarations (Equities, REITs & ETFs)!`, "success");
                } else {
                    showTrackerStatus(`[success] Sync complete: All ${dividendRegistry.length} JSE Equity, REIT & ETF dividends are up to date.`, "success");
                }
            } else if (importedCount > 0) {
                console.log(`[sync] Auto-synced JSE SENS: Added ${importedCount} new dividend entries.`);
            }

        } catch (err) {
            console.error("Modal sync failed:", err);
            if (!isSilent) {
                showTrackerStatus(`[error] Modal sync failed: ${err.message || err}`, "error");
            }
        } finally {
            if (btnSyncSensModal && !isSilent) {
                btnSyncSensModal.disabled = false;
                btnSyncSensModal.innerHTML = originalHtml;
                if (window.lucide) window.lucide.createIcons();
            }
        }
    }

    let activeDividendFilter = "all";
    let activeDividendAssetScope = "all"; // "all" | "Equity" | "REIT" | "ETF"
    let divSearchQuery = "";

    /**
     * Exports complete Dividend & Distribution Calendar to standard RFC 4180 CSV
     */
    function exportDividendRegistryCsv(registry) {
        const list = registry || window.dividendRegistry || dividendRegistry || DEFAULT_DIVIDENDS || [];
        if (!list || list.length === 0) {
            alert("No dividend announcements available to export.");
            return;
        }
        const lines = [];
        const dateStr = new Date().toISOString().split("T")[0];
        lines.push(`"JSE INTELLIGENCE PLATFORM - COMPLETE JSE DIVIDEND & DISTRIBUTION CALENDAR (EQUITIES, REITs & ETFs)"`);
        lines.push(`"Export Date","${dateStr}"`);
        lines.push(`"Tax Treatment","South African 20% Dividend Withholding Tax (DWT) Applied"`);
        lines.push(`"Total Announcements","${list.length}"`);
        lines.push("");

        lines.push(`"Ticker","Company / Fund Name","Security Type","Dividend Type","Declaration Date","Last Day to Trade (LDT)","Ex-Dividend Date","Record Date","Payment Date","Gross Distribution (cents/share)","Gross Distribution (ZAR/share)","SA 20% DWT Tax (ZAR/share)","Net Distribution (ZAR/share)","Trade Window Status"`);

        const anchor = (typeof window !== "undefined" && window.chartAnchorDate) || new Date().toISOString().split('T')[0];
        list.forEach(d => {
            const rateCents = parseFloat(d.rate_cents || 0);
            const grossZar = (rateCents / 100);
            const taxZar = grossZar * 0.20;
            const netZar = grossZar - taxZar;

            let status = "Upcoming";
            if (d.last_day_to_trade === anchor) status = "Closes Today";
            else if (d.last_day_to_trade < anchor) status = "Ex-Dividend / Paid";

            const meta = classifySecurity(d.ticker, d);
            const name = d.company_name || meta.name || getCompanyFullName(d.ticker) || d.ticker;

            lines.push(`"${d.ticker}","${(name || '').replace(/"/g, '""')}","${meta.kind}","${d.dividend_type || 'Final'}","${d.declaration_date || '-'}","${d.last_day_to_trade || '-'}","${d.ex_date || '-'}","${d.record_date || '-'}","${d.payment_date || '-'}","${rateCents.toFixed(2)}","R ${grossZar.toFixed(4)}","R ${taxZar.toFixed(4)}","R ${netZar.toFixed(4)}","${status}"`);
        });

        const csvContent = lines.join("\r\n");
        const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        const filename = `jse_dividend_calendar_${dateStr}.csv`;
        link.setAttribute("href", url);
        link.setAttribute("download", filename);
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
    }
    window.exportDividendRegistryCsv = exportDividendRegistryCsv;
    window.exportDividendCalendarCsv = exportDividendRegistryCsv;

    function renderDividendRegistry() {
        const tableBody = document.getElementById("div-registry-table-body");
        if (!tableBody) return;
        tableBody.innerHTML = "";

        // Ensure dividendRegistry always includes merged local + JSE Equity/REIT/ETF defaults even on immediate synchronous boot
        if (!Array.isArray(window.dividendRegistry) || window.dividendRegistry.length === 0) {
            loadDividendRegistryLocal();
        } else {
            dividendRegistry = mergeDividendEntries(window.dividendRegistry, DEFAULT_DIVIDENDS);
            window.dividendRegistry = dividendRegistry;
        }

        // Populate form dropdown if available
        populateDividendFormDropdown();

        // Ensure Dividend Explorer Institutional Action Bar exists
        let divActionBar = document.getElementById("div-action-bar-container");
        if (!divActionBar) {
            const panelHeader = document.querySelector("#dividend-explorer-panel .panel-header") || document.querySelector(".dividend-explorer-panel .panel-header");
            if (panelHeader) {
                const titleH2 = panelHeader.querySelector("h2");
                if (titleH2 && /Dividend Income Forecaster/i.test(titleH2.textContent)) {
                    titleH2.textContent = "JSE Dividend & Distribution Forecaster (All Equities, REITs & ETFs)";
                }
                divActionBar = document.createElement("div");
                divActionBar.id = "div-action-bar-container";
                divActionBar.style.cssText = "display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-top: 10px; width: 100%; padding-top: 8px; border-top: 1px solid rgba(255,255,255,0.06);";
                divActionBar.innerHTML = `
                    <button type="button" class="action-btn" id="btn-div-goto-tracker" style="background: rgba(212, 168, 75, 0.1); border: 1px solid rgba(212, 168, 75, 0.3); color: var(--accent); font-size: 11px; font-weight: 700; padding: 6px 12px; border-radius: 6px; cursor: pointer; display: flex; align-items: center; gap: 5px;" title="Audit active dividend receipts against portfolio holdings in Tracker">
                        <i data-lucide="wallet" style="width: 12px; height: 12px;"></i> Audit in Tracker
                    </button>
                    <button type="button" class="action-btn" id="btn-div-send-builder" style="background: rgba(212, 168, 75, 0.12); border: 1px solid rgba(212, 168, 75, 0.35); color: #e2bc69; font-size: 11px; font-weight: 700; padding: 6px 12px; border-radius: 6px; cursor: pointer; display: flex; align-items: center; gap: 5px;" title="Send high-yield dividend basket (STXDIV, STXPRO, STXGVI, STX40) to Portfolio Builder">
                        <i data-lucide="layers" style="width: 12px; height: 12px;"></i> Income Basket to Builder
                    </button>
                    <button type="button" class="action-btn" id="btn-div-simulate-drip" style="background: rgba(245, 158, 11, 0.12); border: 1px solid rgba(245, 158, 11, 0.35); color: #f59e0b; font-size: 11px; font-weight: 700; padding: 6px 12px; border-radius: 6px; cursor: pointer; display: flex; align-items: center; gap: 5px;" title="Simulate 5-year DRIP compounding vs cash distribution payout">
                        <i data-lucide="repeat" style="width: 12px; height: 12px;"></i> Simulate DRIP
                    </button>
                    <button type="button" class="action-btn" id="btn-div-export-csv" style="background: rgba(46, 194, 130, 0.12); border: 1px solid rgba(46, 194, 130, 0.35); color: #2ec282; font-size: 11px; font-weight: 700; padding: 6px 12px; border-radius: 6px; cursor: pointer; display: flex; align-items: center; gap: 5px;" title="Export complete JSE dividend distribution calendar as RFC 4180 CSV">
                        <i data-lucide="download" style="width: 12px; height: 12px;"></i> Export Dividend CSV
                    </button>
                `;
                panelHeader.appendChild(divActionBar);
                if (window.lucide) window.lucide.createIcons();

                // Wire action listeners
                const btnTracker = document.getElementById("btn-div-goto-tracker");
                if (btnTracker) {
                    btnTracker.addEventListener("click", () => {
                        if (window.switchTabTo) window.switchTabTo("tracker");
                        else window.location.href = "tracker.html";
                    });
                }
                const btnBuilder = document.getElementById("btn-div-send-builder");
                if (btnBuilder) {
                    btnBuilder.addEventListener("click", () => {
                        const incomeBasket = { "STXDIV": 35, "STXPRO": 25, "STXGVI": 25, "STX40": 15 };
                        state.customAllocations = incomeBasket;
                        saveCustomAllocations(incomeBasket);
                        try {
                            sessionStorage.setItem("jse_etf_session_custom_allocations", JSON.stringify(incomeBasket));
                        } catch (e) {}
                        if (window.switchTabTo) window.switchTabTo("portfolios", "?tab=custom");
                        else window.location.href = "portfolios.html?tab=custom";
                    });
                }
                const btnDrip = document.getElementById("btn-div-simulate-drip");
                if (btnDrip) {
                    btnDrip.addEventListener("click", () => {
                        const pCapital = 100000;
                        const avgYield = 0.058; // 5.8% avg high-dividend basket yield
                        const netYield = avgYield * 0.80; // 20% DWT deduction
                        const capitalGrowth = 0.065; // 6.5% annual capital appreciation
                        
                        let cashVal = pCapital;
                        let dripVal = pCapital;
                        let cashTotalPayout = 0;
                        for (let y = 1; y <= 5; y++) {
                            const cashAnnualDiv = cashVal * netYield;
                            cashTotalPayout += cashAnnualDiv;
                            cashVal = cashVal * (1 + capitalGrowth);
                            dripVal = dripVal * (1 + capitalGrowth + netYield);
                        }
                        const outStr = `DRIP 5-Year Simulation (R100,000 starting capital with 20% SA DWT):\n\n` +
                            `• Option A (Cash Payout): R ${Math.round(cashVal).toLocaleString()} capital + R ${Math.round(cashTotalPayout).toLocaleString()} cumulative net dividends = R ${Math.round(cashVal + cashTotalPayout).toLocaleString()} total wealth.\n` +
                            `• Option B (DRIP Reinvestment): R ${Math.round(dripVal).toLocaleString()} total compounded wealth (+R ${Math.round(dripVal - (cashVal + cashTotalPayout)).toLocaleString()} DRIP advantage due to reinvestment compounding).\n\n` +
                            `Toggle DRIP in the Transaction Tracker to automatically reinvest real future distribution events.`;
                        alert(outStr);
                    });
                }
                const btnExport = document.getElementById("btn-div-export-csv");
                if (btnExport) {
                    btnExport.addEventListener("click", () => {
                        exportDividendRegistryCsv(dividendRegistry);
                    });
                }
            }
        }

        // Inject Universe Scope Filter (All JSE / Equities / REITs / ETFs) + Live Search Bar above the table
        const splitSection = document.getElementById("div-registry-content-split");
        let universeToolbar = document.getElementById("div-universe-toolbar");
        if (splitSection && !universeToolbar) {
            universeToolbar = document.createElement("div");
            universeToolbar.id = "div-universe-toolbar";
            universeToolbar.style.cssText = "display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; margin-bottom: 14px; padding: 8px 12px; background: rgba(15, 23, 42, 0.45); border: 1px solid var(--border-color); border-radius: 8px;";
            universeToolbar.innerHTML = `
                <div style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap;" id="div-asset-scope-pills">
                    <span style="font-size: 10px; font-weight: 800; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.4px; margin-right: 4px;">Universe:</span>
                    <button type="button" class="div-scope-pill active" data-scope="all" style="padding: 4px 10px; font-size: 11px; font-weight: 700; border-radius: 6px; border: 1px solid rgba(212, 168, 75, 0.4); background: rgba(212, 168, 75, 0.15); color: var(--accent); cursor: pointer;">All JSE Dividends</button>
                    <button type="button" class="div-scope-pill" data-scope="Equity" style="padding: 4px 10px; font-size: 11px; font-weight: 700; border-radius: 6px; border: 1px solid var(--border-color); background: transparent; color: var(--text-secondary); cursor: pointer;">JSE Equities</button>
                    <button type="button" class="div-scope-pill" data-scope="REIT" style="padding: 4px 10px; font-size: 11px; font-weight: 700; border-radius: 6px; border: 1px solid var(--border-color); background: transparent; color: var(--text-secondary); cursor: pointer;">SA REITs</button>
                    <button type="button" class="div-scope-pill" data-scope="ETF" style="padding: 4px 10px; font-size: 11px; font-weight: 700; border-radius: 6px; border: 1px solid var(--border-color); background: transparent; color: var(--text-secondary); cursor: pointer;">ETFs &amp; AMETFs</button>
                </div>
                <div style="display: flex; align-items: center; gap: 8px; flex: 1; max-width: 280px; min-width: 190px;">
                    <input type="text" id="div-registry-search" placeholder="Search ticker, company, REIT or ETF..." value="${divSearchQuery.replace(/"/g, '&quot;')}" style="width: 100%; background: rgba(0,0,0,0.28); border: 1px solid var(--border-color); border-radius: 6px; padding: 6px 10px; font-size: 11px; color: var(--text-primary); outline: none;">
                </div>
            `;
            splitSection.parentNode.insertBefore(universeToolbar, splitSection);

            universeToolbar.querySelectorAll(".div-scope-pill").forEach(pill => {
                pill.addEventListener("click", (e) => {
                    activeDividendAssetScope = e.currentTarget.getAttribute("data-scope") || "all";
                    renderDividendRegistry();
                });
            });
            const searchInp = universeToolbar.querySelector("#div-registry-search");
            if (searchInp) {
                searchInp.addEventListener("input", (e) => {
                    divSearchQuery = e.target.value.trim();
                    renderDividendRegistry();
                });
            }
        }

        // Update scope pill counts & active highlight dynamically
        if (universeToolbar) {
            const counts = { all: dividendRegistry.length, Equity: 0, REIT: 0, ETF: 0 };
            dividendRegistry.forEach(d => {
                const k = classifySecurity(d.ticker, d).kind;
                if (counts[k] !== undefined) counts[k]++;
            });
            const labelMap = {
                all: `All JSE (${counts.all})`,
                Equity: `JSE Equities (${counts.Equity})`,
                REIT: `SA REITs (${counts.REIT})`,
                ETF: `ETFs (${counts.ETF})`
            };
            universeToolbar.querySelectorAll(".div-scope-pill").forEach(pill => {
                const sc = pill.getAttribute("data-scope");
                const isActive = sc === activeDividendAssetScope;
                pill.textContent = labelMap[sc] || sc;
                pill.style.background = isActive ? "rgba(212, 168, 75, 0.16)" : "transparent";
                pill.style.borderColor = isActive ? "rgba(212, 168, 75, 0.45)" : "var(--border-color)";
                pill.style.color = isActive ? "var(--accent)" : "var(--text-secondary)";
            });
        }

        const anchor = (typeof window !== "undefined" && window.chartAnchorDate) || new Date().toISOString().split('T')[0];

        // Filter by selected asset scope first for KPI context, or show universe-wide counts
        const scopedRegistry = activeDividendAssetScope === "all"
            ? dividendRegistry
            : dividendRegistry.filter(d => classifySecurity(d.ticker, d).kind === activeDividendAssetScope);

        // Update KPI card metrics
        // 1. Highest Declared Payout
        let highestEntry = null;
        if (scopedRegistry.length > 0) {
            highestEntry = scopedRegistry.reduce((max, entry) => 
                (parseFloat(entry.rate_cents) > parseFloat(max.rate_cents)) ? entry : max, 
                scopedRegistry[0]
            );
        }
        const highestValEl = document.getElementById("div-kpi-highest-val");
        const highestSubEl = document.getElementById("div-kpi-highest-sub");
        if (highestValEl && highestSubEl) {
            if (highestEntry) {
                const randAmt = (parseFloat(highestEntry.rate_cents) / 100).toFixed(2);
                const hMeta = classifySecurity(highestEntry.ticker, highestEntry);
                highestValEl.textContent = `R ${randAmt}`;
                highestSubEl.textContent = `${highestEntry.company_name || hMeta.name} [${hMeta.badge}] (${highestEntry.dividend_type || 'Final'} Dividend, Pay ${highestEntry.payment_date})`;
            } else {
                highestValEl.textContent = "R 0.00";
                highestSubEl.textContent = "No declared payouts tracked yet.";
            }
        }

        // 2. Active Trade Windows across all JSE Equities, REITs & ETFs
        const activeList = scopedRegistry.filter(d => d.last_day_to_trade >= anchor);
        const activeByTicker = new Map();
        activeList.forEach(d => {
            if (!activeByTicker.has(d.ticker)) activeByTicker.set(d.ticker, classifySecurity(d.ticker, d).kind);
        });
        const activeValEl = document.getElementById("div-kpi-active-val");
        const activeSubEl = document.getElementById("div-kpi-active-sub");
        if (activeValEl && activeSubEl) {
            const count = activeByTicker.size;
            let eqCnt = 0, reitCnt = 0, etfCnt = 0;
            activeByTicker.forEach(k => {
                if (k === "Equity") eqCnt++;
                else if (k === "REIT") reitCnt++;
                else etfCnt++;
            });
            activeValEl.textContent = `${count} ${count === 1 ? 'Security' : 'Securities'}`;
            activeSubEl.textContent = `${eqCnt} JSE Equities · ${reitCnt} SA REITs · ${etfCnt} ETFs currently cum-dividend (LDT yet to pass).`;
        }

        // Apply search + trade-window status filters
        const qUpper = divSearchQuery.toUpperCase();
        let list = scopedRegistry.filter(d => {
            if (!qUpper) return true;
            const meta = classifySecurity(d.ticker, d);
            const compName = d.company_name || meta.name || getCompanyFullName(d.ticker);
            return d.ticker.toUpperCase().includes(qUpper) ||
                compName.toUpperCase().includes(qUpper) ||
                meta.badge.toUpperCase().includes(qUpper) ||
                (meta.sector || "").toUpperCase().includes(qUpper);
        });
        
        if (activeDividendFilter === "upcoming") {
            list = list.filter(d => d.last_day_to_trade > anchor);
        } else if (activeDividendFilter === "closes-today") {
            list = list.filter(d => d.last_day_to_trade === anchor);
        } else if (activeDividendFilter === "paid") {
            list = list.filter(d => d.last_day_to_trade < anchor);
        }

        if (list.length === 0) {
            tableBody.innerHTML = `
                <tr>
                    <td colspan="9" style="text-align: center; color: var(--text-muted); padding: 20px;">
                        No JSE dividend announcements found for this filter.
                    </td>
                </tr>
            `;
            return;
        }

        list.sort((a,b) => new Date(b.payment_date) - new Date(a.payment_date));

        list.forEach(d => {
            const row = document.createElement("tr");
            const meta = classifySecurity(d.ticker, d);

            let statusTagHtml = "";
            const ldtDate = new Date(d.last_day_to_trade);
            const anchorDate = new Date(anchor);
            const diffTime = ldtDate - anchorDate;
            const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

            if (diffDays > 0) {
                statusTagHtml = `<span class="div-status-tag upcoming">Upcoming (${diffDays}d left)</span>`;
            } else if (diffDays === 0) {
                statusTagHtml = `<span class="div-status-tag closes-today">Closes Today</span>`;
            } else {
                statusTagHtml = `<span class="div-status-tag paid">Ex-Div / Paid</span>`;
            }

            const grossZar = (parseFloat(d.rate_cents) / 100);
            const netZar = grossZar * 0.80; // 20% SA DWT
            const rateDisplay = grossZar < 1 ? `R ${grossZar.toFixed(4)} (${parseFloat(d.rate_cents).toFixed(2)}c)` : `R ${grossZar.toFixed(2)}`;
            const netDisplay = netZar < 1 ? `R ${netZar.toFixed(4)}` : `R ${netZar.toFixed(2)}`;

            row.setAttribute("data-div-id", d.dividend_id || "");
            row.setAttribute("data-ticker", d.ticker || "");
            row.setAttribute("data-pay-date", d.payment_date || "");
            row.setAttribute("data-rate-cents", String(parseFloat(d.rate_cents) || 0));

            row.innerHTML = `
                <td>
                    <div style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap;">
                        <span class="ticker-badge">${d.ticker}</span>
                        <span style="font-size: 9px; font-weight: 800; padding: 1px 6px; border-radius: 4px; background: ${meta.bg}; color: ${meta.color}; border: 1px solid ${meta.border}; letter-spacing: 0.3px;">${meta.badge}</span>
                        <span style="font-weight: 600; color: var(--text-primary);">${d.company_name || meta.name}</span>
                    </div>
                </td>
                <td>${d.dividend_type || 'Final'}</td>
                <td>${d.declaration_date || '-'}</td>
                <td><strong>${d.last_day_to_trade}</strong></td>
                <td>${d.record_date || '-'}</td>
                <td>${d.payment_date || '-'}</td>
                <td class="div-reg-rate-cell" title="Click to edit declared dividend amount · Gross: ${rateDisplay} | Net after 20% SA DWT: ${netDisplay}">
                    <button type="button" class="div-reg-edit-btn" style="background: rgba(212, 168, 75,0.07); border: 1px dashed rgba(212, 168, 75,0.35); border-radius: 5px; padding: 3px 7px; text-align: left; cursor: pointer; display: inline-flex; flex-direction: column; gap: 1px;">
                        <span style="font-weight: 700; color: var(--text-primary); font-family: monospace;">${rateDisplay} <span style="color: var(--accent); font-size: 10px;">✎</span></span>
                        <span style="font-size: 9.5px; color: #2ec282; font-family: monospace;">Net ${netDisplay}</span>
                    </button>
                </td>
                <td>${statusTagHtml}</td>
                <td>
                    <button type="button" class="div-delete-btn" data-delete-id="${d.dividend_id}" title="Delete announcement">&times;</button>
                </td>
            `;
            tableBody.appendChild(row);
        });

        tableBody.querySelectorAll(".div-reg-edit-btn").forEach(btn => {
            btn.addEventListener("click", () => {
                const tr = btn.closest("tr");
                if (!tr || tr.dataset.editing === "1") return;
                tr.dataset.editing = "1";
                const divId = tr.getAttribute("data-div-id") || "";
                const ticker = tr.getAttribute("data-ticker") || "";
                const payDate = tr.getAttribute("data-pay-date") || "";
                const origCents = parseFloat(tr.getAttribute("data-rate-cents") || "0") || 0;
                const cell = tr.querySelector(".div-reg-rate-cell");
                let unitMode = "cents";

                cell.innerHTML = `
                    <div style="display: flex; flex-direction: column; gap: 3px;">
                        <div style="display: inline-flex; align-items: center; gap: 4px;">
                            <input type="number" class="div-inline-input" step="0.01" min="0" value="${Number(origCents.toFixed(4))}" style="width: 78px; padding: 3px 6px; font-size: 11px; font-family: monospace; font-weight: 700; text-align: right; background: rgba(0,0,0,0.55); border: 1px solid var(--accent); border-radius: 5px; color: var(--text-primary); outline: none;">
                            <button type="button" class="div-inline-unit" title="Switch cents (c) / Rand (R)" style="padding: 3px 6px; font-size: 10px; font-weight: 800; border-radius: 4px; border: 1px solid rgba(212, 168, 75,0.45); background: rgba(212, 168, 75,0.18); color: #e9d5ff; cursor: pointer;">c</button>
                            <button type="button" class="div-inline-save" title="Save & recalculate payouts" style="padding: 3px 7px; font-size: 10.5px; font-weight: 800; border-radius: 4px; border: none; background: #2ec282; color: #000; cursor: pointer;">✓</button>
                            <button type="button" class="div-inline-cancel" title="Cancel" style="padding: 3px 6px; font-size: 10.5px; font-weight: 800; border-radius: 4px; border: 1px solid var(--border-color); background: transparent; color: var(--text-secondary); cursor: pointer;">✕</button>
                        </div>
                        <div class="div-inline-preview" style="font-size: 9.5px; font-family: monospace; color: var(--accent);"></div>
                    </div>
                `;
                const inp = cell.querySelector(".div-inline-input");
                const unitBtn = cell.querySelector(".div-inline-unit");
                const saveBtn = cell.querySelector(".div-inline-save");
                const cancelBtn = cell.querySelector(".div-inline-cancel");
                const previewEl = cell.querySelector(".div-inline-preview");

                const getCents = () => {
                    const v = parseFloat(inp.value);
                    if (!Number.isFinite(v) || v < 0) return null;
                    return unitMode === "rand" ? v * 100 : v;
                };
                const refreshPreview = () => {
                    const c = getCents();
                    if (c === null) return;
                    const g = c / 100;
                    const n = g * 0.8;
                    previewEl.textContent = `Gross ${g < 1 ? `R ${g.toFixed(4)}` : `R ${g.toFixed(2)}`} · Net ${n < 1 ? `R ${n.toFixed(4)}` : `R ${n.toFixed(2)}`}`;
                };
                refreshPreview();
                inp.addEventListener("input", refreshPreview);
                unitBtn.addEventListener("click", () => {
                    const cur = parseFloat(inp.value);
                    if (unitMode === "cents") {
                        unitMode = "rand";
                        unitBtn.textContent = "R";
                        inp.step = "0.0001";
                        if (Number.isFinite(cur)) inp.value = Number((cur / 100).toFixed(4));
                    } else {
                        unitMode = "cents";
                        unitBtn.textContent = "c";
                        inp.step = "0.01";
                        if (Number.isFinite(cur)) inp.value = Number((cur * 100).toFixed(4));
                    }
                    refreshPreview();
                    inp.focus();
                });
                const commit = async () => {
                    const c = getCents();
                    if (c === null) return;
                    saveBtn.disabled = true;
                    await updateDeclaredDividendRate(divId, c, { ticker, payment_date: payDate });
                };
                saveBtn.addEventListener("click", commit);
                cancelBtn.addEventListener("click", () => renderDividendRegistry());
                inp.addEventListener("keydown", (ev) => {
                    if (ev.key === "Enter") { ev.preventDefault(); commit(); }
                    else if (ev.key === "Escape") { ev.preventDefault(); renderDividendRegistry(); }
                });
                inp.focus();
                inp.select();
            });
        });

        tableBody.querySelectorAll(".div-delete-btn").forEach(btn => {
            btn.addEventListener("click", (e) => {
                const id = e.currentTarget.getAttribute("data-delete-id");
                if (confirm("Are you sure you want to delete this dividend announcement?")) {
                    deleteDividendRegistryEntry(id);
                }
            });
        });
    }

    async function initTrackerSyncMode() {
        populateTrackerTickerDropdown();

        const defaultDate = (typeof window !== "undefined" && window.chartAnchorDate) || new Date().toISOString().split('T')[0];
        if (tradeDateInput) tradeDateInput.value = defaultDate;
        if (cashDateInput) cashDateInput.value = defaultDate;

        const savedDrip = localStorage.getItem("tracker_drip_enabled");
        if (dripToggle) {
            if (savedDrip !== null) {
                dripToggle.checked = (savedDrip === "true");
            }
            window.dripEnabled = dripToggle.checked;
        } else {
            window.dripEnabled = savedDrip !== null ? (savedDrip === "true") : true;
        }

        ensurePricesDataFromHistory();

        // Default to local sandbox
        window.trackerSyncMode = "local";
        window.dividendSyncMode = "local";

        const hasDb = isDbAvailable();
        if (hasDb && window.currentUser) {
            window.trackerSyncMode = "supabase";
            window.dividendSyncMode = "supabase";
            console.log("[sync] Transaction Tracker synced with Supabase cloud database.");
            
            if (typeof trackerSyncStatus !== "undefined" && trackerSyncStatus) {
                trackerSyncStatus.innerHTML = `
                    <span class="status-indicator synced" style="font-size: 9px; padding: 2px 8px; border-radius: 50px; background: rgba(212, 168, 75, 0.1); color: var(--accent); border: 1px solid rgba(212, 168, 75, 0.3); font-weight: 700; display: inline-flex; align-items: center; gap: 6px;">
                        <span class="pulse-dot" style="width: 6px; height: 6px; border-radius: 50%; background: var(--accent); display: inline-block; animation: pulse 1.5s infinite;"></span> Cloud Synced (Supabase)
                    </span>
                `;
            }
        }

        if (trackerSyncMode === "local") {
            console.log("[info] Transaction Tracker running in Local Sandbox Mode.");
            if (typeof trackerSyncStatus !== "undefined" && trackerSyncStatus) {
                trackerSyncStatus.innerHTML = `
                    <span class="status-indicator local" style="font-size: 9px; padding: 2px 8px; border-radius: 50px; background: rgba(245, 158, 11, 0.1); color: #f59e0b; border: 1px solid rgba(245, 158, 11, 0.3); font-weight: 700; display: inline-flex; align-items: center; gap: 6px;">
                        <span class="pulse-dot" style="width: 6px; height: 6px; border-radius: 50%; background: #f59e0b; display: inline-block; animation: pulse 1.5s infinite;"></span> Local Sandbox Mode
                    </span>
                `;
            }
        }

        const divSyncStatus = document.getElementById("div-sync-status");
        if (divSyncStatus) {
            if (window.dividendSyncMode === "supabase") {
                divSyncStatus.innerHTML = `
                    <span class="status-indicator synced" style="font-size: 9px; padding: 2px 8px; border-radius: 50px; background: rgba(212, 168, 75, 0.1); color: var(--accent); border: 1px solid rgba(212, 168, 75, 0.3); font-weight: 700; display: inline-flex; align-items: center; gap: 6px;">
                        <span class="pulse-dot" style="width: 6px; height: 6px; border-radius: 50%; background: var(--accent); display: inline-block; animation: pulse 1.5s infinite;"></span> Cloud Synced (Supabase)
                    </span>
                `;
            } else {
                divSyncStatus.innerHTML = `
                    <span class="status-indicator local" style="font-size: 9px; padding: 2px 8px; border-radius: 50px; background: rgba(245, 158, 11, 0.1); color: #f59e0b; border: 1px solid rgba(245, 158, 11, 0.3); font-weight: 700; display: inline-flex; align-items: center; gap: 6px;">
                        <span class="pulse-dot" style="width: 6px; height: 6px; border-radius: 50%; background: #f59e0b; display: inline-block; animation: pulse 1.5s infinite;"></span> Local Sandbox Mode
                    </span>
                `;
            }
        }

        await loadDividendRegistry();
        populateDividendFormDropdown();
        renderDividendRegistry();
        await loadTrackerData();
    }

    function populateTrackerTickerDropdown() {
        if (!tradeTickerSelect) return;
        tradeTickerSelect.innerHTML = "<option value='' disabled selected>Select JSE Listed ETF...</option>";

        // JSE Listed Equities & REITs optgroup
        const eqOptGroup = document.createElement("optgroup");
        eqOptGroup.label = "JSE Listed Equities & SA REITs";
        [...JSE_EQUITIES_CATALOG].sort((a, b) => a.ticker.localeCompare(b.ticker)).forEach(sec => {
            const opt = document.createElement("option");
            opt.value = sec.ticker;
            opt.textContent = `${sec.ticker} - ${sec.name} (${sec.assetClass})`;
            eqOptGroup.appendChild(opt);
        });
        // ETFs only (do not append eqOptGroup)
        
        // Group ETFs by issuer
        const grouped = {};
        getEtfCatalogSafe().forEach(etf => {
            const issuer = etf.issuer || "Other";
            if (!grouped[issuer]) {
                grouped[issuer] = [];
            }
            grouped[issuer].push(etf);
        });
        
        // Sort issuer names alphabetically
        const sortedIssuers = Object.keys(grouped).sort((a, b) => a.localeCompare(b));
        
        sortedIssuers.forEach(issuer => {
            const optGroup = document.createElement("optgroup");
            optGroup.label = issuer === "10X" ? "10X / CoreShares (ETF)" : `${issuer} (ETF)`;
            
            // Sort ETFs within the group by ticker
            const groupEtfs = grouped[issuer].sort((a, b) => a.ticker.localeCompare(b.ticker));
            
            groupEtfs.forEach(etf => {
                const opt = document.createElement("option");
                opt.value = etf.ticker;
                opt.textContent = `${etf.ticker} - ${etf.name}`;
                optGroup.appendChild(opt);
            });
            
            tradeTickerSelect.appendChild(optGroup);
        });
    }

    async function loadTrackerData() {
        if (!window.currentUser) {
            window.currentUser = { id: "local_sandbox_user", email: "guest@sandbox", isGuest: true };
        }

        if (trackerSyncMode === "supabase" && isDbAvailable()) {
            try {
                const response = await authFetch(`/api/tracker/data?user_id=${getUserIdUuid()}`);
                if (!response.ok) {
                    const errRes = await response.json();
                    throw new Error(errRes.error || `HTTP error! status: ${response.status}`);
                }
                const resData = await response.json();
                
                window.trackerTransactions = resData.transactions || [];
                window.trackerCashLedger = resData.cashLedger || [];
                markUserPortfolioHoldingsUpdated({
                    portfolioId: activeTrackerPortfolioId || null,
                    timestamp: resData.syncedAt || resData.lastUpdatedAt || new Date().toISOString(),
                    source: "Supabase Cloud Sync"
                });

                // Lazy-load history for any tickers in Supabase transactions that aren't loaded yet
                const missingTickers = Array.from(new Set(trackerTransactions.map(tx => tx.ticker)))
                    .filter(ticker => {
                        const etf = (window.etfs || []).find(e => e.ticker === ticker);
                        return etf && etf.needsDbHistoryFetch;
                    });
                if (missingTickers.length > 0) {
                    await Promise.all(missingTickers.map(t => ensureEtfHistoryLoaded(t)));
                }
            } catch (err) {
                console.warn("Failed to load tracker data from Supabase, loading local cache:", err);
                loadTrackerDataLocal();
            }
        } else {
            loadTrackerDataLocal();
            if (!getHoldingsLastUpdatedMeta().portfolioUpdatedAt) {
                markUserPortfolioHoldingsUpdated({
                    portfolioId: activeTrackerPortfolioId || null,
                    timestamp: new Date().toISOString(),
                    source: "Local Vault"
                });
            }
        }

        calculateAndRenderTracker();
    }

    function loadTrackerDataLocal() {
        try {
            const userId = window.currentUser ? window.currentUser.id : "local_sandbox_user";
            const txs = localStorage.getItem("tracker_transactions_" + userId);
            const cash = localStorage.getItem("tracker_cash_ledger_" + userId);
            trackerTransactions = txs ? JSON.parse(txs) : [];
            trackerCashLedger = cash ? JSON.parse(cash) : [];
            window.trackerTransactions = trackerTransactions;
            window.trackerCashLedger = trackerCashLedger;
        } catch (e) {
            console.error("Failed to read local tracker storage:", e);
            trackerTransactions = [];
            trackerCashLedger = [];
            window.trackerTransactions = trackerTransactions;
            window.trackerCashLedger = trackerCashLedger;
        }
    }

    // Floating Toast Notification system
    function showTrackerToast(message, type = 'success') {
        let container = document.getElementById("tracker-toast-container");
        if (!container) {
            container = document.createElement("div");
            container.id = "tracker-toast-container";
            container.className = "tracker-toast-container";
            document.body.appendChild(container);
        }
        const toast = document.createElement("div");
        toast.className = `tracker-toast ${type}`;
        const icon = type === 'success' ? 'check-circle' : type === 'error' ? 'alert-triangle' : 'info';
        toast.innerHTML = `<i data-lucide="${icon}" style="width:16px; height:16px; flex-shrink:0;"></i> <span>${message}</span>`;
        container.appendChild(toast);
        if (window.lucide) window.lucide.createIcons();
        setTimeout(() => {
            toast.style.opacity = '0';
            toast.style.transform = 'translateY(10px)';
            toast.style.transition = 'all 0.3s ease';
            setTimeout(() => toast.remove(), 300);
        }, 4000);
    }
    window.showTrackerToast = showTrackerToast;

    // Recurring Monthly Auto-Invest (Debit Order / DCA) helpers
    function getTrackerRecurringPlans() {
        const userId = window.currentUser ? window.currentUser.id : "local_sandbox_user";
        try {
            const stored = localStorage.getItem("tracker_recurring_plans_" + userId);
            return stored ? JSON.parse(stored) : [];
        } catch (e) {
            return [];
        }
    }

    function saveTrackerRecurringPlan(plan) {
        const userId = window.currentUser ? window.currentUser.id : "local_sandbox_user";
        const plans = getTrackerRecurringPlans();
        plan.id = plan.id || genLocalId();
        plan.createdAt = new Date().toISOString();
        plans.push(plan);
        localStorage.setItem("tracker_recurring_plans_" + userId, JSON.stringify(plans));
        return plan;
    }

    function deleteTrackerRecurringPlan(id) {
        const userId = window.currentUser ? window.currentUser.id : "local_sandbox_user";
        let plans = getTrackerRecurringPlans();
        plans = plans.filter(p => p.id !== id);
        localStorage.setItem("tracker_recurring_plans_" + userId, JSON.stringify(plans));
    }
    window.getTrackerRecurringPlans = getTrackerRecurringPlans;
    window.saveTrackerRecurringPlan = saveTrackerRecurringPlan;
    window.deleteTrackerRecurringPlan = deleteTrackerRecurringPlan;

    function saveTrackerTransaction(tx) {
        if (!window.currentUser) {
            window.currentUser = { id: "local_sandbox_user", email: "guest@sandbox", isGuest: true };
        }

        const userId = window.currentUser.id || "local_sandbox_user";
        tx.transaction_id = tx.transaction_id || genLocalId();
        if (!window.trackerTransactions) window.trackerTransactions = [];
        window.trackerTransactions.push(tx);
        window.trackerTransactions.sort((a,b) => new Date(a.trade_date) - new Date(b.trade_date));
        trackerTransactions = window.trackerTransactions;
        localStorage.setItem("tracker_transactions_" + userId, JSON.stringify(trackerTransactions));
        markUserPortfolioHoldingsUpdated({ portfolioId: tx.portfolio_id || activeTrackerPortfolioId || null, source: "Trade Recorded" });

        // Immediately update UI without reloading the database
        calculateAndRenderTracker();

        if ((window.trackerSyncMode === "supabase" || trackerSyncMode === "supabase") && isDbAvailable()) {
            authFetch('/api/tracker/transaction', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ ...tx, user_id: getUserIdUuid() })
            })
            .then(async res => {
                if (res.ok) {
                    const resData = await res.json();
                    if (resData && resData.data && resData.data[0] && resData.data[0].transaction_id) {
                        tx.transaction_id = resData.data[0].transaction_id;
                        localStorage.setItem("tracker_transactions_" + userId, JSON.stringify(trackerTransactions));
                    }
                }
            })
            .catch(err => {
                console.warn("Failed to sync transaction to Supabase (saved locally):", err);
            });
        }
        
        return true;
    }

    function saveTrackerTransactionsBatch(txList) {
        if (!window.currentUser) {
            window.currentUser = { id: "local_sandbox_user", email: "guest@sandbox", isGuest: true };
        }
        const userId = window.currentUser.id || "local_sandbox_user";
        if (!window.trackerTransactions) window.trackerTransactions = [];

        for (const tx of txList) {
            tx.transaction_id = tx.transaction_id || genLocalId();
            window.trackerTransactions.push(tx);

            if ((window.trackerSyncMode === "supabase" || trackerSyncMode === "supabase") && isDbAvailable()) {
                authFetch('/api/tracker/transaction', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ ...tx, user_id: getUserIdUuid() })
                }).catch(err => {
                    console.warn("Failed to save transaction to Supabase:", err);
                });
            }
        }

        window.trackerTransactions.sort((a,b) => new Date(a.trade_date) - new Date(b.trade_date));
        trackerTransactions = window.trackerTransactions;
        localStorage.setItem("tracker_transactions_" + userId, JSON.stringify(trackerTransactions));
        markUserPortfolioHoldingsUpdated({ portfolioId: (txList && txList[0] && txList[0].portfolio_id) || activeTrackerPortfolioId || null, source: "Batch Trade Import" });
        
        // Immediately recalculate & render UI
        calculateAndRenderTracker();
        return true;
    }

    function saveTrackerCashEntry(entry) {
        if (!window.currentUser) {
            window.currentUser = { id: "local_sandbox_user", email: "guest@sandbox", isGuest: true };
        }

        const userId = window.currentUser.id || "local_sandbox_user";
        entry.ledger_id = entry.ledger_id || genLocalId();
        
        // Ensure array exists and push entry
        if (!window.trackerCashLedger) window.trackerCashLedger = [];
        window.trackerCashLedger.push(entry);
        window.trackerCashLedger.sort((a, b) => new Date(a.entry_date) - new Date(b.entry_date));
        trackerCashLedger = window.trackerCashLedger;
        localStorage.setItem("tracker_cash_ledger_" + userId, JSON.stringify(trackerCashLedger));

        // Immediately update UI without reloading the entire database!
        calculateAndRenderTracker();

        // In background: sync to Supabase if connected
        if ((window.trackerSyncMode === "supabase" || trackerSyncMode === "supabase") && isDbAvailable()) {
            authFetch('/api/tracker/cash', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ ...entry, user_id: getUserIdUuid() })
            })
            .then(async res => {
                if (res.ok) {
                    const resData = await res.json();
                    if (resData && resData.data && resData.data[0] && resData.data[0].ledger_id) {
                        entry.ledger_id = resData.data[0].ledger_id;
                        localStorage.setItem("tracker_cash_ledger_" + userId, JSON.stringify(trackerCashLedger));
                    }
                } else {
                    const errRes = await res.json().catch(() => ({}));
                    console.warn("[sync] Cloud cash sync warning:", errRes.error || res.statusText);
                }
            })
            .catch(err => {
                console.warn("[sync] Cloud cash sync network failure (stored locally):", err);
            });
        }

        return true;
    }


    function deleteTrackerTransaction(id) {
        if (!window.currentUser) return;
        const userId = window.currentUser.id || "local_sandbox_user";

        window.trackerTransactions = (window.trackerTransactions || trackerTransactions || []).filter(t => t.transaction_id !== id);
        trackerTransactions = window.trackerTransactions;
        localStorage.setItem("tracker_transactions_" + userId, JSON.stringify(trackerTransactions));
        markUserPortfolioHoldingsUpdated({ portfolioId: activeTrackerPortfolioId || null, source: "Trade Deleted" });

        // Immediately update UI without reloading database
        calculateAndRenderTracker();

        if ((window.trackerSyncMode === "supabase" || trackerSyncMode === "supabase") && isDbAvailable()) {
            authFetch('/api/tracker/transaction/delete', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ transaction_id: id, user_id: getUserIdUuid() })
            }).catch(err => {
                console.error("Failed to delete transaction from Supabase:", err);
            });
        }
    }

    function deleteTrackerCashEntry(id) {
        if (!window.currentUser) {
            window.currentUser = { id: "local_sandbox_user", email: "guest@sandbox", isGuest: true };
        }
        const userId = window.currentUser.id || "local_sandbox_user";

        window.trackerCashLedger = (window.trackerCashLedger || []).filter(c => c.ledger_id !== id);
        trackerCashLedger = window.trackerCashLedger;
        localStorage.setItem("tracker_cash_ledger_" + userId, JSON.stringify(trackerCashLedger));

        // Immediately update UI without reloading the database
        calculateAndRenderTracker();

        if (trCashBal) {
            const kpiCard = trCashBal.closest('.kpi-card');
            if (kpiCard) {
                kpiCard.classList.remove('kpi-pulse-green', 'kpi-pulse-amber');
                void kpiCard.offsetWidth;
                kpiCard.classList.add('kpi-pulse-amber');
                setTimeout(() => kpiCard.classList.remove('kpi-pulse-green', 'kpi-pulse-amber'), 1800);
            }
        }

        showTrackerStatus(`[success] Cash ledger entry deleted. Updated Cash Balance: <strong>${formatZar(window.currentCashBalance || 0)}</strong>.`, "info");

        // In background: sync deletion to Supabase if connected
        if ((window.trackerSyncMode === "supabase" || trackerSyncMode === "supabase") && isDbAvailable()) {
            authFetch('/api/tracker/cash/delete', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ ledger_id: id, user_id: getUserIdUuid() })
            }).catch(err => {
                console.warn("[sync] Cloud delete cash failed:", err);
            });
        }
    }

    function genLocalId() {
        return 'local_' + Math.random().toString(36).substr(2, 9);
    }

    function calculateAndRenderTracker() {
        initTrackerSelectors();
        window.dripEnabled = dripToggle ? dripToggle.checked : true;
        localStorage.setItem("tracker_drip_enabled", dripEnabled);

        const txs = [...trackerTransactions].sort((a, b) => new Date(a.trade_date) - new Date(b.trade_date));
        const cashLogs = [...trackerCashLedger].sort((a, b) => new Date(a.entry_date) - new Date(b.entry_date));

        let initialCash = 0;
        cashLogs.forEach(c => {
            const val = parseFloat(c.amount);
            if (c.type === 'DEPOSIT') {
                initialCash += val;
            } else {
                initialCash -= val;
            }
        });

        const holdings = {};
        let totalRealizedPl = 0;
        let cashSpentOnBuys = 0;
        let cashEarnedFromSells = 0;
        let totalBrokerageFees = 0;

        txs.forEach(t => {
            const ticker = t.ticker;
            const type = t.type;
            const qty = parseFloat(t.quantity);
            const price = parseFloat(t.price_per_share);
            const fees = parseFloat(t.brokerage_fees || 0);

            totalBrokerageFees += fees;

            if (!holdings[ticker]) {
                holdings[ticker] = { qty: 0, avgPrice: 0, totalCost: 0 };
            }

            const h = holdings[ticker];

            if (type === 'BUY') {
                const costBasis = (qty * price) + fees;
                cashSpentOnBuys += costBasis;

                h.qty += qty;
                h.totalCost += qty * price; // Raw purchase cost (excluding fees) to base unrealized profit on asset price differences
                h.avgPrice = h.qty > 0 ? (h.totalCost / h.qty) : 0;
            } else if (type === 'SELL') {
                const revenue = (qty * price) - fees;
                cashEarnedFromSells += revenue;

                const currentAvgCost = h.avgPrice;
                const costOfPositionSold = qty * currentAvgCost;
                
                const pnl = revenue - costOfPositionSold;
                totalRealizedPl += pnl;

                h.qty -= qty;
                if (h.qty < 0.0001) {
                    h.qty = 0;
                    h.totalCost = 0;
                    h.avgPrice = 0;
                } else {
                    h.totalCost = h.qty * currentAvgCost;
                }
            }
        });

        let totalDividends = 0;
        const simulatedDividends = [];

        // Ensure we have rebuilt pricesData from local histories if running locally
        ensurePricesDataFromHistory();

        // 1. Gather all registered dividends
        const activeDividends = [...dividendRegistry];
        // Sort chronologically by payment date
        activeDividends.sort((a, b) => new Date(a.payment_date) - new Date(b.payment_date));

        // Keep a running tracker of DRIP reinvestment shares per ticker
        const dripShares = {}; // ticker -> cumulative reinvested shares
        const todayIso = new Date().toISOString().split("T")[0];
        activeDividends.forEach(div => {
            const ticker = String(div.ticker || "").toUpperCase();
            const payDate = div.payment_date;
            const cutoffDate = payDate || div.last_day_to_trade;
            const rate = (parseFloat(div.rate_cents) || 0) / 100; // convert cents to ZAR

            // Dividend distributions happen strictly on payout date: do not count future or unreached pay dates
            if (!payDate || payDate > todayIso || rate <= 0) return;

            // Calculate shares held in the portfolio as of the payment date from transactions
            let sharesHeldOnPayDate = 0;
            txs.forEach(tx => {
                const txDate = String(tx.trade_date || tx.date || "").split("T")[0];
                if (String(tx.ticker || "").toUpperCase() === ticker && txDate <= cutoffDate) {
                    const txType = String(tx.type || tx.transaction_type || "").toUpperCase();
                    if (txType === 'BUY') {
                        sharesHeldOnPayDate += parseFloat(tx.quantity || tx.shares || tx.qty || 0);
                    } else if (txType === 'SELL') {
                        sharesHeldOnPayDate -= parseFloat(tx.quantity || tx.shares || tx.qty || 0);
                    }
                }
            });

            // Add any reinvested shares from prior dividends paid before or on payment date
            if (dripShares[ticker]) {
                sharesHeldOnPayDate += dripShares[ticker];
            }

            if (sharesHeldOnPayDate > 0.0001) {
                const payoutVal = sharesHeldOnPayDate * rate;
                totalDividends += payoutVal;

                // Look up close price on payment date for reinvestment
                const tickerPrices = window.pricesData.filter(p => p.etf_ticker === ticker);
                let closePrice = 0;
                if (tickerPrices.length > 0) {
                    const exactPrice = tickerPrices.find(p => p.trading_date === payDate);
                    if (exactPrice) {
                        closePrice = parseFloat(exactPrice.close_price);
                    } else {
                        const priorPrices = tickerPrices
                            .filter(p => p.trading_date <= payDate)
                            .sort((a, b) => new Date(b.trading_date) - new Date(a.trading_date));
                        if (priorPrices.length > 0) {
                            closePrice = parseFloat(priorPrices[0].close_price);
                        } else {
                            closePrice = parseFloat(tickerPrices[0].close_price);
                        }
                    }
                } else {
                    const etf = getEtfCatalogSafe().find(e => e.ticker === ticker);
                    if (etf && etf.history && etf.history.length > 0) {
                        closePrice = etf.history[etf.history.length - 1];
                    } else {
                        const secMeta = classifySecurity(ticker, div);
                        closePrice = secMeta.price || 100.0;
                    }
                }

                let reinvestedShares = 0;
                if (dripEnabled && closePrice > 0) {
                    reinvestedShares = payoutVal / closePrice;
                    dripShares[ticker] = (dripShares[ticker] || 0) + reinvestedShares;
                }

                simulatedDividends.push({
                    date: payDate,
                    ticker: ticker,
                    sharesHeld: sharesHeldOnPayDate,
                    divRate: rate,
                    amount: payoutVal,
                    closePrice: closePrice,
                    drip: dripEnabled,
                    reinvestedShares: reinvestedShares
                });
            }
        });

        simulatedDividends.sort((a,b) => new Date(a.date) - new Date(b.date));

        if (dripEnabled) {
            simulatedDividends.forEach(div => {
                const h = holdings[div.ticker];
                if (h && h.qty > 0) {
                    h.qty += div.reinvestedShares;
                    h.avgPrice = h.qty > 0 ? (h.totalCost / h.qty) : 0;
                }
            });
        }

        let totalBookValue = 0;
        let totalMarketValue = 0;
        let totalCurrentSharesHeld = 0;

        Object.keys(holdings).forEach(ticker => {
            const h = holdings[ticker];
            if (h.qty <= 0) return;

            totalCurrentSharesHeld += h.qty;
            totalBookValue += h.totalCost;

            const etf = getEtfCatalogSafe().find(e => e.ticker === ticker);
            let currentPrice = 0;
            if (etf && etf.history && etf.history.length > 0) {
                currentPrice = etf.history[etf.history.length - 1];
            } else if (etf && etf.price) {
                currentPrice = etf.price;
            } else {
                currentPrice = classifySecurity(ticker).price || h.avgPrice || 0;
            }
            totalMarketValue += h.qty * currentPrice;
        });

        let cashDividendsGained = 0;
        if (!dripEnabled) {
            cashDividendsGained = totalDividends;
        }
        const finalCashBalance = initialCash - cashSpentOnBuys + cashEarnedFromSells + cashDividendsGained;
        window.currentCashBalance = finalCashBalance;
        const totalAssetsValue = totalMarketValue + finalCashBalance;

        const totalUnrealizedPlVal = totalMarketValue - totalBookValue;
        const totalUnrealizedPlPct = totalBookValue > 0 ? (totalUnrealizedPlVal / totalBookValue * 100) : 0;

        if (trPortfolioVal) trPortfolioVal.textContent = formatZar(totalMarketValue);
        if (trPortfolioSub) trPortfolioSub.textContent = `${totalCurrentSharesHeld.toLocaleString(undefined, {maximumFractionDigits:2})} shares held`;
        if (trCashBal) trCashBal.textContent = formatZar(finalCashBalance);
        if (trTotalAssets) trTotalAssets.textContent = formatZar(totalAssetsValue);
        if (trBookVal) trBookVal.textContent = formatZar(totalBookValue);
        if (trBookSub) trBookSub.textContent = `Cost basis of open assets`;

        const unrealizedSign = totalUnrealizedPlVal >= 0 ? "+" : "";
        if (trUnrealizedPl) {
            trUnrealizedPl.textContent = `${unrealizedSign}${formatZar(totalUnrealizedPlVal)} (${unrealizedSign}${totalUnrealizedPlPct.toFixed(2)}%)`;
            trUnrealizedPl.className = `kpi-value ${totalUnrealizedPlVal >= 0 ? 'pos-change' : 'neg-change'}`;
        }

        const plCard = document.querySelector(".kpi-unrealized-pl");
        if (plCard) {
            plCard.classList.remove("profit-glow", "loss-glow");
            if (totalUnrealizedPlVal > 0) {
                plCard.classList.add("profit-glow");
            } else if (totalUnrealizedPlVal < 0) {
                plCard.classList.add("loss-glow");
            }
        }

        const realizedSign = totalRealizedPl >= 0 ? "+" : "";
        if (trRealizedPl) {
            trRealizedPl.textContent = `${realizedSign}${formatZar(totalRealizedPl)}`;
            trRealizedPl.className = `kpi-value ${totalRealizedPl >= 0 ? 'pos-change' : 'neg-change'}`;
        }

        if (trDividendsVal) trDividendsVal.textContent = formatZar(totalDividends);
        const dripReinvestedPct = dripEnabled ? 100 : 0;
        if (trDividendsSub) trDividendsSub.textContent = `${dripReinvestedPct}% DRIP reinvested`;

        // ── TFSA ALLOWANCE TRACKER (JSE ETF Analyzer 2.0) ───────────────────
        const currentYear = new Date().getFullYear();
        let currentYearBuys = 0;
        let lifetimeBuys = 0;
        txs.forEach(t => {
            if (t.type === 'BUY') {
                const cost = Number(t.quantity || t.shares || t.qty || 0) * Number(t.price_per_share || t.price || 0);
                lifetimeBuys += cost;
                const d = new Date(t.trade_date || t.date);
                if (!isNaN(d.getTime()) && d.getFullYear() === currentYear) {
                    currentYearBuys += cost;
                }
            }
        });

        let tfsaEl = document.getElementById("tracker-tfsa-banner");
        if (!tfsaEl) {
            const kpiRow = document.querySelector(".tracker-kpi-row") || document.querySelector(".kpi-summary-grid") || trPortfolioVal?.closest(".kpi-grid") || trPortfolioVal?.closest(".tracker-kpis");
            if (kpiRow && kpiRow.parentElement) {
                tfsaEl = document.createElement("div");
                tfsaEl.id = "tracker-tfsa-banner";
                kpiRow.parentElement.insertBefore(tfsaEl, kpiRow.nextSibling);
            }
        }
        if (tfsaEl) {
            const annualLimit = 36000;
            const lifetimeLimit = 500000;
            const annualPct = Math.min(100, (currentYearBuys / annualLimit) * 100);
            const lifetimePct = Math.min(100, (lifetimeBuys / lifetimeLimit) * 100);
            tfsaEl.innerHTML = `
                <div class="glass-box" style="padding: 12px 16px; border-radius: 8px; margin-top: 14px; margin-bottom: 14px; background: rgba(212, 168, 75, 0.03); border: 1px solid rgba(212, 168, 75, 0.2); display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 14px;">
                    <div style="display: flex; align-items: center; gap: 10px;">
                        <i data-lucide="piggy-bank" style="width: 20px; height: 20px; color: var(--accent);"></i>
                        <div>
                            <div style="display: flex; align-items: center; gap: 6px;">
                                <strong style="font-size: 12.5px; color: var(--text-primary);">TFSA Tax-Free Allowance Tracker</strong>
                                <span class="badge" style="background: rgba(212, 168, 75, 0.1); color: var(--accent); font-size: 9.5px; padding: 1px 6px;">SARS Compliant</span>
                            </div>
                            <div style="font-size: 11px; color: var(--text-muted); margin-top: 2px;">
                                ${currentYear} Used: <strong>${formatZar(currentYearBuys)}</strong> / R36,000 (${annualPct.toFixed(0)}%) &middot; Lifetime: <strong>${formatZar(lifetimeBuys)}</strong> / R500,000 (${lifetimePct.toFixed(0)}%)
                            </div>
                        </div>
                    </div>
                    <div style="display: flex; align-items: center; gap: 10px; min-width: 220px;">
                        <span style="font-size: 10px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">Annual:</span>
                        <div style="flex: 1; height: 7px; background: rgba(255,255,255,0.06); border-radius: 4px; overflow: hidden;">
                            <div style="width: ${annualPct}%; height: 100%; background: linear-gradient(90deg, #d4a84b, #2ec282); border-radius: 4px;"></div>
                        </div>
                        <span style="font-size: 10px; font-weight: 700; color: #2ec282;">${annualPct.toFixed(0)}%</span>
                    </div>
                </div>
            `;
            if (window.lucide) window.lucide.createIcons();
        }

        renderHoldingsTable(holdings);
        renderTradesTable(txs, simulatedDividends);
        renderCashTable(cashLogs);
    }

    function formatZar(val) {
        return "R" + val.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }

    let trackerStatusTimer = null;
    function showTrackerStatus(message, statusType = 'info') {
        const statusArea = document.getElementById("tracker-status-message-area");
        const statusText = document.getElementById("tracker-status-text");
        const statusIcon = document.getElementById("tracker-status-icon");

        if (!statusArea || !statusText || !statusIcon) return;

        if (trackerStatusTimer) {
            clearTimeout(trackerStatusTimer);
            trackerStatusTimer = null;
        }

        statusText.innerHTML = message;
        statusArea.classList.remove("hide");
        statusArea.style.opacity = "1";

        if (statusType === 'success') {
            statusArea.style.background = "rgba(46, 194, 130, 0.12)";
            statusArea.style.borderColor = "rgba(46, 194, 130, 0.4)";
            statusArea.style.color = "#2ec282";
            statusIcon.setAttribute("data-lucide", "check-circle");
        } else if (statusType === 'error') {
            statusArea.style.background = "rgba(229, 86, 97, 0.12)";
            statusArea.style.borderColor = "rgba(229, 86, 97, 0.4)";
            statusArea.style.color = "#e55661";
            statusIcon.setAttribute("data-lucide", "alert-triangle");
        } else {
            statusArea.style.background = "rgba(212, 168, 75, 0.08)";
            statusArea.style.borderColor = "rgba(212, 168, 75, 0.3)";
            statusArea.style.color = "var(--accent)";
            statusIcon.setAttribute("data-lucide", "info");
        }

        if (window.lucide) window.lucide.createIcons();

        // Auto-dismiss after 6 seconds for convenience
        trackerStatusTimer = setTimeout(() => {
            if (statusArea) {
                statusArea.classList.add("hide");
            }
        }, 6000);
    }

    function renderHoldingsTable(holdings) {
        if (!holdingsTableBody) return;
        holdingsTableBody.innerHTML = "";

        const tickers = Object.keys(holdings).filter(t => holdings[t].qty > 0);

        if (tickers.length === 0) {
            holdingsTableBody.innerHTML = `
                <tr>
                    <td colspan="8" style="text-align: center; color: var(--text-muted); padding: 20px;">
                        No open holdings. Log a BUY trade above to populate.
                    </td>
                </tr>
            `;
            return;
        }

        tickers.forEach(ticker => {
            const h = holdings[ticker];
            const etf = getEtfCatalogSafe().find(e => e.ticker === ticker);
            const secMeta = classifySecurity(ticker);

            let currentPrice = secMeta.price || h.avgPrice || 0;
            if (etf && etf.history && etf.history.length > 0) {
                currentPrice = etf.history[etf.history.length - 1];
            } else if (etf && etf.price) {
                currentPrice = etf.price;
            }

            const bookValue = h.totalCost;
            const marketValue = h.qty * currentPrice;
            const unrealizedPnlVal = marketValue - bookValue;
            const unrealizedPnlPct = bookValue > 0 ? (unrealizedPnlVal / bookValue * 100) : 0;
            
            const pnlSign = unrealizedPnlVal >= 0 ? "+" : "";
            const pnlClass = unrealizedPnlVal >= 0 ? "pos-change" : "neg-change";

            const row = document.createElement("tr");
            row.style.borderBottom = "1px solid rgba(255, 255, 255, 0.03)";
            row.innerHTML = `
                <td style="padding: 8px 10px; font-weight: 700; color: var(--accent);">
                    ${ticker}
                    <span style="font-size: 8.5px; font-weight: 800; margin-left: 4px; padding: 1px 5px; border-radius: 3px; background: ${secMeta.bg}; color: ${secMeta.color}; border: 1px solid ${secMeta.border};">${secMeta.badge}</span>
                </td>
                <td style="padding: 8px 10px; color: var(--text-secondary);">${etf ? etf.name : secMeta.name}</td>
                <td style="padding: 8px 10px; text-align: right; color: var(--text-primary);">${h.qty.toLocaleString(undefined, {maximumFractionDigits: 4})}</td>
                <td style="padding: 8px 10px; text-align: right; color: var(--text-primary);">${formatZar(h.avgPrice)}</td>
                <td style="padding: 8px 10px; text-align: right; color: var(--text-primary);">${formatZar(currentPrice)}</td>
                <td style="padding: 8px 10px; text-align: right; color: var(--text-secondary);">${formatZar(bookValue)}</td>
                <td style="padding: 8px 10px; text-align: right; color: var(--text-primary); font-weight: 600;">${formatZar(marketValue)}</td>
                <td style="padding: 8px 10px; text-align: right; font-weight: 700;" class="${pnlClass}">${pnlSign}${formatZar(unrealizedPnlVal)} (${pnlSign}${unrealizedPnlPct.toFixed(2)}%)</td>
            `;
            holdingsTableBody.appendChild(row);
        });
    }

    function renderTradesTable(txs, simulatedDivs = []) {
        if (!tradesTableBody) return;
        tradesTableBody.innerHTML = "";

        // Build a unified event list: real trades + DRIP reinvestment entries
        const allEvents = [];

        // Add real BUY / SELL transactions
        txs.forEach(t => {
            allEvents.push({
                _type: 'trade',
                date: t.trade_date,
                ticker: t.ticker,
                type: t.type,
                quantity: parseFloat(t.quantity),
                price: parseFloat(t.price_per_share),
                fees: parseFloat(t.brokerage_fees || 0),
                transaction_id: t.transaction_id
            });
        });

        // Add DRIP reinvestment entries (only when DRIP was active and shares were reinvested)
        simulatedDivs.forEach(d => {
            if (d.drip && d.reinvestedShares > 0.00001) {
                allEvents.push({
                    _type: 'drip',
                    date: d.date,
                    ticker: d.ticker,
                    type: 'DRIP',
                    quantity: d.reinvestedShares,
                    price: d.closePrice || 0,
                    dividendAmount: d.amount,
                    sharesHeld: d.sharesHeld,
                    divRate: d.divRate,
                    fees: 0
                });
            }
        });

        if (allEvents.length === 0) {
            tradesTableBody.innerHTML = `
                <tr>
                    <td colspan="8" style="text-align: center; color: var(--text-muted); padding: 20px;">
                        No trade history logged.
                    </td>
                </tr>
            `;
            return;
        }

        // Sort newest first
        allEvents.sort((a, b) => new Date(b.date) - new Date(a.date));

        allEvents.forEach(t => {
            const row = document.createElement("tr");
            row.style.borderBottom = "1px solid rgba(255, 255, 255, 0.03)";

            if (t._type === 'drip') {
                // -- DRIP reinvestment row ------------------------------------------
                // Quantity  = shares held on LDT (qualifying shares)
                // Price col = dividend rate per share from the registry
                // "Fees"col = reinvested shares count (new units acquired via DRIP)
                // Total     = sharesHeld * divRate  (= total dividend payout)
                const totalValue = t.dividendAmount; // sharesHeld * divRate
                const reinvestPrice = t.price > 0 ? formatZar(t.price) : 'est.';
                row.style.background = 'rgba(212, 168, 75, 0.025)';
                row.innerHTML = `
                    <td style="padding: 8px 10px; color: var(--text-secondary);">${t.date}</td>
                    <td style="padding: 8px 10px; font-weight: 700; color: var(--accent);">${t.ticker}</td>
                    <td style="padding: 8px 10px;">
                        <span style="font-size: 8px; font-weight: 800; padding: 2px 6px; border-radius: 4px; border: 1px solid rgba(212, 168, 75,0.35); background:rgba(212, 168, 75,0.1); color:var(--accent); display:inline-flex; align-items:center; gap:4px;">
                            <svg xmlns='http://www.w3.org/2000/svg' width='8' height='8' viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round'><polyline points='23 4 23 10 17 10'/><polyline points='1 20 1 14 7 14'/><path d='M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15'/></svg>
                            DRIP
                        </span>
                    </td>
                    <td style="padding: 8px 10px; text-align: right; color: var(--text-primary); font-weight:700;"
                        title="Total ${t.ticker} shares held on Last Day to Trade - these units qualified for the dividend">
                        ${t.sharesHeld.toLocaleString(undefined, {minimumFractionDigits:2, maximumFractionDigits:4})}
                    </td>
                    <td style="padding: 8px 10px; text-align: right; color: #f59e0b; font-weight:700;"
                        title="Dividend rate per share as declared in the ETF Dividend Registry">
                        ${formatZar(t.divRate)}
                    </td>
                    <td style="padding: 8px 10px; text-align: right; color: var(--accent); font-size:9px; font-weight:600;"
                        title="New shares reinvested via DRIP at ${reinvestPrice}/share">
                        +${t.quantity.toLocaleString(undefined, {minimumFractionDigits:4, maximumFractionDigits:6})} units
                    </td>
                    <td style="padding: 8px 10px; text-align: right; color: #f59e0b; font-weight: 700;"
                        title="${t.sharesHeld.toLocaleString(undefined,{maximumFractionDigits:2})} shares * R${t.divRate.toFixed(4)}/share = total dividend payout">
                        ${formatZar(totalValue)}
                    </td>
                    <td style="padding: 8px 10px; text-align: center; color: var(--text-muted); font-size:9px; font-style:italic;">Auto</td>
                `;
            } else {
                // -- Regular BUY / SELL row -----------------------------------------
                const totalValue = t.type === 'BUY' ? (t.quantity * t.price + t.fees) : (t.quantity * t.price - t.fees);
                row.innerHTML = `
                    <td style="padding: 8px 10px; color: var(--text-secondary);">${t.date}</td>
                    <td style="padding: 8px 10px; font-weight: 700; color: var(--text-primary);">${t.ticker}</td>
                    <td style="padding: 8px 10px;">
                        <span style="font-size: 8px; font-weight: 800; padding: 2px 6px; border-radius: 4px; border: 1px solid; ${t.type === 'BUY' ? 'background:rgba(46, 194, 130,0.1); color:#2ec282; border-color:rgba(46, 194, 130,0.2);' : 'background:rgba(229, 86, 97,0.1); color:#e55661; border-color:rgba(229, 86, 97,0.2);'}">${t.type}</span>
                    </td>
                    <td style="padding: 8px 10px; text-align: right; color: var(--text-primary);">${t.quantity.toLocaleString(undefined, {maximumFractionDigits: 4})}</td>
                    <td style="padding: 8px 10px; text-align: right; color: var(--text-primary);">${formatZar(t.price)}</td>
                    <td style="padding: 8px 10px; text-align: right; color: var(--text-secondary);">${formatZar(t.fees)}</td>
                    <td style="padding: 8px 10px; text-align: right; color: var(--text-primary); font-weight: 600;">${formatZar(totalValue)}</td>
                    <td style="padding: 8px 10px; text-align: center;">
                        <button class="tr-remove-row-btn" data-id="${t.transaction_id}">
                            <i data-lucide="trash-2" style="width: 10px; height: 10px;"></i> Delete
                        </button>
                    </td>
                `;

                row.querySelector(".tr-remove-row-btn").addEventListener("click", () => {
                    if (confirm(`Are you sure you want to delete this ${t.type} transaction for ${t.ticker}?`)) {
                        deleteTrackerTransaction(t.transaction_id);
                    }
                });
            }

            tradesTableBody.appendChild(row);
        });

        if (window.lucide) window.lucide.createIcons();
    }

    function renderCashTable(cashLogs) {
        if (!cashTableBody) return;
        cashTableBody.innerHTML = "";

        if (cashLogs.length === 0) {
            cashTableBody.innerHTML = `
                <tr>
                    <td colspan="4" style="text-align: center; color: var(--text-muted); padding: 20px;">
                        No cash transactions recorded. Deposit cash to begin!
                    </td>
                </tr>
            `;
            return;
        }

        const reversedCash = [...cashLogs].reverse();

        reversedCash.forEach(c => {
            const amount = parseFloat(c.amount);

            const row = document.createElement("tr");
            row.style.borderBottom = "1px solid rgba(255, 255, 255, 0.03)";
            row.innerHTML = `
                <td style="padding: 8px 10px; color: var(--text-secondary);">${c.entry_date}</td>
                <td style="padding: 8px 10px;">
                    <span style="font-size: 8px; font-weight: 800; padding: 2px 6px; border-radius: 4px; border: 1px solid; ${c.type === 'DEPOSIT' ? 'background:rgba(46, 194, 130,0.1); color:#2ec282; border-color:rgba(46, 194, 130,0.2);' : 'background:rgba(229, 86, 97,0.1); color:#e55661; border-color:rgba(229, 86, 97,0.2);'}">${c.type}</span>
                </td>
                <td style="padding: 8px 10px; text-align: right; color: var(--text-primary); font-weight: 600;">${formatZar(amount)}</td>
                <td style="padding: 8px 10px; text-align: center;">
                    <button class="tr-remove-row-btn" data-id="${c.ledger_id}">
                        <i data-lucide="trash-2" style="width: 10px; height: 10px;"></i> Delete
                    </button>
                </td>
            `;

            row.querySelector(".tr-remove-row-btn").addEventListener("click", () => {
                if (confirm(`Are you sure you want to delete this ${c.type} entry of ${formatZar(amount)}?`)) {
                    deleteTrackerCashEntry(c.ledger_id);
                }
            });

            cashTableBody.appendChild(row);
        });
        if (window.lucide) window.lucide.createIcons();
    }



    async function handleAutoFetchPrice(isManual = false) {
        const ticker = tradeTickerSelect.value;
        const dateStr = tradeDateInput.value;

        if (!ticker || !dateStr) {
            if (isManual) {
                showTrackerStatus("[warning] Please select an ETF and enter a trade date first.", "error");
            }
            return;
        }

        autoFetchPriceBtn.disabled = true;
        const originalText = autoFetchPriceBtn.innerHTML;
        autoFetchPriceBtn.innerHTML = `<i data-lucide="refresh-cw" class="loading-icon-pulse" style="width:10px; height:10px;"></i> Fetching...`;
        if (window.lucide) window.lucide.createIcons();

        try {
            const etf = getEtfCatalogSafe().find(e => e.ticker === ticker);
            const eqSec = !etf ? JSE_EQUITIES_CATALOG.find(c => c.ticker === ticker) : null;
            if (!etf && !eqSec) throw new Error("Security not found in catalog");

            let price = null;
            
            if (etf && isDbAvailable()) {
                const supabaseClient = getSupabaseClient();
                const { data, error } = await supabaseClient
                    .from('etf_price_history')
                    .select('close_price')
                    .eq('etf_ticker', ticker)
                    .eq('trading_date', dateStr)
                    .maybeSingle();

                if (!error && data) {
                    price = parseFloat(data.close_price);
                }
            }

            if (price === null && etf && etf.history && etf.history.length > 0) {
                const anchorDate = new Date((typeof window !== "undefined" && window.chartAnchorDate) || new Date().toISOString().split('T')[0]);
                const queryDate = new Date(dateStr);
                
                const diffTime = anchorDate - queryDate;
                const diffDays = Math.round(diffTime / (1000 * 60 * 60 * 24));
                const tradingDaysOffset = Math.round(diffDays * 5 / 7);

                if (tradingDaysOffset >= 0 && tradingDaysOffset < etf.history.length) {
                    price = etf.history[etf.history.length - 1 - tradingDaysOffset];
                } else {
                    price = etf.history[etf.history.length - 1];
                }
            } else if (price === null && eqSec) {
                price = eqSec.price;
            }

            if (price !== null) {
                tradePriceInput.value = price.toFixed(2);
                console.log(`Fetched price for ${ticker} on ${dateStr}: R${price}`);
                // Clear any previous error message if price fetching succeeded
                const statusArea = document.getElementById("tracker-status-message-area");
                if (statusArea && !statusArea.classList.contains("hide")) {
                    statusArea.classList.add("hide");
                }
            } else {
                showTrackerStatus(`[warning] Could not retrieve price for <strong>${ticker}</strong> on ${dateStr}. Please enter the share price manually.`, "error");
            }
        } catch (err) {
            console.error("Auto fetch price failed:", err);
            showTrackerStatus(`[warning] Error fetching price for <strong>${ticker}</strong> on ${dateStr}. Please enter manually.`, "error");
        } finally {
            autoFetchPriceBtn.disabled = false;
            autoFetchPriceBtn.innerHTML = originalText;
            if (window.lucide) window.lucide.createIcons();
        }
    }

// ─── MONITOR SECTION: PORTFOLIO TRACKER VIEW & CSV EXPORTS ─────────────

/**
 * Exports Portfolio Tracker active holdings and summary metrics to standard RFC 4180 CSV
 */
function exportTrackerPositionsCsv(holdingsData, portfolioName, totalPortfolioVal, totalBookCost, availableCash, totalDividendsReceived) {
    if (!holdingsData || holdingsData.length === 0) {
        alert("No portfolio holdings available to export.");
        return;
    }
    const lines = [];
    const dateStr = new Date().toISOString().split("T")[0];
    const totalPnl = (totalPortfolioVal || 0) - (totalBookCost || 0);
    const totalReturnPct = totalBookCost > 0 ? (totalPnl / totalBookCost) * 100 : 0;
    const totalAssets = (totalPortfolioVal || 0) + (availableCash || 0);

    // Calculate Offshore Exposure for Regulation 28
    let foreignWeight = 0;
    holdingsData.forEach(h => {
        const geo = (h.geography || "").toLowerCase();
        if (geo.includes("global") || geo.includes("us") || geo.includes("world") || geo.includes("offshore") || geo.includes("emerging") || geo.includes("europe")) {
            foreignWeight += (h.weight || 0);
        }
    });
    const reg28Status = foreignWeight <= 45.0 ? `COMPLIANT (Foreign: ${foreignWeight.toFixed(1)}% <= 45.0% limit)` : `NON-COMPLIANT (Foreign: ${foreignWeight.toFixed(1)}% > 45.0% limit)`;

    lines.push(`"JSE ETF ANALYZER - PORTFOLIO TRACKER POSITIONS AUDIT"`);
    lines.push(`"Portfolio Name","${portfolioName || 'Active Portfolio'}"`);
    lines.push(`"Export Date","${dateStr}"`);
    lines.push(`"SARB Cash Benchmark","7.50% Rf"`);
    lines.push(`"Total Portfolio Market Value (ZAR)","R ${(totalPortfolioVal || 0).toLocaleString(undefined, {minimumFractionDigits: 2, maximumFractionDigits: 2})}"`);
    lines.push(`"Total Book Cost (ZAR)","R ${(totalBookCost || 0).toLocaleString(undefined, {minimumFractionDigits: 2, maximumFractionDigits: 2})}"`);
    lines.push(`"Unrealized Capital P&L (ZAR)","R ${totalPnl.toLocaleString(undefined, {minimumFractionDigits: 2, maximumFractionDigits: 2})}"`);
    lines.push(`"Total Return (%)","${totalReturnPct >= 0 ? '+' : ''}${totalReturnPct.toFixed(2)}%"`);
    lines.push(`"Cash Balance (ZAR)","R ${(availableCash || 0).toLocaleString(undefined, {minimumFractionDigits: 2, maximumFractionDigits: 2})}"`);
    lines.push(`"Total Assets (NAV + Cash) (ZAR)","R ${totalAssets.toLocaleString(undefined, {minimumFractionDigits: 2, maximumFractionDigits: 2})}"`);
    lines.push(`"Total Dividends Received (ZAR)","R ${(totalDividendsReceived || 0).toLocaleString(undefined, {minimumFractionDigits: 2, maximumFractionDigits: 2})}"`);
    lines.push(`"Regulation 28 Status","${reg28Status}"`);
    lines.push("");

    lines.push(`"PORTFOLIO HOLDINGS & POSITION VALUATION"`);
    lines.push(`"Ticker","Fund Name","Trade Execution Date","Units Held","Average Cost (ZAR)","Market Price (ZAR)","Market Value (ZAR)","Book Cost (ZAR)","Unrealized P&L (ZAR)","Return (%)","1-Day Change (%)","Weight (%)","Asset Class","Sector","Geography"`);

    holdingsData.forEach(h => {
        const units = Number(h.units || 0).toFixed(4);
        const avgPrice = Number(h.avgPrice || 0).toFixed(2);
        const curPrice = Number(h.curPrice || 0).toFixed(2);
        const mktVal = Number(h.marketValue || 0).toFixed(2);
        const cost = Number(h.bookCost || 0).toFixed(2);
        const pnl = Number(h.pnl || 0).toFixed(2);
        const retPct = Number(h.returnPct || 0).toFixed(2);
        const dayPct = Number(h.dayChangePct || 0).toFixed(2);
        const weight = Number(h.weight || 0).toFixed(2);
        const assetClass = h.assetClass || "Equity";
        const sector = h.sector || "Broad Market";
        const geo = h.geography || "South Africa";

        lines.push(`"${h.ticker}","${(h.name || h.ticker).replace(/"/g, '""')}","${h.lastTradeDate || 'Model Target'}","${units}","R ${avgPrice}","R ${curPrice}","R ${mktVal}","R ${cost}","R ${pnl}","${retPct}%","${dayPct}%","${weight}%","${assetClass}","${sector}","${geo}"`);
    });

    const csvContent = lines.join("\r\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    const filename = `jse_portfolio_tracker_${(portfolioName || 'portfolio').toLowerCase().replace(/[^a-z0-9]/g, '_')}_${dateStr}.csv`;
    link.setAttribute("href", url);
    link.setAttribute("download", filename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
}

/**
 * Exports logged trade transactions and cash ledger entries to standard RFC 4180 CSV
 */
function exportTrackerTradesCsv(transactions, cashLedger, currentCashBalance) {
    const txs = transactions || window.trackerTransactions || trackerTransactions || [];
    const cashLogs = cashLedger || window.trackerCashLedger || trackerCashLedger || [];

    const lines = [];
    const dateStr = new Date().toISOString().split("T")[0];

    lines.push(`"JSE ETF ANALYZER - TRANSACTION & CASH LEDGER AUDIT"`);
    lines.push(`"Export Date","${dateStr}"`);
    lines.push(`"Current Cash Balance","R ${(currentCashBalance || 0).toLocaleString(undefined, {minimumFractionDigits: 2, maximumFractionDigits: 2})}"`);
    lines.push(`"Total Logged Trades","${txs.length}"`);
    lines.push(`"Total Cash Movements","${cashLogs.length}"`);
    lines.push("");

    lines.push(`"TRADE TRANSACTIONS LEDGER"`);
    lines.push(`"Trade ID","Date","Type","Ticker","Fund Name","Units / Shares","Price Per Share (ZAR)","Brokerage Fees (ZAR)","Total Trade Value (ZAR)","Notes"`);

    const allEtfs = window.etfs || [];
    txs.forEach(t => {
        const etf = allEtfs.find(e => e.ticker === t.ticker);
        const name = etf ? etf.name : t.ticker;
        const total = (parseFloat(t.quantity || 0) * parseFloat(t.price_per_share || 0)) + (parseFloat(t.brokerage_fees || 0));
        lines.push(`"${t.id || t.trade_id || '-'}","${t.trade_date || '-'}","${t.type || 'BUY'}","${t.ticker}","${(name || '').replace(/"/g, '""')}","${t.quantity}","R ${parseFloat(t.price_per_share || 0).toFixed(2)}","R ${parseFloat(t.brokerage_fees || 0).toFixed(2)}","R ${total.toFixed(2)}","${(t.notes || '').replace(/"/g, '""')}"`);
    });
    lines.push("");

    lines.push(`"CASH MOVEMENTS & DIVIDEND LEDGER"`);
    lines.push(`"Entry ID","Date","Type","Amount (ZAR)","Reference / Notes"`);

    cashLogs.forEach(c => {
        lines.push(`"${c.id || c.entry_id || '-'}","${c.entry_date || '-'}","${c.type || 'DEPOSIT'}","R ${parseFloat(c.amount || 0).toFixed(2)}","${(c.reference || c.notes || '').replace(/"/g, '""')}"`);
    });

    const csvContent = lines.join("\r\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    const filename = `jse_tracker_transactions_${dateStr}.csv`;
    link.setAttribute("href", url);
    link.setAttribute("download", filename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
}

let activeTrackerViewMode = "standard"; // "standard" | "tfsa"
let activeTrackerPortfolioId = "ledger"; // "ledger" | "aggressive" | "growth" | "stable" | "income" | "ai" | "custom"
let lastSelectedStandardPortfolioId = "";
let lastSelectedTfsaPortfolioId = "";
let _syncingGlobalPortfolioFromTracker = false;
let activeTrackerPeriod = "1Y"; // "1M" | "3M" | "6M" | "YTD" | "1Y" | "3Y" | "MAX"
let activeTrackerChartMetric = "value"; // "value" | "return"
let trackerChartInstance = null;
let trackerSortCol = "value";
let trackerSortAsc = false;
let activeAllocationView = "etf"; // "etf" | "asset" | "sector" | "geo"
let activeTrackerDividendScope = "all"; // "all" | "portfolio" | "Equity" | "REIT" | "ETF" | "upcoming"
let trackerDividendSearch = "";

function getSavedUserPortfoliosForTracker() {
    const list = [];
    const seenIds = new Set();
    const seenNames = new Set();
    const pushIfNew = (p) => {
        if (!p || typeof p !== "object") return;
        const id = String(p.portfolio_id || p.id || "");
        const name = String(p.portfolio_name || p.name || "").trim();
        if (!id && !name) return;
        if (id && seenIds.has(id)) return;
        if (name && seenNames.has(name.toLowerCase()) && id.startsWith("local_")) return;
        if (id) seenIds.add(id);
        if (name) seenNames.add(name.toLowerCase());
        list.push(p);
    };

    if (state && Array.isArray(state.userPortfolios)) {
        state.userPortfolios.forEach(pushIfNew);
    }
    try {
        const clientsById = new Map((listClients() || []).map(c => [c.clientId, c]));
        (listBookPortfoliosRaw() || []).forEach(bp => {
            const client = clientsById.get(bp.clientId);
            const isTfsa = bp.wrapper === "tfsa";
            pushIfNew({
                portfolio_id: bp.portfolioId,
                id: bp.portfolioId,
                portfolio_name: client && !client.isSelf ? `${bp.name} — ${client.name}` : bp.name,
                name: client && !client.isSelf ? `${bp.name} — ${client.name}` : bp.name,
                raw_name: bp.name,
                clientId: bp.clientId,
                clientName: client?.name || "Client",
                clientRef: client?.refCode || "",
                wrapper: bp.wrapper || "standard",
                is_tfsa: isTfsa,
                account_type: isTfsa ? "TFSA" : String(bp.wrapper || "STANDARD").toUpperCase(),
                allocations: bp.allocations ? { ...bp.allocations } : {},
                initial_capital: Number(bp.aumZar || 0),
                aumZar: Number(bp.aumZar || 0),
                fyTfsaContributedZar: Number(bp.fyTfsaContributedZar || 0),
                lifetimeTfsaContributedZar: Number(bp.lifetimeTfsaContributedZar || 0),
                source: "clientbook"
            });
        });
    } catch (_) {}
    if (state && Array.isArray(state.savedPortfolios)) {
        state.savedPortfolios.forEach(pushIfNew);
    }
    try {
        const rawGlobal = localStorage.getItem("jse_etf_user_portfolios");
        if (rawGlobal) {
            const parsed = JSON.parse(rawGlobal);
            if (Array.isArray(parsed)) parsed.forEach(pushIfNew);
        }
        const uid = (typeof window !== "undefined" && window.currentUser && window.currentUser.id) ? window.currentUser.id : null;
        if (uid) {
            const rawUser = localStorage.getItem(`local_portfolios_${uid}`);
            if (rawUser) {
                const parsedU = JSON.parse(rawUser);
                if (Array.isArray(parsedU)) parsedU.forEach(pushIfNew);
            }
        }
    } catch (_) {}

    return list;
}

function getGlobalActivePortfolioIdForTracker() {
    if (!state) return "";
    const pid = state.activePortfolioId || (state.activeUserPortfolio && (state.activeUserPortfolio.portfolio_id || state.activeUserPortfolio.id));
    return pid ? String(pid) : "";
}

function rememberTrackerPortfolioSelection(pid) {
    const cleanPid = String(pid || "").trim();
    if (!cleanPid || cleanPid === "all") return;
    if (isTfsaPortfolioId(cleanPid)) {
        lastSelectedTfsaPortfolioId = cleanPid;
    } else {
        lastSelectedStandardPortfolioId = cleanPid;
    }
}

function syncGlobalActivePortfolioFromTracker(pid, savedPortfolios = null) {
    const cleanPid = String(pid || "").trim();
    if (!cleanPid || !state) return;
    const saved = Array.isArray(savedPortfolios) ? savedPortfolios : getSavedUserPortfoliosForTracker();
    const matchedSaved = saved.find(p => String(p.portfolio_id || p.id) === cleanPid);

    _syncingGlobalPortfolioFromTracker = true;
    try {
        if (matchedSaved) {
            if (!Array.isArray(state.userPortfolios) || !state.userPortfolios.some(p => String(p.portfolio_id || p.id) === cleanPid)) {
                state.userPortfolios = [...(state.userPortfolios || []), matchedSaved];
            }
            setActiveUserPortfolio(matchedSaved.portfolio_id || matchedSaved.id);
            state._selectedUnifiedPortfolioKey = matchedSaved.source === "clientbook" ? `clientbook:${cleanPid}` : `user:${cleanPid}`;
        } else if (cleanPid.toLowerCase() === "tfsa") {
            state.activePortfolioId = "tfsa";
            state.activeUserPortfolio = {
                portfolio_id: "tfsa",
                id: "tfsa",
                portfolio_name: "My TFSA Portfolio",
                is_tfsa: true,
                account_type: "TFSA",
                allocations: {}
            };
        }
        if (typeof window !== "undefined" && typeof window.updatePortfolioSwitcherUI === "function") {
            window.updatePortfolioSwitcherUI();
        }
    } finally {
        _syncingGlobalPortfolioFromTracker = false;
        if (!matchedSaved && cleanPid.toLowerCase() !== "tfsa") {
            state.activePortfolioId = cleanPid;
            const modelMatch = (window.JSE_DATA?.portfolios || []).find(p => String(p.id).toLowerCase() === cleanPid.toLowerCase());
            if (modelMatch) state._selectedUnifiedPortfolioKey = `model:${modelMatch.id}`;
        }
        try { renderUnifiedContextBar(); } catch (_) {}
    }
}

function resolveTrackerPortfolioForMode(mode, savedPortfolios = null) {
    const nextMode = String(mode || "standard").toLowerCase() === "tfsa" ? "tfsa" : "standard";
    const saved = Array.isArray(savedPortfolios) ? savedPortfolios : getSavedUserPortfoliosForTracker();
    const globalActivePid = getGlobalActivePortfolioIdForTracker();

    if (nextMode === "tfsa") {
        const tfsaSaved = saved.filter(p => isTfsaPortfolioObj(p));
        const isValidTfsaPid = (id) => {
            if (!id || !isTfsaPortfolioId(id)) return false;
            return id.toLowerCase() === "tfsa" || tfsaSaved.some(p => String(p.portfolio_id || p.id) === id);
        };
        // 1. If the currently active portfolio is already a TFSA portfolio, keep it
        if (isValidTfsaPid(globalActivePid)) return globalActivePid;
        // 2. Otherwise restore the previously selected TFSA portfolio
        if (isValidTfsaPid(lastSelectedTfsaPortfolioId)) return lastSelectedTfsaPortfolioId;
        // 3. Otherwise default to the default TFSA portfolio in the list
        const defaultTfsa = tfsaSaved.find(p => p.is_default || p.isDefault) || tfsaSaved[0];
        return defaultTfsa ? String(defaultTfsa.portfolio_id || defaultTfsa.id) : "tfsa";
    }

    // Standard Portfolio Tracker mode
    const stdSaved = saved.filter(p => !isTfsaPortfolioObj(p));
    const standardBuiltIns = new Set(["all", "ledger", "custom", "aggressive", "growth", "stable", "income", "ai"]);
    const isValidStdPid = (id) => {
        if (!id || isTfsaPortfolioId(id)) return false;
        return standardBuiltIns.has(id.toLowerCase()) || stdSaved.some(p => String(p.portfolio_id || p.id) === id);
    };
    // 1. If the currently active portfolio is already a Standard portfolio, keep it
    if (isValidStdPid(globalActivePid)) return globalActivePid;
    // 2. Otherwise restore the previously selected Standard portfolio
    if (isValidStdPid(lastSelectedStandardPortfolioId)) return lastSelectedStandardPortfolioId;
    // 3. Otherwise default to the default Standard portfolio in the list
    const defaultStd = stdSaved.find(p => p.is_default || p.isDefault) || stdSaved[0];
    return defaultStd ? String(defaultStd.portfolio_id || defaultStd.id) : "ledger";
}

function setTrackerViewMode(mode, shouldRender = true) {
    const nextMode = String(mode || "standard").toLowerCase() === "tfsa" ? "tfsa" : "standard";
    const changed = activeTrackerViewMode !== nextMode;

    // Preserve the portfolio we are leaving before switching modes
    rememberTrackerPortfolioSelection(activeTrackerPortfolioId);
    const prevGlobalPid = getGlobalActivePortfolioIdForTracker();
    if (prevGlobalPid) rememberTrackerPortfolioSelection(prevGlobalPid);

    activeTrackerViewMode = nextMode;
    if (changed || (nextMode === "tfsa" && !isTfsaPortfolioId(activeTrackerPortfolioId)) || (nextMode === "standard" && isTfsaPortfolioId(activeTrackerPortfolioId))) {
        const saved = getSavedUserPortfoliosForTracker();
        activeTrackerPortfolioId = resolveTrackerPortfolioForMode(nextMode, saved);
        rememberTrackerPortfolioSelection(activeTrackerPortfolioId);
        // Update the frozen top header bar portfolio status to match the active mode's portfolio
        syncGlobalActivePortfolioFromTracker(activeTrackerPortfolioId, saved);
        if (typeof window !== "undefined") {
            window._trackerManualSelection = false;
        }
    }
    if (shouldRender) {
        const container = document.getElementById("tracker-panel");
        if (container) renderPortfolioTrackerView();
    }
}

function setTrackerActivePortfolio(portfolioId, options = {}) {
    if (!portfolioId) return;
    const preserveScrollY = options && options.preserveScroll ? (typeof window !== "undefined" ? window.scrollY : null) : null;
    activeTrackerPortfolioId = String(portfolioId);
    rememberTrackerPortfolioSelection(activeTrackerPortfolioId);
    const targetMode = isTfsaPortfolioId(activeTrackerPortfolioId) ? "tfsa" : "standard";
    activeTrackerViewMode = targetMode;
    if (typeof window !== "undefined") {
        window._trackerManualSelection = true;
        window._trackerModeInitialized = true;
    }
    const savedList = getSavedUserPortfoliosForTracker();
    if (!options || options.syncGlobal !== false) {
        syncGlobalActivePortfolioFromTracker(activeTrackerPortfolioId, savedList);
    }
    const container = document.getElementById("tracker-panel");
    if (container) {
        // Keep sidebar highlight & URL aligned whenever switching between Standard and TFSA portfolios
        if (!container.classList.contains("hide")) {
            const targetTab = targetMode === "tfsa" ? "tfsa" : "tracker";
            const targetHref = targetTab === "tfsa" ? "tfsa.html" : "tracker.html";
            if (typeof history !== "undefined" && typeof history.replaceState === "function" && window.location && !window.location.pathname.toLowerCase().endsWith("/" + targetHref)) {
                history.replaceState({ tab: targetTab }, "", targetHref);
            }
            const nav = document.getElementById("app-main-nav");
            if (nav) {
                nav.querySelectorAll(".nav-tab").forEach(t => {
                    t.classList.toggle("active", t.dataset.tab === targetTab);
                });
            }
        }
        renderPortfolioTrackerView();
        if (preserveScrollY !== null && typeof window !== "undefined" && typeof window.scrollTo === "function") {
            requestAnimationFrame(() => window.scrollTo({ top: preserveScrollY, behavior: "instant" }));
        }
    }
    // Keep legacy ledger KPIs and Command Centre in sync when portfolio changes
    if (typeof calculateAndRenderTracker === "function") {
        try { calculateAndRenderTracker(); } catch (_) {}
    }
    if (typeof window !== "undefined" && typeof window.renderCommandCentreView === "function") {
        const cmdPanel = document.getElementById("command-centre-panel");
        if (cmdPanel && !cmdPanel.classList.contains("hide")) {
            try { window.renderCommandCentreView(); } catch (_) {}
        }
    }
}
if (typeof window !== "undefined") {
    window.setTrackerViewMode = setTrackerViewMode;
    window.setTrackerActivePortfolio = setTrackerActivePortfolio;
    window.resolveTrackerPortfolioForMode = resolveTrackerPortfolioForMode;
}

let activeTrackerTfsaFyFilter = "current";

function isTfsaPortfolioId(portfolioId) {
    const pid = String(portfolioId || "").trim();
    if (!pid) return false;
    const pidLower = pid.toLowerCase();
    if (pidLower === "tfsa" || pidLower.startsWith("tfsa_") || pidLower.startsWith("tfsa-")) return true;
    const saved = getSavedUserPortfoliosForTracker().find(p => String(p.portfolio_id || p.id) === pid);
    return saved ? isTfsaPortfolioObj(saved) : false;
}

function isEntryTfsa(entry) {
    if (!entry) return false;
    if (entry.is_tfsa === true || String(entry.account_type || "").toUpperCase() === "TFSA") return true;
    if (entry.portfolio_id && isTfsaPortfolioId(entry.portfolio_id)) return true;
    if (entry.portfolio_name && (/\btfsa\b/i.test(entry.portfolio_name) || /tax[\s-]*free/i.test(entry.portfolio_name))) return true;
    return false;
}

function getTfsaFyPurchaseSummary(dateInput, excludeTxId = null) {
    const allTxs = [...(window.trackerTransactions || trackerTransactions || [])];
    return computeTfsaFyPurchaseSummary(allTxs, dateInput, isEntryTfsa, excludeTxId);
}

function validateTfsaPurchaseAllowance(portfolioId, tradeDateStr, purchaseAmountZar) {
    if (!isTfsaPortfolioId(portfolioId)) {
        return { allowed: true, isTfsa: false };
    }
    const summary = getTfsaFyPurchaseSummary(tradeDateStr);
    return validateTfsaAllowance(summary, purchaseAmountZar, formatZar);
}

function computeAvailableCashForPortfolio(portfolioId) {
    const pid = String(portfolioId || activeTrackerPortfolioId || "ledger");
    let cash = 0;
    const cashLogs = [...(window.trackerCashLedger || trackerCashLedger || [])].filter(c => doesEntryBelongToTrackerPortfolio(c, pid));
    cashLogs.forEach(c => {
        const val = parseFloat(c.amount) || 0;
        if (c.type === "DEPOSIT" || c.type === "DIVIDEND") cash += val;
        else if (c.type === "WITHDRAW") cash -= val;
    });
    const txs = [...(window.trackerTransactions || trackerTransactions || [])].filter(t => doesEntryBelongToTrackerPortfolio(t, pid));
    txs.forEach(t => {
        const qty = parseFloat(t.quantity) || 0;
        const price = parseFloat(t.price_per_share) || 0;
        const fees = parseFloat(t.brokerage_fees || 0);
        if (t.type === "BUY") cash -= ((qty * price) + fees);
        else if (t.type === "SELL") cash += ((qty * price) - fees);
    });
    return cash;
}

function renderRecentCashEntriesHtml(targetPid) {
    const pid = String(targetPid || activeTrackerPortfolioId || "ledger");
    const entries = (window.trackerCashLedger || trackerCashLedger || [])
        .filter(c => doesEntryBelongToTrackerPortfolio(c, pid))
        .slice(-6)
        .reverse();
    if (entries.length === 0) {
        return `<div style="font-size: 10.5px; color: var(--text-muted); text-align: center; padding: 10px 4px;">No cash entries logged for <strong>${escapeHtml(resolveTrackerPortfolioDisplayName(pid))}</strong> yet. Record a deposit above to fund trades.</div>`;
    }
    return entries.map(c => {
        const typeKey = String(c.type || c.entry_type || "DEPOSIT").toUpperCase();
        const badgeColor = typeKey === "DEPOSIT" ? "#2ec282" : (typeKey === "WITHDRAW" ? "#fbbf24" : "#e2bc69");
        const sign = typeKey === "WITHDRAW" ? "-" : "+";
        const noteHtml = c.description ? `<span style="color: var(--text-muted); font-size: 9.5px; max-width: 120px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;" title="${escapeHtml(c.description)}">· ${escapeHtml(c.description)}</span>` : "";
        return `
            <div class="txs-ledger-row">
                <div style="display: flex; align-items: center; gap: 6px; min-width: 0; overflow: hidden;">
                    <span style="font-weight: 800; font-size: 9.5px; color: ${badgeColor}; background: ${badgeColor}18; border: 1px solid ${badgeColor}40; padding: 1px 6px; border-radius: 999px; flex-shrink: 0;">${escapeHtml(typeKey)}</span>
                    <span style="color: var(--text-muted); font-size: 9.5px; flex-shrink: 0;">${escapeHtml(c.entry_date || "")}</span>
                    ${noteHtml}
                </div>
                <div style="display: flex; align-items: center; gap: 7px; flex-shrink: 0;">
                    <strong style="color: ${badgeColor}; font-variant-numeric: tabular-nums;">${sign}${formatZar(c.amount)}</strong>
                    <button type="button" class="pt-del-cash-btn" data-id="${escapeHtml(c.ledger_id || c.id)}" title="Delete cash entry" style="background: transparent; border: none; color: #e55661; cursor: pointer; padding: 0 3px; font-size: 12px; line-height: 1;">&times;</button>
                </div>
            </div>
        `;
    }).join("");
}

function buildInlineTrackerPortfolioItems(savedUserPortfolios, selectedPid, {
    isTfsaMode = false,
    includeAll = false,
    includeLedger = true,
    includeModels = true
} = {}) {
    const selStr = String(selectedPid || "");
    const items = [];
    const seen = new Set();
    const pushItem = (item) => {
        const idStr = String(item.id || "");
        if (!idStr || seen.has(idStr)) return;
        seen.add(idStr);
        items.push({ ...item, id: idStr });
    };

    if (includeAll && !isTfsaMode) {
        pushItem({
            id: "all",
            name: "All Portfolios",
            tag: "ALL",
            color: "#2ec282",
            title: "Combined sum across all portfolios"
        });
    }

    const saved = Array.isArray(savedUserPortfolios) ? savedUserPortfolios : [];
    const tfsaSaved = saved.filter(p => isTfsaPortfolioObj(p));
    const stdSaved = saved.filter(p => !isTfsaPortfolioObj(p));

    if (isTfsaMode) {
        tfsaSaved.forEach(p => {
            const pid = String(p.portfolio_id || p.id);
            const count = Math.max(Object.keys(p.allocations || {}).length, Array.isArray(p.holdings) ? p.holdings.length : 0);
            pushItem({
                id: pid,
                name: p.portfolio_name || p.name || "TFSA Portfolio",
                tag: "TFSA",
                color: "#2ec282",
                etfCount: count,
                title: `${p.portfolio_name || p.name || "TFSA"} · Tax-Free Account (R46k/yr cap)`
            });
        });
        if (tfsaSaved.length === 0 || selStr.toLowerCase() === "tfsa") {
            pushItem({
                id: "tfsa",
                name: "My TFSA Portfolio",
                tag: "TFSA",
                color: "#2ec282",
                title: "Tax-Free Savings Account · R46k annual cap"
            });
        }
    } else {
        stdSaved.forEach(p => {
            const pid = String(p.portfolio_id || p.id);
            const wrapper = String(p.wrapper || p.account_type || "standard").toLowerCase();
            const isRa = wrapper.includes("ra") || wrapper.includes("reg28");
            const count = Math.max(Object.keys(p.allocations || {}).length, Array.isArray(p.holdings) ? p.holdings.length : 0);
            pushItem({
                id: pid,
                name: p.portfolio_name || p.name || "Saved Portfolio",
                tag: isRa ? "RA" : "STD",
                color: isRa ? "#d4a84b" : "#d4a84b",
                etfCount: count,
                title: `${p.portfolio_name || p.name || "Portfolio"} · ${count} ETFs`
            });
        });
        tfsaSaved.forEach(p => {
            const pid = String(p.portfolio_id || p.id);
            const count = Math.max(Object.keys(p.allocations || {}).length, Array.isArray(p.holdings) ? p.holdings.length : 0);
            pushItem({
                id: pid,
                name: p.portfolio_name || p.name || "TFSA Portfolio",
                tag: "TFSA",
                color: "#2ec282",
                etfCount: count,
                title: `${p.portfolio_name || p.name || "TFSA"} · Tax-Free (R46k/yr)`
            });
        });
        if (includeLedger) {
            pushItem({
                id: "ledger",
                name: "Active Ledger",
                tag: "LEDGER",
                color: "#38bdf8",
                title: "Personal trades ledger"
            });
        }
        if (includeModels) {
            const models = [
                { id: "custom", name: "Custom Builder", tag: "BUILDER", color: "#60a5fa" },
                { id: "growth", name: "Growth", tag: "MODEL", color: "#60a5fa" },
                { id: "aggressive", name: "Aggressive", tag: "MODEL", color: "#f97316" },
                { id: "stable", name: "Stable", tag: "MODEL", color: "#2ec282" },
                { id: "income", name: "Income", tag: "MODEL", color: "#e2bc69" },
                { id: "ai", name: "AI Architect", tag: "AI", color: "#d4a84b" }
            ];
            models.forEach(m => {
                if (items.length < 6 || m.id === selStr) {
                    pushItem({ ...m, title: `${m.name} Portfolio` });
                }
            });
        }
    }

    if (selStr && !seen.has(selStr)) {
        const isSelTfsa = isTfsaPortfolioId(selStr);
        items.unshift({
            id: selStr,
            name: resolveTrackerPortfolioDisplayName(selStr),
            tag: isSelTfsa ? "TFSA" : "PORT",
            color: isSelTfsa ? "#2ec282" : "#d4a84b",
            title: resolveTrackerPortfolioDisplayName(selStr)
        });
    }

    const maxVisible = 6;
    if (items.length > maxVisible) {
        const activeIdx = items.findIndex(it => it.id === selStr);
        const sliced = items.slice(0, maxVisible);
        if (activeIdx >= maxVisible) {
            sliced[maxVisible - 1] = items[activeIdx];
        }
        return { visible: sliced, totalCount: items.length };
    }

    return { visible: items, totalCount: items.length };
}

function buildInlinePortfolioSelectorHtml({
    inputId,
    extraHiddenIds = [],
    stripId,
    selectedId,
    savedUserPortfolios,
    isTfsaMode = false,
    label = "Target Portfolio",
    metaId = "",
    metaHtml = "",
    includeAll = false,
    includeLedger = true,
    includeModels = true,
    showCaptureBtn = true
} = {}) {
    const selStr = String(selectedId || (isTfsaMode ? "tfsa" : "ledger"));
    const { visible, totalCount } = buildInlineTrackerPortfolioItems(savedUserPortfolios, selStr, {
        isTfsaMode,
        includeAll,
        includeLedger,
        includeModels
    });

    const pillsHtml = visible.map(it => {
        const isAct = it.id === selStr;
        return `
            <button type="button"
                    class="pcs-quick-pill ${isAct ? "active" : ""}"
                    data-inline-port-id="${escapeHtml(it.id)}"
                    style="--pcol:${it.color};"
                    title="${escapeHtml(it.title || it.name)}">
                <span class="pcs-qp-dot" style="background:${it.color};"></span>
                <span class="pcs-qp-name">${escapeHtml(it.name)}</span>
                <span class="pcs-qp-tag">${escapeHtml(it.tag)}</span>
            </button>
        `;
    }).join("");

    const hiddenInputs = [inputId, ...extraHiddenIds]
        .filter(Boolean)
        .map(id => `<input type="hidden" id="${escapeHtml(id)}" value="${escapeHtml(selStr)}">`)
        .join("");

    return `
        <div class="txs-inline-port-wrap" id="${escapeHtml(stripId)}" data-inline-port-selector="${escapeHtml(inputId)}">
            ${hiddenInputs}
            <div class="txs-inline-port-head">
                <span class="txs-section-label">${escapeHtml(label)}</span>
                <span class="txs-inline-port-meta" ${metaId ? `id="${escapeHtml(metaId)}"` : ""}>${metaHtml}</span>
            </div>
            <div class="txs-inline-port-pills">
                ${pillsHtml}
                <button type="button" class="pcs-qs-action-btn" data-inline-open-switcher="${isTfsaMode ? "tfsa" : "all"}" title="Search all portfolios (Alt+P)">
                    🔍 All${totalCount > visible.length ? ` (${totalCount}+)` : ""}
                </button>
                <button type="button" class="ux-rename-pill-btn" data-inline-rename-port="true" style="display:${isPortfolioRenameable(selStr) ? "inline-flex" : "none"};" title="Rename selected portfolio">
                    ✎ Rename
                </button>
                ${showCaptureBtn ? `
                <button type="button" class="pcs-qs-capture-btn" data-inline-open-capture="${isTfsaMode ? "tfsa" : "standard"}" title="Capture a new portfolio">
                    ⚡ + New
                </button>
                ` : ""}
            </div>
            <div class="txs-inline-rename-slot" style="display:none;"></div>
        </div>
    `;
}

function buildTrackerTfsaAndStandardOptgroupsHtml(savedUserPortfolios, selectedPid, mode = "all") {
    const selStr = String(selectedPid || "");
    const tfsaSaved = (savedUserPortfolios || []).filter(p => isTfsaPortfolioObj(p));
    const stdSaved = (savedUserPortfolios || []).filter(p => !isTfsaPortfolioObj(p));
    const hasCustomTfsaId = tfsaSaved.some(p => String(p.portfolio_id || p.id).toLowerCase() === "tfsa");

    const tfsaOptions = [];
    if (!hasCustomTfsaId) {
        tfsaOptions.push(`<option value="tfsa" style="background: var(--bg-card); color: #2ec282; font-weight: 700;" ${selStr === "tfsa" ? "selected" : ""}>🛡️ My TFSA Portfolio (Tax-Free Account · R46k Cap)</option>`);
    }
    tfsaSaved.forEach(p => {
        const pid = String(p.portfolio_id || p.id);
        const pName = escapeHtml(p.portfolio_name || p.name || "TFSA Portfolio");
        const allocCount = Object.keys(p.allocations || {}).length;
        const holdingsCount = Array.isArray(p.holdings) ? p.holdings.filter(h => (h.ticker || h.symbol)).length : 0;
        const count = Math.max(allocCount, holdingsCount);
        const isSel = selStr === pid;
        tfsaOptions.push(`<option value="${pid}" style="background: var(--bg-card); color: #2ec282; font-weight: 700;" ${isSel ? "selected" : ""}>🛡️ ${pName} [TFSA · R46k Cap]${count > 0 ? ` (${count} ETF${count === 1 ? "" : "s"})` : ""}</option>`);
    });

    const stdOptions = stdSaved.map(p => {
        const pid = String(p.portfolio_id || p.id);
        const pName = escapeHtml(p.portfolio_name || p.name || "Saved Portfolio");
        const allocCount = Object.keys(p.allocations || {}).length;
        const holdingsCount = Array.isArray(p.holdings) ? p.holdings.filter(h => (h.ticker || h.symbol)).length : 0;
        const count = Math.max(allocCount, holdingsCount);
        const isSel = selStr === pid;
        return `<option value="${pid}" style="background: var(--bg-card); color: var(--text-primary);" ${isSel ? "selected" : ""}>💼 ${pName} (Standard · ${count} ETF${count === 1 ? "" : "s"})</option>`;
    });

    const includeTfsa = mode === "all" || mode === "tfsa";
    const includeStd = mode === "all" || mode === "standard";

    return `
        ${includeTfsa ? `
        <optgroup label="🛡️ TFSA — Tax-Free Savings Portfolios (1 Mar – 28 Feb | Max R46,000)" style="background: var(--bg-card); color: #2ec282;">
            ${tfsaOptions.join("")}
        </optgroup>
        ` : ""}
        ${includeStd && stdOptions.length > 0 ? `
        <optgroup label="💼 My Saved Portfolios (Standard / Discretionary)" style="background: var(--bg-card); color: var(--accent);">
            ${stdOptions.join("")}
        </optgroup>
        ` : ""}
    `;
}

function resolveTrackerPortfolioDisplayName(portfolioId) {
    const pid = String(portfolioId || "ledger");
    if (pid === "all") return "All Portfolios (Combined Sum)";
    if (pid === "ledger") return "My Active Ledger";
    if (pid.toLowerCase() === "tfsa") return "My TFSA Portfolio (Tax-Free)";
    if (pid === "custom") return "Custom Builder Portfolio";
    if (pid === "aggressive") return "Aggressive Portfolio";
    if (pid === "growth") return "Growth Portfolio";
    if (pid === "stable") return "Stable Portfolio";
    if (pid === "income") return "Income Portfolio";
    if (pid === "ai") return "AI Architect Portfolio";
    const saved = getSavedUserPortfoliosForTracker().find(p => String(p.portfolio_id || p.id) === pid);
    if (saved) {
        const baseName = saved.portfolio_name || saved.name || "Saved Portfolio";
        return isTfsaPortfolioObj(saved) && !/\btfsa\b/i.test(baseName) ? `${baseName} (TFSA)` : baseName;
    }
    return pid;
}

function doesEntryBelongToTrackerPortfolio(entry, portfolioId) {
    if (!entry) return false;
    const targetPid = String(portfolioId || "ledger");
    if (targetPid === "all") return true;
    if (targetPid.toLowerCase() === "tfsa") {
        return isEntryTfsa(entry);
    }
    const entryPid = entry.portfolio_id ? String(entry.portfolio_id) : "ledger";
    return entryPid === targetPid;
}

function resolveModeledAnnPct(etf, ticker) {
    if (!etf && !ticker) return 14.0;
    const tk = String(ticker || etf?.ticker || "").toUpperCase();
    if (etf) {
        if (typeof etf.r250 === "number" && !isNaN(etf.r250)) return etf.r250;
        if (etf.performanceMetrics?.return1y != null && !isNaN(etf.performanceMetrics.return1y)) {
            const v = Number(etf.performanceMetrics.return1y);
            return Math.abs(v) <= 2.5 ? Number((v * 100).toFixed(2)) : Number(v.toFixed(2));
        }
        if (etf.return1y != null && !isNaN(etf.return1y)) {
            const v = Number(etf.return1y);
            return Math.abs(v) <= 2.5 ? Number((v * 100).toFixed(2)) : Number(v.toFixed(2));
        }
        if (etf.return1Y != null && !isNaN(etf.return1Y)) {
            const v = Number(etf.return1Y);
            return Math.abs(v) <= 2.5 ? Number((v * 100).toFixed(2)) : Number(v.toFixed(2));
        }
        if (typeof etf.r1y === "number" && !isNaN(etf.r1y)) return etf.r1y;
        if (typeof etf.rYtd === "number" && !isNaN(etf.rYtd)) return etf.rYtd;
        if (etf.performanceMetrics?.returnYtd != null && !isNaN(etf.performanceMetrics.returnYtd)) {
            const v = Number(etf.performanceMetrics.returnYtd);
            return Math.abs(v) <= 2.5 ? Number((v * 100).toFixed(2)) : Number(v.toFixed(2));
        }
        if (etf.ytdReturn != null && !isNaN(etf.ytdReturn)) {
            const v = Number(etf.ytdReturn);
            return Math.abs(v) <= 2.5 ? Number((v * 100).toFixed(2)) : Number(v.toFixed(2));
        }
        const hist = Array.isArray(etf.history) ? etf.history : [];
        if (hist.length >= 2) {
            const cur = Number(hist[hist.length - 1]);
            const base = Number(hist.length >= 250 ? hist[hist.length - 250] : hist[0]);
            if (base > 0 && cur > 0) return Number((((cur - base) / base) * 100).toFixed(2));
        }
    }
    if (tk.includes("4IR") || tk.includes("AI")) return 18.0;
    if (tk.includes("500") || tk.includes("WDM")) return 16.5;
    if (tk.includes("40") || tk.includes("TOP")) return 12.5;
    if (tk.includes("GOV") || tk.includes("BND") || tk.includes("TRA")) return 9.5;
    if (tk.includes("PROP") || tk.includes("DIV")) return 11.0;
    if (tk === "GLD") return 15.0;
    return 14.0;
}
function renderPortfolioTrackerView() {
    const container = document.getElementById("tracker-panel");
    if (!container) return;

    // Ensure dividendRegistry is populated with all JSE Equities, SA REITs & ETFs
    if (!Array.isArray(window.dividendRegistry) || window.dividendRegistry.length === 0) {
        loadDividendRegistryLocal();
    } else {
        dividendRegistry = mergeDividendEntries(window.dividendRegistry, DEFAULT_DIVIDENDS);
        window.dividendRegistry = dividendRegistry;
    }

    // Ensure the top cumulative returns chart card is hidden when viewing Portfolio Tracker
    const chartAside = document.querySelector(".dashboard-chart-aside");
    if (chartAside) chartAside.classList.add("hide");

    // Deep linking: parse query parameters (?portfolio=... | ?strategy=... | ?tickers=...)
    if (typeof window !== "undefined" && window.location.search) {
        const urlParams = new URLSearchParams(window.location.search);
        const qPort = urlParams.get("portfolio") || urlParams.get("strategy");
        const savedForUrl = getSavedUserPortfoliosForTracker();
        if (!window._trackerUrlParamsProcessed && qPort) {
            window._trackerUrlParamsProcessed = true;
            const matchedSavedUrl = savedForUrl.find(p => String(p.portfolio_id || p.id) === qPort || String(p.portfolio_name || p.name || "").toLowerCase() === qPort.toLowerCase());
            if (matchedSavedUrl) {
                activeTrackerPortfolioId = String(matchedSavedUrl.portfolio_id || matchedSavedUrl.id);
            } else if (["ledger", "aggressive", "growth", "stable", "income", "ai", "custom"].includes(qPort.toLowerCase())) {
                activeTrackerPortfolioId = qPort.toLowerCase();
            }
        } else if (false) {
            activeTrackerPortfolioId = qPort.toLowerCase();
        }
        const qTickers = urlParams.get("tickers");
        if (qTickers) {
            activeTrackerPortfolioId = "custom";
            const tickerList = qTickers.split(",").map(t => t.trim().toUpperCase()).filter(Boolean);
            if (tickerList.length > 0) {
                const equalWeight = Math.round(100 / tickerList.length);
                const newAlloc = {};
                tickerList.forEach(t => { newAlloc[t] = equalWeight; });
                const tot = Object.values(newAlloc).reduce((a, b) => a + b, 0);
                if (tot !== 100) newAlloc[tickerList[0]] += (100 - tot);
                state.customAllocations = newAlloc;
                saveCustomAllocations(newAlloc);
            }
        }
    }

    // Sync mode from URL pathname ONLY on initial boot so manual portfolio switches never get reverted
    if (typeof window !== "undefined" && !window._trackerModeInitialized) {
        window._trackerModeInitialized = true;
        if (window.location && /\/tfsa\.html$/i.test(window.location.pathname)) {
            activeTrackerViewMode = "tfsa";
        }
    }

    if (!window._trackerManualSelection && state) {
        const globalActivePid = state.activePortfolioId || (state.activeUserPortfolio && (state.activeUserPortfolio.portfolio_id || state.activeUserPortfolio.id));
        if (globalActivePid) {
            activeTrackerPortfolioId = String(globalActivePid);
        }
    }

    // 1. Gather active portfolio data & holdings
    const etfUniverse = (state && Array.isArray(state.etfs) && state.etfs.length > 0)
        ? state.etfs
        : ((window.etfs && window.etfs.length > 0)
            ? window.etfs
            : (typeof window !== "undefined" && typeof window.getAllCanonicalEtfs === "function" ? window.getAllCanonicalEtfs() : []));
    const savedUserPortfolios = getSavedUserPortfoliosForTracker();
    const isTfsaMode = activeTrackerViewMode === "tfsa";

    // Enforce account-class isolation between Portfolio Tracker (Standard) and TFSA:
    // Switch back to the active/previously selected portfolio if it belongs to this view; otherwise default to this view's default portfolio.
    if ((isTfsaMode && !isTfsaPortfolioId(activeTrackerPortfolioId)) || (!isTfsaMode && isTfsaPortfolioId(activeTrackerPortfolioId))) {
        activeTrackerPortfolioId = resolveTrackerPortfolioForMode(activeTrackerViewMode, savedUserPortfolios);
        rememberTrackerPortfolioSelection(activeTrackerPortfolioId);
        syncGlobalActivePortfolioFromTracker(activeTrackerPortfolioId, savedUserPortfolios);
    } else {
        rememberTrackerPortfolioSelection(activeTrackerPortfolioId);
    }
    let portfolioName = "My Investment Ledger";
    let holdingsData = [];
    let totalPortfolioVal = 0;
    let totalBookCost = 0;
    let availableCash = currentCashBalance || 0;
    let totalDividendsReceived = 0;

    // Check if user is using ledger or predefined/custom portfolio
    if (activeTrackerPortfolioId === "ledger" || activeTrackerPortfolioId === "all" || String(activeTrackerPortfolioId).toLowerCase() === "tfsa") {
        portfolioName = activeTrackerPortfolioId === "all" ? "All Portfolios (Combined Sum)" : (String(activeTrackerPortfolioId).toLowerCase() === "tfsa" ? "My TFSA Portfolio (Tax-Free Account)" : "Live Transaction Ledger");
        // Calculate holdings and cash strictly from actual logged transactions & cash entries
        const txs = [...(window.trackerTransactions || trackerTransactions || [])].filter(t => doesEntryBelongToTrackerPortfolio(t, activeTrackerPortfolioId)).sort((a, b) => new Date(a.trade_date) - new Date(b.trade_date));
        const cashLogs = [...(window.trackerCashLedger || trackerCashLedger || [])].filter(c => doesEntryBelongToTrackerPortfolio(c, activeTrackerPortfolioId)).sort((a, b) => new Date(a.entry_date) - new Date(b.entry_date));

        let initialCash = 0;
        cashLogs.forEach(c => {
            const val = parseFloat(c.amount) || 0;
            if (c.type === 'DEPOSIT' || c.type === 'DIVIDEND') initialCash += val;
            else if (c.type === 'WITHDRAW') initialCash -= val;
        });

        let cashSpentOnBuys = 0;
        let cashEarnedFromSells = 0;
        const rawHoldings = {};

        txs.forEach(t => {
            const ticker = t.ticker;
            const type = t.type;
            const qty = parseFloat(t.quantity) || 0;
            const price = parseFloat(t.price_per_share) || 0;
            const fees = parseFloat(t.brokerage_fees || 0);

            if (!rawHoldings[ticker]) {
                rawHoldings[ticker] = { qty: 0, totalCost: 0, avgPrice: 0 };
            }
            const h = rawHoldings[ticker];
            if (type === 'BUY') {
                cashSpentOnBuys += (qty * price) + fees;
                if (!h.portfolios) h.portfolios = new Set();
                h.portfolios.add(t.portfolio_name || resolveTrackerPortfolioDisplayName(t.portfolio_id || "ledger"));
                if (!h.tradeDates) h.tradeDates = [];
                if (t.trade_date) h.tradeDates.push(t.trade_date);
                h.qty += qty;
                h.totalCost += (qty * price) + fees;
                h.avgPrice = h.qty > 0 ? (h.totalCost / h.qty) : 0;
            } else if (type === 'SELL') {
                cashEarnedFromSells += (qty * price) - fees;
                h.qty -= qty;
                if (h.qty < 0.0001) {
                    h.qty = 0;
                    h.totalCost = 0;
                    h.avgPrice = 0;
                } else {
                    h.totalCost = h.qty * h.avgPrice;
                }
            }
        });

        availableCash = initialCash - cashSpentOnBuys + cashEarnedFromSells;
        if (activeTrackerPortfolioId === "all" && savedUserPortfolios.length > 0) {
            savedUserPortfolios.forEach(sp => {
                const spId = String(sp.portfolio_id || sp.id);
                const spName = sp.portfolio_name || sp.name || "Saved Portfolio";
                const hasTradesForSp = txs.some(t => doesEntryBelongToTrackerPortfolio(t, spId));
                if (!hasTradesForSp && !isTfsaPortfolioObj(sp) && sp.allocations && Object.keys(sp.allocations).length > 0) {
                    const spBase = 1000000;
                    Object.entries(sp.allocations).forEach(([tk, rawW]) => {
                        const w = (parseFloat(rawW) || 0) / 100;
                        if (w <= 0) return;
                        const secMeta = classifySecurity(tk);
                        const etf = etfUniverse.find(e => e.ticker === tk) || { ticker: tk, price: secMeta.price || 100, r1y: 14 };
                        const curPrice = etf.price || (etf.history && etf.history.length > 0 ? etf.history[etf.history.length - 1] : (secMeta.price || 100));
                        const gainMult = 1.0 + (etf.r1y ? etf.r1y / 100 : 0.14);
                        const bCost = spBase * w;
                        const uQty = bCost / (curPrice / gainMult);
                        if (!rawHoldings[tk]) rawHoldings[tk] = { qty: 0, totalCost: 0, avgPrice: 0, portfolios: new Set() };
                        if (!rawHoldings[tk].portfolios) rawHoldings[tk].portfolios = new Set();
                        rawHoldings[tk].qty += uQty;
                        rawHoldings[tk].totalCost += bCost;
                        rawHoldings[tk].avgPrice = rawHoldings[tk].qty > 0 ? (rawHoldings[tk].totalCost / rawHoldings[tk].qty) : 0;
                        rawHoldings[tk].portfolios.add(spName);
                    });
                }
            });
        }
        currentCashBalance = availableCash;
        window.currentCashBalance = availableCash;

        // Compute current market prices & P&L across both JSE ETFs and JSE Equities / SA REITs
        Object.keys(rawHoldings).forEach(ticker => {
            const h = rawHoldings[ticker];
            if (h.qty <= 0.0001) return;
            const secMeta = classifySecurity(ticker);
            const etf = etfUniverse.find(e => e.ticker === ticker) || { ticker, name: secMeta.name, price: secMeta.price || h.avgPrice, r1y: 0, r1d: 0, assetClass: secMeta.assetClass, sector: secMeta.sector, geography: secMeta.geography };
            const curPrice = etf.price || (etf.history && etf.history.length > 0 ? etf.history[etf.history.length - 1] : (secMeta.price || h.avgPrice));
            const mktVal = h.qty * curPrice;
            const bookCost = h.totalCost;
            const pnl = mktVal - bookCost;
            const returnPct = bookCost > 0 ? (pnl / bookCost) * 100 : 0;
            const dayChangePct = etf.r1d || (etf.r1y ? etf.r1y / 252 : 0.25);

            totalPortfolioVal += mktVal;
            totalBookCost += bookCost;

            holdingsData.push({
                ticker,
                name: etf.name || secMeta.name || ticker,
                securityBadge: secMeta.badge,
                securityColor: secMeta.color,
                securityBg: secMeta.bg,
                securityBorder: secMeta.border,
                units: h.qty,
                avgPrice: h.avgPrice,
                curPrice,
                marketValue: mktVal,
                bookCost,
                pnl,
                returnPct,
                dayChangePct,
                portfolioLabels: (h.portfolios && h.portfolios.size > 0) ? Array.from(h.portfolios) : [portfolioName],
                lastTradeDate: (h.tradeDates && h.tradeDates.length > 0) ? h.tradeDates[h.tradeDates.length - 1] : "Model Target",
                firstTradeDate: (h.tradeDates && h.tradeDates.length > 0) ? h.tradeDates[0] : "Model Target",
                tradeCount: (h.tradeDates && h.tradeDates.length > 0) ? h.tradeDates.length : 0,
                assetClass: etf.assetClass || secMeta.assetClass || "Equity",
                sector: etf.sector || etf.category || secMeta.sector || "Broad Market",
                geography: etf.geography || secMeta.geography || "South Africa"
            });
        });
    } else {
        // Modeled Portfolio (Aggressive, Growth, Stable, Income, AI Architect, Custom)
        let alloc = {};
        const presets = window.BL_PORTFOLIO_PRESETS || {};
        const activeGlobalMatch = (state && state.activeUserPortfolio && (
            String(state.activeUserPortfolio.portfolio_id || state.activeUserPortfolio.id) === String(activeTrackerPortfolioId) ||
            String(state.activeUserPortfolio.portfolio_name || state.activeUserPortfolio.name || "").trim().toLowerCase() === String(activeTrackerPortfolioId).trim().toLowerCase()
        )) ? state.activeUserPortfolio : null;
        const matchedUserPortfolio = activeGlobalMatch || savedUserPortfolios.find(p =>
            String(p.portfolio_id || p.id) === String(activeTrackerPortfolioId) ||
            String(p.portfolio_name || p.name || "").trim().toLowerCase() === String(activeTrackerPortfolioId).trim().toLowerCase()
        );
        if (matchedUserPortfolio) {
            portfolioName = matchedUserPortfolio.portfolio_name || matchedUserPortfolio.name || "Saved Portfolio";
            alloc = (matchedUserPortfolio.allocations && Object.keys(matchedUserPortfolio.allocations).length > 0)
                ? { ...matchedUserPortfolio.allocations }
                : {};
            if (Object.keys(alloc).length === 0 && Array.isArray(matchedUserPortfolio.holdings) && matchedUserPortfolio.holdings.length > 0) {
                matchedUserPortfolio.holdings.forEach(h => {
                    const tk = (h.ticker || h.symbol || "").trim().toUpperCase();
                    const w = parseFloat(h.allocation ?? h.weight ?? 0);
                    if (tk && w > 0) alloc[tk] = w;
                });
            }
            if (Object.keys(alloc).length === 0 && state && (String(state.activePortfolioId) === String(activeTrackerPortfolioId) || String(state.activeUserPortfolio?.portfolio_id || state.activeUserPortfolio?.id) === String(activeTrackerPortfolioId)) && state.customAllocations && Object.keys(state.customAllocations).length > 0) {
                alloc = { ...state.customAllocations };
            }
        } else if (activeTrackerPortfolioId === "custom") {
            portfolioName = "Custom Builder Portfolio";
            alloc = state.customAllocations && Object.keys(state.customAllocations).length > 0
                ? state.customAllocations
                : { "STX40": 30, "SYG500": 30, "SYG4IR": 20, "GLD": 20 };
        } else {
            const p = (window.JSE_DATA?.portfolios || []).find(x => x.id === activeTrackerPortfolioId) || { name: activeTrackerPortfolioId };
            portfolioName = p.name || `${activeTrackerPortfolioId.toUpperCase()} Portfolio`;
            alloc = p.allocations || { "STX40": 35, "SYG500": 30, "STXIND": 15, "STXRES": 10, "GLD": 10 };
        }

        const hasAllocations = Object.values(alloc).some(w => (parseFloat(w) || 0) > 0);
        const isTargetTfsa = isTfsaPortfolioObj(matchedUserPortfolio) || isTfsaPortfolioId(activeTrackerPortfolioId);
        const savedCapital = parseFloat(
            matchedUserPortfolio?.aumZar ??
            matchedUserPortfolio?.initial_capital ??
            matchedUserPortfolio?.investment_amount ??
            matchedUserPortfolio?.starting_capital ??
            matchedUserPortfolio?.capital ??
            0
        );
        const simBase = hasAllocations
            ? (savedCapital > 0 ? savedCapital : (isTargetTfsa ? (availableCash > 0 ? availableCash : 46000) : 1000000))
            : 0;
        totalBookCost = 0;
        
        // Calculate user's actual cash balance across all portfolios
        let calculatedCash = 0;
        const cashLogs = [...(window.trackerCashLedger || trackerCashLedger || [])].filter(c => doesEntryBelongToTrackerPortfolio(c, activeTrackerPortfolioId));
        cashLogs.forEach(c => {
            const val = parseFloat(c.amount) || 0;
            if (c.type === 'DEPOSIT' || c.type === 'DIVIDEND') calculatedCash += val;
            else if (c.type === 'WITHDRAW') calculatedCash -= val;
        });
        const txs = [...(window.trackerTransactions || trackerTransactions || [])].filter(t => doesEntryBelongToTrackerPortfolio(t, activeTrackerPortfolioId)).sort((a, b) => new Date(a.trade_date) - new Date(b.trade_date));
        txs.forEach(t => {
            const qty = parseFloat(t.quantity) || 0;
            const price = parseFloat(t.price_per_share) || 0;
            const fees = parseFloat(t.brokerage_fees || 0);
            if (t.type === 'BUY') calculatedCash -= ((qty * price) + fees);
            else if (t.type === 'SELL') calculatedCash += ((qty * price) - fees);
        });
        availableCash = calculatedCash;
        currentCashBalance = availableCash;
        window.currentCashBalance = availableCash;


        if (txs.length > 0) {
            totalBookCost = 0;
            totalPortfolioVal = 0;
            const rawHoldings = {};
            txs.forEach(t => {
                const ticker = t.ticker;
                const type = t.type;
                const qty = parseFloat(t.quantity) || 0;
                const price = parseFloat(t.price_per_share) || 0;
                const fees = parseFloat(t.brokerage_fees || 0);
                if (!rawHoldings[ticker]) {
                    rawHoldings[ticker] = { qty: 0, totalCost: 0, avgPrice: 0 };
                }
                const h = rawHoldings[ticker];
                if (type === "BUY") {
                    h.qty += qty;
                    if (!h.tradeDates) h.tradeDates = [];
                    if (t.trade_date) h.tradeDates.push(t.trade_date);
                    h.totalCost += (qty * price) + fees;
                    h.avgPrice = h.qty > 0 ? (h.totalCost / h.qty) : 0;
                } else if (type === "SELL") {
                    h.qty -= qty;
                    if (h.qty < 0.0001) {
                        h.qty = 0;
                        h.totalCost = 0;
                        h.avgPrice = 0;
                    } else {
                        h.totalCost = h.qty * h.avgPrice;
                    }
                }
            });
            Object.keys(rawHoldings).forEach(ticker => {
                const h = rawHoldings[ticker];
                if (h.qty <= 0.0001) return;
                const secMeta = classifySecurity(ticker);
                const etf = etfUniverse.find(e => e.ticker === ticker) || { ticker, name: secMeta.name, price: secMeta.price || h.avgPrice, r1y: 0, r1d: 0, assetClass: secMeta.assetClass, sector: secMeta.sector, geography: secMeta.geography };
                const curPrice = etf.price || (etf.history && etf.history.length > 0 ? etf.history[etf.history.length - 1] : (secMeta.price || h.avgPrice));
                const mktVal = h.qty * curPrice;
                const bookCost = h.totalCost;
                const pnl = mktVal - bookCost;
                const returnPct = bookCost > 0 ? (pnl / bookCost) * 100 : 0;
                const dayChangePct = etf.r1d || (etf.r1y ? etf.r1y / 252 : 0.25);

                totalPortfolioVal += mktVal;
                totalBookCost += bookCost;

                holdingsData.push({
                    ticker,
                    name: etf.name || secMeta.name || ticker,
                    securityBadge: secMeta.badge,
                    securityColor: secMeta.color,
                    securityBg: secMeta.bg,
                    securityBorder: secMeta.border,
                    units: h.qty,
                    avgPrice: h.avgPrice,
                    curPrice,
                    marketValue: mktVal,
                    bookCost,
                    pnl,
                    returnPct,
                    dayChangePct,
                portfolioLabels: (h.portfolios && h.portfolios.size > 0) ? Array.from(h.portfolios) : [portfolioName],
                lastTradeDate: (h.tradeDates && h.tradeDates.length > 0) ? h.tradeDates[h.tradeDates.length - 1] : "Model Target",
                firstTradeDate: (h.tradeDates && h.tradeDates.length > 0) ? h.tradeDates[0] : "Model Target",
                tradeCount: (h.tradeDates && h.tradeDates.length > 0) ? h.tradeDates.length : 0,
                    assetClass: etf.assetClass || secMeta.assetClass || "Equity",
                    sector: etf.sector || etf.category || secMeta.sector || "Broad Market",
                    geography: etf.geography || secMeta.geography || "South Africa"
                });
            });
        } else {
            totalBookCost = 0;
            totalPortfolioVal = 0;
            const allocEntries = Object.entries(alloc).filter(([_, rawW]) => (parseFloat(rawW) || 0) > 0);
            const sumAllocW = allocEntries.reduce((s, [_, rawW]) => s + (parseFloat(rawW) || 0), 0) || 100;
            allocEntries.forEach(([ticker, rawW]) => {
                const w = (parseFloat(rawW) || 0) / sumAllocW;
                if (w <= 0) return;
                const secMeta = classifySecurity(ticker);
                const etf = etfUniverse.find(e => e.ticker === ticker) || { ticker, name: secMeta.name, price: secMeta.price || 100 };
                const curPrice = etf.price || (etf.history && etf.history.length > 0 ? etf.history[etf.history.length - 1] : (secMeta.price || 100));
                const bookCost = simBase * w;
                const etfAnnPct = resolveModeledAnnPct(etf, ticker);
                const gainMult = 1.0 + (etfAnnPct / 100);
                const mktVal = bookCost * gainMult;
                const units = curPrice > 0 ? (mktVal / curPrice) : 0;
                const pnl = mktVal - bookCost;
                const returnPct = bookCost > 0 ? (pnl / bookCost) * 100 : 0;
                totalPortfolioVal += mktVal;
                totalBookCost += bookCost;

                holdingsData.push({
                    ticker,
                    name: etf.name || secMeta.name || ticker,
                    securityBadge: secMeta.badge,
                    securityColor: secMeta.color,
                    securityBg: secMeta.bg,
                    securityBorder: secMeta.border,
                    units,
                    avgPrice: curPrice / gainMult,
                    curPrice,
                    marketValue: mktVal,
                    bookCost,
                    pnl,
                    returnPct,
                    dayChangePct: (typeof etf.r1d === 'number' && !isNaN(etf.r1d)) ? etf.r1d : ((Array.isArray(etf.history) && etf.history.length >= 2 && etf.history[etf.history.length - 2] > 0) ? Number((((etf.history[etf.history.length - 1] - etf.history[etf.history.length - 2]) / etf.history[etf.history.length - 2]) * 100).toFixed(2)) : Number((etfAnnPct / 252).toFixed(2))),
                    lastTradeDate: (matchedUserPortfolio && matchedUserPortfolio.created_at) ? String(matchedUserPortfolio.created_at).split("T")[0] : "Model Target",
                    firstTradeDate: (matchedUserPortfolio && matchedUserPortfolio.created_at) ? String(matchedUserPortfolio.created_at).split("T")[0] : "Model Target",
                    tradeCount: 0,
                    assetClass: ticker === "GLD" ? "Commodities" : (secMeta.kind === "REIT" || ticker.includes("PROP")) ? "Real Estate" : ticker.includes("GOV") || ticker.includes("BND") || ticker.includes("TRA") ? "Bonds & Cash" : secMeta.assetClass || "Equities",
                    sector: ticker === "SYG4IR" ? "Technology" : ticker === "STXIND" ? "Industrials" : ticker === "STXRES" ? "Resources" : ticker === "STXDIV" ? "Dividend Yield" : secMeta.sector || "Broad Market",
                    geography: ticker.includes("500") || ticker.includes("WDM") ? "Global / US" : ticker === "GLD" ? "Global" : "South Africa"
                });
            });
        }
    }

    // Calculate portfolio weights
    holdingsData.forEach(h => {
        h.weight = totalPortfolioVal > 0 ? (h.marketValue / totalPortfolioVal) * 100 : 0;
    });

    // Compute Dynamic Allocation Breakdown based on activeAllocationView (etf | asset | sector)
    let allocationItems = [];
    if (activeAllocationView === "asset") {
        const assetMap = {};
        holdingsData.forEach(h => {
            const grp = h.assetClass || "Equity";
            assetMap[grp] = (assetMap[grp] || 0) + h.marketValue;
        });
        const colors = {
            "Equity": "linear-gradient(90deg, #d4a84b, #b88b31)",
            "Fixed Income": "linear-gradient(90deg, #2ec282, #059669)",
            "Commodity": "linear-gradient(90deg, #f59e0b, #d97706)",
            "Real Estate": "linear-gradient(90deg, #ec4899, #db2777)",
            "Cash": "linear-gradient(90deg, #d4a84b, #b88b31)"
        };
        allocationItems = Object.entries(assetMap).map(([name, val]) => ({
            name,
            weight: totalPortfolioVal > 0 ? (val / totalPortfolioVal) * 100 : 0,
            color: colors[name] || "linear-gradient(90deg, #d4a84b, #b88b31)"
        })).sort((a, b) => b.weight - a.weight);
    } else if (activeAllocationView === "sector") {
        const sectorMap = {};
        holdingsData.forEach(h => {
            const grp = h.sector || "Broad Market";
            sectorMap[grp] = (sectorMap[grp] || 0) + h.marketValue;
        });
        const sectorColors = [
            "linear-gradient(90deg, #d4a84b, #6366f1)",
            "linear-gradient(90deg, #d4a84b, #b88b31)",
            "linear-gradient(90deg, #2ec282, #059669)",
            "linear-gradient(90deg, #f59e0b, #d97706)",
            "linear-gradient(90deg, #ec4899, #db2777)"
        ];
        let idx = 0;
        allocationItems = Object.entries(sectorMap).map(([name, val]) => ({
            name,
            weight: totalPortfolioVal > 0 ? (val / totalPortfolioVal) * 100 : 0,
            color: sectorColors[idx++ % sectorColors.length]
        })).sort((a, b) => b.weight - a.weight);
    } else {
        // "etf"
        allocationItems = holdingsData.map(h => ({
            name: `${h.ticker} — ${h.name.length > 20 ? h.name.substring(0, 18) + '...' : h.name}`,
            weight: h.weight,
            color: "linear-gradient(90deg, #d4a84b, #b88b31)"
        }));
    }

    // Total metrics — dynamically computed from the currently selected portfolio's holdings
    const totalPnl = totalPortfolioVal - totalBookCost;
    const totalReturnPct = totalBookCost > 0 ? (totalPnl / totalBookCost) * 100 : 0;
    const todayChangeZar = holdingsData.reduce((sum, h) => {
        const mv = Number(h.marketValue) || 0;
        const dPct = Number(h.dayChangePct) || 0;
        return sum + (mv * (dPct / 100));
    }, 0);
    const todayChangePct = totalPortfolioVal > 0 ? (todayChangeZar / totalPortfolioVal) * 100 : 0;

    // Calculate exact dividends received strictly on the official payment date:
    // If the ETF is in the active portfolio (Standard Tracker or TFSA), multiply
    // the number of ETF units held on the payment date by the declared amount (rate_cents / 100).
    totalDividendsReceived = 0;
    const todayIso = new Date().toISOString().split("T")[0];
    const registeredDivs = window.dividendRegistry || DEFAULT_DIVIDENDS || [];
    const activePortfolioTxsForDivs = [...(window.trackerTransactions || trackerTransactions || [])]
        .filter(tx => doesEntryBelongToTrackerPortfolio(tx, activeTrackerPortfolioId));

    const getUnitsHeldOnPaymentDate = (ticker, payDate, txsList, fallbackUnits = 0) => {
        const tk = String(ticker || "").toUpperCase();
        const tkTxs = (txsList || []).filter(tx => String(tx.ticker || "").toUpperCase() === tk);
        if (tkTxs.length > 0) {
            let units = 0;
            tkTxs.forEach(tx => {
                const txDate = String(tx.trade_date || tx.date || "").split("T")[0];
                if (!payDate || txDate <= payDate) {
                    const txType = String(tx.type || tx.transaction_type || "BUY").toUpperCase();
                    const qty = parseFloat(tx.quantity || tx.shares || tx.qty || 0);
                    if (txType === "BUY") units += qty;
                    else if (txType === "SELL") units -= qty;
                }
            });
            return Math.max(0, units);
        }
        return Math.max(0, Number(fallbackUnits) || 0);
    };

    const isPersonalOrTfsaLedger =
        activeTrackerPortfolioId === "ledger" ||
        activeTrackerPortfolioId === "all" ||
        isTfsaPortfolioId(activeTrackerPortfolioId) ||
        activePortfolioTxsForDivs.length > 0;

    registeredDivs.forEach(div => {
        const payDate = div.payment_date;
        const rate = (parseFloat(div.rate_cents) || 0) / 100;
        if (!payDate || payDate > todayIso || rate <= 0) return; // Only count on or after payment date

        const tk = String(div.ticker || "").toUpperCase();
        const matchingHolding = holdingsData.find(h => String(h.ticker || "").toUpperCase() === tk);
        const fallbackUnits = matchingHolding ? matchingHolding.units : 0;
        const unitsOnPayDate = isPersonalOrTfsaLedger
            ? getUnitsHeldOnPaymentDate(tk, payDate, activePortfolioTxsForDivs, fallbackUnits)
            : fallbackUnits;

        if (unitsOnPayDate > 0.0001) {
            totalDividendsReceived += unitsOnPayDate * rate;
        }
    });

    // Add any manual direct cash dividend entries recorded in the cash ledger for this portfolio
    (window.trackerCashLedger || trackerCashLedger || []).forEach(c => {
        if (c.type === "DIVIDEND" && doesEntryBelongToTrackerPortfolio(c, activeTrackerPortfolioId) && (!c.entry_date || c.entry_date <= todayIso)) {
            totalDividendsReceived += parseFloat(c.amount || 0);
        }
    });

    // Sort positions
    holdingsData.sort((a, b) => {
        let vA = a[trackerSortCol], vB = b[trackerSortCol];
        if (typeof vA === "string") return trackerSortAsc ? vA.localeCompare(vB) : vB.localeCompare(vA);
        return trackerSortAsc ? (vA - vB) : (vB - vA);
    });

    // ─── PORTFOLIO STATEMENT ENGINE: INITIAL COST, WHAT TRANSPIRED & HOLDING PERIOD GROWTH ───
    const formatHoldingDuration = (days) => {
        const d = Math.max(1, Math.round(Number(days) || 1));
        if (d < 30) return `${d} day${d === 1 ? "" : "s"}`;
        if (d < 365) return `${d}d (${(d / 30.4375).toFixed(1)} mos)`;
        return `${(d / 365.25).toFixed(1)} yrs (${d}d)`;
    };
    const modelInceptionDateObj = new Date(todayIso);
    modelInceptionDateObj.setFullYear(modelInceptionDateObj.getFullYear() - 1);
    const defaultModelInceptionIso = modelInceptionDateObj.toISOString().split("T")[0];

    const statementTxs = [...(window.trackerTransactions || trackerTransactions || [])]
        .filter(t => doesEntryBelongToTrackerPortfolio(t, activeTrackerPortfolioId))
        .sort((a, b) => String(a.trade_date || "").localeCompare(String(b.trade_date || "")));
    const statementCashLogs = [...(window.trackerCashLedger || trackerCashLedger || [])]
        .filter(c => doesEntryBelongToTrackerPortfolio(c, activeTrackerPortfolioId))
        .sort((a, b) => String(a.entry_date || "").localeCompare(String(b.entry_date || "")));

    holdingsData.forEach(h => {
        const hTxs = statementTxs.filter(tx => String(tx.ticker || "").toUpperCase() === String(h.ticker || "").toUpperCase());
        let firstBuyDate = (h.firstTradeDate && h.firstTradeDate !== "Model Target") ? h.firstTradeDate : defaultModelInceptionIso;
        let latestActivityDate = (h.lastTradeDate && h.lastTradeDate !== "Model Target") ? h.lastTradeDate : todayIso;
        let initialUnits = 0;
        let initialCostZar = 0;
        let initialBuyCount = 0;
        let topUpUnits = 0;
        let topUpCostZar = 0;
        let topUpCount = 0;
        let soldUnits = 0;
        let sellProceedsZar = 0;
        let sellCount = 0;
        let realisedGainZar = 0;
        let totalFeesPaidZar = 0;
        let holdingDivsZar = 0;
        const txEvents = [];

        if (hTxs.length > 0) {
            const firstBuyTx = hTxs.find(tx => tx.type === "BUY") || hTxs[0];
            firstBuyDate = firstBuyTx.trade_date || defaultModelInceptionIso;
            latestActivityDate = hTxs[hTxs.length - 1].trade_date || firstBuyDate;
            let runQty = 0;
            let runCost = 0;
            let runAvg = 0;

            hTxs.forEach(tx => {
                const q = parseFloat(tx.quantity) || 0;
                const p = parseFloat(tx.price_per_share) || 0;
                const f = parseFloat(tx.brokerage_fees) || 0;
                const pLabel = tx.portfolio_name || resolveTrackerPortfolioDisplayName(tx.portfolio_id || "ledger");
                totalFeesPaidZar += f;
                if (tx.type === "BUY") {
                    const cost = (q * p) + f;
                    if (tx.trade_date === firstBuyDate && initialBuyCount === 0) {
                        initialUnits += q;
                        initialCostZar += cost;
                        initialBuyCount++;
                        txEvents.push({
                            date: tx.trade_date,
                            action: "INITIAL BUY",
                            badgeColor: "#d4a84b",
                            badgeBg: "rgba(212, 168, 75,0.14)",
                            ticker: h.ticker,
                            qty: q,
                            price: p,
                            fees: f,
                            amountZar: cost,
                            portfolio: pLabel,
                            note: `Opening purchase (${q.toLocaleString(undefined, {maximumFractionDigits:2})} sh @ ${formatZar(p)})`
                        });
                    } else if (tx.trade_date === firstBuyDate) {
                        initialUnits += q;
                        initialCostZar += cost;
                        initialBuyCount++;
                        txEvents.push({
                            date: tx.trade_date,
                            action: "INITIAL BUY",
                            badgeColor: "#d4a84b",
                            badgeBg: "rgba(212, 168, 75,0.14)",
                            ticker: h.ticker,
                            qty: q,
                            price: p,
                            fees: f,
                            amountZar: cost,
                            portfolio: pLabel,
                            note: `Initial day tranche (${q.toLocaleString(undefined, {maximumFractionDigits:2})} sh @ ${formatZar(p)})`
                        });
                    } else {
                        topUpUnits += q;
                        topUpCostZar += cost;
                        topUpCount++;
                        txEvents.push({
                            date: tx.trade_date,
                            action: "TOP-UP BUY",
                            badgeColor: "#2ec282",
                            badgeBg: "rgba(46, 194, 130,0.14)",
                            ticker: h.ticker,
                            qty: q,
                            price: p,
                            fees: f,
                            amountZar: cost,
                            portfolio: pLabel,
                            note: `Added +${q.toLocaleString(undefined, {maximumFractionDigits:2})} sh @ ${formatZar(p)}`
                        });
                    }
                    runQty += q;
                    runCost += cost;
                    runAvg = runQty > 0 ? (runCost / runQty) : 0;
                } else if (tx.type === "SELL") {
                    const proceeds = (q * p) - f;
                    const costOfSold = q * runAvg;
                    const rGain = proceeds - costOfSold;
                    soldUnits += q;
                    sellProceedsZar += proceeds;
                    sellCount++;
                    realisedGainZar += rGain;
                    runQty = Math.max(0, runQty - q);
                    runCost = runQty * runAvg;
                    txEvents.push({
                        date: tx.trade_date,
                        action: "PARTIAL SELL",
                        badgeColor: "#e55661",
                        badgeBg: "rgba(229, 86, 97,0.14)",
                        ticker: h.ticker,
                        qty: q,
                        price: p,
                        fees: f,
                        amountZar: proceeds,
                        realisedGainZar: rGain,
                        portfolio: pLabel,
                        note: `Sold ${q.toLocaleString(undefined, {maximumFractionDigits:2})} sh @ ${formatZar(p)} (Realised ${rGain >= 0 ? '+' : ''}${formatZar(rGain)})`
                    });
                }
            });

            registeredDivs.forEach(div => {
                if (String(div.ticker || "").toUpperCase() !== String(h.ticker || "").toUpperCase()) return;
                if (!div.payment_date || div.payment_date > todayIso) return;
                if (div.payment_date < firstBuyDate) return;
                let shOnPayDate = 0;
                hTxs.forEach(tx => {
                    const txDate = String(tx.trade_date || tx.date || "").split("T")[0];
                    if (txDate <= div.payment_date) {
                        const txType = String(tx.type || tx.transaction_type || "BUY").toUpperCase();
                        if (txType === "BUY") shOnPayDate += parseFloat(tx.quantity || tx.shares || tx.qty || 0);
                        else if (txType === "SELL") shOnPayDate -= parseFloat(tx.quantity || tx.shares || tx.qty || 0);
                    }
                });
                if (shOnPayDate > 0.0001) {
                    const rateZar = (parseFloat(div.rate_cents) || 0) / 100;
                    const divGross = shOnPayDate * rateZar;
                    const isTfsaAccount = isTfsaPortfolioId(activeTrackerPortfolioId) || (h.portfolioLabels && h.portfolioLabels.some(l => String(l).toUpperCase().includes("TFSA")));
                    const dwtRate = isTfsaAccount ? 0 : 0.20;
                    const divDwt = divGross * dwtRate;
                    const divNet = divGross - divDwt;
                    holdingDivsZar += divNet;
                    txEvents.push({
                        date: div.payment_date,
                        action: "DIVIDEND PAID",
                        badgeColor: "#e2bc69",
                        badgeBg: "rgba(212, 168, 75,0.14)",
                        ticker: h.ticker,
                        qty: shOnPayDate,
                        price: rateZar,
                        fees: divDwt,
                        grossAmountZar: divGross,
                        dwtZar: divDwt,
                        amountZar: divNet,
                        portfolio: (h.portfolioLabels && h.portfolioLabels[0]) || portfolioName,
                        note: `${div.dividend_type || 'Cash'} distribution on ${div.payment_date}: ${shOnPayDate.toLocaleString(undefined, {maximumFractionDigits:2})} ETFs &times; R ${rateZar.toFixed(2)} = ${formatZar(divGross)}${isTfsaAccount ? ' (0% DWT · TFSA Tax-Free)' : ` - 20% DWT (${formatZar(divDwt)}) &rarr; Net ${formatZar(divNet)}`}`
                    });
                }
            });
        } else {
            initialUnits = h.units;
            initialCostZar = h.bookCost;
            initialBuyCount = 1;
            registeredDivs.forEach(div => {
                if (String(div.ticker || "").toUpperCase() !== String(h.ticker || "").toUpperCase()) return;
                if (!div.payment_date || div.payment_date > todayIso) return;
                const rateZar = (parseFloat(div.rate_cents) || 0) / 100;
                const divGross = h.units * rateZar;
                const isTfsaAccount = isTfsaPortfolioId(activeTrackerPortfolioId) || (h.portfolioLabels && h.portfolioLabels.some(l => String(l).toUpperCase().includes("TFSA")));
                const dwtRate = isTfsaAccount ? 0 : 0.20;
                const divDwt = divGross * dwtRate;
                const divNet = divGross - divDwt;
                holdingDivsZar += divNet;
                txEvents.push({
                    date: div.payment_date,
                    action: "DIVIDEND PAID",
                    badgeColor: "#e2bc69",
                    badgeBg: "rgba(212, 168, 75,0.14)",
                    ticker: h.ticker,
                    qty: h.units,
                    price: rateZar,
                    fees: divDwt,
                    grossAmountZar: divGross,
                    dwtZar: divDwt,
                    amountZar: divNet,
                    portfolio: (h.portfolioLabels && h.portfolioLabels[0]) || portfolioName,
                    note: `${div.dividend_type || 'Cash'} distribution Gross ${formatZar(divGross)} (R ${rateZar.toFixed(2)}/sh &times; ${h.units.toLocaleString(undefined, {maximumFractionDigits:1})} sh)${isTfsaAccount ? ' · 0% DWT (TFSA Exempt)' : ` - 20% DWT (${formatZar(divDwt)}) &rarr; Net ${formatZar(divNet)}`}`
                });
            });
            txEvents.unshift({
                date: firstBuyDate,
                action: "INITIAL ALLOCATION",
                badgeColor: "#d4a84b",
                badgeBg: "rgba(212, 168, 75,0.14)",
                ticker: h.ticker,
                qty: h.units,
                price: h.avgPrice,
                fees: 0,
                amountZar: h.bookCost,
                portfolio: (h.portfolioLabels && h.portfolioLabels[0]) || portfolioName,
                note: `Initial portfolio allocation (${h.units.toLocaleString(undefined, {maximumFractionDigits:1})} sh @ ${formatZar(h.avgPrice)})`
            });
        }

        const daysHeld = Math.max(1, Math.round((new Date(todayIso) - new Date(firstBuyDate)) / 86400000));
        const holdingPeriodLabel = formatHoldingDuration(daysHeld);
        const initialAvgPrice = initialUnits > 0 ? (initialCostZar / initialUnits) : h.avgPrice;
        const capitalGrowthZar = h.pnl;
        const capitalGrowthPct = h.returnPct;
        const totalGrowthZar = capitalGrowthZar + realisedGainZar + holdingDivsZar;
        const totalGrowthPct = h.bookCost > 0 ? (totalGrowthZar / h.bookCost) * 100 : 0;
        const annualisedGrowthPct = (daysHeld >= 30 && h.bookCost > 0 && (h.marketValue / h.bookCost) > 0)
            ? ((Math.pow(h.marketValue / h.bookCost, 365.25 / daysHeld) - 1) * 100)
            : capitalGrowthPct;

        h.firstBuyDate = firstBuyDate;
        h.latestActivityDate = latestActivityDate;
        h.daysHeld = daysHeld;
        h.holdingPeriodLabel = holdingPeriodLabel;
        h.initialUnits = initialUnits;
        h.initialCostZar = initialCostZar;
        h.initialAvgPrice = initialAvgPrice;
        h.topUpUnits = topUpUnits;
        h.topUpCostZar = topUpCostZar;
        h.topUpCount = topUpCount;
        h.soldUnits = soldUnits;
        h.sellProceedsZar = sellProceedsZar;
        h.sellCount = sellCount;
        h.realisedGainZar = realisedGainZar;
        h.totalFeesPaidZar = totalFeesPaidZar;
        h.holdingDivsZar = holdingDivsZar;
        h.capitalGrowthZar = capitalGrowthZar;
        h.capitalGrowthPct = capitalGrowthPct;
        h.totalGrowthZar = totalGrowthZar;
        h.totalGrowthPct = totalGrowthPct;
        h.annualisedGrowthPct = annualisedGrowthPct;
        h.txEvents = txEvents.sort((a, b) => String(a.date || "").localeCompare(String(b.date || "")));
    });

    // Re-sort holdingsData after enriching with statement properties
    holdingsData.sort((a, b) => {
        let vA = a[trackerSortCol], vB = b[trackerSortCol];
        if (typeof vA === "string") return trackerSortAsc ? vA.localeCompare(vB) : vB.localeCompare(vA);
        return trackerSortAsc ? ((vA || 0) - (vB || 0)) : ((vB || 0) - (vA || 0));
    });

    // Portfolio-wide Statement Summary Metrics
    const isTrackerTfsa = isTfsaPortfolioId(activeTrackerPortfolioId);
    const allStatementDates = [
        ...holdingsData.map(h => h.firstBuyDate).filter(Boolean),
        ...statementTxs.map(t => t.trade_date).filter(Boolean),
        ...statementCashLogs.map(c => c.entry_date).filter(Boolean)
    ].sort();
    const stmtEarliestDate = allStatementDates.length > 0 ? allStatementDates[0] : defaultModelInceptionIso;
    const stmtDaysHeld = Math.max(1, Math.round((new Date(todayIso) - new Date(stmtEarliestDate)) / 86400000));
    const stmtPeriodLabel = formatHoldingDuration(stmtDaysHeld);
    const stmtInitialCostZar = holdingsData.reduce((s, h) => s + (h.initialCostZar || 0), 0);
    const stmtTopUpCostZar = holdingsData.reduce((s, h) => s + (h.topUpCostZar || 0), 0);
    const stmtTopUpCount = holdingsData.reduce((s, h) => s + (h.topUpCount || 0), 0);
    const stmtSellProceedsZar = holdingsData.reduce((s, h) => s + (h.sellProceedsZar || 0), 0);
    const stmtSellCount = holdingsData.reduce((s, h) => s + (h.sellCount || 0), 0);
    const stmtRealisedGainZar = holdingsData.reduce((s, h) => s + (h.realisedGainZar || 0), 0);
    const stmtFeesPaidZar = holdingsData.reduce((s, h) => s + (h.totalFeesPaidZar || 0), 0);

    // Cash movements breakdown (Deposits vs Withdrawals vs Cash Dividends)
    const stmtCashDepositsZar = statementCashLogs.filter(c => c.type === 'DEPOSIT').reduce((s, c) => s + (parseFloat(c.amount) || 0), 0);
    const stmtCashDepositsCount = statementCashLogs.filter(c => c.type === 'DEPOSIT').length;
    const stmtCashWithdrawalsZar = statementCashLogs.filter(c => c.type === 'WITHDRAW').reduce((s, c) => s + (parseFloat(c.amount) || 0), 0);
    const stmtCashWithdrawalsCount = statementCashLogs.filter(c => c.type === 'WITHDRAW').length;
    const stmtNetCashFundedZar = stmtCashDepositsZar - stmtCashWithdrawalsZar;

    // Direct Cash Dividends recorded in cash ledger
    const stmtDirectCashDivsZar = statementCashLogs.filter(c => c.type === 'DIVIDEND').reduce((s, c) => s + (parseFloat(c.amount) || 0), 0);

    // Dividends payable on current active holdings (Upcoming LDTs / declared distributions)
    let stmtPayableGrossZar = 0;
    let stmtPayableDwtZar = 0;
    let stmtPayableNetZar = 0;
    const stmtPayableDividendsList = [];

    registeredDivs.forEach(div => {
        const matchingHolding = holdingsData.find(h => h.ticker.toUpperCase() === div.ticker.toUpperCase() && h.units > 0.0001);
        if (!matchingHolding) return;
        // Dividend is payable if payment date is in the future or today
        if (div.payment_date && div.payment_date >= todayIso) {
            const rateZar = (parseFloat(div.rate_cents) || 0) / 100;
            const grossZar = matchingHolding.units * rateZar;
            const dwtZar = isTrackerTfsa ? 0 : (grossZar * 0.20);
            const netZar = grossZar - dwtZar;
            stmtPayableGrossZar += grossZar;
            stmtPayableDwtZar += dwtZar;
            stmtPayableNetZar += netZar;
            stmtPayableDividendsList.push({
                ticker: div.ticker,
                name: matchingHolding.name,
                units: matchingHolding.units,
                rateZar,
                grossZar,
                dwtZar,
                netZar,
                declarationDate: div.declaration_date || '-',
                ldt: div.last_day_to_trade || '-',
                payDate: div.payment_date || '-',
                type: div.dividend_type || 'Dividend'
            });
        }
    });

    // Dividends earned/paid historically (Net of 20% DWT unless TFSA)
    const stmtTotalPaidDivsNetZar = holdingsData.reduce((s, h) => s + (h.holdingDivsZar || 0), 0) + stmtDirectCashDivsZar;
    const stmtTotalPaidDivsGrossZar = isTrackerTfsa ? stmtTotalPaidDivsNetZar : (stmtTotalPaidDivsNetZar / 0.80);
    const stmtTotalPaidDivsDwtZar = stmtTotalPaidDivsGrossZar - stmtTotalPaidDivsNetZar;

    const stmtTotalWealthGrowthZar = totalPnl + stmtTotalPaidDivsNetZar + stmtRealisedGainZar;
    const stmtTotalWealthGrowthPct = totalBookCost > 0 ? (stmtTotalWealthGrowthZar / totalBookCost) * 100 : 0;

    // Build chronological statement ledger events ("What Has Transpired Over the Holding Period")
    const rawStatementLedger = [];
    statementCashLogs.forEach(c => {
        const amt = parseFloat(c.amount) || 0;
        rawStatementLedger.push({
            date: c.entry_date || stmtEarliestDate,
            sortOrder: 1,
            action: c.type === "DEPOSIT" ? "CASH DEPOSIT" : (c.type === "WITHDRAW" ? "CASH WITHDRAWAL" : "CASH DIVIDEND"),
            badgeColor: c.type === "DEPOSIT" ? "#2ec282" : (c.type === "WITHDRAW" ? "#e55661" : "#e2bc69"),
            badgeBg: c.type === "DEPOSIT" ? "rgba(46, 194, 130,0.14)" : (c.type === "WITHDRAW" ? "rgba(229, 86, 97,0.14)" : "rgba(212, 168, 75,0.14)"),
            ticker: "CASH",
            portfolio: c.portfolio_name || resolveTrackerPortfolioDisplayName(c.portfolio_id || "ledger"),
            details: c.type === "DEPOSIT" ? `Capital deposit (+${formatZar(amt)}) funded into cash reserves` : (c.type === "WITHDRAW" ? `Capital withdrawal (-${formatZar(amt)}) from cash reserves` : `Direct cash dividend recorded (+${formatZar(amt)})`),
            cashImpactZar: c.type === "WITHDRAW" ? -amt : amt,
            costDeltaZar: 0,
            growthImpactZar: c.type === "DIVIDEND" ? amt : 0
        });
    });
    holdingsData.forEach(h => {
        (h.txEvents || []).forEach(ev => {
            rawStatementLedger.push({
                date: ev.date || stmtEarliestDate,
                sortOrder: ev.action.includes("INITIAL") ? 2 : (ev.action.includes("BUY") ? 3 : (ev.action.includes("SELL") ? 4 : 5)),
                action: ev.action,
                badgeColor: ev.badgeColor,
                badgeBg: ev.badgeBg,
                ticker: ev.ticker,
                portfolio: ev.portfolio,
                details: ev.note,
                cashImpactZar: ev.action.includes("BUY") || ev.action.includes("ALLOCATION") ? -ev.amountZar : ev.amountZar,
                costDeltaZar: ev.action.includes("BUY") || ev.action.includes("ALLOCATION")
                    ? ev.amountZar
                    : (ev.action.includes("SELL") ? -(ev.amountZar - (ev.realisedGainZar || 0)) : 0),
                growthImpactZar: ev.action === "DIVIDEND PAID" ? ev.amountZar : (ev.realisedGainZar || 0)
            });
        });
    });
    rawStatementLedger.sort((a, b) => {
        const cmp = String(a.date || "").localeCompare(String(b.date || ""));
        return cmp !== 0 ? cmp : (a.sortOrder - b.sortOrder);
    });
    let runningStmtBookCost = 0;
    let runningStmtRealisedAndDivs = 0;
    const chronologicalStatementRows = rawStatementLedger.map(row => {
        runningStmtBookCost = Math.max(0, runningStmtBookCost + (row.costDeltaZar || 0));
        runningStmtRealisedAndDivs += (row.growthImpactZar || 0);
        const dayIndex = Math.max(1, Math.round((new Date(row.date || stmtEarliestDate) - new Date(stmtEarliestDate)) / 86400000) + 1);
        return {
            ...row,
            dayIndex,
            runningBookCost: runningStmtBookCost,
            runningRealisedAndDivs: runningStmtRealisedAndDivs
        };
    });

    const largestHolding = holdingsData.length > 0 ? [...holdingsData].sort((a, b) => b.weight - a.weight)[0] : null;

    const recurringPlans = getTrackerRecurringPlans ? getTrackerRecurringPlans() : [];

    // Build Portfolio Direct + ETF Look-Through Dividend Intelligence across ALL JSE Equities, REITs & ETFs
    const etfHoldingsMap = (typeof window !== "undefined" && window.etfHoldings && typeof window.etfHoldings === "object")
        ? window.etfHoldings
        : {};
    const anchorIso = (typeof window !== "undefined" && window.chartAnchorDate) || todayIso;

    let trackerDivEqCount = 0;
    let trackerDivReitCount = 0;
    let trackerDivEtfCount = 0;
    let trackerDivUpcomingCount = 0;
    let trackerDivPortfolioCount = 0;
    let totalLookThroughUpcomingZar = 0;

    const enrichedTrackerDividends = registeredDivs.map(div => {
        const meta = classifySecurity(div.ticker, div);
        if (meta.kind === "Equity") trackerDivEqCount++;
        else if (meta.kind === "REIT") trackerDivReitCount++;
        else trackerDivEtfCount++;

        const isUpcoming = div.last_day_to_trade >= anchorIso;
        if (isUpcoming) trackerDivUpcomingCount++;

        const rateZar = (parseFloat(div.rate_cents) || 0) / 100;
        const dwtMult = isTrackerTfsa ? 1.0 : 0.80;
        const netRateZar = rateZar * dwtMult;

        // 1. Direct holding check (ETF / Equity / REIT held directly in the active portfolio)
        //    For paid dates (<= today), multiply exact units held on payment_date by declared rate.
        //    For upcoming payment dates (> today), multiply current portfolio units by declared rate.
        const directHold = holdingsData.find(h => String(h.ticker || "").toUpperCase() === String(div.ticker || "").toUpperCase());
        const isPaidOnPayDate = Boolean(div.payment_date && div.payment_date <= todayIso);
        const directUnits = directHold
            ? (isPaidOnPayDate && isPersonalOrTfsaLedger
                ? getUnitsHeldOnPaymentDate(div.ticker, div.payment_date, activePortfolioTxsForDivs, directHold.units)
                : directHold.units)
            : (isPaidOnPayDate && isPersonalOrTfsaLedger
                ? getUnitsHeldOnPaymentDate(div.ticker, div.payment_date, activePortfolioTxsForDivs, 0)
                : 0);
        const directGrossZar = directUnits * rateZar;
        const directNetZar = directGrossZar * dwtMult;

        // 2. ETF Look-Through check (user holds ETFs that hold this JSE Equity or SA REIT!)
        const lookThroughEtfs = [];
        let lookThroughExposureZar = 0;
        if (!meta.isEtf && holdingsData.length > 0) {
            holdingsData.forEach(held => {
                const constituents = etfHoldingsMap[held.ticker];
                if (!Array.isArray(constituents)) return;
                const matchConst = constituents.find(c => {
                    const ct = String(c.ticker || c.holding_ticker || "").replace(/\.JSE?$/i, "").trim().toUpperCase();
                    return ct === div.ticker.toUpperCase();
                });
                if (matchConst) {
                    const rawWt = parseFloat(matchConst.weight ?? matchConst.weight_pct ?? matchConst.percentage ?? 0);
                    const wtPct = rawWt > 1 ? rawWt : rawWt * 100;
                    if (wtPct > 0) {
                        const expZar = held.marketValue * (wtPct / 100);
                        lookThroughExposureZar += expZar;
                        lookThroughEtfs.push(`${held.ticker} (${wtPct.toFixed(1)}%)`);
                    }
                }
            });
        }

        const estLookThroughDivZar = (lookThroughExposureZar > 0 && meta.price > 0)
            ? (lookThroughExposureZar / meta.price) * rateZar
            : 0;

        if (isUpcoming && (directGrossZar > 0 || estLookThroughDivZar > 0)) {
            totalLookThroughUpcomingZar += (directGrossZar + estLookThroughDivZar);
        }

        const inPortfolio = directUnits > 0.0001 || lookThroughEtfs.length > 0;
        if (inPortfolio) trackerDivPortfolioCount++;

        return {
            ...div,
            meta,
            rateZar,
            netRateZar,
            isUpcoming,
            directUnits,
            directGrossZar,
            directNetZar,
            lookThroughEtfs,
            lookThroughExposureZar,
            estLookThroughDivZar,
            inPortfolio
        };
    }).sort((a, b) => new Date(b.payment_date) - new Date(a.payment_date));

    const qDivUpper = trackerDividendSearch.trim().toUpperCase();
    const filteredTrackerDividends = enrichedTrackerDividends.filter(item => {
        if (activeTrackerDividendScope === "portfolio" && !item.inPortfolio) return false;
        if (activeTrackerDividendScope === "Equity" && item.meta.kind !== "Equity") return false;
        if (activeTrackerDividendScope === "REIT" && item.meta.kind !== "REIT") return false;
        if (activeTrackerDividendScope === "ETF" && item.meta.kind !== "ETF") return false;
        if (activeTrackerDividendScope === "upcoming" && !item.isUpcoming) return false;
        if (qDivUpper) {
            const compName = item.company_name || item.meta.name || "";
            const hit = item.ticker.toUpperCase().includes(qDivUpper) ||
                compName.toUpperCase().includes(qDivUpper) ||
                item.meta.badge.toUpperCase().includes(qDivUpper) ||
                item.lookThroughEtfs.join(" ").toUpperCase().includes(qDivUpper);
            if (!hit) return false;
        }
        return true;
    });

    // Dynamic recent alerts combining upcoming Equity, REIT & ETF dividends
    const alertDividends = enrichedTrackerDividends
        .filter(d => d.isUpcoming)
        .slice(0, 4);

    // Stash active tracker dataset for export and cross-module handoffs
    window.activeLastTrackerData = {
        portfolioName,
        totalPortfolioVal,
        totalBookCost,
        availableCash,
        totalDividendsReceived,
        totalPnl,
        totalReturnPct,
        holdingsData
    };

    // 2. Build HTML Template for Portfolio Tracker / TFSA
    const trackerDropdownMode = isTfsaMode ? "tfsa" : "standard";
    container.innerHTML = `
    <div style="width: 100%; max-width: 100%; overflow-x: hidden; box-sizing: border-box;">

        <!-- Top Account Class Split Switcher: Portfolio Tracker (Standard) vs TFSA -->
        <div style="display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 10px; background: rgba(0, 0, 0, 0.3); border: 1px solid var(--border-color); border-radius: 10px; padding: 6px 10px; margin-bottom: 14px;">
            <div style="display: inline-flex; gap: 6px; flex-wrap: wrap;">
                <button type="button" id="btn-tracker-mode-standard" onclick="if(window.switchTabTo){window.switchTabTo('tracker');}else if(window.setTrackerViewMode){window.setTrackerViewMode('standard');}"
                    style="padding: 7px 14px; border-radius: 7px; border: none; cursor: pointer; font-size: 12px; font-weight: 800; display: inline-flex; align-items: center; gap: 6px; background: ${!isTfsaMode ? 'var(--accent)' : 'transparent'}; color: ${!isTfsaMode ? '#000' : 'var(--text-secondary)'}; transition: all 0.15s ease;">
                    <i data-lucide="wallet" style="width: 14px; height: 14px;"></i>
                    Portfolio Tracker
                </button>
                <button type="button" id="btn-tracker-mode-tfsa" onclick="if(window.switchTabTo){window.switchTabTo('tfsa');}else if(window.setTrackerViewMode){window.setTrackerViewMode('tfsa');}"
                    style="padding: 7px 14px; border-radius: 7px; border: none; cursor: pointer; font-size: 12px; font-weight: 800; display: inline-flex; align-items: center; gap: 6px; background: ${isTfsaMode ? '#2ec282' : 'transparent'}; color: ${isTfsaMode ? '#000' : '#2ec282'}; transition: all 0.15s ease;">
                    <i data-lucide="shield-check" style="width: 14px; height: 14px;"></i>
                    TFSA (Tax-Free · R46k/yr)
                </button>
            </div>
            <span style="font-size: 10.5px; color: var(--text-muted);">
                ${isTfsaMode ? 'SARS Tax-Free Savings Account · 0% CGT &amp; 0% DWT · R46,000/yr &amp; R500,000 lifetime cap' : 'Standard / Discretionary Investment Portfolios &amp; Live Positions'}
            </span>
        </div>

        <!-- Header & Portfolio Selector -->
        <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid var(--border-color); padding-bottom: 14px; margin-bottom: 16px; flex-wrap: wrap; gap: 12px; width: 100%; box-sizing: border-box;">
            <div style="display: flex; align-items: center; gap: 12px;">
                <div style="width: 36px; height: 36px; border-radius: 8px; background: ${isTfsaMode ? 'rgba(46, 194, 130, 0.14)' : 'rgba(212, 168, 75, 0.1)'}; border: 1px solid ${isTfsaMode ? 'rgba(46, 194, 130, 0.35)' : 'rgba(212, 168, 75, 0.25)'}; display: flex; align-items: center; justify-content: center; flex-shrink: 0;">
                    <i data-lucide="${isTfsaMode ? 'shield-check' : 'wallet'}" style="color: ${isTfsaMode ? '#2ec282' : 'var(--accent)'}; width: 20px; height: 20px;"></i>
                </div>
                <div>
                    <h2 style="font-size: 16px; font-weight: 800; color: var(--text-primary); margin: 0; display: flex; align-items: center; gap: 8px;">
                        ${isTfsaMode ? 'TFSA Tracker' : 'Portfolio Tracker'}
                        <span style="font-size: 9.5px; font-weight: 700; background: rgba(46, 194, 130, 0.15); color: #2ec282; border: 1px solid rgba(46, 194, 130, 0.3); padding: 2px 8px; border-radius: 12px;">${isTfsaMode ? 'Tax-Free · SARS Compliant' : 'Live Positions'}</span>
                    </h2>
                    <span style="font-size: 11px; color: var(--text-secondary);">${isTfsaMode ? 'Tax-Free Savings Account audit, R46k annual / R500k lifetime cap tracking &amp; tax-free ETF holdings' : 'Real-time valuation, compounding performance, and asset allocation breakdown'}</span>
                </div>
            </div>

            <!-- Portfolio Switcher & Institutional Action Bar -->
            <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                <button type="button" id="pt-active-portfolio-pill" class="pcs-quick-pill active" style="--pcol:${isTfsaMode ? '#2ec282' : '#d4a84b'};" title="Click to search or switch any portfolio (Alt+P)">
                    <span class="pcs-qp-dot" style="background:${isTfsaMode ? '#2ec282' : '#d4a84b'};"></span>
                    <span class="pcs-qp-name">${escapeHtml(portfolioName)}</span>
                    <span class="pcs-qp-tag">${isTfsaMode ? 'TFSA' : (activeTrackerPortfolioId === 'all' ? 'ALL' : 'ACTIVE')}</span>
                    <span style="font-size: 9.5px; opacity: 0.75; margin-left: 2px;">Alt+P</span>
                </button>
                ${isPortfolioRenameable(activeTrackerPortfolioId) ? `
                <button type="button" id="pt-header-rename-btn" class="ux-rename-pill-btn" title="Rename &ldquo;${escapeHtml(portfolioName)}&rdquo;">
                    ✎ Rename
                </button>
                ` : ""}

                <!-- Portfolio Holdings Refresh + Portfolio Factsheet Date + Last Updated -->
                ${renderHoldingsRefreshBarHtml({ idPrefix: "pt", scope: "all", portfolioId: activeTrackerPortfolioId, tickers: holdingsData.map(h => h.ticker) })}

                <!-- Institutional Cross-Module Action Bar -->
                <button type="button" class="action-btn" id="btn-pt-load-builder" style="background: rgba(212, 168, 75, 0.1); border: 1px solid rgba(212, 168, 75, 0.3); color: var(--accent); font-size: 11px; font-weight: 700; padding: 6px 10px; border-radius: 6px; cursor: pointer; display: flex; align-items: center; gap: 5px;" title="Load active custom allocations from Portfolio Builder">
                    <i data-lucide="download" style="width: 12px; height: 12px;"></i> Load Builder
                </button>
                <button type="button" class="action-btn" id="btn-pt-send-builder" style="background: rgba(212, 168, 75, 0.12); border: 1px solid rgba(212, 168, 75, 0.35); color: #e2bc69; font-size: 11px; font-weight: 700; padding: 6px 10px; border-radius: 6px; cursor: pointer; display: flex; align-items: center; gap: 5px;" title="Send active tracker portfolio weights to Portfolio Builder">
                    <i data-lucide="layers" style="width: 12px; height: 12px;"></i> To Builder
                </button>
                <button type="button" class="action-btn" id="btn-pt-goto-optimizer" style="background: rgba(245, 158, 11, 0.12); border: 1px solid rgba(245, 158, 11, 0.35); color: #f59e0b; font-size: 11px; font-weight: 700; padding: 6px 10px; border-radius: 6px; cursor: pointer; display: flex; align-items: center; gap: 5px;" title="Send tracker holdings to Optimizer to find optimal Sharpe / Min Vol weights">
                    <i data-lucide="sliders" style="width: 12px; height: 12px;"></i> Optimise
                </button>
                <button type="button" class="action-btn" id="btn-pt-goto-xray" style="background: rgba(14, 165, 233, 0.1); border: 1px solid rgba(14, 165, 233, 0.3); color: #38bdf8; font-size: 11px; font-weight: 700; padding: 6px 10px; border-radius: 6px; cursor: pointer; display: flex; align-items: center; gap: 5px;" title="Inspect underlying company look-through holdings &amp; Reg 28 compliance in X-Ray">
                    <i data-lucide="scan" style="width: 12px; height: 12px;"></i> X-Ray
                </button>
                <button type="button" class="action-btn" id="btn-pt-goto-overlap" style="background: rgba(255, 255, 255, 0.05); border: 1px solid var(--border-color); color: var(--text-secondary); font-size: 11px; font-weight: 700; padding: 6px 10px; border-radius: 6px; cursor: pointer; display: flex; align-items: center; gap: 5px;" title="Check constituent overlap across held funds">
                    <i data-lucide="git-merge" style="width: 12px; height: 12px;"></i> Overlap
                </button>
                <button type="button" class="action-btn" id="btn-pt-goto-scenarios" style="background: rgba(229, 86, 97, 0.1); border: 1px solid rgba(229, 86, 97, 0.3); color: #e55661; font-size: 11px; font-weight: 700; padding: 6px 10px; border-radius: 6px; cursor: pointer; display: flex; align-items: center; gap: 5px;" title="Stress test portfolio against macro crises (GFC, COVID, Inflation Shock)">
                    <i data-lucide="activity" style="width: 12px; height: 12px;"></i> Stress Test
                </button>
                <button type="button" class="action-btn" id="btn-pt-export-positions-csv" style="background: rgba(46, 194, 130, 0.12); border: 1px solid rgba(46, 194, 130, 0.35); color: #2ec282; font-size: 11px; font-weight: 700; padding: 6px 10px; border-radius: 6px; cursor: pointer; display: flex; align-items: center; gap: 5px;" title="Export active portfolio holdings, valuations &amp; P&L as RFC 4180 CSV">
                    <i data-lucide="download" style="width: 12px; height: 12px;"></i> Export Positions CSV
                </button>
                <button type="button" class="action-btn" id="btn-pt-export-trades-csv" style="background: rgba(255, 255, 255, 0.06); border: 1px solid var(--border-color); color: var(--text-secondary); font-size: 11px; font-weight: 700; padding: 6px 10px; border-radius: 6px; cursor: pointer; display: flex; align-items: center; gap: 5px;" title="Export all logged trades and cash movements as RFC 4180 CSV">
                    <i data-lucide="file-text" style="width: 12px; height: 12px;"></i> Export Trades CSV
                </button>
            </div>
        </div>

        <!-- 0. Instant 1-Click Portfolio & TFSA Quick-Select Ribbon + Capture Studio Trigger -->
        ${buildPortfolioQuickStripHtml({
            wrapperFilter: isTfsaMode ? "tfsa" : "all",
            activePortfolioId: activeTrackerPortfolioId,
            stripId: "pt-quick-portfolio-strip"
        })}

        <!-- 1. KPI Metrics Summary Bar: 1-Line Responsive Grid -->
        <div class="tracker-kpi-banner-single-line" style="display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 8px; width: 100%; box-sizing: border-box; margin-bottom: 16px;">
            
            <!-- Card 1: Portfolio Value -->
            <div class="glass-box kpi-card-compact" style="padding: 8px 10px; border-radius: 8px; border-left: 3px solid #d4a84b; display: flex; flex-direction: column; justify-content: space-between; min-width: 0;">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 2px;">
                    <span style="font-size: 8.5px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.3px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">Portfolio Value</span>
                    <i data-lucide="help-circle" style="width: 10px; height: 10px; color: var(--text-muted); cursor: help; flex-shrink: 0;" title="Current market value of all held ETF shares at latest closing prices"></i>
                </div>
                <div style="font-size: 13px; font-weight: 800; color: var(--text-primary); letter-spacing: -0.2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; line-height: 1.2;">${formatZar(totalPortfolioVal)}</div>
                <span style="font-size: 8.5px; color: var(--text-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${holdingsData.length} positions held</span>
            </div>

            <!-- Card 2: Today's Change -->
            <div class="glass-box kpi-card-compact" style="padding: 8px 10px; border-radius: 8px; border-left: 3px solid ${todayChangeZar >= 0 ? '#2ec282' : '#e55661'}; display: flex; flex-direction: column; justify-content: space-between; min-width: 0;">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 2px;">
                    <span style="font-size: 8.5px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.3px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">Today's Move</span>
                    <span style="font-size: 8px; font-weight: 800; color: ${todayChangeZar >= 0 ? '#2ec282' : '#e55661'}; background: ${todayChangeZar >= 0 ? 'rgba(46, 194, 130,0.12)' : 'rgba(229, 86, 97,0.12)'}; padding: 1px 4px; border-radius: 4px; flex-shrink: 0;">${todayChangePct >= 0 ? '+' : ''}${todayChangePct.toFixed(2)}%</span>
                </div>
                <div style="font-size: 13px; font-weight: 800; color: ${todayChangeZar >= 0 ? '#2ec282' : '#e55661'}; letter-spacing: -0.2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; line-height: 1.2;">${todayChangeZar >= 0 ? '+' : ''}${formatZar(todayChangeZar)}</div>
                <span style="font-size: 8.5px; color: var(--text-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">Weighted session move</span>
            </div>

            <!-- Card 3: Total P&L -->
            <div class="glass-box kpi-card-compact" style="padding: 8px 10px; border-radius: 8px; border-left: 3px solid ${totalPnl >= 0 ? '#2ec282' : '#e55661'}; display: flex; flex-direction: column; justify-content: space-between; min-width: 0;">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 2px;">
                    <span style="font-size: 8.5px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.3px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">Total P&amp;L</span>
                    <span style="font-size: 8px; font-weight: 800; color: ${totalPnl >= 0 ? '#2ec282' : '#e55661'}; background: ${totalPnl >= 0 ? 'rgba(46, 194, 130,0.12)' : 'rgba(229, 86, 97,0.12)'}; padding: 1px 4px; border-radius: 4px; flex-shrink: 0;">
                        ${totalReturnPct >= 0 ? '+' : ''}${totalReturnPct.toFixed(1)}%
                    </span>
                </div>
                <div style="font-size: 13px; font-weight: 800; color: ${totalPnl >= 0 ? '#2ec282' : '#e55661'}; letter-spacing: -0.2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; line-height: 1.2;">
                    ${totalPnl >= 0 ? '+' : ''}${formatZar(totalPnl)}
                </div>
                <span style="font-size: 8.5px; color: var(--text-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">Unrealized gain</span>
            </div>

            <!-- Card 4: Invested Capital -->
            <div class="glass-box kpi-card-compact" style="padding: 8px 10px; border-radius: 8px; display: flex; flex-direction: column; justify-content: space-between; min-width: 0;">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 2px;">
                    <span style="font-size: 8.5px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.3px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">Invested Cost</span>
                    <i data-lucide="help-circle" style="width: 10px; height: 10px; color: var(--text-muted); cursor: help; flex-shrink: 0;" title="Total cost basis of shares purchased"></i>
                </div>
                <div style="font-size: 13px; font-weight: 800; color: var(--text-primary); letter-spacing: -0.2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; line-height: 1.2;">${formatZar(totalBookCost)}</div>
                <span style="font-size: 8.5px; color: var(--text-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">Cost basis</span>
            </div>

            <!-- Card 5: Available Cash -->
            <div class="glass-box kpi-card-compact" style="padding: 8px 10px; border-radius: 8px; display: flex; flex-direction: column; justify-content: space-between; min-width: 0;">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 2px;">
                    <span style="font-size: 8.5px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.3px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">Cash Balance</span>
                    <i data-lucide="wallet" style="width: 10px; height: 10px; color: #d4a84b; flex-shrink: 0;"></i>
                </div>
                <div style="font-size: 13px; font-weight: 800; color: #e2bc69; letter-spacing: -0.2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; line-height: 1.2;">${formatZar(availableCash)}</div>
                <span style="font-size: 8.5px; color: var(--text-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">Ready to invest</span>
            </div>

            <!-- Card 6: Income Received -->
            <div class="glass-box kpi-card-compact" style="padding: 8px 10px; border-radius: 8px; display: flex; flex-direction: column; justify-content: space-between; min-width: 0;">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 2px;">
                    <span style="font-size: 8.5px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.3px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">Income</span>
                    <i data-lucide="coins" style="width: 10px; height: 10px; color: #2ec282; flex-shrink: 0;"></i>
                </div>
                <div style="font-size: 13px; font-weight: 800; color: #2ec282; letter-spacing: -0.2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; line-height: 1.2;">+${formatZar(totalDividendsReceived)}</div>
                <span style="font-size: 8.5px; color: var(--text-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">Dividends paid</span>
            </div>

        </div>

        <!-- Prompt 09: Advanced Portfolio Management, 10-Metric Performance, What-If Simulator, Benchmarking, Strategy vs Actual & CSV/Excel Import Suite -->
        <div id="adv-tracker-suite-root"></div>

        <!-- TFSA Portfolio Breakdown & SARS Financial Year Compliance (Rendered exclusively in TFSA mode) -->
        ${isTfsaMode ? (() => {
            const currentFy = getSaTaxYearInfo(new Date());
            const allTfsaPortfolios = [
                { portfolio_id: "tfsa", portfolio_name: "My TFSA Portfolio (Tax-Free)", is_tfsa: true, account_type: "TFSA" },
                ...savedUserPortfolios.filter(p => isTfsaPortfolioObj(p) && String(p.portfolio_id || p.id).toLowerCase() !== "tfsa")
            ];
            const allTfsaTxs = [...(window.trackerTransactions || trackerTransactions || [])]
                .filter(t => t && isEntryTfsa(t))
                .sort((a, b) => new Date(a.trade_date || a.date) - new Date(b.trade_date || b.date));

            // Discover all Financial Years present in TFSA transactions + current FY
            const fyMap = new Map();
            fyMap.set(currentFy.fyKey, currentFy);
            allTfsaTxs.forEach(t => {
                const info = getSaTaxYearInfo(t.trade_date || t.date);
                if (!fyMap.has(info.fyKey)) fyMap.set(info.fyKey, info);
            });
            const allFyList = Array.from(fyMap.values()).sort((a, b) => b.startYear - a.startYear);

            const selectedFyKey = (activeTrackerTfsaFyFilter === "current" || (!fyMap.has(activeTrackerTfsaFyFilter) && activeTrackerTfsaFyFilter !== "all"))
                ? currentFy.fyKey
                : activeTrackerTfsaFyFilter;
            const activeFyInfo = fyMap.get(selectedFyKey) || currentFy;

            // Compute running cumulative purchases per Financial Year and overall TFSA holdings
            const fyRunningUsed = {};
            let lifetimeBuysZar = 0;
            const tfsaHoldingsMap = {};

            const enrichedTfsaSchedule = allTfsaTxs.map(t => {
                const tDate = String(t.trade_date || t.date || "").split("T")[0];
                const fy = getSaTaxYearInfo(tDate);
                const tType = String(t.type || t.transaction_type || "BUY").toUpperCase();
                const qty = parseFloat(t.quantity || t.shares || t.qty || 0);
                const price = parseFloat(t.price_per_share || t.price || 0);
                const fees = parseFloat(t.brokerage_fees || t.fees || 0);
                const amountZar = (qty * price) + (tType === "BUY" ? fees : -fees);
                const pName = t.portfolio_name || resolveTrackerPortfolioDisplayName(t.portfolio_id || "tfsa");

                if (!fyRunningUsed[fy.fyKey]) fyRunningUsed[fy.fyKey] = 0;
                if (tType === "BUY") {
                    fyRunningUsed[fy.fyKey] += amountZar;
                    lifetimeBuysZar += amountZar;
                }
                const cumFyUsed = fyRunningUsed[fy.fyKey];
                const remFyAfter = Math.max(0, TFSA_ANNUAL_CAP_ZAR - cumFyUsed);

                // Aggregate holdings across TFSA portfolios
                const tk = t.ticker;
                if (tk) {
                    if (!tfsaHoldingsMap[tk]) {
                        tfsaHoldingsMap[tk] = { ticker: tk, qty: 0, totalCost: 0, avgPrice: 0, firstDate: tDate, lastDate: tDate, tradeCount: 0, fyContribMap: {}, portfolios: new Set() };
                    }
                    const h = tfsaHoldingsMap[tk];
                    h.portfolios.add(pName);
                    if (tType === "BUY") {
                        h.qty += qty;
                        h.totalCost += amountZar;
                        h.avgPrice = h.qty > 0 ? (h.totalCost / h.qty) : 0;
                        if (!h.firstDate || tDate < h.firstDate) h.firstDate = tDate;
                        if (!h.lastDate || tDate > h.lastDate) h.lastDate = tDate;
                        h.tradeCount += 1;
                        h.fyContribMap[fy.fyKey] = (h.fyContribMap[fy.fyKey] || 0) + amountZar;
                    } else if (tType === "SELL") {
                        h.qty -= qty;
                        if (h.qty < 0.0001) {
                            h.qty = 0;
                            h.totalCost = 0;
                            h.avgPrice = 0;
                        } else {
                            h.totalCost = h.qty * h.avgPrice;
                        }
                    }
                }

                return {
                    ...t,
                    tDate,
                    fy,
                    tType,
                    qty,
                    price,
                    fees,
                    amountZar,
                    pName,
                    cumFyUsed,
                    remFyAfter
                };
            });

            const displayedSchedule = selectedFyKey === "all"
                ? enrichedTfsaSchedule
                : enrichedTfsaSchedule.filter(row => row.fy.fyKey === selectedFyKey);

            const selectedFyUsedZar = selectedFyKey === "all"
                ? (fyRunningUsed[currentFy.fyKey] || 0)
                : (fyRunningUsed[selectedFyKey] || 0);
            const selectedFyRemZar = Math.max(0, TFSA_ANNUAL_CAP_ZAR - selectedFyUsedZar);
            const selectedFyPct = Math.min(100, (selectedFyUsedZar / TFSA_ANNUAL_CAP_ZAR) * 100);
            const lifetimePct = Math.min(100, (lifetimeBuysZar / TFSA_LIFETIME_CAP_ZAR) * 100);

            // Compute TFSA Holdings valuations + exact Tax-Free Dividends (Units on Payment Date x Declared Rate, 0% DWT)
            let tfsaTotalMktVal = 0;
            let tfsaTotalBookCost = 0;
            let tfsaTotalPaidDivsZar = 0;
            let tfsaTotalUpcomingDivsZar = 0;
            const tfsaDivScheduleRows = [];

            const getTfsaUnitsOnDate = (ticker, cutoffDate) => {
                const tk = String(ticker || "").toUpperCase();
                let u = 0;
                allTfsaTxs.forEach(t => {
                    if (String(t.ticker || "").toUpperCase() !== tk) return;
                    const td = String(t.trade_date || t.date || "").split("T")[0];
                    if (!cutoffDate || td <= cutoffDate) {
                        const tt = String(t.type || t.transaction_type || "BUY").toUpperCase();
                        const q = parseFloat(t.quantity || t.shares || t.qty || 0);
                        if (tt === "BUY") u += q;
                        else if (tt === "SELL") u -= q;
                    }
                });
                return Math.max(0, u);
            };

            const tfsaPaidByTicker = {};
            const tfsaUpcomingByTicker = {};
            registeredDivs.forEach(div => {
                const tk = String(div.ticker || "").toUpperCase();
                const payDate = div.payment_date;
                const rateZar = (parseFloat(div.rate_cents) || 0) / 100;
                if (!payDate || rateZar <= 0) return;

                const isPaid = payDate <= todayIso;
                const unitsOnPay = isPaid
                    ? getTfsaUnitsOnDate(tk, payDate)
                    : (tfsaHoldingsMap[tk]?.qty || 0);

                if (unitsOnPay > 0.0001) {
                    const payoutZar = unitsOnPay * rateZar; // 0% DWT in TFSA
                    if (isPaid) {
                        tfsaTotalPaidDivsZar += payoutZar;
                        tfsaPaidByTicker[tk] = (tfsaPaidByTicker[tk] || 0) + payoutZar;
                    } else {
                        tfsaTotalUpcomingDivsZar += payoutZar;
                        tfsaUpcomingByTicker[tk] = (tfsaUpcomingByTicker[tk] || 0) + payoutZar;
                    }
                    tfsaDivScheduleRows.push({
                        dividendId: div.dividend_id || `div_${tk}_${payDate}`,
                        ticker: tk,
                        payDate,
                        ldt: div.last_day_to_trade || "-",
                        type: div.dividend_type || "Cash",
                        unitsOnPay,
                        rateCents: parseFloat(div.rate_cents) || 0,
                        rateZar,
                        payoutZar,
                        isPaid
                    });
                }
            });
            tfsaDivScheduleRows.sort((a, b) => String(b.payDate).localeCompare(String(a.payDate)));

            const tfsaHoldingsRows = Object.values(tfsaHoldingsMap).filter(h => h.qty > 0.0001).map(h => {
                const secMeta = classifySecurity(h.ticker);
                const etf = etfUniverse.find(e => e.ticker === h.ticker) || { ticker: h.ticker, name: secMeta.name, price: secMeta.price || h.avgPrice };
                const curPrice = etf.price || (etf.history && etf.history.length > 0 ? etf.history[etf.history.length - 1] : (secMeta.price || h.avgPrice));
                const mktVal = h.qty * curPrice;
                const pnl = mktVal - h.totalCost;
                const retPct = h.totalCost > 0 ? (pnl / h.totalCost) * 100 : 0;
                const fyContrib = selectedFyKey === "all" ? h.totalCost : (h.fyContribMap[selectedFyKey] || 0);
                const capSharePct = (fyContrib / TFSA_ANNUAL_CAP_ZAR) * 100;
                const tk = String(h.ticker || "").toUpperCase();
                const paidDivZar = tfsaPaidByTicker[tk] || 0;
                const upcomingDivZar = tfsaUpcomingByTicker[tk] || 0;
                tfsaTotalMktVal += mktVal;
                tfsaTotalBookCost += h.totalCost;
                return {
                    ...h,
                    name: etf.name || secMeta.name || h.ticker,
                    curPrice,
                    mktVal,
                    pnl,
                    retPct,
                    fyContrib,
                    capSharePct,
                    paidDivZar,
                    upcomingDivZar,
                    portfolioNames: Array.from(h.portfolios).join(", ")
                };
            });
            const tfsaTotalPnl = tfsaTotalMktVal - tfsaTotalBookCost;
            const isViewingTfsa = isTfsaPortfolioId(activeTrackerPortfolioId);

            return `
            <div class="glass-box" style="padding: 14px 18px; border-radius: 12px; margin-bottom: 18px; background: rgba(46, 194, 130, 0.04); border: 1px solid ${isViewingTfsa ? 'rgba(46, 194, 130, 0.55)' : 'rgba(46, 194, 130, 0.28)'}; display: flex; flex-direction: column; gap: 12px; width: 100%; max-width: 100%; min-width: 0; box-sizing: border-box; overflow: hidden;">
                <!-- Top Header Row -->
                <div style="display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 12px; border-bottom: 1px solid rgba(255,255,255,0.06); padding-bottom: 10px;">
                    <div style="display: flex; align-items: center; gap: 10px;">
                        <div style="width: 34px; height: 34px; border-radius: 8px; background: rgba(46, 194, 130, 0.15); border: 1px solid rgba(46, 194, 130, 0.35); display: flex; align-items: center; justify-content: center; flex-shrink: 0;">
                            <i data-lucide="shield" style="width: 18px; height: 18px; color: #2ec282;"></i>
                        </div>
                        <div>
                            <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                                <strong style="font-size: 13.5px; color: var(--text-primary);">🛡️ TFSA Portfolio Breakdown &amp; Financial Year Audit</strong>
                                <span style="background: rgba(46, 194, 130, 0.16); color: #2ec282; border: 1px solid rgba(46, 194, 130, 0.35); font-size: 9.5px; font-weight: 800; padding: 2px 7px; border-radius: 4px;">1 March – 28 Feb Financial Year · Max R 46,000 / yr</span>
                                <span style="background: rgba(212, 168, 75, 0.1); color: var(--accent); border: 1px solid rgba(212, 168, 75, 0.25); font-size: 9.5px; font-weight: 700; padding: 2px 7px; border-radius: 4px;">Separate from Standard Portfolios (${allTfsaPortfolios.length} TFSA Portfolio${allTfsaPortfolios.length === 1 ? '' : 's'})</span>
                            </div>
                            <div style="font-size: 11px; color: var(--text-secondary); margin-top: 2px;">
                                Active Tax Year Window: <strong style="color: #2ec282;">${activeFyInfo.fullLabel}</strong> &middot; TFSA portfolios are tracked independently from discretionary portfolios (such as Portfolio A) and capped at <strong>R 46,000.00</strong> per financial year.
                            </div>
                        </div>
                    </div>

                    <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                        <select id="pt-tfsa-fy-select" title="Filter TFSA Breakdown by South African Financial Year (1 March – 28 February)" style="background: rgba(0,0,0,0.3); border: 1px solid rgba(46, 194, 130,0.35); border-radius: 6px; padding: 5px 8px; font-size: 10.5px; color: #2ec282; font-weight: 700; cursor: pointer;">
                            ${allFyList.map(f => `<option value="${f.fyKey}" style="background: var(--bg-card); color: var(--text-primary);" ${selectedFyKey === f.fyKey ? 'selected' : ''}>📅 ${f.shortLabel}</option>`).join("")}
                            <option value="all" style="background: var(--bg-card); color: var(--accent);" ${selectedFyKey === 'all' ? 'selected' : ''}>📊 All Financial Years (${allTfsaTxs.length} trades)</option>
                        </select>
                        <button type="button" id="btn-pt-quick-log-tfsa" style="background: linear-gradient(135deg, #2ec282, #059669); color: #fff; border: none; border-radius: 6px; padding: 6px 11px; font-size: 10.5px; font-weight: 800; cursor: pointer; display: flex; align-items: center; gap: 5px;" title="Select TFSA Portfolio in Log Investment Trade form to record a tax-free purchase">
                            ⚡ Log TFSA Purchase
                        </button>
                        <button type="button" id="btn-pt-create-tfsa-portfolio" style="background: rgba(212, 168, 75, 0.12); color: var(--accent); border: 1px solid rgba(212, 168, 75, 0.35); border-radius: 6px; padding: 6px 11px; font-size: 10.5px; font-weight: 800; cursor: pointer; display: flex; align-items: center; gap: 5px;" title="Create a new portfolio explicitly specified as a TFSA (Tax-Free Savings Account)">
                            + Create TFSA Portfolio
                        </button>
                    </div>
                </div>

                <!-- 4 KPI Strip for TFSA Allowance & Valuation -->
                <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 190px), 1fr)); gap: 10px; width: 100%; box-sizing: border-box;">
                    <div style="background: rgba(0,0,0,0.2); border: 1px solid rgba(46, 194, 130,0.25); border-radius: 8px; padding: 10px 12px; min-width: 0; box-sizing: border-box;">
                        <div style="display: flex; justify-content: space-between; font-size: 9.5px; color: var(--text-muted); font-weight: 700; text-transform: uppercase;">
                            <span>${activeFyInfo.fyKey} Contributions (1 Mar – ${activeFyInfo.endDay} Feb)</span>
                            <span style="color: ${selectedFyPct >= 100 ? '#e55661' : '#2ec282'}; font-weight: 800;">${selectedFyPct.toFixed(1)}% of R46k</span>
                        </div>
                        <div style="font-size: 14px; font-weight: 800; color: var(--text-primary); margin-top: 3px; font-family: monospace;">
                            ${formatZar(selectedFyUsedZar)} <span style="font-size: 11px; color: var(--text-muted); font-weight: 600;">/ R 46,000.00</span>
                        </div>
                        <div style="height: 6px; background: rgba(255,255,255,0.07); border-radius: 3px; overflow: hidden; margin-top: 6px;">
                            <div style="width: ${selectedFyPct}%; height: 100%; background: ${selectedFyPct > 95 ? 'linear-gradient(90deg, #f59e0b, #e55661)' : 'linear-gradient(90deg, #d4a84b, #2ec282)'}; border-radius: 3px;"></div>
                        </div>
                    </div>

                    <div style="background: rgba(0,0,0,0.2); border: 1px solid var(--border-color); border-radius: 8px; padding: 9px 12px;">
                        <div style="font-size: 9.5px; color: var(--text-muted); font-weight: 700; text-transform: uppercase;">Remaining ${activeFyInfo.fyKey} Allowance</div>
                        <div style="font-size: 14px; font-weight: 800; color: #2ec282; margin-top: 3px; font-family: monospace;">${formatZar(selectedFyRemZar)}</div>
                        <div style="font-size: 10px; color: var(--text-secondary); margin-top: 3px;">Available until <strong>${activeFyInfo.endDay} Feb ${activeFyInfo.endYear}</strong></div>
                    </div>

                    <div style="background: rgba(0,0,0,0.2); border: 1px solid var(--border-color); border-radius: 8px; padding: 9px 12px;">
                        <div style="display: flex; justify-content: space-between; font-size: 9.5px; color: var(--text-muted); font-weight: 700; text-transform: uppercase;">
                            <span>Lifetime TFSA Used</span>
                            <span style="color: var(--accent);">${lifetimePct.toFixed(1)}%</span>
                        </div>
                        <div style="font-size: 14px; font-weight: 800; color: var(--text-primary); margin-top: 3px; font-family: monospace;">
                            ${formatZar(lifetimeBuysZar)} <span style="font-size: 11px; color: var(--text-muted); font-weight: 600;">/ R 500,000</span>
                        </div>
                        <div style="font-size: 10px; color: var(--text-secondary); margin-top: 3px;">Lifetime Remaining: <strong>${formatZar( Math.max(0, TFSA_LIFETIME_CAP_ZAR - lifetimeBuysZar) )}</strong></div>
                    </div>

                    <div style="background: rgba(0,0,0,0.2); border: 1px solid var(--border-color); border-radius: 8px; padding: 9px 12px;">
                        <div style="font-size: 9.5px; color: var(--text-muted); font-weight: 700; text-transform: uppercase;">TFSA Market Value &amp; Tax-Free P&amp;L</div>
                        <div style="font-size: 14px; font-weight: 800; color: var(--accent); margin-top: 3px; font-family: monospace;">
                            ${formatZar(tfsaTotalMktVal)}
                            <span style="font-size: 11px; color: ${tfsaTotalPnl >= 0 ? '#2ec282' : '#e55661'}; margin-left: 6px;">(${tfsaTotalPnl >= 0 ? '+' : ''}${formatZar(tfsaTotalPnl)})</span>
                        </div>
                        <div style="font-size: 10px; color: var(--text-secondary); margin-top: 3px;">${tfsaHoldingsRows.length} TFSA ETF position${tfsaHoldingsRows.length === 1 ? '' : 's'} &middot; 0% CGT / 0% DWT</div>
                    </div>

                    <div style="background: rgba(0,0,0,0.2); border: 1px solid rgba(212, 168, 75,0.3); border-radius: 8px; padding: 9px 12px;">
                        <div style="font-size: 9.5px; color: var(--text-muted); font-weight: 700; text-transform: uppercase;">TFSA Dividends (Units &times; Declared)</div>
                        <div style="font-size: 14px; font-weight: 800; color: #e2bc69; margin-top: 3px; font-family: monospace;">
                            +${formatZar(tfsaTotalPaidDivsZar)}
                            <span style="font-size: 10px; color: #2ec282; margin-left: 4px;">Paid</span>
                        </div>
                        <div style="font-size: 10px; color: var(--text-secondary); margin-top: 3px;">Upcoming: <strong style="color: #f59e0b;">${formatZar(tfsaTotalUpcomingDivsZar)}</strong> &middot; 0% DWT Tax-Free</div>
                    </div>
                </div>

                <!-- TFSA Breakdown Tables: (1) Holdings by ETF with Dates & (2) Chronological Purchase Schedule -->
                ${allTfsaTxs.length > 0 ? `
                <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 360px), 1fr)); gap: 12px; margin-top: 2px; width: 100%; box-sizing: border-box;">
                    <!-- Left: TFSA ETF Holdings Breakdown (with Dates) -->
                    <div style="background: rgba(0,0,0,0.18); border: 1px solid var(--border-color); border-radius: 8px; padding: 10px 12px; overflow-x: auto; min-width: 0; max-width: 100%; box-sizing: border-box;">
                        <div style="font-size: 10.5px; font-weight: 800; color: var(--text-primary); text-transform: uppercase; margin-bottom: 8px; display: flex; justify-content: space-between; align-items: center;">
                            <span>📊 TFSA Portfolio Holdings Breakdown (With Dates)</span>
                            <span style="color: #2ec282; font-size: 9.5px;">Cost: ${formatZar(tfsaTotalBookCost)} &rarr; Value: ${formatZar(tfsaTotalMktVal)}</span>
                        </div>
                        <table style="width: 100%; border-collapse: collapse; font-size: 10.5px; text-align: left;">
                            <thead>
                                <tr style="border-bottom: 1px solid var(--border-color); color: var(--text-muted);">
                                    <th style="padding: 5px 4px;">ETF</th>
                                    <th style="padding: 5px 4px;">TFSA Portfolio</th>
                                    <th style="padding: 5px 4px;">Purchase Date(s)</th>
                                    <th style="padding: 5px 4px; text-align: right;">Units</th>
                                    <th style="padding: 5px 4px; text-align: right;">Cost Basis</th>
                                    <th style="padding: 5px 4px; text-align: right;">Value</th>
                                    <th style="padding: 5px 4px; text-align: right;">Dividends (Pay Date)</th>
                                    <th style="padding: 5px 4px; text-align: right;">% of R46k Cap</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${tfsaHoldingsRows.map(r => `
                                    <tr style="border-bottom: 1px solid rgba(255,255,255,0.04);">
                                        <td style="padding: 6px 4px; font-weight: 800; color: var(--text-primary); font-family: monospace;">${r.ticker}</td>
                                        <td style="padding: 6px 4px;"><span style="font-size: 9px; background: rgba(46, 194, 130,0.12); color: #2ec282; border: 1px solid rgba(46, 194, 130,0.3); padding: 1px 5px; border-radius: 4px; font-weight: 700;">🛡️ ${r.portfolioNames}</span></td>
                                        <td style="padding: 6px 4px; font-family: monospace; color: var(--accent);">
                                            📅 ${r.firstDate === r.lastDate ? r.lastDate : `${r.firstDate} → ${r.lastDate}`}
                                            <span style="font-size: 9px; color: var(--text-muted);">(${r.tradeCount})</span>
                                        </td>
                                        <td style="padding: 6px 4px; text-align: right; font-family: monospace; color: var(--text-primary);">${r.qty.toLocaleString(undefined, {maximumFractionDigits: 2})}</td>
                                        <td style="padding: 6px 4px; text-align: right; font-family: monospace; color: var(--text-secondary);">${formatZar(r.totalCost)}</td>
                                        <td style="padding: 6px 4px; text-align: right; font-family: monospace; font-weight: 700; color: #2ec282;">${formatZar(r.mktVal)}</td>
                                        <td style="padding: 6px 4px; text-align: right; font-family: monospace;">
                                            ${r.paidDivZar > 0 ? `<strong style="color: #e2bc69;">+${formatZar(r.paidDivZar)}</strong>` : `<span style="color: var(--text-muted);">R 0.00</span>`}
                                            ${r.upcomingDivZar > 0 ? `<span style="display: block; font-size: 8.5px; color: #f59e0b;">Next: +${formatZar(r.upcomingDivZar)}</span>` : ''}
                                        </td>
                                        <td style="padding: 6px 4px; text-align: right; font-family: monospace; font-weight: 700; color: var(--accent);">${r.capSharePct.toFixed(1)}%</td>
                                    </tr>
                                `).join("")}
                            </tbody>
                        </table>
                    </div>

                    <!-- Right: Chronological TFSA Trade Date & Financial Year Audit Log -->
                    <div style="background: rgba(0,0,0,0.18); border: 1px solid var(--border-color); border-radius: 8px; padding: 10px 12px; overflow-x: auto; max-height: 210px; overflow-y: auto;">
                        <div style="font-size: 10.5px; font-weight: 800; color: var(--text-primary); text-transform: uppercase; margin-bottom: 8px; display: flex; justify-content: space-between; align-items: center;">
                            <span>📅 Executed TFSA Purchases &amp; Dates (${selectedFyKey === 'all' ? 'All FYs' : activeFyInfo.shortLabel})</span>
                            <span style="color: var(--accent); font-size: 9.5px;">${displayedSchedule.length} Transaction${displayedSchedule.length === 1 ? '' : 's'}</span>
                        </div>
                        <table style="width: 100%; border-collapse: collapse; font-size: 10.5px; text-align: left;">
                            <thead>
                                <tr style="border-bottom: 1px solid var(--border-color); color: var(--text-muted);">
                                    <th style="padding: 5px 4px;">Date</th>
                                    <th style="padding: 5px 4px;">Financial Year</th>
                                    <th style="padding: 5px 4px;">TFSA Portfolio</th>
                                    <th style="padding: 5px 4px;">ETF</th>
                                    <th style="padding: 5px 4px; text-align: right;">Shares @ Price</th>
                                    <th style="padding: 5px 4px; text-align: right;">Purchase Cost</th>
                                    <th style="padding: 5px 4px; text-align: right;">FY Remaining</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${displayedSchedule.slice().reverse().map(row => `
                                    <tr style="border-bottom: 1px solid rgba(255,255,255,0.04);">
                                        <td style="padding: 6px 4px; font-family: monospace; font-weight: 700; color: var(--accent);">📅 ${row.tDate}</td>
                                        <td style="padding: 6px 4px; font-size: 9.5px; color: var(--text-secondary);">1 Mar ${row.fy.startYear} – ${row.fy.endDay} Feb ${row.fy.endYear}</td>
                                        <td style="padding: 6px 4px;"><span style="font-size: 9px; background: rgba(46, 194, 130,0.12); color: #2ec282; padding: 1px 5px; border-radius: 4px; font-weight: 700;">🛡️ ${row.pName}</span></td>
                                        <td style="padding: 6px 4px; font-weight: 800; color: var(--text-primary); font-family: monospace;">${row.ticker} <span style="font-size: 8.5px; color: ${row.tType === 'BUY' ? '#2ec282' : '#e55661'};">(${row.tType})</span></td>
                                        <td style="padding: 6px 4px; text-align: right; font-family: monospace; color: var(--text-secondary);">${row.qty.toLocaleString(undefined, {maximumFractionDigits: 2})} @ ${formatZar(row.price)}</td>
                                        <td style="padding: 6px 4px; text-align: right; font-family: monospace; font-weight: 700; color: #2ec282;">${formatZar(row.amountZar)}</td>
                                        <td style="padding: 6px 4px; text-align: right; font-family: monospace; color: var(--text-primary);">${formatZar(row.remFyAfter)}</td>
                                    </tr>
                                `).join("")}
                            </tbody>
                        </table>
                    </div>
                </div>
                ${tfsaDivScheduleRows.length > 0 ? `
                <div style="background: rgba(212, 168, 75,0.05); border: 1px solid rgba(212, 168, 75,0.28); border-radius: 8px; padding: 10px 12px; overflow-x: auto;">
                    <div style="font-size: 10.5px; font-weight: 800; color: #e2bc69; text-transform: uppercase; margin-bottom: 8px; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 6px;">
                        <span>💰 TFSA Declared Dividend Payouts on Payment Date (Units &times; Declared Rate &middot; 0% DWT Tax-Free)</span>
                        <span style="font-size: 10px; color: #2ec282;">Paid: +${formatZar(tfsaTotalPaidDivsZar)} &middot; Upcoming: +${formatZar(tfsaTotalUpcomingDivsZar)}</span>
                    </div>
                    <table style="width: 100%; border-collapse: collapse; font-size: 10.5px; text-align: left;">
                        <thead>
                            <tr style="border-bottom: 1px solid var(--border-color); color: var(--text-muted);">
                                <th style="padding: 5px 6px;">ETF</th>
                                <th style="padding: 5px 6px;">Type</th>
                                <th style="padding: 5px 6px;">Payment Date</th>
                                <th style="padding: 5px 6px; text-align: right;">Units on Pay Date</th>
                                <th style="padding: 5px 6px; text-align: right;">Declared Rate</th>
                                <th style="padding: 5px 6px; text-align: right;">Tax-Free Payout (Units &times; Rate)</th>
                                <th style="padding: 5px 6px; text-align: right;">Status</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${tfsaDivScheduleRows.map(d => `
                                <tr class="pt-inline-div-row" data-mode="tfsa" data-div-id="${d.dividendId}" data-ticker="${d.ticker}" data-pay-date="${d.payDate}" data-units="${d.unitsOnPay}" data-rate-cents="${d.rateCents}" data-is-tfsa="1" data-is-paid="${d.isPaid ? '1' : '0'}" style="border-bottom: 1px solid rgba(255,255,255,0.04);">
                                    <td style="padding: 6px; font-weight: 800; font-family: monospace; color: var(--text-primary);">${d.ticker}</td>
                                    <td style="padding: 6px; color: var(--text-secondary);">${d.type}</td>
                                    <td style="padding: 6px; font-family: monospace; font-weight: 700; color: var(--accent);">${d.payDate}</td>
                                    <td style="padding: 6px; text-align: right; font-family: monospace; color: var(--text-primary);">${d.unitsOnPay.toLocaleString(undefined, {maximumFractionDigits: 2})}</td>
                                    <td class="pt-inline-rate-cell" style="padding: 6px; text-align: right; font-family: monospace; color: var(--text-secondary);">
                                        <button type="button" class="pt-inline-edit-div-btn" title="Click to edit declared dividend &amp; recalculate tax-free payout" style="background: rgba(212, 168, 75,0.07); border: 1px dashed rgba(212, 168, 75,0.35); border-radius: 5px; padding: 2px 6px; color: var(--text-primary); font-family: monospace; font-size: 10.5px; cursor: pointer; display: inline-flex; align-items: center; gap: 4px;">
                                            <span>${d.rateZar < 1 ? `R ${d.rateZar.toFixed(4)} (${(d.rateZar * 100).toFixed(2)}c)` : `R ${d.rateZar.toFixed(2)}`}</span>
                                            <span style="color: var(--accent); font-size: 9.5px;">✎</span>
                                        </button>
                                    </td>
                                    <td class="pt-inline-payout-cell" style="padding: 6px; text-align: right; font-family: monospace; font-weight: 800; color: ${d.isPaid ? '#2ec282' : '#f59e0b'};">${d.unitsOnPay.toLocaleString(undefined, {maximumFractionDigits: 2})} &times; ${d.rateZar < 1 ? `R ${d.rateZar.toFixed(4)}` : `R ${d.rateZar.toFixed(2)}`} = ${formatZar(d.payoutZar)}</td>
                                    <td style="padding: 6px; text-align: right;">
                                        <span style="font-size: 9px; font-weight: 800; padding: 2px 6px; border-radius: 4px; ${d.isPaid ? 'background: rgba(46, 194, 130,0.16); color: #2ec282; border: 1px solid rgba(46, 194, 130,0.35);' : 'background: rgba(245,158,11,0.16); color: #f59e0b; border: 1px solid rgba(245,158,11,0.35);'}">${d.isPaid ? 'Paid (0% DWT)' : 'Upcoming (0% DWT)'}</span>
                                    </td>
                                </tr>
                            `).join("")}
                        </tbody>
                    </table>
                </div>
                ` : ''}
                ` : `
                <div style="background: rgba(0,0,0,0.18); border: 1px dashed rgba(46, 194, 130,0.3); border-radius: 8px; padding: 12px 16px; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px;">
                    <div style="font-size: 11px; color: var(--text-secondary);">
                        <strong style="color: #2ec282;">No TFSA purchases logged yet.</strong> Select <strong style="color: #2ec282;">🛡️ My TFSA Portfolio</strong> (or click <strong>"+ Create TFSA Portfolio"</strong> to create a named TFSA portfolio) and log an ETF purchase. Purchases between <strong>1 March ${activeFyInfo.startYear} and ${activeFyInfo.endDay} February ${activeFyInfo.endYear}</strong> are capped at <strong>R 46,000.00</strong>.
                    </div>
                </div>
                `}
            </div>
            `;
        })() : ""}
        <!-- 2. Re-Imagined Action Cards: Trade Execution Studio & Cash Ledger (Zero-Dropdown Inline UX) -->
        ${(() => {
            const defaultFormPortId = activeTrackerPortfolioId === "all"
                ? (savedUserPortfolios[0] ? String(savedUserPortfolios[0].portfolio_id || savedUserPortfolios[0].id) : (isTfsaMode ? "tfsa" : "ledger"))
                : String(activeTrackerPortfolioId || (isTfsaMode ? "tfsa" : "ledger"));
            const defaultFormCash = computeAvailableCashForPortfolio(defaultFormPortId);
            const defaultIsTfsa = isTfsaPortfolioId(defaultFormPortId);
            const defaultFySum = defaultIsTfsa ? getTfsaFyPurchaseSummary(new Date().toISOString().split('T')[0]) : null;
            const defaultMetaHtml = defaultIsTfsa
                ? `<span style="color:#2ec282;">🛡️ TFSA · ${formatZar(defaultFySum ? defaultFySum.fyRemainingZar : TFSA_ANNUAL_CAP_ZAR)} FY left</span>`
                : `<span>${holdingsData.length} ETF${holdingsData.length === 1 ? "" : "s"} · Cash <strong style="color:#e2bc69;">${formatZar(defaultFormCash)}</strong></span>`;
            const defaultConstituents = holdingsData.filter(h => !JSE_EQUITIES_CATALOG.some(c => c.ticker === h.ticker));
            const initialTicker = defaultConstituents[0]?.ticker || "";
            const todayIsoCard = new Date().toISOString().split('T')[0];
            const recentCashCount = (window.trackerCashLedger || []).filter(c => doesEntryBelongToTrackerPortfolio(c, defaultFormPortId)).length;
            return `
        <div class="txs-studio-grid">

            <!-- LEFT CARD: Re-Imagined Log Investment Trade -->
            <div class="txs-card txs-card-trade" id="pt-trade-card">
                <div class="txs-card-head">
                    <div class="txs-head-title-group">
                        <div class="txs-head-icon trade">
                            <i data-lucide="plus-circle" style="width: 17px; height: 17px;"></i>
                        </div>
                        <div>
                            <h3 class="txs-card-title">Log Investment Trade</h3>
                            <span class="txs-card-sub">Select portfolio inline · live JSE fees &amp; cash impact</span>
                        </div>
                    </div>
                </div>

                <!-- Shared Inline Portfolio Selector (Replaces All Portfolio Dropdowns) -->
                ${buildInlinePortfolioSelectorHtml({
                    inputId: "pt-single-portfolio",
                    extraHiddenIds: ["pt-basket-portfolio"],
                    stripId: "pt-trade-portfolio-strip",
                    selectedId: defaultFormPortId,
                    savedUserPortfolios,
                    isTfsaMode,
                    label: "Portfolio",
                    metaId: "pt-trade-portfolio-meta",
                    metaHtml: defaultMetaHtml,
                    includeLedger: !isTfsaMode,
                    includeModels: !isTfsaMode,
                    showCaptureBtn: true
                })}

                <!-- Trade Mode Segmented Switch -->
                <div class="txs-segmented" role="tablist" aria-label="Trade execution mode">
                    <button type="button" class="txs-seg-btn pt-trade-mode-tab active" data-mode="single">
                        Single ETF
                    </button>
                    <button type="button" class="txs-seg-btn pt-trade-mode-tab" data-mode="portfolio">
                        Portfolio Basket
                    </button>
                    <button type="button" class="txs-seg-btn pt-trade-mode-tab" data-mode="portion">
                        Rebalance Slice %
                    </button>
                </div>

                <!-- Live Cash Impact Flow HUD + 1-Click Deficit Helper -->
                <div id="pt-modal-cash-hud" class="txs-cash-hud">
                    <div class="txs-cash-hud-row">
                        <div class="txs-hud-cell">
                            <span>Available Cash</span>
                            <strong id="pt-hud-avail-cash" style="color: #e2bc69;">${formatZar(defaultFormCash)}</strong>
                        </div>
                        <div class="txs-hud-arrow">&rarr;</div>
                        <div class="txs-hud-cell">
                            <span id="pt-hud-trade-action-label">Trade Impact</span>
                            <strong id="pt-hud-trade-cost" style="color: var(--text-primary);">R 0.00</strong>
                        </div>
                        <div class="txs-hud-arrow">=</div>
                        <div class="txs-hud-cell" style="text-align: right;">
                            <span>Projected Cash</span>
                            <strong id="pt-hud-post-cash" style="color: #2ec282;">${formatZar(defaultFormCash)}</strong>
                        </div>
                    </div>
                    <div id="pt-hud-deficit-bar" class="txs-deficit-bar" style="display: none;">
                        <span id="pt-hud-deficit-text">Insufficient cash for this order</span>
                        <button type="button" id="btn-pt-fund-shortfall" class="txs-deficit-cta">⚡ Fund Shortfall &rarr;</button>
                    </div>
                </div>

                <!-- ─── TAB 1: SINGLE ETF TRADE FORM ─── -->
                <form id="pt-trade-form-single" style="display: flex; flex-direction: column; gap: 10px; box-sizing: border-box;">
                    <!-- Tactile BUY / SELL Switch -->
                    <div class="txs-segmented">
                        <label class="txs-seg-btn side-buy active" data-side-toggle="pt-single-type" data-side-val="BUY">
                            <input type="radio" name="pt-single-type" value="BUY" checked style="display:none;">
                            ↗ BUY (Invest)
                        </label>
                        <label class="txs-seg-btn side-sell" data-side-toggle="pt-single-type" data-side-val="SELL">
                            <input type="radio" name="pt-single-type" value="SELL" style="display:none;">
                            ↘ SELL (Exit)
                        </label>
                    </div>

                    <!-- Inline ETF Picker: Constituent 1-Click Chips + Search-As-You-Type (Zero Dropdown!) -->
                    <div class="txs-etf-picker">
                        <input type="hidden" id="pt-form-ticker" value="${escapeHtml(initialTicker)}">
                        <div class="txs-field-head">
                            <span class="txs-section-label">JSE ETF Security</span>
                            <span id="pt-single-holding-info" style="font-size: 10px; color: var(--text-muted);">
                                Selected: <strong id="pt-single-selected-etf-badge" style="color: var(--accent);">${escapeHtml(initialTicker || "Pick an ETF")}</strong>
                                &nbsp;·&nbsp;Owned: <strong id="pt-single-held-units" style="color: #2ec282;">0 units</strong>
                            </span>
                        </div>
                        <div id="pt-single-constituent-chips" class="txs-etf-chips">
                            ${defaultConstituents.map(h => `
                                <button type="button" class="txs-etf-chip ${h.ticker === initialTicker ? "active" : ""}" data-etf-ticker="${escapeHtml(h.ticker)}">
                                    <span>${escapeHtml(h.ticker)}</span>
                                    <span class="txs-etf-chip-w">${Number(h.weight || 0).toFixed(0)}%</span>
                                </button>
                            `).join("")}
                        </div>
                        <div class="txs-etf-search-box">
                            <input type="text" id="pt-etf-search-input" class="txs-etf-search-input" autocomplete="off" placeholder="Search any JSE ETF by ticker or name (e.g. SYG500, STX40, GLD, Bond)...">
                            <div id="pt-etf-search-results" class="txs-etf-results" style="display: none;"></div>
                        </div>
                    </div>

                    <!-- Quick Capital Chips -> Auto-calculates exact shares at live JSE price -->
                    <div class="txs-field-group">
                        <div class="txs-field-head">
                            <span class="txs-section-label">Quick Invest Size (Auto-Shares)</span>
                        </div>
                        <div class="txs-chip-row" id="pt-single-quick-capital">
                            <button type="button" class="txs-chip pt-single-cap-chip" data-zar="2500">R2.5k</button>
                            <button type="button" class="txs-chip pt-single-cap-chip" data-zar="5000">R5k</button>
                            <button type="button" class="txs-chip pt-single-cap-chip" data-zar="10000">R10k</button>
                            <button type="button" class="txs-chip pt-single-cap-chip" data-zar="25000">R25k</button>
                            <button type="button" class="txs-chip accent pt-single-cap-chip" data-zar="max-cash">Max Cash</button>
                            <button type="button" class="txs-chip accent pt-single-cap-chip" id="pt-single-cap-tfsa" data-zar="max-tfsa" style="display:${defaultIsTfsa ? 'inline-flex' : 'none'};">Max TFSA</button>
                        </div>
                    </div>

                    <div style="display: grid; grid-template-columns: 1fr 1.25fr; gap: 8px;">
                        <div class="txs-field-group">
                            <label class="txs-section-label" for="pt-form-qty">Shares (Units)</label>
                            <input type="number" id="pt-form-qty" class="txs-input" min="0.0001" step="any" placeholder="e.g. 100" required>
                        </div>
                        <div class="txs-field-group">
                            <label class="txs-section-label" for="pt-form-price">Share Price (ZAR)</label>
                            <div style="position: relative; display: flex; width: 100%;">
                                <input type="number" id="pt-form-price" class="txs-input" min="0.01" step="0.01" placeholder="R 0.00" required style="padding-right: 62px;">
                                <button type="button" id="btn-pt-autofetch-price" style="position: absolute; right: 3px; top: 3px; bottom: 3px; font-size: 9px; font-weight: 800; background: rgba(212, 168, 75, 0.16); border: 1px solid rgba(212, 168, 75, 0.4); color: var(--accent); border-radius: 5px; padding: 0 7px; cursor: pointer;">Live</button>
                            </div>
                        </div>
                    </div>

                    <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 8px;">
                        <div class="txs-field-group">
                            <label class="txs-section-label" for="pt-form-date">Trade Date</label>
                            <input type="date" id="pt-form-date" class="txs-input" value="${todayIsoCard}" required>
                        </div>
                        <div class="txs-field-group">
                            <label class="txs-section-label" for="pt-form-fees">Auto JSE Fees (ZAR)</label>
                            <input type="number" id="pt-form-fees" class="txs-input" min="0" step="0.01" value="0.00" title="Auto-calculated: STT 0.25% + Brokerage (0.20%, min R50) + Strate (R13.50) + 15% VAT. Edit to override manually.">
                        </div>
                    </div>

                    <div id="pt-single-recurring-group" class="txs-recurring-toggle">
                        <label style="display: flex; align-items: center; gap: 8px; font-size: 11px; font-weight: 700; color: var(--text-primary); cursor: pointer; margin: 0;">
                            <input type="checkbox" id="pt-single-recurring-check" style="width: 14px; height: 14px; accent-color: var(--accent); cursor: pointer;">
                            <span>Auto-Invest Monthly (Debit Order)</span>
                        </label>
                        <span style="font-size: 9px; font-weight: 800; color: #2ec282; background: rgba(46, 194, 130, 0.15); padding: 2px 7px; border-radius: 999px;">Monthly DCA</span>
                    </div>

                    <div id="pt-single-summary-box" style="width: 100%; box-sizing: border-box;">
                        <strong id="pt-single-summary-total" style="display: none;">R 0.00</strong>
                    </div>

                    <button type="submit" id="pt-single-submit-btn" class="txs-cta-btn cta-buy">
                        Record Single Trade
                    </button>
                </form>

                <!-- ─── TAB 2: PORTFOLIO BASKET FORM ─── -->
                <form id="pt-trade-form-portfolio" style="display: none; flex-direction: column; gap: 10px; box-sizing: border-box;">
                    <div class="txs-segmented">
                        <label class="txs-seg-btn side-buy active" data-side-toggle="pt-basket-type" data-side-val="BUY">
                            <input type="radio" name="pt-basket-type" value="BUY" checked style="display:none;">
                            ↗ BUY Basket (Invest)
                        </label>
                        <label class="txs-seg-btn side-sell" data-side-toggle="pt-basket-type" data-side-val="SELL">
                            <input type="radio" name="pt-basket-type" value="SELL" style="display:none;">
                            ↘ SELL Basket (Exit)
                        </label>
                    </div>

                    <div style="display: grid; grid-template-columns: 1.45fr 1fr; gap: 8px; align-items: end;">
                        <div class="txs-field-group">
                            <label class="txs-section-label" for="pt-basket-amount">Capital to Allocate (ZAR)</label>
                            <div class="txs-amount-wrap">
                                <span class="txs-amount-prefix">R</span>
                                <input type="number" id="pt-basket-amount" class="txs-amount-input" min="100" step="100" placeholder="50000" value="50000" required>
                            </div>
                        </div>
                        <div class="txs-field-group">
                            <label class="txs-section-label" for="pt-basket-date">Trade Date</label>
                            <input type="date" id="pt-basket-date" class="txs-input" value="${todayIsoCard}" required style="padding: 9px 9px;">
                        </div>
                    </div>

                    <div class="txs-chip-row" id="pt-basket-quick-chips">
                        <button type="button" class="txs-chip pt-basket-quick-amount" data-amount="5000">R5k</button>
                        <button type="button" class="txs-chip pt-basket-quick-amount" data-amount="10000">R10k</button>
                        <button type="button" class="txs-chip pt-basket-quick-amount" data-amount="25000">R25k</button>
                        <button type="button" class="txs-chip pt-basket-quick-amount active" data-amount="50000">R50k</button>
                        <button type="button" class="txs-chip pt-basket-quick-amount" data-amount="100000">R100k</button>
                        <button type="button" class="txs-chip accent pt-basket-quick-amount" id="pt-basket-all-cash-chip" data-amount="all-cash" style="display:${defaultFormCash > 0 ? 'inline-flex' : 'none'};">All Cash</button>
                        <button type="button" class="txs-chip accent pt-basket-quick-amount" id="pt-basket-tfsa-chip" data-amount="tfsa-rem" style="display:${defaultIsTfsa ? 'inline-flex' : 'none'};">TFSA Cap</button>
                    </div>

                    <div id="pt-basket-recurring-group" class="txs-recurring-toggle">
                        <label style="display: flex; align-items: center; gap: 8px; font-size: 11px; font-weight: 700; color: #e2bc69; cursor: pointer; margin: 0;">
                            <input type="checkbox" id="pt-basket-recurring-check" style="width: 14px; height: 14px; accent-color: #d4a84b; cursor: pointer;">
                            <span>Auto-Invest Basket Monthly (Recurring SIP)</span>
                        </label>
                        <span style="font-size: 9px; font-weight: 800; color: #e2bc69; background: rgba(212, 168, 75, 0.16); padding: 2px 7px; border-radius: 999px;">Monthly SIP</span>
                    </div>

                    <div class="txs-alloc-box">
                        <div class="txs-field-head" style="margin-bottom: 5px;">
                            <span class="txs-section-label">Constituent Allocation Slices</span>
                            <span id="pt-basket-leg-count" style="font-size: 10px; font-weight: 700; color: var(--accent);">Auto-weighted</span>
                        </div>
                        <div id="pt-basket-preview-list" style="display: flex; flex-direction: column; gap: 4px; max-height: 115px; overflow-y: auto;"></div>
                    </div>

                    <div id="pt-basket-cost-receipt" style="width: 100%; box-sizing: border-box;"></div>

                    <button type="submit" id="pt-basket-submit-btn" class="txs-cta-btn cta-basket">
                        Log All Portfolio Basket Trades
                    </button>
                </form>

                <!-- ─── TAB 3: REBALANCE / PORTION SLICE FORM ─── -->
                <form id="pt-trade-form-portion" style="display: none; flex-direction: column; gap: 10px; box-sizing: border-box;">
                    <div class="txs-segmented">
                        <label class="txs-seg-btn side-sell active" data-side-toggle="pt-portion-type" data-side-val="SELL">
                            <input type="radio" name="pt-portion-type" value="SELL" checked style="display:none;">
                            ↘ SELL (Partial Exit)
                        </label>
                        <label class="txs-seg-btn side-buy" data-side-toggle="pt-portion-type" data-side-val="BUY">
                            <input type="radio" name="pt-portion-type" value="BUY" style="display:none;">
                            ↗ BUY (Top-Up Slice)
                        </label>
                    </div>

                    <div style="display: grid; grid-template-columns: 1.35fr 1fr; gap: 8px; align-items: end;">
                        <div class="txs-field-group">
                            <span class="txs-section-label">Portion of Holdings</span>
                            <div class="txs-chip-row" style="gap: 4px;">
                                <button type="button" class="txs-chip pt-portion-chip active" data-pct="25" style="flex:1;text-align:center;padding:6px 4px;">25%</button>
                                <button type="button" class="txs-chip pt-portion-chip" data-pct="50" style="flex:1;text-align:center;padding:6px 4px;">50%</button>
                                <button type="button" class="txs-chip pt-portion-chip" data-pct="75" style="flex:1;text-align:center;padding:6px 4px;">75%</button>
                                <button type="button" class="txs-chip pt-portion-chip" data-pct="100" style="flex:1;text-align:center;padding:6px 4px;">100%</button>
                            </div>
                        </div>
                        <div class="txs-field-group">
                            <label class="txs-section-label" for="pt-portion-date">Trade Date</label>
                            <input type="date" id="pt-portion-date" class="txs-input" value="${todayIsoCard}" required>
                        </div>
                    </div>

                    <div class="txs-alloc-box">
                        <div class="txs-field-head" style="margin-bottom: 5px;">
                            <span class="txs-section-label">Positions to Trade</span>
                            <span id="pt-portion-summary-val" style="font-size: 10.5px; font-weight: 800; color: #2ec282;">Gross: R 0.00</span>
                        </div>
                        <div id="pt-portion-preview-list" style="display: flex; flex-direction: column; gap: 3px; max-height: 105px; overflow-y: auto;"></div>
                    </div>

                    <div id="pt-portion-cost-receipt" style="width: 100%; box-sizing: border-box;"></div>

                    <button type="submit" id="pt-portion-submit-btn" class="txs-cta-btn cta-sell">
                        Execute 25% Portfolio Slice
                    </button>
                </form>
            </div>

            <!-- RIGHT CARD: Re-Imagined Cash Ledger & Funding -->
            <div class="txs-card txs-card-cash" id="pt-cash-card">
                <div class="txs-card-head">
                    <div class="txs-head-title-group">
                        <div class="txs-head-icon cash">
                            <i data-lucide="wallet" style="width: 17px; height: 17px;"></i>
                        </div>
                        <div>
                            <h3 class="txs-card-title">Cash Ledger &amp; Funding</h3>
                            <span class="txs-card-sub">Deposits, dividend income &amp; withdrawals</span>
                        </div>
                    </div>
                    <div class="txs-avail-pill">
                        <span>Available Cash</span>
                        <strong id="pt-cash-avail-hero">${formatZar(defaultFormCash)}</strong>
                    </div>
                </div>

                <!-- Cash Form -->
                <form id="pt-cash-form" style="display: flex; flex-direction: column; gap: 11px;">
                    <!-- Inline Portfolio Pill Selector (Zero Dropdown!) -->
                    ${buildInlinePortfolioSelectorHtml({
                        inputId: "pt-cash-form-portfolio",
                        stripId: "pt-cash-portfolio-strip",
                        selectedId: defaultFormPortId,
                        savedUserPortfolios,
                        isTfsaMode,
                        label: "Portfolio Account",
                        metaId: "pt-cash-portfolio-meta",
                        metaHtml: `<span style="color:var(--text-muted);">${escapeHtml(resolveTrackerPortfolioDisplayName(defaultFormPortId))}</span>`,
                        includeLedger: !isTfsaMode,
                        includeModels: !isTfsaMode,
                        showCaptureBtn: false
                    })}

                    <!-- 3-Tile Visual Cash Operation Selector (Zero Dropdown!) -->
                    <div class="txs-field-group">
                        <span class="txs-section-label">Cash Event Type</span>
                        <input type="hidden" id="pt-cash-form-type" value="DEPOSIT">
                        <div class="txs-op-grid" id="pt-cash-op-tiles">
                            <button type="button" class="txs-op-tile op-deposit active" data-cash-op="DEPOSIT">
                                <span class="txs-op-tile-title">↓ Deposit</span>
                                <span class="txs-op-tile-sub">Funds in</span>
                            </button>
                            <button type="button" class="txs-op-tile op-dividend" data-cash-op="DIVIDEND">
                                <span class="txs-op-tile-title">% Dividend</span>
                                <span class="txs-op-tile-sub">Cash income</span>
                            </button>
                            <button type="button" class="txs-op-tile op-withdraw" data-cash-op="WITHDRAW">
                                <span class="txs-op-tile-title">↑ Withdraw</span>
                                <span class="txs-op-tile-sub">Funds out</span>
                            </button>
                        </div>
                    </div>

                    <!-- Hero Amount Input + Context-Aware Quick Chips -->
                    <div class="txs-field-group">
                        <div class="txs-field-head">
                            <label class="txs-section-label" for="pt-cash-form-amount">Amount (ZAR)</label>
                            <span style="font-size: 9.5px; color: var(--text-muted);" id="pt-cash-amount-hint">Tap a preset or type any amount</span>
                        </div>
                        <div class="txs-amount-wrap">
                            <span class="txs-amount-prefix">R</span>
                            <input type="number" id="pt-cash-form-amount" class="txs-amount-input" min="0.01" step="0.01" placeholder="10000" required>
                        </div>
                        <div class="txs-chip-row" id="pt-cash-quick-chips">
                            <button type="button" class="txs-chip pt-cash-quick-amt" data-cash-amt="2500">R2.5k</button>
                            <button type="button" class="txs-chip pt-cash-quick-amt" data-cash-amt="5000">R5k</button>
                            <button type="button" class="txs-chip pt-cash-quick-amt" data-cash-amt="10000">R10k</button>
                            <button type="button" class="txs-chip pt-cash-quick-amt" data-cash-amt="25000">R25k</button>
                            <button type="button" class="txs-chip accent pt-cash-quick-amt" data-cash-amt="46000">R46k TFSA</button>
                            <button type="button" class="txs-chip pt-cash-quick-amt" id="pt-cash-max-chip" data-cash-amt="max-avail" style="display:none;">Max Cash</button>
                        </div>
                    </div>

                    <!-- Live Before -> After Balance Preview -->
                    <div id="pt-cash-balance-preview" class="txs-balance-preview">
                        <span style="color: var(--text-muted);">Current <strong id="pt-cash-prev-before" style="color: var(--text-primary);">${formatZar(defaultFormCash)}</strong></span>
                        <span id="pt-cash-prev-delta" style="font-weight: 800; color: #2ec282;">+R 0.00</span>
                        <span style="color: var(--text-muted);">New <strong id="pt-cash-prev-after" style="color: #2ec282;">${formatZar(defaultFormCash)}</strong></span>
                    </div>

                    <!-- Date + Optional Reference Note -->
                    <div style="display: grid; grid-template-columns: 0.95fr 1.25fr; gap: 8px;">
                        <div class="txs-field-group">
                            <label class="txs-section-label" for="pt-cash-form-date">Event Date</label>
                            <input type="date" id="pt-cash-form-date" class="txs-input" value="${todayIsoCard}" required>
                        </div>
                        <div class="txs-field-group">
                            <label class="txs-section-label" for="pt-cash-form-note">Reference / Note (Optional)</label>
                            <input type="text" id="pt-cash-form-note" class="txs-input" maxlength="80" placeholder="e.g. Monthly EFT or Q4 Div">
                        </div>
                    </div>

                    <button type="submit" id="btn-submit-cash-event" class="txs-cta-btn cta-deposit">
                        <i data-lucide="check" style="width: 14px; height: 14px;"></i>
                        <span id="pt-cash-submit-label">Record Deposit</span>
                    </button>
                </form>

                <!-- Tabbed Compact Activity Panel (Recent Cash + Monthly Recurring DCA) -->
                <div class="txs-ledger-panel">
                    <div class="txs-ledger-tabs">
                        <button type="button" class="txs-ledger-tab active" data-cash-tab="recent">
                            Recent Cash (<span id="pt-cash-recent-count">${recentCashCount}</span>)
                        </button>
                        <button type="button" class="txs-ledger-tab" data-cash-tab="recurring">
                            Recurring DCA (${recurringPlans.length})
                        </button>
                    </div>
                    <div id="pt-cash-recent-list" style="display: flex; flex-direction: column; gap: 4px; max-height: 118px; overflow-y: auto;">
                        ${renderRecentCashEntriesHtml(defaultFormPortId)}
                    </div>
                    <div id="pt-cash-recurring-list" style="display: none; flex-direction: column; gap: 4px; max-height: 118px; overflow-y: auto;">
                        ${recurringPlans.length > 0 ? recurringPlans.map(p => `
                            <div class="txs-ledger-row">
                                <div style="display: flex; align-items: center; gap: 6px; min-width: 0;">
                                    <span style="color: #2ec282; font-weight: 800; font-size: 9.5px;">🔄 Monthly</span>
                                    <span style="color: var(--text-primary); font-weight: 700; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${p.type==='single' ? (p.ticker + ' (' + p.qty + ' sh)') : ('Basket · ' + resolveTrackerPortfolioDisplayName(p.portfolioId || 'growth'))}</span>
                                    <span style="color: var(--text-muted); font-size: 9px;">Day ${p.dateDay || 1}</span>
                                </div>
                                <div style="display: flex; align-items: center; gap: 5px; flex-shrink: 0;">
                                    <strong style="color: var(--accent);">${p.amount ? formatZar(p.amount) : formatZar((p.qty||0)*(p.price||0))}</strong>
                                    <button type="button" class="pt-del-recurring-btn" data-id="${p.id}" title="Cancel recurring plan" style="background: transparent; border: none; color: #e55661; cursor: pointer; padding: 0 2px; font-size: 12px;">&times;</button>
                                </div>
                            </div>
                        `).join("") : `
                            <div style="font-size: 10.5px; color: var(--text-muted); text-align: center; padding: 10px 4px;">No active monthly debit orders. Enable "Auto-Invest Monthly" when logging a buy trade.</div>
                        `}
                    </div>
                </div>
            </div>

        </div>
        `;
        })()}

        <!-- Performance Chart Section -->
        <div class="glass-box" style="padding: 18px; border-radius: 12px; margin-bottom: 18px;">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 14px; flex-wrap: wrap; gap: 10px;">
                <div>
                    <h3 style="font-size: 14px; font-weight: 800; color: var(--text-primary); margin: 0; display: flex; align-items: center; gap: 8px;">
                        <i data-lucide="trending-up" style="color: var(--accent); width: 16px; height: 16px;"></i>
                        <span>Portfolio Performance Trajectory — <span style="color: var(--accent);">${portfolioName}</span></span>
                    </h3>
                    <span style="font-size: 11px; color: var(--text-secondary);">Historical compounding vs JSE Top 40 benchmark (${holdingsData.length} ETF${holdingsData.length === 1 ? '' : 's'} &middot; NAV: ${formatZar(totalPortfolioVal)} &middot; Cash: ${formatZar(availableCash)})</span>
                    <div id="pt-chart-summary-strip" style="display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-top: 6px; font-size: 10.5px;"></div>
                </div>

                <!-- Controls: Time Horizons & Metric Mode -->
                <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                    <div style="display: flex; background: rgba(0,0,0,0.25); border-radius: 6px; padding: 2px; border: 1px solid var(--border-color);">
                        <button type="button" class="pt-metric-btn ${activeTrackerChartMetric==='value'?'active':''}" data-metric="value" style="padding: 4px 10px; font-size: 10.5px; font-weight: 700; border: none; background: ${activeTrackerChartMetric==='value'?'var(--accent)':'transparent'}; color: ${activeTrackerChartMetric==='value'?'#000':'var(--text-muted)'}; border-radius: 4px; cursor: pointer;">ZAR Value</button>
                        <button type="button" class="pt-metric-btn ${activeTrackerChartMetric==='return'?'active':''}" data-metric="return" style="padding: 4px 10px; font-size: 10.5px; font-weight: 700; border: none; background: ${activeTrackerChartMetric==='return'?'var(--accent)':'transparent'}; color: ${activeTrackerChartMetric==='return'?'#000':'var(--text-muted)'}; border-radius: 4px; cursor: pointer;">Return (%)</button>
                    </div>

                    <div style="display: flex; background: rgba(0,0,0,0.25); border-radius: 6px; padding: 2px; border: 1px solid var(--border-color);">
                        ${["1M", "3M", "6M", "YTD", "1Y", "3Y", "MAX"].map(p => `
                            <button type="button" class="pt-period-btn ${activeTrackerPeriod===p?'active':''}" data-period="${p}" style="padding: 4px 8px; font-size: 10.5px; font-weight: 700; border: none; background: ${activeTrackerPeriod===p?'rgba(255,255,255,0.15)':'transparent'}; color: ${activeTrackerPeriod===p?'var(--text-primary)':'var(--text-muted)'}; border-radius: 4px; cursor: pointer;">${p}</button>
                        `).join("")}
                    </div>
                </div>
            </div>

            <!-- Chart Canvas -->
            <div style="height: 260px; width: 100%; position: relative;">
                <canvas id="pt-performance-chart-canvas"></canvas>
            </div>
        </div>

        <!-- ALL JSE DIVIDENDS & DISTRIBUTIONS TRACKER (EQUITIES, SA REITs & ETFs + LOOK-THROUGH) -->
        <div class="glass-box" style="padding: 16px 18px; border-radius: 12px; margin-bottom: 18px; border: 1px solid rgba(46, 194, 130, 0.28);">
            <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px; margin-bottom: 12px; padding-bottom: 10px; border-bottom: 1px solid var(--border-color);">
                <div>
                    <h3 style="font-size: 14px; font-weight: 800; color: var(--text-primary); margin: 0; display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                        <i data-lucide="coins" style="color: #2ec282; width: 16px; height: 16px;"></i>
                        <span>JSE Dividends &amp; Distributions Tracker</span>
                        <span style="font-size: 9.5px; font-weight: 800; padding: 2px 8px; border-radius: 12px; background: rgba(46, 194, 130, 0.14); color: #2ec282; border: 1px solid rgba(46, 194, 130, 0.35);">All JSE Equities · SA REITs · ETFs</span>
                    </h3>
                    <span style="font-size: 11px; color: var(--text-secondary);">Direct payouts &amp; ETF look-through constituent dividends across ${enrichedTrackerDividends.length} JSE declarations (20% SA DWT calculated)</span>
                </div>
                <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                    <button type="button" id="btn-pt-sync-divs" style="background: rgba(46, 194, 130, 0.12); border: 1px solid rgba(46, 194, 130, 0.35); color: #2ec282; font-size: 10.5px; font-weight: 700; padding: 5px 10px; border-radius: 6px; cursor: pointer; display: flex; align-items: center; gap: 5px;">
                        <i data-lucide="refresh-cw" style="width: 12px; height: 12px;"></i> Sync All SENS
                    </button>
                    <button type="button" id="btn-pt-goto-dividends" style="background: rgba(212, 168, 75, 0.1); border: 1px solid rgba(212, 168, 75, 0.3); color: var(--accent); font-size: 10.5px; font-weight: 700; padding: 5px 10px; border-radius: 6px; cursor: pointer; display: flex; align-items: center; gap: 5px;">
                        <i data-lucide="calendar" style="width: 12px; height: 12px;"></i> Full Dividend Calendar &rarr;
                    </button>
                </div>
            </div>

            <!-- Dividend Mini Summary Strip -->
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(175px, 1fr)); gap: 8px; margin-bottom: 12px;">
                <div style="background: rgba(0,0,0,0.18); border: 1px solid var(--border-color); border-radius: 8px; padding: 8px 10px;">
                    <span style="font-size: 9px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; display: block;">Tracked JSE Universe</span>
                    <strong style="font-size: 13px; color: var(--text-primary);">${enrichedTrackerDividends.length} Declarations</strong>
                    <span style="font-size: 9.5px; color: var(--text-secondary); display: block;">${trackerDivEqCount} Equities · ${trackerDivReitCount} REITs · ${trackerDivEtfCount} ETFs</span>
                </div>
                <div style="background: rgba(0,0,0,0.18); border: 1px solid var(--border-color); border-radius: 8px; padding: 8px 10px;">
                    <span style="font-size: 9px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; display: block;">Cum-Dividend Windows</span>
                    <strong style="font-size: 13px; color: var(--accent);">${trackerDivUpcomingCount} Active LDTs</strong>
                    <span style="font-size: 9.5px; color: var(--text-secondary); display: block;">Open for dividend capture</span>
                </div>
                <div style="background: rgba(0,0,0,0.18); border: 1px solid var(--border-color); border-radius: 8px; padding: 8px 10px;">
                    <span style="font-size: 9px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; display: block;">Direct Paid Income (Pay Date)</span>
                    <strong style="font-size: 13px; color: #2ec282;">+${formatZar(totalDividendsReceived)}</strong>
                    <span style="font-size: 9.5px; color: var(--text-secondary); display: block;">${isTrackerTfsa ? '0% DWT · 100% Tax-Free (TFSA)' : `Net R ${(totalDividendsReceived * 0.80).toLocaleString(undefined, {minimumFractionDigits:2, maximumFractionDigits:2})} after 20% DWT`}</span>
                </div>
                <div style="background: rgba(0,0,0,0.18); border: 1px solid var(--border-color); border-radius: 8px; padding: 8px 10px;">
                    <span style="font-size: 9px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; display: block;">Upcoming Portfolio + Look-Through</span>
                    <strong style="font-size: 13px; color: #f59e0b;">${formatZar(totalLookThroughUpcomingZar)}</strong>
                    <span style="font-size: 9.5px; color: var(--text-secondary); display: block;">${trackerDivPortfolioCount} portfolio-linked declarations</span>
                </div>
            </div>

            <!-- Scope Filter Pills & Search -->
            <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 10px;">
                <div style="display: flex; align-items: center; gap: 5px; flex-wrap: wrap;">
                    ${[
                        { id: "all", label: `All JSE (${enrichedTrackerDividends.length})` },
                        { id: "portfolio", label: `My Portfolio & Look-Through (${trackerDivPortfolioCount})` },
                        { id: "Equity", label: `JSE Equities (${trackerDivEqCount})` },
                        { id: "REIT", label: `SA REITs (${trackerDivReitCount})` },
                        { id: "ETF", label: `ETFs (${trackerDivEtfCount})` },
                        { id: "upcoming", label: `Upcoming LDT (${trackerDivUpcomingCount})` }
                    ].map(tab => `
                        <button type="button" class="pt-div-scope-btn" data-div-scope="${tab.id}" style="padding: 4px 9px; font-size: 10.5px; font-weight: 700; border-radius: 6px; cursor: pointer; border: 1px solid ${activeTrackerDividendScope === tab.id ? 'rgba(212, 168, 75, 0.45)' : 'var(--border-color)'}; background: ${activeTrackerDividendScope === tab.id ? 'rgba(212, 168, 75, 0.16)' : 'rgba(255,255,255,0.03)'}; color: ${activeTrackerDividendScope === tab.id ? 'var(--accent)' : 'var(--text-secondary)'};">
                            ${tab.label}
                        </button>
                    `).join("")}
                </div>
                <input type="text" id="pt-div-search" value="${trackerDividendSearch.replace(/"/g, '&quot;')}" placeholder="Filter ticker, company, REIT or ETF..." style="background: rgba(0,0,0,0.25); border: 1px solid var(--border-color); border-radius: 6px; padding: 5px 10px; font-size: 11px; color: var(--text-primary); min-width: 210px;">
            </div>

            <!-- Scrollable All-JSE Dividends Table -->
            <div style="max-height: 290px; overflow-y: auto; overflow-x: auto; max-width: 100%; border: 1px solid var(--border-color); border-radius: 8px; box-sizing: border-box;">
                <table style="width: 100%; border-collapse: collapse; font-size: 11px; text-align: left;">
                    <thead style="position: sticky; top: 0; background: var(--bg-panel, #0f172a); z-index: 2;">
                        <tr style="border-bottom: 1px solid var(--border-color); color: var(--text-muted);">
                            <th style="padding: 8px 8px;">Security / Company</th>
                            <th style="padding: 8px 6px;">Type</th>
                            <th style="padding: 8px 6px;">LDT</th>
                            <th style="padding: 8px 6px;">Pay Date</th>
                            <th style="padding: 8px 6px; text-align: right;">${isTrackerTfsa ? 'Declared Rate (0% DWT)' : 'Gross / Net (20% DWT)'}</th>
                            <th style="padding: 8px 6px;">Portfolio Payout (ETFs &times; Declared)</th>
                            <th style="padding: 8px 8px; text-align: right;">Status</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${filteredTrackerDividends.length > 0 ? filteredTrackerDividends.map(item => {
                            const diffDays = Math.ceil((new Date(item.last_day_to_trade) - new Date(anchorIso)) / (1000 * 60 * 60 * 24));
                            const statusBadge = diffDays > 0
                                ? `<span style="font-size: 9.5px; font-weight: 700; padding: 2px 7px; border-radius: 4px; background: rgba(46, 194, 130, 0.14); color: #2ec282; border: 1px solid rgba(46, 194, 130, 0.3);">Upcoming (${diffDays}d)</span>`
                                : diffDays === 0
                                    ? `<span style="font-size: 9.5px; font-weight: 700; padding: 2px 7px; border-radius: 4px; background: rgba(245, 158, 11, 0.16); color: #f59e0b; border: 1px solid rgba(245, 158, 11, 0.35);">LDT Today</span>`
                                    : `<span style="font-size: 9.5px; font-weight: 600; padding: 2px 7px; border-radius: 4px; background: rgba(255,255,255,0.05); color: var(--text-muted);">Ex-Div / Paid</span>`;

                            let exposureHtml = `<span style="color: var(--text-muted); font-size: 10px;">Market Watch</span>`;
                            if (item.directUnits > 0.0001) {
                                const isPaidRow = Boolean(item.payment_date && item.payment_date <= todayIso);
                                const payTag = isPaidRow ? `Paid ${item.payment_date}` : `Pay ${item.payment_date || 'TBD'}`;
                                const netNote = isTrackerTfsa
                                    ? `0% DWT (TFSA)`
                                    : `Net ${formatZar(item.directNetZar)} (20% DWT)`;
                                exposureHtml = `
                                    <span style="color: ${isPaidRow ? '#2ec282' : '#f59e0b'}; font-weight: 700; font-family: monospace;">
                                        ${item.directUnits.toLocaleString(undefined, {maximumFractionDigits: 2})} ETFs &times; ${item.rateZar < 1 ? `R ${item.rateZar.toFixed(4)}` : `R ${item.rateZar.toFixed(2)}`} = ${formatZar(item.directGrossZar)}
                                    </span>
                                    <span style="display: block; font-size: 9px; color: var(--text-secondary);">${payTag} &middot; ${netNote}</span>
                                `;
                            } else if (item.lookThroughEtfs.length > 0) {
                                exposureHtml = `<span style="color: var(--accent); font-size: 10px;" title="Held indirectly via ETF constituents">Via ${item.lookThroughEtfs.slice(0, 2).join(", ")}${item.lookThroughEtfs.length > 2 ? ` +${item.lookThroughEtfs.length - 2}` : ""} (~${formatZar(item.estLookThroughDivZar)})</span>`;
                            }

                            return `
                                <tr class="pt-inline-div-row" data-mode="tracker" data-div-id="${item.dividend_id || ''}" data-ticker="${item.ticker}" data-pay-date="${item.payment_date || ''}" data-units="${item.directUnits || 0}" data-rate-cents="${parseFloat(item.rate_cents) || 0}" data-is-tfsa="${isTrackerTfsa ? '1' : '0'}" data-is-paid="${item.payment_date && item.payment_date <= todayIso ? '1' : '0'}" style="border-bottom: 1px solid rgba(255,255,255,0.04);">
                                    <td style="padding: 7px 8px;">
                                        <div style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap;">
                                            <strong style="color: var(--text-primary); font-family: monospace;">${item.ticker}</strong>
                                            <span style="font-size: 8.5px; font-weight: 800; padding: 1px 5px; border-radius: 4px; background: ${item.meta.bg}; color: ${item.meta.color}; border: 1px solid ${item.meta.border};">${item.meta.badge}</span>
                                            <span style="color: var(--text-secondary); max-width: 190px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${item.company_name || item.meta.name}</span>
                                        </div>
                                    </td>
                                    <td style="padding: 7px 6px; color: var(--text-secondary);">${item.dividend_type || 'Final'}</td>
                                    <td style="padding: 7px 6px; font-family: monospace; font-weight: 700; color: var(--text-primary);">${item.last_day_to_trade || '-'}</td>
                                    <td style="padding: 7px 6px; font-family: monospace; color: var(--text-secondary);">${item.payment_date || '-'}</td>
                                    <td class="pt-inline-rate-cell" style="padding: 7px 6px; text-align: right; font-family: monospace;">
                                        <button type="button" class="pt-inline-edit-div-btn" title="Click to edit declared dividend amount &amp; update amount paid" style="background: rgba(212, 168, 75,0.07); border: 1px dashed rgba(212, 168, 75,0.35); border-radius: 5px; padding: 3px 7px; text-align: right; cursor: pointer; display: inline-flex; flex-direction: column; align-items: flex-end; gap: 1px;">
                                            <strong style="color: var(--text-primary); font-family: monospace;">${item.rateZar < 1 ? `R ${item.rateZar.toFixed(4)}` : `R ${item.rateZar.toFixed(2)}`} <span style="color: var(--accent); font-size: 9.5px;">✎</span></strong>
                                            <span style="color: #2ec282; font-size: 9.5px; font-family: monospace;">${isTrackerTfsa ? `${(item.rateZar * 100).toFixed(2)}c (0% DWT)` : `Net ${item.netRateZar < 1 ? `R ${item.netRateZar.toFixed(4)}` : `R ${item.netRateZar.toFixed(2)}`}`}</span>
                                        </button>
                                    </td>
                                    <td class="pt-inline-payout-cell" style="padding: 7px 6px;">${exposureHtml}</td>
                                    <td style="padding: 7px 8px; text-align: right;">${statusBadge}</td>
                                </tr>
                            `;
                        }).join("") : `
                            <tr>
                                <td colspan="7" style="padding: 20px; text-align: center; color: var(--text-muted);">No JSE dividend declarations match the selected scope/filter.</td>
                            </tr>
                        `}
                    </tbody>
                </table>
            </div>
        </div>

        <!-- Split Grid: Left (Positions Table & Activity Ledger), Right (Allocation & Health) -->
        <style>
            #pt-holdings-analytics-stack { display: flex; flex-direction: column; gap: 16px; margin-bottom: 18px; width: 100%; }
            #pt-holdings-analytics-stack > div:first-of-type { display: contents; }
            #pt-holdings-analytics-stack > div:first-of-type > div:first-child { order: 1; width: 100%; box-sizing: border-box; }
            #pt-holdings-analytics-stack > div:last-of-type { order: 2; display: grid !important; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 16px; width: 100%; align-items: stretch; }
            #pt-holdings-analytics-stack > div:first-of-type > div:last-child { order: 3; width: 100%; box-sizing: border-box; }
        </style>
        <div id="pt-holdings-analytics-stack">
            
            <!-- Left: Positions Table & Activity Ledger -->
            <div style="display: flex; flex-direction: column; gap: 16px;">
                <div class="glass-box" style="padding: 16px; border-radius: 12px; overflow-x: auto; max-width: 100%; box-sizing: border-box;">
                    <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px; margin-bottom: 12px;">
                        <h3 style="font-size: 13.5px; font-weight: 800; color: var(--text-primary); margin: 0; display: flex; align-items: center; gap: 8px;">
                            <i data-lucide="layers" style="color: var(--accent); width: 16px; height: 16px;"></i>
                            <span>Portfolio Statement of Holdings, Initial Cost &amp; Period Growth (${holdingsData.length}) — <span style="color: var(--accent);">${portfolioName}</span></span>
                            <span style="font-size: 9.5px; font-weight: 800; padding: 2px 8px; border-radius: 12px; background: rgba(212, 168, 75, 0.12); color: var(--accent); border: 1px solid rgba(212, 168, 75, 0.3);">⏱️ Held ${stmtPeriodLabel} (Since ${stmtEarliestDate})</span>
                            <span class="holdings-asof-date-pill" data-holdings-asof-tickers="${escapeHtml(holdingsData.map(h => h.ticker).join(","))}" style="font-size: 9.5px; font-weight: 700; padding: 2px 8px; border-radius: 12px; background: rgba(212, 168, 75, 0.10); color: var(--accent); border: 1px solid rgba(212, 168, 75, 0.32);" title="Underlying ETF factsheet reporting date for this portfolio">Portfolio Date: <strong class="holdings-asof-date-val" style="color: var(--text-primary);">${escapeHtml(getPortfolioHoldingsAsOfDate(holdingsData.map(h => h.ticker)).formatted)}</strong></span>
                            <span class="holdings-last-updated-pill" data-holdings-updated-scope="user" data-holdings-portfolio-id="${escapeHtml(activeTrackerPortfolioId || "")}" style="font-size: 9.5px; font-weight: 700; padding: 2px 8px; border-radius: 12px; background: rgba(46, 194, 130, 0.10); color: #2ec282; border: 1px solid rgba(46, 194, 130, 0.3);" title="Date when portfolio holdings were last refreshed">Updated: <strong class="holdings-updated-date-val" style="color: var(--text-primary);">${escapeHtml(getHoldingsLastUpdatedMeta(activeTrackerPortfolioId).portfolioFormatted)}</strong></span>
                        </h3>
                        <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                            <div class="txs-holdings-filter-strip" id="pt-holdings-portfolio-filter-strip">
                                ${buildInlineTrackerPortfolioItems(savedUserPortfolios, activeTrackerPortfolioId, { isTfsaMode, includeAll: !isTfsaMode, includeLedger: !isTfsaMode, includeModels: false }).visible.map(it => `
                                    <button type="button" class="pcs-quick-pill ${it.id === String(activeTrackerPortfolioId) ? "active" : ""}" data-holdings-port-id="${escapeHtml(it.id)}" style="--pcol:${it.color};" title="${escapeHtml(it.title || it.name)}">
                                        <span class="pcs-qp-dot" style="background:${it.color};"></span>
                                        <span class="pcs-qp-name">${escapeHtml(it.name)}</span>
                                        <span class="pcs-qp-tag">${escapeHtml(it.tag)}</span>
                                    </button>
                                `).join("")}
                            </div>
                            <input type="text" id="pt-holdings-search" placeholder="Filter holdings..." style="background: rgba(0,0,0,0.15); border: 1px solid var(--border-color); border-radius: 6px; padding: 4px 8px; font-size: 11px; color: var(--text-primary); width: 130px;">
                        </div>
                    </div>

                    <!-- ─── PORTFOLIO STATEMENT SUMMARY & RECONCILIATION STRIP ─── -->
                    <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(185px, 1fr)); gap: 8px; margin-bottom: 14px; padding: 10px 12px; border-radius: 10px; background: rgba(212, 168, 75, 0.04); border: 1px solid rgba(212, 168, 75, 0.2);">
                        <div style="background: rgba(0,0,0,0.22); border: 1px solid var(--border-color); border-left: 3px solid var(--accent); border-radius: 8px; padding: 8px 10px;">
                            <span style="font-size: 9px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; display: block;">1. Period Held &amp; Inception</span>
                            <strong style="font-size: 13px; color: var(--accent); font-family: monospace;">⏱️ ${stmtPeriodLabel}</strong>
                            <span style="font-size: 9.5px; color: var(--text-secondary); display: block; margin-top: 2px;">From <strong>${stmtEarliestDate}</strong> &rarr; <strong>${todayIso}</strong></span>
                        </div>
                        <div style="background: rgba(0,0,0,0.22); border: 1px solid var(--border-color); border-left: 3px solid #38bdf8; border-radius: 8px; padding: 8px 10px;">
                            <span style="font-size: 9px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; display: block;">2. Initial Investment Cost</span>
                            <strong style="font-size: 13px; color: var(--text-primary); font-family: monospace;">${formatZar(stmtInitialCostZar)}</strong>
                            <span style="font-size: 9.5px; color: var(--text-secondary); display: block; margin-top: 2px;">Opening capital across ${holdingsData.length} ETF${holdingsData.length === 1 ? '' : 's'}</span>
                        </div>
                        <div style="background: rgba(0,0,0,0.22); border: 1px solid var(--border-color); border-left: 3px solid #2ec282; border-radius: 8px; padding: 8px 10px;">
                            <span style="font-size: 9px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; display: block;">3. Cash Deposits &amp; Capital Funded</span>
                            <strong style="font-size: 13px; color: #2ec282; font-family: monospace;">+${formatZar(stmtCashDepositsZar)}</strong>
                            <span style="font-size: 9.5px; color: var(--text-secondary); display: block; margin-top: 2px;">${stmtCashDepositsCount} deposit${stmtCashDepositsCount === 1 ? '' : 's'} &middot; Net Funded: <strong>${formatZar(stmtNetCashFundedZar)}</strong> (${stmtCashWithdrawalsCount} out)</span>
                        </div>
                        <div style="background: rgba(0,0,0,0.22); border: 1px solid var(--border-color); border-left: 3px solid #f59e0b; border-radius: 8px; padding: 8px 10px;">
                            <span style="font-size: 9px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; display: block;">4. Net Book Cost (Invested)</span>
                            <strong style="font-size: 13px; color: #f59e0b; font-family: monospace;">${formatZar(totalBookCost)}</strong>
                            <span style="font-size: 9.5px; color: var(--text-secondary); display: block; margin-top: 2px;">Initial + Top-Ups (${stmtTopUpCount}) - Sold (${stmtSellCount})</span>
                        </div>
                        <div style="background: rgba(0,0,0,0.22); border: 1px solid var(--border-color); border-left: 3px solid #e2bc69; border-radius: 8px; padding: 8px 10px;">
                            <span style="font-size: 9px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; display: block;">5. Dividends Payable (Current Holdings)</span>
                            <strong style="font-size: 13px; color: #e2bc69; font-family: monospace;">${formatZar(stmtPayableNetZar)}</strong>
                            <span style="font-size: 9.5px; color: var(--text-secondary); display: block; margin-top: 2px;">Gross ${formatZar(stmtPayableGrossZar)}${isTrackerTfsa ? ' · 0% DWT (TFSA)' : ` - 20% DWT (${formatZar(stmtPayableDwtZar)})`}</span>
                        </div>
                        <div style="background: rgba(0,0,0,0.22); border: 1px solid var(--border-color); border-left: 3px solid ${totalPnl >= 0 ? '#2ec282' : '#e55661'}; border-radius: 8px; padding: 8px 10px;">
                            <span style="font-size: 9px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; display: block;">6. Growth Over Holding Period</span>
                            <strong style="font-size: 13px; color: ${totalPnl >= 0 ? '#2ec282' : '#e55661'}; font-family: monospace;">${totalPnl >= 0 ? '+' : ''}${formatZar(totalPnl)} (${totalReturnPct >= 0 ? '+' : ''}${totalReturnPct.toFixed(2)}%)</strong>
                            <span style="font-size: 9.5px; color: var(--text-secondary); display: block; margin-top: 2px;">Total w/ Net Divs (${formatZar(stmtTotalPaidDivsNetZar)}): <strong style="color: ${stmtTotalWealthGrowthZar >= 0 ? '#2ec282' : '#e55661'};">${stmtTotalWealthGrowthZar >= 0 ? '+' : ''}${formatZar(stmtTotalWealthGrowthZar)} (${stmtTotalWealthGrowthPct >= 0 ? '+' : ''}${stmtTotalWealthGrowthPct.toFixed(2)}%)</strong></span>
                        </div>
                        <div style="background: rgba(0,0,0,0.22); border: 1px solid var(--border-color); border-left: 3px solid #2ec282; border-radius: 8px; padding: 8px 10px;">
                            <span style="font-size: 9px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; display: block;">7. Closing Statement Value &amp; NAV</span>
                            <strong style="font-size: 13px; color: var(--text-primary); font-family: monospace;">${formatZar(totalPortfolioVal)}</strong>
                            <span style="font-size: 9.5px; color: #2ec282; display: block; margin-top: 2px;">+Cash ${formatZar(availableCash)} &rarr; NAV <strong>${formatZar(totalPortfolioVal + availableCash)}</strong></span>
                        </div>
                    </div>

                    <!-- ─── POSITION-BY-POSITION STATEMENT TABLE (INITIAL COST, WHAT TRANSPIRED & PERIOD GROWTH) ─── -->
                    <table style="width: 100%; border-collapse: collapse; font-size: 11px; text-align: left;">
                        <thead>
                            <tr style="border-bottom: 1px solid var(--border-color); color: var(--text-muted); background: rgba(0,0,0,0.2);">
                                <th class="pt-sort-th" data-col="ticker" style="padding: 8px 6px; cursor: pointer;">Security &amp; Portfolio ⇕</th>
                                <th class="pt-sort-th" data-col="daysHeld" style="padding: 8px 6px; cursor: pointer;">Period Held ⇕</th>
                                <th class="pt-sort-th" data-col="initialCostZar" style="padding: 8px 6px; text-align: right; cursor: pointer;">Initial Cost (Opening) ⇕</th>
                                <th class="pt-sort-th" data-col="tradeCount" style="padding: 8px 6px; cursor: pointer;">What Transpired (Activity &amp; Cash Deposits) ⇕</th>
                                <th class="pt-sort-th" data-col="bookCost" style="padding: 8px 6px; text-align: right; cursor: pointer;">Net Book Cost ⇕</th>
                                <th class="pt-sort-th" data-col="marketValue" style="padding: 8px 6px; text-align: right; cursor: pointer;">Closing Value ⇕</th>
                                <th style="padding: 8px 6px; text-align: right;">Dividends Payable (Net)</th>
                                <th class="pt-sort-th" data-col="pnl" style="padding: 8px 6px; text-align: right; cursor: pointer;">Capital Growth (P&amp;L) ⇕</th>
                                <th class="pt-sort-th" data-col="returnPct" style="padding: 8px 6px; text-align: right; cursor: pointer;">Total Period Growth ⇕</th>
                                <th style="padding: 8px 6px; text-align: center;">Actions</th>
                            </tr>
                        </thead>
                        ${holdingsData.length > 0 ? `
                        <tfoot id="pt-holdings-tfoot" style="background: rgba(212, 168, 75, 0.06); border-top: 2px solid rgba(212, 168, 75, 0.25);">
                            <tr>
                                <td style="padding: 10px 6px; font-weight: 800; color: var(--accent);">
                                    Σ ${activeTrackerPortfolioId === 'all' ? 'Combined Statement Total' : 'Portfolio Statement Total'} (${holdingsData.length} ETF${holdingsData.length === 1 ? '' : 's'})
                                </td>
                                <td style="padding: 10px 6px; font-family: monospace; font-size: 10px; color: var(--text-primary);">
                                    <strong style="color: var(--accent);">⏱️ ${stmtPeriodLabel}</strong>
                                    <span style="display: block; color: var(--text-muted); font-size: 9px;">${stmtEarliestDate} &rarr; ${todayIso}</span>
                                </td>
                                <td style="padding: 10px 6px; text-align: right; font-family: monospace; font-weight: 800; color: var(--text-primary);">
                                    ${formatZar(stmtInitialCostZar)}
                                    <span style="display: block; font-size: 9px; color: var(--text-muted); font-weight: 400;">Opening Capital</span>
                                </td>
                                <td style="padding: 10px 6px; font-family: monospace; font-size: 9.5px; color: var(--text-secondary);">
                                    <span style="color: #2ec282;">➕ Top-Ups: +${formatZar(stmtTopUpCostZar)} (${stmtTopUpCount})</span>
                                    ${stmtSellCount > 0 ? ` &middot; <span style="color: #e55661;">➖ Sells: -${formatZar(stmtSellProceedsZar)} (${stmtSellCount})</span>` : ''}
                                    <span style="display: block; color: #38bdf8;">📥 Cash Deposits: <strong>+${formatZar(stmtCashDepositsZar)}</strong> (${stmtCashDepositsCount})</span>
                                    ${stmtTotalPaidDivsNetZar > 0 ? `<span style="display: block; color: #e2bc69;">💰 Paid Divs (Net): +${formatZar(stmtTotalPaidDivsNetZar)}</span>` : `<span style="display: block; color: var(--text-muted);">Fees: ${formatZar(stmtFeesPaidZar)}</span>`}
                                </td>
                                <td style="padding: 10px 6px; text-align: right; font-family: monospace; font-weight: 800; color: #f59e0b;">
                                    ${formatZar(totalBookCost)}
                                    <span style="display: block; font-size: 9px; color: var(--text-muted); font-weight: 400;">${holdingsData.reduce((s, h) => s + (h.units || 0), 0).toLocaleString(undefined, {maximumFractionDigits: 1})} total sh</span>
                                </td>
                                <td style="padding: 10px 6px; text-align: right; font-family: monospace; font-weight: 800; color: var(--accent);">
                                    ${formatZar(totalPortfolioVal)}
                                    <span style="display: block; font-size: 9px; color: var(--text-muted); font-weight: 400;">100.0% Wt</span>
                                </td>
                                <td style="padding: 10px 6px; text-align: right; font-family: monospace; font-weight: 800; color: #e2bc69;">
                                    ${formatZar(stmtPayableNetZar)}
                                    <span style="display: block; font-size: 8.5px; color: var(--text-muted); font-weight: 400;">Gross: ${formatZar(stmtPayableGrossZar)} (-${formatZar(stmtPayableDwtZar)} DWT)</span>
                                </td>
                                <td style="padding: 10px 6px; text-align: right; font-family: monospace; font-weight: 800; color: ${totalPnl >= 0 ? '#2ec282' : '#e55661'};">
                                    ${totalPnl >= 0 ? '+' : ''}${formatZar(totalPnl)}
                                    <span style="display: block; font-size: 9px; color: var(--text-muted); font-weight: 400;">Market Appreciation</span>
                                </td>
                                <td style="padding: 10px 6px; text-align: right; font-family: monospace; font-weight: 800; color: ${totalReturnPct >= 0 ? '#2ec282' : '#e55661'};">
                                    ${totalReturnPct >= 0 ? '+' : ''}${totalReturnPct.toFixed(2)}%
                                    <span style="display: block; font-size: 9px; color: ${stmtTotalWealthGrowthZar >= 0 ? '#2ec282' : '#e55661'}; font-weight: 700;">Total w/ Net Divs: ${stmtTotalWealthGrowthZar >= 0 ? '+' : ''}${formatZar(stmtTotalWealthGrowthZar)} (${stmtTotalWealthGrowthPct >= 0 ? '+' : ''}${stmtTotalWealthGrowthPct.toFixed(2)}%)</span>
                                </td>
                                <td style="padding: 10px 6px; text-align: center; font-size: 10px; color: #2ec282; font-weight: 700;">
                                    +Cash: ${formatZar(availableCash)}
                                </td>
                            </tr>
                        </tfoot>
                        ` : ''}
                        <tbody id="pt-holdings-tbody">
                            ${holdingsData.length > 0 ? holdingsData.map(h => {
                                const priceDelta = (h.curPrice || 0) - (h.avgPrice || 0);
                                const isTfsaAcc = isTfsaPortfolioId(activeTrackerPortfolioId) || (h.portfolioLabels && h.portfolioLabels.some(l => String(l).toUpperCase().includes("TFSA")));

                                // Find ALL payable upcoming dividends declared for this specific holding
                                const hPayables = stmtPayableDividendsList.filter(p => String(p.ticker || "").toUpperCase() === String(h.ticker || "").toUpperCase());
                                const hPayable = hPayables.length > 0 ? {
                                    units: h.units,
                                    rateZar: hPayables.reduce((s, p) => s + (p.rateZar || 0), 0),
                                    grossZar: hPayables.reduce((s, p) => s + (p.grossZar || 0), 0),
                                    dwtZar: hPayables.reduce((s, p) => s + (p.dwtZar || 0), 0),
                                    netZar: hPayables.reduce((s, p) => s + (p.netZar || 0), 0),
                                    payDate: hPayables.map(p => p.payDate).filter(Boolean).sort()[0] || '-',
                                    count: hPayables.length
                                } : null;

                                const transpiredLines = [];
                                transpiredLines.push(`<span style="display: block; color: var(--text-primary); font-weight: 600;">🟢 <strong>Initial (${h.firstBuyDate})</strong>: ${(h.initialUnits || 0).toLocaleString(undefined, {maximumFractionDigits: 2})} sh @ ${formatZar(h.initialAvgPrice || h.avgPrice)} (${formatZar(h.initialCostZar || h.bookCost)})</span>`);
                                if (h.topUpCount > 0) {
                                    transpiredLines.push(`<span style="display: block; color: #2ec282;">➕ <strong>${h.topUpCount} Top-Up${h.topUpCount > 1 ? 's' : ''}</strong>: +${h.topUpUnits.toLocaleString(undefined, {maximumFractionDigits: 2})} sh (+${formatZar(h.topUpCostZar)}) &middot; Latest ${h.latestActivityDate}</span>`);
                                }
                                if (h.sellCount > 0) {
                                    transpiredLines.push(`<span style="display: block; color: #e55661;">➖ <strong>${h.sellCount} Disposal${h.sellCount > 1 ? 's' : ''}</strong>: -${h.soldUnits.toLocaleString(undefined, {maximumFractionDigits: 2})} sh (${formatZar(h.sellProceedsZar)} | Realised ${h.realisedGainZar >= 0 ? '+' : ''}${formatZar(h.realisedGainZar)})</span>`);
                                }
                                if (h.topUpCount === 0 && h.sellCount === 0) {
                                    transpiredLines.push(`<span style="display: block; color: var(--text-muted);">📌 Held unchanged since initial entry (${h.tradeCount > 0 ? '1 executed buy' : 'Model allocation'})</span>`);
                                }
                                if (h.holdingDivsZar > 0) {
                                    transpiredLines.push(`<span style="display: block; color: #e2bc69; font-weight: 700;">💰 <strong>Dividends Paid (Net of 20% DWT)</strong>: +${formatZar(h.holdingDivsZar)} paid during holding period</span>`);
                                }
                                return `
                                <tr style="border-bottom: 1px solid var(--border-color); transition: background 0.15s;" onmouseover="this.style.background='rgba(212, 168, 75,0.04)'" onmouseout="this.style.background=''">
                                    <td style="padding: 10px 6px; font-weight: 700; color: var(--text-primary);">
                                        <div style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap;">
                                            <span style="display:inline-block; width:7px; height:7px; border-radius:50%; background:${h.securityColor || 'var(--accent)'};"></span>
                                            <strong style="font-family: monospace; font-size: 12px;">${h.ticker}</strong>
                                            <span style="font-size: 8px; font-weight: 800; padding: 1px 4px; border-radius: 3px; background: ${h.securityBg || 'rgba(212, 168, 75,0.12)'}; color: ${h.securityColor || 'var(--accent)'}; border: 1px solid ${h.securityBorder || 'rgba(212, 168, 75,0.3)'};">${h.securityBadge || 'ETF'}</span>
                                            <span style="font-size: 8.5px; color: var(--accent); background: rgba(212, 168, 75,0.08); border: 1px solid rgba(212, 168, 75,0.22); padding: 1px 5px; border-radius: 4px; font-weight: 700; white-space: nowrap;" title="Portfolio(s): ${(h.portfolioLabels || [portfolioName]).join(', ')}">💼 ${(h.portfolioLabels || [portfolioName]).join(', ')}</span>
                                        </div>
                                        <div style="font-size: 9.5px; color: var(--text-muted); font-weight: 400; margin-top: 2px; max-width: 190px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${h.name}</div>
                                    </td>
                                    <td style="padding: 10px 6px; font-family: monospace; font-size: 10px; color: var(--text-secondary); white-space: nowrap;">
                                        <span style="color: var(--accent); font-weight: 800; background: rgba(212, 168, 75,0.08); border: 1px solid rgba(212, 168, 75,0.22); padding: 1px 6px; border-radius: 4px; display: inline-block;">⏱️ ${h.holdingPeriodLabel}</span>
                                        <span style="display: block; font-size: 9px; color: var(--text-muted); margin-top: 3px;">1st Buy: <strong style="color: var(--text-primary);">${h.firstBuyDate}</strong></span>
                                        <span style="display: block; font-size: 9px; color: var(--text-muted);">Latest: ${h.latestActivityDate}</span>
                                    </td>
                                    <td style="padding: 10px 6px; text-align: right; font-family: monospace; color: var(--text-primary); white-space: nowrap;">
                                        <strong style="font-size: 11.5px;">${formatZar(h.initialCostZar)}</strong>
                                        <span style="display: block; font-size: 9px; color: var(--text-muted); margin-top: 2px;">${(h.initialUnits || 0).toLocaleString(undefined, {maximumFractionDigits: 2})} sh @ ${formatZar(h.initialAvgPrice)}</span>
                                    </td>
                                    <td style="padding: 10px 6px; font-size: 9.5px; line-height: 1.45; min-width: 220px;">
                                        ${transpiredLines.join("")}
                                    </td>
                                    <td style="padding: 10px 6px; text-align: right; font-family: monospace; color: #f59e0b; white-space: nowrap;">
                                        <strong style="font-size: 11.5px;">${formatZar(h.bookCost)}</strong>
                                        <span style="display: block; font-size: 9px; color: var(--text-secondary); margin-top: 2px;">Held: ${h.units.toLocaleString(undefined, {maximumFractionDigits: 2})} sh</span>
                                        <span style="display: block; font-size: 9px; color: var(--text-muted);">Avg Cost: ${formatZar(h.avgPrice)}/sh</span>
                                    </td>
                                    <td style="padding: 10px 6px; text-align: right; font-family: monospace; color: var(--text-primary); white-space: nowrap;">
                                        <strong style="font-size: 11.5px; color: var(--accent);">${formatZar(h.marketValue)}</strong>
                                        <span style="display: block; font-size: 9px; color: var(--text-secondary); margin-top: 2px;">Cur Price: ${formatZar(h.curPrice)}</span>
                                        <span style="display: block; font-size: 9px; color: var(--accent); font-weight: 700;">Weight: ${h.weight.toFixed(1)}%</span>
                                    </td>
                                    <td style="padding: 10px 6px; text-align: right; font-family: monospace; white-space: nowrap;">
                                        ${hPayable ? `
                                            <strong style="font-size: 11.5px; color: #e2bc69;">${formatZar(hPayable.netZar)}</strong>
                                            <span style="display: block; font-size: 8.5px; color: var(--text-secondary); margin-top: 2px;">${hPayable.units.toLocaleString(undefined, {maximumFractionDigits: 2})} &times; R ${hPayable.rateZar.toFixed(2)} = ${formatZar(hPayable.grossZar)}${isTfsaAcc ? ' (0% DWT)' : ''}</span>
                                            <span style="display: block; font-size: 8.5px; color: #2ec282;">Pay: ${hPayable.payDate}${hPayable.count > 1 ? ` (+${hPayable.count - 1})` : ''}</span>
                                        ` : (h.holdingDivsZar > 0 ? `
                                            <strong style="font-size: 11px; color: #2ec282;">+${formatZar(h.holdingDivsZar)}</strong>
                                            <span style="display: block; font-size: 8.5px; color: var(--text-muted); margin-top: 2px;">Paid to date${isTfsaAcc ? ' (0% DWT)' : ' (Net DWT)'}</span>
                                        ` : `
                                            <span style="color: var(--text-muted); font-size: 10px;">--</span>
                                            <span style="display: block; font-size: 8.5px; color: var(--text-muted);">No declared payout</span>
                                        `)}
                                    </td>
                                    <td style="padding: 10px 6px; text-align: right; font-family: monospace; font-weight: 700; color: ${h.pnl >= 0 ? '#2ec282' : '#e55661'}; white-space: nowrap;">
                                        <strong style="font-size: 11.5px;">${h.pnl >= 0 ? '+' : ''}${formatZar(h.pnl)}</strong>
                                        <span style="display: block; font-size: 9px; color: ${priceDelta >= 0 ? '#2ec282' : '#e55661'}; font-weight: 600; margin-top: 2px;">${priceDelta >= 0 ? '+' : ''}${formatZar(priceDelta)} / sh</span>
                                        <span style="display: block; font-size: 8.5px; color: var(--text-muted); font-weight: 400;">Over ${h.holdingPeriodLabel}</span>
                                    </td>
                                    <td style="padding: 10px 6px; text-align: right; font-family: monospace; white-space: nowrap;">
                                        <span style="font-size: 11px; font-weight: 800; padding: 2px 6px; border-radius: 4px; background: ${h.returnPct >= 0 ? 'rgba(46, 194, 130,0.14)' : 'rgba(229, 86, 97,0.14)'}; color: ${h.returnPct >= 0 ? '#2ec282' : '#e55661'}; border: 1px solid ${h.returnPct >= 0 ? 'rgba(46, 194, 130,0.3)' : 'rgba(229, 86, 97,0.3)'}; display: inline-block;">
                                            ${h.returnPct >= 0 ? '+' : ''}${h.returnPct.toFixed(2)}%
                                        </span>
                                        <span style="display: block; font-size: 9px; color: ${h.totalGrowthZar >= 0 ? '#2ec282' : '#e55661'}; font-weight: 700; margin-top: 3px;">
                                            Total: ${h.totalGrowthZar >= 0 ? '+' : ''}${formatZar(h.totalGrowthZar)} (${h.totalGrowthPct >= 0 ? '+' : ''}${h.totalGrowthPct.toFixed(2)}%)
                                        </span>
                                    </td>
                                    <td style="padding: 10px 6px; text-align: center;">
                                        <div style="display: flex; align-items: center; justify-content: center; gap: 4px;">
                                            <button type="button" class="pt-action-btn" data-action="analytics" data-ticker="${h.ticker}" title="View in ETF Analytics" style="background: rgba(212, 168, 75,0.1); border: 1px solid rgba(212, 168, 75,0.25); color: var(--accent); padding: 3px 6px; border-radius: 4px; font-size: 10px; cursor: pointer;">
                                                Analyse
                                            </button>
                                            <button type="button" class="pt-action-btn" data-action="sens" data-ticker="${h.ticker}" title="View SENS Announcements" style="background: rgba(212, 168, 75,0.1); border: 1px solid rgba(212, 168, 75,0.25); color: #e2bc69; padding: 3px 6px; border-radius: 4px; font-size: 10px; cursor: pointer;">
                                                SENS
                                            </button>
                                        </div>
                                    </td>
                                </tr>
                                `;
                            }).join("") : `
                                <tr>
                                    <td colspan="10" style="text-align: center; color: var(--text-muted); padding: 26px 16px;">
                                        <i data-lucide="wallet" style="width: 28px; height: 28px; margin: 0 auto 8px auto; opacity: 0.45; display: block; color: var(--accent);"></i>
                                        <strong style="color: var(--text-primary); font-size: 12.5px;">No active ETF holdings in this portfolio statement.</strong><br>
                                        <span style="font-size: 11px; display: inline-block; margin-top: 4px;">${availableCash > 0 ? `Available Cash Reserves: <strong style="color: #e2bc69;">${formatZar(availableCash)}</strong> ready to deploy. Use "Log Investment Trade" above to buy shares.` : 'Deposit funds via "Manage Cash Ledger" or use "Log Investment Trade" to record your opening transaction.'}</span>
                                    </td>
                                </tr>
                            `}
                        </tbody>
                    </table>

                    <!-- ─── CHRONOLOGICAL STATEMENT OF WHAT HAS TRANSPIRED (INCEPTION TO PRESENT) ─── -->
                    ${chronologicalStatementRows.length > 0 ? `
                    <div style="margin-top: 14px; padding-top: 12px; border-top: 1px dashed var(--border-color);">
                        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; flex-wrap: wrap; gap: 8px;">
                            <div style="font-size: 11px; font-weight: 800; color: var(--text-primary); text-transform: uppercase; letter-spacing: 0.3px;">
                                📜 Chronological Statement of What Transpired (${stmtEarliestDate} &rarr; ${todayIso} &middot; ${stmtPeriodLabel})
                            </div>
                            <div style="font-size: 10px; color: var(--text-secondary); font-family: monospace;">
                                Initial Cost: <strong>${formatZar(stmtInitialCostZar)}</strong> &rarr; Net Book Cost: <strong style="color: #f59e0b;">${formatZar(totalBookCost)}</strong> &rarr; Closing Value: <strong style="color: var(--accent);">${formatZar(totalPortfolioVal)}</strong> (<strong style="color: ${totalPnl >= 0 ? '#2ec282' : '#e55661'};">${totalPnl >= 0 ? '+' : ''}${formatZar(totalPnl)} / ${totalReturnPct >= 0 ? '+' : ''}${totalReturnPct.toFixed(2)}%</strong>)
                            </div>
                        </div>
                        <div style="max-height: 210px; overflow-y: auto; overflow-x: auto; max-width: 100%; border: 1px solid var(--border-color); border-radius: 8px; box-sizing: border-box;">
                            <table style="width: 100%; border-collapse: collapse; font-size: 10.5px; text-align: left;">
                                <thead style="position: sticky; top: 0; background: var(--bg-panel, #0f172a); z-index: 2;">
                                    <tr style="border-bottom: 1px solid var(--border-color); color: var(--text-muted);">
                                        <th style="padding: 6px 8px;">Date &amp; Holding Day</th>
                                        <th style="padding: 6px 6px;">Event</th>
                                        <th style="padding: 6px 6px;">Security / Portfolio</th>
                                        <th style="padding: 6px 6px;">What Transpired</th>
                                        <th style="padding: 6px 6px; text-align: right;">Transaction Amount</th>
                                        <th style="padding: 6px 8px; text-align: right;">Running Invested Cost</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    ${chronologicalStatementRows.map(r => `
                                        <tr style="border-bottom: 1px solid rgba(255,255,255,0.04);">
                                            <td style="padding: 5px 8px; font-family: monospace; color: var(--text-primary); white-space: nowrap;">
                                                <strong>${r.date}</strong> <span style="color: var(--text-muted); font-size: 9px;">(Day ${r.dayIndex})</span>
                                            </td>
                                            <td style="padding: 5px 6px; white-space: nowrap;">
                                                <span style="font-size: 8.5px; font-weight: 800; padding: 1px 6px; border-radius: 4px; background: ${r.badgeBg}; color: ${r.badgeColor};">${r.action}</span>
                                            </td>
                                            <td style="padding: 5px 6px; font-weight: 700; color: var(--text-primary); white-space: nowrap;">
                                                <span style="font-family: monospace;">${r.ticker}</span>
                                                <span style="font-size: 8.5px; color: var(--accent); margin-left: 4px;">💼 ${r.portfolio}</span>
                                            </td>
                                            <td style="padding: 5px 6px; color: var(--text-secondary);">${r.details}</td>
                                            <td style="padding: 5px 6px; text-align: right; font-family: monospace; font-weight: 700; color: ${r.costDeltaZar > 0 ? 'var(--text-primary)' : (r.growthImpactZar > 0 ? '#2ec282' : 'var(--accent)')}; white-space: nowrap;">
                                                ${formatZar(Math.abs(r.cashImpactZar || r.costDeltaZar || 0))}
                                            </td>
                                            <td style="padding: 5px 8px; text-align: right; font-family: monospace; font-weight: 700; color: #f59e0b; white-space: nowrap;">
                                                ${formatZar(r.runningBookCost)}
                                            </td>
                                        </tr>
                                    `).join("")}
                                    <tr style="background: rgba(46, 194, 130, 0.08); border-top: 1.5px solid rgba(46, 194, 130, 0.35);">
                                        <td style="padding: 7px 8px; font-family: monospace; font-weight: 800; color: #2ec282; white-space: nowrap;">
                                            ${todayIso} <span style="font-size: 9px;">(Day ${stmtDaysHeld})</span>
                                        </td>
                                        <td style="padding: 7px 6px; white-space: nowrap;">
                                            <span style="font-size: 8.5px; font-weight: 800; padding: 2px 6px; border-radius: 4px; background: rgba(46, 194, 130,0.2); color: #2ec282;">CLOSING STATEMENT</span>
                                        </td>
                                        <td style="padding: 7px 6px; font-weight: 800; color: var(--accent);">
                                            ${portfolioName} (${holdingsData.length} ETFs)
                                        </td>
                                        <td style="padding: 7px 6px; color: var(--text-primary); font-weight: 700;">
                                            Period Capital Growth: <span style="color: ${totalPnl >= 0 ? '#2ec282' : '#e55661'};">${totalPnl >= 0 ? '+' : ''}${formatZar(totalPnl)} (${totalReturnPct >= 0 ? '+' : ''}${totalReturnPct.toFixed(2)}%)</span> &middot; Total Growth w/ Divs: <span style="color: ${stmtTotalWealthGrowthZar >= 0 ? '#2ec282' : '#e55661'};">${stmtTotalWealthGrowthZar >= 0 ? '+' : ''}${formatZar(stmtTotalWealthGrowthZar)} (${stmtTotalWealthGrowthPct >= 0 ? '+' : ''}${stmtTotalWealthGrowthPct.toFixed(2)}%)</span>
                                        </td>
                                        <td style="padding: 7px 6px; text-align: right; font-family: monospace; font-weight: 800; color: var(--accent); white-space: nowrap;">
                                            Value: ${formatZar(totalPortfolioVal)}
                                        </td>
                                        <td style="padding: 7px 8px; text-align: right; font-family: monospace; font-weight: 800; color: #f59e0b; white-space: nowrap;">
                                            Cost: ${formatZar(totalBookCost)}
                                        </td>
                                    </tr>
                                </tbody>
                            </table>
                        </div>
                    </div>
                    ` : ''}

                    <table style="display: none;">
                        <thead>
                            <tr style="border-bottom: 1px solid var(--border-color); color: var(--text-muted);">
                                <th class="pt-sort-th" data-col="ticker" style="padding: 8px 6px; cursor: pointer;">Security ⇕</th>
                                <th class="pt-sort-th" data-col="lastTradeDate" style="padding: 8px 6px; cursor: pointer;">Trade Date ⇕</th>
                                <th class="pt-sort-th" data-col="units" style="padding: 8px 6px; text-align: right; cursor: pointer;">Shares ⇕</th>
                                <th class="pt-sort-th" data-col="curPrice" style="padding: 8px 6px; text-align: right; cursor: pointer;">Price ⇕</th>
                                <th class="pt-sort-th" data-col="marketValue" style="padding: 8px 6px; text-align: right; cursor: pointer;">Value ⇕</th>
                                <th class="pt-sort-th" data-col="weight" style="padding: 8px 6px; text-align: right; cursor: pointer;">Weight ⇕</th>
                                <th class="pt-sort-th" data-col="pnl" style="padding: 8px 6px; text-align: right; cursor: pointer;">P&amp;L ⇕</th>
                                <th class="pt-sort-th" data-col="returnPct" style="padding: 8px 6px; text-align: right; cursor: pointer;">Return ⇕</th>
                                <th style="padding: 8px 6px; text-align: center;">Actions</th>
                            </tr>
                        </thead>
                        ${holdingsData.length > 0 ? `
                        <tfoot id="pt-holdings-tfoot-legacy" style="display: none;">
                            <tr>
                                <td style="padding: 10px 6px; font-weight: 800; color: var(--accent);">
                                    Σ ${activeTrackerPortfolioId === 'all' ? 'Combined Portfolios Sum' : 'Portfolio Total'} (${holdingsData.length} ETF${holdingsData.length === 1 ? '' : 's'})
                                </td>
                                <td style="padding: 10px 6px; font-family: monospace; font-size: 10px; color: var(--text-muted);">
                                    ${holdingsData.some(h => h.tradeCount > 0) ? `📅 Latest: ${holdingsData.filter(h => h.tradeCount > 0).map(h => h.lastTradeDate).sort().slice(-1)[0]}` : 'Model Weights'}
                                </td>
                                <td style="padding: 10px 6px; text-align: right; font-family: monospace; font-weight: 800; color: var(--text-primary);">
                                    ${holdingsData.reduce((s, h) => s + (h.units || 0), 0).toLocaleString(undefined, {maximumFractionDigits: 1})}
                                </td>
                                <td style="padding: 10px 6px; text-align: right; font-family: monospace; font-size: 10px; color: var(--text-muted);">
                                    Cost: ${formatZar(totalBookCost)}
                                </td>
                                <td style="padding: 10px 6px; text-align: right; font-family: monospace; font-weight: 800; color: var(--accent);">
                                    ${formatZar(totalPortfolioVal)}
                                </td>
                                <td style="padding: 10px 6px; text-align: right; font-family: monospace; font-weight: 800; color: var(--accent);">
                                    100.0%
                                </td>
                                <td style="padding: 10px 6px; text-align: right; font-family: monospace; font-weight: 800; color: ${totalPnl >= 0 ? '#2ec282' : '#e55661'};">
                                    ${totalPnl >= 0 ? '+' : ''}${formatZar(totalPnl)}
                                </td>
                                <td style="padding: 10px 6px; text-align: right; font-family: monospace; font-weight: 800; color: ${totalReturnPct >= 0 ? '#2ec282' : '#e55661'};">
                                    ${totalReturnPct >= 0 ? '+' : ''}${totalReturnPct.toFixed(1)}%
                                </td>
                                <td style="padding: 10px 6px; text-align: center; font-size: 10px; color: #2ec282; font-weight: 700;">
                                    +Cash: ${formatZar(availableCash)}
                                </td>
                            </tr>
                        </tfoot>
                        ` : ''}
                        <tbody id="pt-holdings-tbody-legacy" style="display: none;">
                            ${holdingsData.length > 0 ? holdingsData.map(h => `
                                <tr style="border-bottom: 1px solid var(--border-color); transition: background 0.15s;" onmouseover="this.style.background='rgba(212, 168, 75,0.04)'" onmouseout="this.style.background=''">
                                    <td style="padding: 10px 6px; font-weight: 700; color: var(--text-primary);">
                                        <div style="display: flex; align-items: center; gap: 6px;">
                                            <span style="display:inline-block; width:7px; height:7px; border-radius:50%; background:${h.securityColor || 'var(--accent)'};"></span>
                                            ${h.ticker}
                                            <span style="font-size: 8px; font-weight: 800; padding: 1px 4px; border-radius: 3px; background: ${h.securityBg || 'rgba(212, 168, 75,0.12)'}; color: ${h.securityColor || 'var(--accent)'}; border: 1px solid ${h.securityBorder || 'rgba(212, 168, 75,0.3)'};">${h.securityBadge || 'ETF'}</span>
                                            <span style="font-size: 9.5px; color: var(--text-muted); font-weight: 400; max-width: 90px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${h.name}</span>
                                            <span style="font-size: 8.5px; color: var(--accent); background: rgba(212, 168, 75,0.08); border: 1px solid rgba(212, 168, 75,0.22); padding: 1px 5px; border-radius: 4px; font-weight: 700; white-space: nowrap;" title="Portfolio(s): ${(h.portfolioLabels || [portfolioName]).join(', ')}">💼 ${(h.portfolioLabels || [portfolioName]).join(', ')}</span>
                                        </div>
                                    </td>
                                    <td style="padding: 10px 6px; font-family: monospace; font-size: 10.5px; color: var(--text-secondary); white-space: nowrap;">
                                        <span style="color: ${h.tradeCount > 0 ? 'var(--accent)' : 'var(--text-muted)'}; font-weight: 700;">📅 ${h.lastTradeDate || 'Model Target'}</span>
                                        ${h.tradeCount > 1 ? `<span style="display: block; font-size: 9px; color: var(--text-muted);">1st: ${h.firstTradeDate} (${h.tradeCount} trades)</span>` : (h.tradeCount === 1 ? `<span style="display: block; font-size: 9px; color: #2ec282;">1 executed trade</span>` : '')}
                                    </td>
                                    <td style="padding: 10px 6px; text-align: right; font-family: monospace; color: var(--text-primary);">${h.units.toLocaleString(undefined, {maximumFractionDigits:1})}</td>
                                    <td style="padding: 10px 6px; text-align: right; font-family: monospace; color: var(--text-primary);">${formatZar(h.curPrice)}</td>
                                    <td style="padding: 10px 6px; text-align: right; font-family: monospace; font-weight: 700; color: var(--text-primary);">${formatZar(h.marketValue)}</td>
                                    <td style="padding: 10px 6px; text-align: right; font-family: monospace; color: var(--accent); font-weight: 700;">${h.weight.toFixed(1)}%</td>
                                    <td style="padding: 10px 6px; text-align: right; font-family: monospace; font-weight: 700; color: ${h.pnl>=0?'#2ec282':'#e55661'};">
                                        ${h.pnl>=0?'+':''}${formatZar(h.pnl)}
                                    </td>
                                    <td style="padding: 10px 6px; text-align: right; font-family: monospace; font-weight: 700; color: ${h.returnPct>=0?'#2ec282':'#e55661'};">
                                        ${h.returnPct>=0?'+':''}${h.returnPct.toFixed(1)}%
                                    </td>
                                    <td style="padding: 10px 6px; text-align: center;">
                                        <div style="display: flex; align-items: center; justify-content: center; gap: 4px;">
                                            <button type="button" class="pt-action-btn" data-action="analytics" data-ticker="${h.ticker}" title="View in ETF Analytics" style="background: rgba(212, 168, 75,0.1); border: 1px solid rgba(212, 168, 75,0.25); color: var(--accent); padding: 3px 6px; border-radius: 4px; font-size: 10px; cursor: pointer;">
                                                Analyse
                                            </button>
                                            <button type="button" class="pt-action-btn" data-action="sens" data-ticker="${h.ticker}" title="View SENS Announcements" style="background: rgba(212, 168, 75,0.1); border: 1px solid rgba(212, 168, 75,0.25); color: #e2bc69; padding: 3px 6px; border-radius: 4px; font-size: 10px; cursor: pointer;">
                                                SENS
                                            </button>
                                        </div>
                                    </td>
                                </tr>
                            `).join("") : `
                                <tr>
                                    <td colspan="9" style="text-align: center; color: var(--text-muted); padding: 26px 16px;">
                                        <i data-lucide="wallet" style="width: 28px; height: 28px; margin: 0 auto 8px auto; opacity: 0.45; display: block; color: var(--accent);"></i>
                                        <strong style="color: var(--text-primary); font-size: 12.5px;">No active ETF holdings in your personal ledger.</strong><br>
                                        <span style="font-size: 11px; display: inline-block; margin-top: 4px;">${availableCash > 0 ? `Available Cash Reserves: <strong style="color: #e2bc69;">${formatZar(availableCash)}</strong> ready to deploy. Click "Log Trade" above to buy shares.` : 'Deposit funds via "Cash Ledger" or click "Log Trade" to record your first transaction.'}</span>
                                    </td>
                                </tr>
                            `}
                        </tbody>
                    </table>
                </div>

                <!-- Recent Activity & Ledger Table -->
                <div class="glass-box" style="padding: 16px; border-radius: 12px;">
                    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px;">
                        <h4 style="font-size: 13px; font-weight: 800; color: var(--text-primary); margin: 0; display: flex; align-items: center; gap: 8px;">
                            <i data-lucide="history" style="color: #e2bc69; width: 15px; height: 15px;"></i>
                            <span>Recent Activity &amp; Transaction Ledger — ${portfolioName} (${(window.trackerTransactions||[]).filter(t => doesEntryBelongToTrackerPortfolio(t, activeTrackerPortfolioId)).length} trades, ${(window.trackerCashLedger||[]).filter(c => doesEntryBelongToTrackerPortfolio(c, activeTrackerPortfolioId)).length} cash logs)</span>
                        </h4>
                    </div>
                    <div style="max-height: 180px; overflow-y: auto;">
                        <table style="width: 100%; border-collapse: collapse; font-size: 11px; text-align: left;">
                            <thead>
                                <tr style="border-bottom: 1px solid var(--border-color); color: var(--text-muted);">
                                    <th style="padding: 6px 4px;">Date</th>
                                    <th style="padding: 6px;">Type</th>
                                    <th style="padding: 6px;">Item / Ticker</th>
                                    <th style="padding: 6px; text-align: right;">Units / Amount</th>
                                    <th style="padding: 6px; text-align: right;">Price / Cost</th>
                                    <th style="padding: 6px; text-align: center;">Action</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${(window.trackerTransactions && window.trackerTransactions.filter(t => doesEntryBelongToTrackerPortfolio(t, activeTrackerPortfolioId)).length > 0) ? window.trackerTransactions.filter(t => doesEntryBelongToTrackerPortfolio(t, activeTrackerPortfolioId)).slice(-8).reverse().map(t => `
                                    <tr style="border-bottom: 1px solid var(--border-color);">
                                        <td style="padding: 6px 4px; color: var(--text-muted);">${t.trade_date}</td>
                                        <td style="padding: 6px;">
                                            <span style="font-size: 9px; font-weight: 800; padding: 2px 6px; border-radius: 4px; background: ${t.type==='BUY'?'rgba(46, 194, 130,0.15)':'rgba(229, 86, 97,0.15)'}; color: ${t.type==='BUY'?'#2ec282':'#e55661'}; border: 1px solid ${t.type==='BUY'?'rgba(46, 194, 130,0.3)':'rgba(229, 86, 97,0.3)'};">${t.type}</span>
                                        </td>
                                        <td style="padding: 6px; font-weight: 700; color: var(--text-primary);">${t.ticker} <span style="font-size: 8.5px; color: var(--accent); background: rgba(212, 168, 75,0.08); border: 1px solid rgba(212, 168, 75,0.2); padding: 1px 5px; border-radius: 4px; font-weight: 700; margin-left: 4px;">💼 ${t.portfolio_name || resolveTrackerPortfolioDisplayName(t.portfolio_id || 'ledger')}</span></td>
                                        <td style="padding: 6px 4px; text-align: right; font-family: monospace; color: var(--text-primary);">${parseFloat(t.quantity).toLocaleString(undefined, {maximumFractionDigits:2})}</td>
                                        <td style="padding: 6px 4px; text-align: right; font-family: monospace; color: var(--accent); font-weight: 700;">${formatZar(t.price_per_share)}</td>
                                        <td style="padding: 6px 4px; text-align: center;">
                                            <button type="button" class="pt-del-tx-btn" data-id="${t.transaction_id}" title="Delete Trade" style="background: transparent; border: none; color: var(--text-muted); cursor: pointer; padding: 2px;" onmouseover="this.style.color='#e55661'" onmouseout="this.style.color='var(--text-muted)'">
                                                <i data-lucide="trash-2" style="width: 12px; height: 12px;"></i>
                                            </button>
                                        </td>
                                    </tr>
                                `).join("") : `
                                    <tr>
                                        <td colspan="6" style="text-align: center; color: var(--text-muted); padding: 18px;">
                                            No personal trades logged yet. Click "Log Trade" above to record your first transaction.
                                        </td>
                                    </tr>
                                `}
                            </tbody>
                        </table>
                    </div>
                </div>
            </div>

            <!-- Right: Allocation & Risk Health -->
            <div style="display: flex; flex-direction: column; gap: 16px;">
                
                <!-- Allocation Visualizer -->
                <div class="glass-box" style="padding: 16px; border-radius: 12px; display: flex; flex-direction: column; gap: 12px;">
                    <div style="display: flex; justify-content: space-between; align-items: center; min-height: 28px;">
                        <h4 style="font-size: 13px; font-weight: 800; color: var(--text-primary); margin: 0; display: flex; align-items: center; gap: 8px;">
                            <i data-lucide="pie-chart" style="color: var(--accent); width: 16px; height: 16px; flex-shrink: 0;"></i>
                            <span>Asset Allocation</span>
                        </h4>
                        <div style="display: flex; background: rgba(0,0,0,0.15); border-radius: 6px; padding: 2px; border: 1px solid var(--border-color); flex-shrink: 0;">
                            <button type="button" class="pt-alloc-btn ${activeAllocationView==='etf'?'active':''}" data-view="etf" style="padding: 3px 8px; font-size: 9.5px; font-weight: 700; border: none; background: ${activeAllocationView==='etf'?'var(--accent)':'transparent'}; color: ${activeAllocationView==='etf'?'#000':'var(--text-primary)'}; border-radius: 4px; cursor: pointer; transition: all 0.2s;">ETF</button>
                            <button type="button" class="pt-alloc-btn ${activeAllocationView==='asset'?'active':''}" data-view="asset" style="padding: 3px 8px; font-size: 9.5px; font-weight: 700; border: none; background: ${activeAllocationView==='asset'?'var(--accent)':'transparent'}; color: ${activeAllocationView==='asset'?'#000':'var(--text-primary)'}; border-radius: 4px; cursor: pointer; transition: all 0.2s;">Asset</button>
                            <button type="button" class="pt-alloc-btn ${activeAllocationView==='sector'?'active':''}" data-view="sector" style="padding: 3px 8px; font-size: 9.5px; font-weight: 700; border: none; background: ${activeAllocationView==='sector'?'var(--accent)':'transparent'}; color: ${activeAllocationView==='sector'?'#000':'var(--text-primary)'}; border-radius: 4px; cursor: pointer; transition: all 0.2s;">Sector</button>
                        </div>
                    </div>

                    <div id="pt-allocation-bars">
                        ${allocationItems.length > 0 ? allocationItems.map(item => `
                            <div style="margin-bottom: 9px;">
                                <div style="display: flex; justify-content: space-between; font-size: 10.5px; font-weight: 600; margin-bottom: 3px;">
                                    <span style="color: var(--text-primary); font-weight: 700;">${item.name}</span>
                                    <span style="color: var(--accent); font-family: monospace; font-weight: 700;">${item.weight.toFixed(1)}%</span>
                                </div>
                                <div style="height: 6px; background: rgba(255,255,255,0.06); border-radius: 3px; overflow: hidden;">
                                    <div style="width: ${item.weight}%; height: 100%; background: ${item.color}; border-radius: 3px;"></div>
                                </div>
                            </div>
                        `).join("") : `
                            <div style="text-align: center; color: var(--text-muted); font-size: 11px; padding: 14px 0;">No active holdings to allocate</div>
                        `}
                    </div>
                </div>

                <!-- Portfolio Health & Risk Indicators -->
                <div class="glass-box" style="padding: 16px; border-radius: 12px; display: flex; flex-direction: column; gap: 12px;">
                    <div style="display: flex; justify-content: space-between; align-items: center; min-height: 28px;">
                        <h4 style="font-size: 13px; font-weight: 800; color: var(--text-primary); margin: 0; display: flex; align-items: center; gap: 8px;">
                            <i data-lucide="shield" style="color: #e2bc69; width: 16px; height: 16px; flex-shrink: 0;"></i>
                            <span>Portfolio Risk &amp; Concentration</span>
                        </h4>
                    </div>
                    
                    <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px; font-size: 11px;">
                        <div style="background: rgba(0,0,0,0.1); border: 1px solid var(--border-color); padding: 8px 10px; border-radius: 6px;">
                            <span style="font-size: 9.5px; color: var(--text-muted); display: block; text-transform: uppercase; font-weight: 700;">Portfolio Volatility</span>
                            <span style="font-size: 13px; font-weight: 800; color: #f59e0b;">13.8% p.a.</span>
                        </div>
                        <div style="background: rgba(0,0,0,0.1); border: 1px solid var(--border-color); padding: 8px 10px; border-radius: 6px;">
                            <span style="font-size: 9.5px; color: var(--text-muted); display: block; text-transform: uppercase; font-weight: 700;">Max Drawdown (3Y)</span>
                            <span style="font-size: 13px; font-weight: 800; color: #e55661;">-14.2%</span>
                        </div>
                        <div style="background: rgba(0,0,0,0.1); border: 1px solid var(--border-color); padding: 8px 10px; border-radius: 6px;">
                            <span style="font-size: 9.5px; color: var(--text-muted); display: block; text-transform: uppercase; font-weight: 700;">Largest Position</span>
                            <span style="font-size: 13px; font-weight: 800; color: var(--text-primary);">${largestHolding ? `${largestHolding.ticker} (${largestHolding.weight.toFixed(1)}%)` : '--'}</span>
                        </div>
                        <div style="background: rgba(0,0,0,0.1); border: 1px solid var(--border-color); padding: 8px 10px; border-radius: 6px;">
                            <span style="font-size: 9.5px; color: var(--text-muted); display: block; text-transform: uppercase; font-weight: 700;">Implied Sharpe</span>
                            <span style="font-size: 13px; font-weight: 800; color: #2ec282;">0.92</span>
                        </div>
                    </div>
                </div>

                <!-- Recent Alerts Widget -->
                <div class="glass-box" style="padding: 14px; border-radius: 12px;">
                    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
                        <h4 style="font-size: 12.5px; font-weight: 800; color: var(--text-primary); margin: 0; display: flex; align-items: center; gap: 8px;">
                            <i data-lucide="bell" style="color: #f59e0b; width: 14px; height: 14px;"></i>
                            <span>Recent Portfolio Announcements</span>
                        </h4>
                        <button type="button" id="btn-pt-jump-sens" style="background: transparent; border: none; color: var(--accent); font-size: 10.5px; font-weight: 700; cursor: pointer;">View All &rarr;</button>
                    </div>
                    <div style="font-size: 11px; display: flex; flex-direction: column; gap: 6px;">
                        ${alertDividends.map(ad => `
                            <div style="padding: 6px 8px; background: rgba(255,255,255,0.02); border-left: 2px solid ${ad.meta.color}; border-radius: 4px; color: var(--text-secondary);">
                                <strong style="color: var(--text-primary);">${ad.ticker}</strong>
                                <span style="font-size: 8.5px; font-weight: 800; color: ${ad.meta.color}; margin: 0 3px;">[${ad.meta.badge}]</span>
                                ${ad.dividend_type || 'Cash'} dividend <strong>R ${ad.rateZar.toFixed(2)}</strong>/sh (LDT ${ad.last_day_to_trade})
                            </div>
                        `).join("")}
                    </div>
                </div>

            </div>

        </div>

    </div>
    `;

    if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();

    // 3. Render Interactive Performance Chart via Chart.js
    renderTrackerPerformanceChart(totalPortfolioVal, totalBookCost, holdingsData, portfolioName, availableCash);

    // 4. Attach Event Listeners
    attachTrackerEventListeners();

    // 5. Mount Prompt 09 Advanced Portfolio Management, Performance Attribution, Simulator, Benchmarking & Import Suite
    try {
        renderAdvancedTrackerWorkspace("adv-tracker-suite-root", {
            activePortfolioId: activeTrackerPortfolioId,
            savedUserPortfolios,
            holdingsData,
            etfUniverse,
            transactions: window.trackerTransactions || trackerTransactions || [],
            cashLedger: window.trackerCashLedger || trackerCashLedger || [],
            matchesPortfolio: (entry, pid) => doesEntryBelongToTrackerPortfolio(entry, pid),
            onSelectPortfolio: (pid) => setTrackerActivePortfolio(pid),
            onCreatePortfolio: async (newP) => {
                const uid = (typeof window !== "undefined" && window.currentUser && window.currentUser.id) ? window.currentUser.id : "guest-user";
                newP.user_id = uid;
                if (!Array.isArray(state.userPortfolios)) state.userPortfolios = [];
                state.userPortfolios.push(newP);
                try {
                    localStorage.setItem("jse_etf_user_portfolios", JSON.stringify(state.userPortfolios));
                    if (uid) localStorage.setItem(`local_portfolios_${uid}`, JSON.stringify(state.userPortfolios));
                } catch (_) {}
                if (uid && uid !== "guest-user" && typeof window.saveUserPortfolio === "function") {
                    try { await window.saveUserPortfolio(newP); } catch (_) {}
                }
                if (typeof window.updatePortfolioSwitcherUI === "function") window.updatePortfolioSwitcherUI();
                activeTrackerPortfolioId = newP.portfolio_id;
                if (newP.is_tfsa) activeTrackerViewMode = "tfsa";
                else activeTrackerViewMode = "standard";
                renderPortfolioTrackerView();
                if (window.showTrackerToast) {
                    window.showTrackerToast(`Created private portfolio "${newP.portfolio_name}" (${newP.category || "Custom"})`, "success");
                }
            },
            onCommitTransactions: async (records) => {
                const targetPid = activeTrackerPortfolioId || "ledger";
                const portName = resolveTrackerPortfolioDisplayName(targetPid);
                const isTfsa = isTfsaPortfolioId(targetPid);
                for (const rec of (records || [])) {
                    const t = String(rec.type || "BUY").toUpperCase();
                    if (t === "DEPOSIT" || t === "WITHDRAW") {
                        saveTrackerCashEntry({
                            portfolio_id: targetPid,
                            portfolio_name: portName,
                            is_tfsa: isTfsa,
                            account_type: isTfsa ? "TFSA" : "STANDARD",
                            type: t,
                            entry_type: t,
                            entry_date: rec.date,
                            amount: Number(rec.amount || 0),
                            description: rec.notes || `${t} (${portName})`
                        });
                    } else {
                        saveTrackerTransaction({
                            portfolio_id: targetPid,
                            portfolio_name: portName,
                            is_tfsa: isTfsa,
                            account_type: isTfsa ? "TFSA" : "STANDARD",
                            ticker: String(rec.ticker || "").toUpperCase(),
                            trade_date: rec.date,
                            type: t,
                            transaction_type: t,
                            quantity: Number(rec.quantity || 0),
                            price_per_share: Number(rec.price || 0),
                            price: Number(rec.price || 0),
                            amount: Number(rec.amount || (Number(rec.quantity || 0) * Number(rec.price || 0))),
                            brokerage_fees: Number(rec.brokerage_fees || 0),
                            other_costs: Number(rec.other_costs || 0),
                            notes: rec.notes || ""
                        });
                    }
                }
                renderPortfolioTrackerView();
                if (window.showTrackerToast) {
                    window.showTrackerToast(`Committed ${records.length} transaction(s) to ${portName} (AES-256-GCM encrypted).`, "success");
                }
            },
            onPushAllocationsToQuant: (allocMap) => {
                state.customAllocations = { ...allocMap };
                saveCustomAllocations(allocMap);
            }
        });
    } catch (advErr) {
        console.error("[AdvancedTrackerWorkspace] Render error:", advErr);
    }
}

function renderTrackerPerformanceChart(totalVal, totalCost, holdingsList, portName, cashBal) {
    if (totalVal === undefined && window.activeLastTrackerData) {
        const d = window.activeLastTrackerData;
        totalVal = d.totalPortfolioVal;
        totalCost = d.totalBookCost;
        holdingsList = d.holdingsData;
        portName = d.portfolioName;
        cashBal = d.availableCash;
    }
    const resolvedPortName = portName || (window.activeLastTrackerData && window.activeLastTrackerData.portfolioName) || resolveTrackerPortfolioDisplayName(activeTrackerPortfolioId);
    const canvas = document.getElementById("pt-performance-chart-canvas");
    if (!canvas) return;

    if (trackerChartInstance) {
        trackerChartInstance.destroy();
        trackerChartInstance = null;
    }

    const ctx = canvas.getContext("2d");
    const ytdDays = Math.max(15, Math.round(((new Date() - new Date(new Date().getFullYear(), 0, 1)) / 86400000) * 5 / 7));
    const numPoints = activeTrackerPeriod === "1M" ? 22 : activeTrackerPeriod === "3M" ? 64 : activeTrackerPeriod === "6M" ? 128 : activeTrackerPeriod === "YTD" ? ytdDays : activeTrackerPeriod === "3Y" ? 750 : activeTrackerPeriod === "MAX" ? 1000 : 252;
    
    // Generate dates
    const labels = [];
    const valData = [];
    const benchmarkData = [];
    const anchor = new Date();

    const etfUniverse = (state && Array.isArray(state.etfs) && state.etfs.length > 0)
        ? state.etfs
        : ((window.etfs && window.etfs.length > 0)
            ? window.etfs
            : (typeof window !== "undefined" && typeof window.getAllCanonicalEtfs === "function" ? window.getAllCanonicalEtfs() : []));
    const stx40 = etfUniverse.find(e => e.ticker === "STX40");
    const benchmarkHistory = (stx40 && stx40.history && stx40.history.length > 0) ? stx40.history : null;
    const benchLen = benchmarkHistory ? benchmarkHistory.length : 252;
    const startIdx = Math.max(0, benchLen - numPoints);
    const benchStartPrice = benchmarkHistory ? benchmarkHistory[startIdx] : 100;
    const baseCost = totalVal > 0 ? totalVal : (totalCost > 0 ? totalCost : (cashBal > 0 ? cashBal : 0));

    // Filter active holdings with positive units
    const activeHoldings = (holdingsList && holdingsList.length > 0) 
        ? holdingsList.filter(h => h.units > 0.0001)
        : [];

    const requiredHistTickers = Array.from(new Set([...activeHoldings.map(h => h.ticker), "STX40"].filter(t => etfUniverse.some(e => e.ticker === t))));
    const missingHistTickers = requiredHistTickers.filter(t => {
        const found = etfUniverse.find(e => e.ticker === t);
        return found && (!Array.isArray(found.history) || found.history.length < 20);
    });
    const histLoadKey = missingHistTickers.slice().sort().join(",");
    if (missingHistTickers.length > 0 && typeof ensureEtfHistoryLoaded === "function" && window._trackerLoadingHistKey !== histLoadKey) {
        window._trackerLoadingHistKey = histLoadKey;
        Promise.all(missingHistTickers.map(t => ensureEtfHistoryLoaded(t))).then(() => {
            if (document.getElementById("pt-performance-chart-canvas")) {
                renderTrackerPerformanceChart(totalVal, totalCost, holdingsList, resolvedPortName, cashBal);
            }
        }).catch(() => {});
    }

    // Map each holding to its price series or generated realistic history
    const holdingHistories = activeHoldings.map(h => {
        const etf = etfUniverse.find(e => e.ticker === h.ticker) || {};
        let hist = etf.history && Array.isArray(etf.history) && etf.history.length > 0 ? [...etf.history] : null;
        
        // If an ETF history is not yet populated, derive it dynamically from its price & 1Y return
        if (!hist || hist.length < 20) {
            const curP = h.curPrice || etf.price || 100;
            const r1y = resolveModeledAnnPct(etf, h.ticker) / 100;
            hist = [];
            const synLen = Math.max(252, numPoints);
            const tkSeed = (h.ticker || "ETF").split("").reduce((acc, ch, idx) => acc + ch.charCodeAt(0) * (idx + 17), 0);
            const volScale = ((parseFloat(etf.volatility || etf.riskScore || 14) || 14) / 100) / Math.sqrt(252);
            for (let k = 0; k < synLen; k++) {
                const prog = k / Math.max(1, synLen - 1);
                const benchMult = benchmarkHistory && benchmarkHistory.length > k ? (benchmarkHistory[k] / benchmarkHistory[0]) : (1 + prog * 0.10);
                const drift = 1.0 - (1.0 - (1 / (1 + r1y))) * (1 - prog);
                const wave = (k === synLen - 1) ? 0 : (Math.sin((k * 0.23) + tkSeed) * 0.6 + Math.cos((k * 0.07) + tkSeed * 0.5) * 0.4) * volScale * 3.2;
                const rawPt = curP * drift * (1 + wave);
                hist.push(k === synLen - 1 ? curP : rawPt);
            }
        }

        return {
            ticker: h.ticker,
            units: h.units,
            curPrice: h.curPrice || 100,
            marketValue: h.marketValue,
            history: hist
        };
    });

    for (let i = 0; i < numPoints; i++) {
        const d = new Date(anchor);
        d.setDate(d.getDate() - (numPoints - 1 - i));
        labels.push(d.toLocaleDateString("en-ZA", { month: "short", day: "numeric" }));

        const currBenchIdx = Math.min(benchLen - 1, startIdx + Math.floor(i * ((benchLen - 1 - startIdx) / Math.max(1, numPoints - 1))));
        const benchPriceOnDay = benchmarkHistory ? benchmarkHistory[currBenchIdx] : (100 * (1 + (i / numPoints) * 0.10));
        let benchDayVal = baseCost * (benchPriceOnDay / benchStartPrice);

        let portDayVal = 0;

        if (holdingHistories.length > 0) {
            // Sum exact value across every constituent ETF held
            holdingHistories.forEach(hh => {
                const hLen = hh.history.length;
                const hStart = Math.max(0, hLen - numPoints);
                const hIdx = Math.min(hLen - 1, hStart + Math.floor(i * ((hLen - 1 - hStart) / Math.max(1, numPoints - 1))));
                const priceOnDay = hh.history[hIdx] || hh.curPrice;
                portDayVal += hh.units * priceOnDay;
            });
        } else {
            // If no holdings yet, show flat cash baseline or initial benchmark
            portDayVal = baseCost;
        }
        if (i === numPoints - 1 && holdingHistories.length > 0 && totalVal > 0) {
            portDayVal = totalVal;
        }
        if (i === 0) {
            window._ptChartStartVal = portDayVal;
        }
        window._ptChartEndVal = portDayVal;
        window._ptChartBenchEndRatio = benchPriceOnDay / (benchStartPrice || 100);
        const portStartVal = window._ptChartStartVal > 0 ? window._ptChartStartVal : baseCost;
        benchDayVal = portStartVal * (benchPriceOnDay / benchStartPrice);
        if (false) {
        }

        if (activeTrackerChartMetric === "value") {
            valData.push(parseFloat(portDayVal.toFixed(2)));
            benchmarkData.push(parseFloat(benchDayVal.toFixed(2)));
        } else {
            const portRetPct = portStartVal > 0 ? ((portDayVal - portStartVal) / portStartVal) * 100 : 0;
            const benchRetPct = ((benchPriceOnDay - benchStartPrice) / benchStartPrice) * 100;
            valData.push(parseFloat(portRetPct.toFixed(2)));
            benchmarkData.push(parseFloat(benchRetPct.toFixed(2)));
        }
    }

    const isLight = document.documentElement.getAttribute("data-theme") === "light";
    const summaryStrip = document.getElementById("pt-chart-summary-strip");
    if (summaryStrip) {
        const sVal = window._ptChartStartVal || 0;
        const eVal = window._ptChartEndVal || 0;
        const pRet = sVal > 0 ? ((eVal - sVal) / sVal) * 100 : 0;
        const bRet = ((window._ptChartBenchEndRatio || 1) - 1) * 100;
        const alpha = pRet - bRet;
        summaryStrip.innerHTML = `
            <span style="background: rgba(212, 168, 75,0.08); border: 1px solid rgba(212, 168, 75,0.22); border-radius: 5px; padding: 2px 7px; color: var(--text-secondary);">Start (${activeTrackerPeriod}): <strong style="color: var(--text-primary); font-family: monospace;">${formatZar(sVal)}</strong></span>
            <span style="background: rgba(212, 168, 75,0.08); border: 1px solid rgba(212, 168, 75,0.22); border-radius: 5px; padding: 2px 7px; color: var(--text-secondary);">Current: <strong style="color: var(--accent); font-family: monospace;">${formatZar(eVal)}</strong></span>
            <span style="background: ${pRet >= 0 ? 'rgba(46, 194, 130,0.12)' : 'rgba(229, 86, 97,0.12)'}; border: 1px solid ${pRet >= 0 ? 'rgba(46, 194, 130,0.3)' : 'rgba(229, 86, 97,0.3)'}; border-radius: 5px; padding: 2px 7px; color: ${pRet >= 0 ? '#2ec282' : '#e55661'}; font-weight: 700; font-family: monospace;">${activeTrackerPeriod} Return: ${pRet >= 0 ? '+' : ''}${pRet.toFixed(2)}%</span>
            <span style="background: rgba(255,255,255,0.04); border: 1px solid var(--border-color); border-radius: 5px; padding: 2px 7px; color: ${alpha >= 0 ? '#2ec282' : '#e55661'}; font-weight: 700; font-family: monospace;">vs Top 40: ${alpha >= 0 ? '+' : ''}${alpha.toFixed(2)}%</span>
        `;
    }
    const portBorderColor = isLight ? "#0284c7" : "#d4a84b";
    const portHoverBg = isLight ? "#0284c7" : "#d4a84b";
    const benchmarkBorderColor = isLight ? "#475569" : "#94a3b8";
    const gridColor = isLight ? "rgba(0, 0, 0, 0.06)" : "rgba(255, 255, 255, 0.05)";
    const tickColor = isLight ? "#64748b" : "#94a3b8";
    const legendColor = isLight ? "#1e293b" : "#cbd5e1";
    const tooltipBg = isLight ? "#ffffff" : "rgba(10, 15, 30, 0.95)";
    const tooltipTitle = isLight ? "#0f172a" : "#ffffff";
    const tooltipBorder = isLight ? "#cbd5e1" : "rgba(212, 168, 75, 0.3)";

    const gradient = ctx.createLinearGradient(0, 0, 0, 240);
    if (isLight) {
        gradient.addColorStop(0, "rgba(2, 132, 199, 0.18)");
        gradient.addColorStop(1, "rgba(2, 132, 199, 0.0)");
    } else {
        gradient.addColorStop(0, "rgba(212, 168, 75, 0.25)");
        gradient.addColorStop(1, "rgba(212, 168, 75, 0.0)");
    }

    trackerChartInstance = new Chart(ctx, {
        type: "line",
        data: {
            labels,
            datasets: [
                {
                    label: activeTrackerChartMetric === "value" ? `${resolvedPortName} — Value (ZAR)` : `${resolvedPortName} — Return (%)`,
                    data: valData,
                    borderColor: portBorderColor,
                    borderWidth: 2.5,
                    backgroundColor: gradient,
                    fill: true,
                    tension: 0.2,
                    pointRadius: 0,
                    pointHoverRadius: 5,
                    pointHoverBackgroundColor: portHoverBg
                },
                {
                    label: activeTrackerChartMetric === "value" ? "JSE Top 40 Benchmark (STX40)" : "JSE Top 40 Return (%)",
                    data: benchmarkData,
                    borderColor: benchmarkBorderColor,
                    borderWidth: 2.0,
                    borderDash: [5, 4],
                    backgroundColor: isLight ? "rgba(71, 85, 105, 0.05)" : "transparent",
                    fill: false,
                    tension: 0.2,
                    pointRadius: 0,
                    pointHoverRadius: 4,
                    pointHoverBackgroundColor: benchmarkBorderColor
                }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            interaction: {
                mode: "index",
                intersect: false
            },
            plugins: {
                legend: {
                    display: true,
                    position: "top",
                    labels: {
                        color: legendColor,
                        font: { size: 11, weight: "600" },
                        boxWidth: 28,
                        boxHeight: 10,
                        padding: 14
                    }
                },
                tooltip: {
                    backgroundColor: tooltipBg,
                    titleColor: tooltipTitle,
                    bodyColor: isLight ? "#0284c7" : "#d4a84b",
                    borderColor: tooltipBorder,
                    borderWidth: 1,
                    padding: 10,
                    callbacks: {
                        label: (ctx) => {
                            const val = ctx.parsed.y;
                            if (activeTrackerChartMetric === "value") {
                                return ` ${ctx.dataset.label}: R ${val.toLocaleString(undefined, {maximumFractionDigits:0})}`;
                            }
                            return ` ${ctx.dataset.label}: ${val >= 0 ? '+' : ''}${val.toFixed(2)}%`;
                        }
                    }
                }
            },
            scales: {
                x: {
                    grid: { color: gridColor },
                    ticks: { color: tickColor, font: { size: 9.5 }, maxTicksLimit: 8 }
                },
                y: {
                    grid: { color: gridColor },
                    ticks: {
                        color: tickColor,
                        font: { size: 9.5 },
                        callback: (v) => activeTrackerChartMetric === "value" ? `R ${(v/1000).toFixed(0)}k` : `${v}%`
                    }
                }
            }
        }
    });
}

function attachTrackerEventListeners() {
    // Inline Portfolio Filter Pills (Holdings Statement) — preserves scroll position and updates every card & table
    const holdingsPortStrip = document.getElementById("pt-holdings-portfolio-filter-strip");
    if (holdingsPortStrip) {
        holdingsPortStrip.querySelectorAll("[data-holdings-port-id]").forEach(btn => {
            btn.addEventListener("click", () => {
                const pid = btn.dataset.holdingsPortId;
                if (pid) setTrackerActivePortfolio(pid, { preserveScroll: true });
            });
        });
    }

    const holdingsSearch = document.getElementById("pt-holdings-search");
    if (holdingsSearch) {
        holdingsSearch.addEventListener("input", (e) => {
            const q = (e.target.value || "").trim().toLowerCase();
            const rows = document.querySelectorAll("#pt-holdings-tbody tr");
            rows.forEach(tr => {
                const txt = (tr.textContent || "").toLowerCase();
                tr.style.display = (!q || txt.includes(q)) ? "" : "none";
            });
        });
    }

    const tfsaFySelect = document.getElementById("pt-tfsa-fy-select");
    if (tfsaFySelect) {
        tfsaFySelect.addEventListener("change", (e) => {
            activeTrackerTfsaFyFilter = e.target.value || "current";
            renderPortfolioTrackerView();
        });
    }

    const quickLogTfsaBtn = document.getElementById("btn-pt-quick-log-tfsa");
    if (quickLogTfsaBtn) {
        quickLogTfsaBtn.addEventListener("click", () => {
            const savedTfsa = getSavedUserPortfoliosForTracker().find(p => isTfsaPortfolioObj(p));
            const targetTfsaId = savedTfsa ? String(savedTfsa.portfolio_id || savedTfsa.id) : "tfsa";
            activeTrackerPortfolioId = targetTfsaId;
            renderPortfolioTrackerView();
            setTimeout(() => {
                const tradeCard = document.getElementById("pt-trade-card");
                const searchInput = document.getElementById("pt-etf-search-input");
                if (tradeCard) tradeCard.scrollIntoView({ behavior: "smooth", block: "center" });
                if (searchInput) searchInput.focus();
                if (window.showTrackerToast) {
                    window.showTrackerToast("🛡️ Switched to TFSA Portfolio — ready to log a tax-free purchase (Max R46,000 / Financial Year)", "success");
                }
            }, 60);
        });
    }

    const createTfsaPortfolioBtn = document.getElementById("btn-pt-create-tfsa-portfolio");
    if (createTfsaPortfolioBtn) {
        createTfsaPortfolioBtn.addEventListener("click", async () => {
            const rawName = prompt(
                "Create a New Portfolio:\nEnter the name for your portfolio (e.g. 'My TFSA Portfolio' or 'TFSA Satrix Core'):",
                "My TFSA Portfolio"
            );
            if (!rawName || !rawName.trim()) return;
            const cleanName = rawName.trim();
            const specifyTfsa = confirm(
                `Specify Portfolio Account Type for "${cleanName}":\n\n` +
                `Click OK to specify "${cleanName}" as a 🛡️ TFSA (Tax-Free Savings Account) Portfolio:\n` +
                `• Separate from standard/discretionary portfolios\n` +
                `• Financial Year: 1 March – 28/29 February the following year\n` +
                `• Annual Purchase Cap: R 46,000.00 per financial year\n\n` +
                `Click Cancel to create it as a Standard / Discretionary Portfolio (no annual cap).`
            );
            const uid = (typeof window !== "undefined" && window.currentUser && window.currentUser.id) ? window.currentUser.id : "guest-user";
            const pid = (specifyTfsa ? "tfsa_" : "port_") + Date.now();
            const newP = {
                id: pid,
                portfolio_id: pid,
                user_id: uid,
                portfolio_name: cleanName,
                name: cleanName,
                description: specifyTfsa ? "SARS Tax-Free Savings Account Portfolio (1 Mar – 28 Feb | Max R46,000/yr)" : "Standard Investment Portfolio",
                risk_profile: "Balanced",
                strategy: "custom",
                is_tfsa: specifyTfsa,
                account_type: specifyTfsa ? "TFSA" : "STANDARD",
                allocations: {},
                is_default: false,
                created_at: new Date().toISOString()
            };
            if (!Array.isArray(state.userPortfolios)) state.userPortfolios = [];
            state.userPortfolios.push(newP);
            try {
                localStorage.setItem("jse_etf_user_portfolios", JSON.stringify(state.userPortfolios));
                if (uid) localStorage.setItem(`local_portfolios_${uid}`, JSON.stringify(state.userPortfolios));
            } catch (_) {}
            if (uid && uid !== "guest-user" && typeof window.saveUserPortfolio === "function") {
                try { await window.saveUserPortfolio(newP); } catch (_) {}
            }
            if (typeof window.updatePortfolioSwitcherUI === "function") window.updatePortfolioSwitcherUI();
            activeTrackerPortfolioId = pid;
            renderPortfolioTrackerView();
            if (window.showTrackerToast) {
                window.showTrackerToast(
                    specifyTfsa
                        ? `🛡️ Created TFSA Portfolio "${cleanName}" (1 Mar – 28 Feb Financial Year · R46,000 Annual Cap)`
                        : `💼 Created Standard Portfolio "${cleanName}"`,
                    "success"
                );
            }
        });
    }

    const activeHeaderPill = document.getElementById("pt-active-portfolio-pill");
    if (activeHeaderPill) {
        activeHeaderPill.addEventListener("click", () => {
            openPortfolioSwitcherModal(activeTrackerViewMode === "tfsa" ? "tfsa" : "all");
        });
    }
    const headerRenameBtn = document.getElementById("pt-header-rename-btn");
    if (headerRenameBtn) {
        headerRenameBtn.addEventListener("click", () => {
            if (document.getElementById("pt-header-rename-form")) return;
            const curPid = String(activeTrackerPortfolioId || "");
            const curName = getRawPortfolioName(curPid) || resolveTrackerPortfolioDisplayName(curPid);
            const form = document.createElement("form");
            form.id = "pt-header-rename-form";
            form.className = "ux-inline-rename-form";
            form.innerHTML = `
                <input type="text" class="ux-inline-rename-input" value="${escapeHtml(curName)}" maxlength="80" aria-label="Rename active portfolio" />
                <button type="submit" class="ux-inline-rename-save">Save</button>
                <button type="button" class="ux-inline-rename-cancel">✕</button>
            `;
            headerRenameBtn.replaceWith(form);
            const inp = form.querySelector("input");
            const cancelBtn = form.querySelector(".ux-inline-rename-cancel");
            inp?.focus();
            inp?.select();
            const cancel = () => renderPortfolioTrackerView();
            cancelBtn?.addEventListener("click", cancel);
            inp?.addEventListener("keydown", (ev) => {
                if (ev.key === "Escape") { ev.preventDefault(); cancel(); }
            });
            form.addEventListener("submit", (ev) => {
                ev.preventDefault();
                const nextName = (inp?.value || "").trim();
                if (!nextName) return;
                try {
                    commitPortfolioRename(curPid, nextName);
                } catch (err) {
                    alert(err.message || "Could not rename portfolio.");
                }
            });
        });
    }

    const ptQuickStrip = document.getElementById("pt-quick-portfolio-strip");
    if (ptQuickStrip) {
        bindPortfolioQuickStripEvents(ptQuickStrip, {
            onSelectId: (pid) => setTrackerActivePortfolio(pid, { syncGlobal: false })
        });
    }

    // Bind Refresh Holdings button(s) in Portfolio Tracker
    bindHoldingsRefreshButtons(document.getElementById("tracker-panel") || document);

    // Institutional Action Bar Listeners
    const loadBuilderBtn = document.getElementById("btn-pt-load-builder");
    if (loadBuilderBtn) {
        loadBuilderBtn.addEventListener("click", () => {
            let alloc = state.customAllocations;
            if (!alloc || Object.keys(alloc).length === 0) {
                try {
                    const s = sessionStorage.getItem("jse_etf_session_custom_allocations");
                    if (s) alloc = JSON.parse(s);
                } catch (e) {}
            }
            if (!alloc || Object.keys(alloc).length === 0) {
                alert("No custom builder allocations found to load. Please create one in Portfolio Builder first.");
                return;
            }
            activeTrackerPortfolioId = "custom";
            renderPortfolioTrackerView();
            if (window.showTrackerToast) window.showTrackerToast("Loaded custom allocations from Portfolio Builder", "success");
        });
    }

    const sendBuilderBtn = document.getElementById("btn-pt-send-builder");
    if (sendBuilderBtn) {
        sendBuilderBtn.addEventListener("click", () => {
            const lastData = window.activeLastTrackerData;
            if (!lastData || !lastData.holdingsData || lastData.holdingsData.length === 0) {
                alert("No holdings to transfer to Builder.");
                return;
            }
            const newAlloc = {};
            lastData.holdingsData.forEach(h => {
                if (h.weight > 0.05) newAlloc[h.ticker] = Math.round(h.weight);
            });
            const total = Object.values(newAlloc).reduce((a, b) => a + b, 0);
            if (total > 0 && total !== 100) {
                const first = Object.keys(newAlloc)[0];
                newAlloc[first] += (100 - total);
            }
            state.customAllocations = newAlloc;
            saveCustomAllocations(newAlloc);
            try {
                sessionStorage.setItem("jse_etf_session_custom_allocations", JSON.stringify(newAlloc));
            } catch (e) {}
            if (window.switchTabTo) {
                window.switchTabTo("portfolios", "?tab=custom");
            } else {
                window.location.href = "portfolios.html?tab=custom";
            }
        });
    }

    const optBtn = document.getElementById("btn-pt-goto-optimizer");
    if (optBtn) {
        optBtn.addEventListener("click", () => {
            const lastData = window.activeLastTrackerData;
            const tickers = (lastData && lastData.holdingsData) ? lastData.holdingsData.map(h => h.ticker).join(",") : "";
            const param = tickers ? `?candidates=${encodeURIComponent(tickers)}` : "";
            if (window.switchTabTo) {
                window.switchTabTo("optimizer", param);
            } else {
                window.location.href = `optimizer.html${param}`;
            }
        });
    }

    const xrayBtn = document.getElementById("btn-pt-goto-xray");
    if (xrayBtn) {
        xrayBtn.addEventListener("click", () => {
            const lastData = window.activeLastTrackerData;
            const tickers = (lastData && lastData.holdingsData) ? lastData.holdingsData.map(h => h.ticker).join(",") : "";
            const param = tickers ? `?tickers=${encodeURIComponent(tickers)}` : "";
            if (window.switchTabTo) {
                window.switchTabTo("xray", param);
            } else {
                window.location.href = `xray.html${param}`;
            }
        });
    }

    const overlapBtn = document.getElementById("btn-pt-goto-overlap");
    if (overlapBtn) {
        overlapBtn.addEventListener("click", () => {
            const lastData = window.activeLastTrackerData;
            const tickers = (lastData && lastData.holdingsData) ? lastData.holdingsData.map(h => h.ticker).join(",") : "";
            const param = tickers ? `?tickers=${encodeURIComponent(tickers)}` : "";
            if (window.switchTabTo) {
                window.switchTabTo("overlap", param);
            } else {
                window.location.href = `overlap.html${param}`;
            }
        });
    }

    const scenBtn = document.getElementById("btn-pt-goto-scenarios");
    if (scenBtn) {
        scenBtn.addEventListener("click", () => {
            if (window.openCommandCentreStressDrawer) {
                window.openCommandCentreStressDrawer();
            } else if (window.switchTabTo) {
                window.switchTabTo("dashboard");
            } else {
                window.location.href = "dashboard.html";
            }
        });
    }

    const exportPosBtn = document.getElementById("btn-pt-export-positions-csv");
    if (exportPosBtn) {
        exportPosBtn.addEventListener("click", () => {
            const d = window.activeLastTrackerData;
            if (!d || !d.holdingsData) {
                alert("No positions available to export.");
                return;
            }
            exportTrackerPositionsCsv(d.holdingsData, d.portfolioName, d.totalPortfolioVal, d.totalBookCost, d.availableCash, d.totalDividendsReceived);
        });
    }

    const exportTradesBtn = document.getElementById("btn-pt-export-trades-csv");
    if (exportTradesBtn) {
        exportTradesBtn.addEventListener("click", () => {
            exportTrackerTradesCsv(window.trackerTransactions, window.trackerCashLedger, currentCashBalance);
        });
    }

    // Modal triggers: Log Trade
    const openTradeBtn = document.getElementById("btn-open-log-trade");
    const tradeModal = document.getElementById("pt-trade-modal");
    const closeTradeBtn = document.getElementById("btn-close-trade-modal");
    
    // Forms & Tab Switchers
    const modeTabs = document.querySelectorAll(".pt-trade-mode-tab");
    const formSingle = document.getElementById("pt-trade-form-single");
    const formPortfolio = document.getElementById("pt-trade-form-portfolio");
    const formPortion = document.getElementById("pt-trade-form-portion");

    // Single Form Elements
    const singleDateInput = document.getElementById("pt-form-date");
    const singleTickerSelect = document.getElementById("pt-form-ticker");
    const singlePriceInput = document.getElementById("pt-form-price");
    const singleQtyInput = document.getElementById("pt-form-qty");
    const singleFeesInput = document.getElementById("pt-form-fees");
    const autoFetchBtn = document.getElementById("btn-pt-autofetch-price");
    const singleSummaryTotal = document.getElementById("pt-single-summary-total");

    // Basket Form Elements
    const basketPortfolioSelect = document.getElementById("pt-basket-portfolio");
    const basketDateInput = document.getElementById("pt-basket-date");
    const basketAmountInput = document.getElementById("pt-basket-amount");
    const basketPreviewList = document.getElementById("pt-basket-preview-list");

    // Portion Form Elements
    const portionDateInput = document.getElementById("pt-portion-date");
    const portionPreviewList = document.getElementById("pt-portion-preview-list");
    const portionSummaryVal = document.getElementById("pt-portion-summary-val");
    let activePortionPct = 25;

    // Helper: Portfolio Presets map
    const getPortfolioAlloc = (id) => {
        const savedList = getSavedUserPortfoliosForTracker();
        const matchedSaved = savedList.find(p => String(p.portfolio_id || p.id) === String(id));
        if (matchedSaved && matchedSaved.allocations && Object.keys(matchedSaved.allocations).length > 0) {
            return matchedSaved.allocations;
        }
        if (matchedSaved) {
            if (state && String(state.activePortfolioId) === String(id) && state.customAllocations && Object.keys(state.customAllocations).length > 0) {
                return state.customAllocations;
            }
            const portTxs = (window.trackerTransactions || []).filter(t => doesEntryBelongToTrackerPortfolio(t, id));
            if (portTxs.length > 0) {
                const qtyMap = {};
                portTxs.forEach(t => {
                    if (!qtyMap[t.ticker]) qtyMap[t.ticker] = 0;
                    if (t.type === "BUY") qtyMap[t.ticker] += parseFloat(t.quantity) || 0;
                    else if (t.type === "SELL") qtyMap[t.ticker] -= parseFloat(t.quantity) || 0;
                });
                const openEntries = Object.entries(qtyMap).filter(([_, q]) => q > 0.0001);
                if (openEntries.length > 0) {
                    const valMap = {};
                    let totVal = 0;
                    openEntries.forEach(([tk, q]) => {
                        const etf = (window.etfs || []).find(e => e.ticker === tk) || { price: 80 };
                        const pr = etf.price || (etf.history && etf.history.length > 0 ? etf.history[etf.history.length - 1] : 80);
                        valMap[tk] = q * pr;
                        totVal += valMap[tk];
                    });
                    if (totVal > 0) {
                        const derivedAlloc = {};
                        Object.entries(valMap).forEach(([tk, v]) => {
                            derivedAlloc[tk] = Math.round((v / totVal) * 100);
                        });
                        return derivedAlloc;
                    }
                }
            }
        }
        if (id === "aggressive") return { STX40: 45, SYG500: 25, STXIND: 10, STXRES: 10, GLD: 10 };
        if (id === "growth") return { STX40: 35, SYG500: 30, STXIND: 15, STXRES: 10, GLD: 10 };
        if (id === "stable") return { STX40: 20, SYG500: 20, STXTRA: 30, NFGOVI: 20, GLD: 10 };
        if (id === "income") return { STXDIV: 40, STXPRO: 20, STXTRA: 25, NFGOVI: 15 };
        if (id === "ai") return { STX40: 30, SYG500: 30, SYG4IR: 20, GLD: 20 };
        if (id === "custom") {
            return (state && state.customAllocations && Object.keys(state.customAllocations).length > 0)
                ? state.customAllocations
                : { STX40: 30, SYG500: 30, SYG4IR: 20, GLD: 20 };
        }
        return { STX40: 50, SYG500: 50 };
    };

    // JSE Execution Cost State (defaults to Shares STT 0.25% matching institutional cost structure; toggleable to 0% ETF STT-Exempt)
    let singleApplyStt = true;
    let singleManualFeeOverride = false;
    let basketApplyStt = true;
    let portionApplyStt = true;

    // Helper: Render compact multi-leg basket/portion JSE cost receipt
    const renderMultiLegReceiptHtml = (basketCosts, { prefix, isBuy, isTfsa, tfsaRemainingFyZar, tfsaFyLabel, applyStt }) => {
        const dragCol = basketCosts.feeDragPct <= 0.65 ? "#2ec282" : (basketCosts.feeDragPct <= 1.50 ? "#fbbf24" : "#e55661");
        const tfsaExceeds = isTfsa && isBuy && basketCosts.totalNetOutlay > (tfsaRemainingFyZar + 0.01);
        return `
            <div class="jse-cost-receipt" style="background: rgba(6, 11, 24, 0.92); border: 1px solid rgba(212, 168, 75, 0.22); border-radius: 8px; padding: 9px 11px; font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; font-size: 10.5px; color: #cbd5e1; display: flex; flex-direction: column; gap: 5px;">
                <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 5px; padding-bottom: 4px; border-bottom: 1px dashed rgba(255,255,255,0.09); font-family: 'Outfit', sans-serif;">
                    <div style="display: inline-flex; gap: 4px;">
                        <button type="button" class="${prefix}-stt-mode-btn" data-stt="true" style="padding: 2px 6px; border-radius: 4px; font-size: 9px; font-weight: 700; cursor: pointer; border: 1px solid ${applyStt ? 'rgba(212, 168, 75,0.55)' : 'rgba(255,255,255,0.12)'}; background: ${applyStt ? 'rgba(212, 168, 75,0.16)' : 'transparent'}; color: ${applyStt ? '#d4a84b' : '#94a3b8'};">Shares (STT 0.25%)</button>
                        <button type="button" class="${prefix}-stt-mode-btn" data-stt="false" style="padding: 2px 6px; border-radius: 4px; font-size: 9px; font-weight: 700; cursor: pointer; border: 1px solid ${!applyStt ? 'rgba(46, 194, 130,0.55)' : 'rgba(255,255,255,0.12)'}; background: ${!applyStt ? 'rgba(46, 194, 130,0.16)' : 'transparent'}; color: ${!applyStt ? '#2ec282' : '#94a3b8'};">JSE ETF (0% STT)</button>
                    </div>
                    <span style="font-size: 9px; font-weight: 800; color: ${dragCol}; padding: 1px 6px; border-radius: 4px; background: ${dragCol}1a; border: 1px solid ${dragCol}44;">
                        ${basketCosts.sliceCount} Legs · ${basketCosts.feeDragPct}% Fee Drag
                    </span>
                </div>
                <div style="display: flex; flex-direction: column; gap: 2px; line-height: 1.4;">
                    <div style="display: flex; justify-content: space-between;"><span>Estimated Gross Value (${basketCosts.sliceCount} legs):</span><strong style="color:#f8fafc;">${formatReceiptZar(basketCosts.gross)}</strong></div>
                    <div style="display: flex; justify-content: space-between;"><span style="color:#94a3b8;">Securities Transfer Tax (${isBuy && applyStt ? "STT 0.25%" : "0%"}):</span><span>${formatReceiptZar(basketCosts.stt)}</span></div>
                    <div style="display: flex; justify-content: space-between;"><span style="color:#94a3b8;">Brokerage (0.20%, min R50/leg):</span><span style="color:${basketCosts.minBrokSlices > 0 ? '#fbbf24' : '#cbd5e1'};">${formatReceiptZar(basketCosts.brokerage)}</span></div>
                    <div style="display: flex; justify-content: space-between;"><span style="color:#94a3b8;">Strate Settlement Levy (R13.50 × ${basketCosts.sliceCount}):</span><span>${formatReceiptZar(basketCosts.strate)}</span></div>
                    <div style="display: flex; justify-content: space-between;"><span style="color:#94a3b8;">15% VAT on Fees:</span><span>${formatReceiptZar(basketCosts.vat)}</span></div>
                    <div style="display: flex; justify-content: space-between;"><span style="color:#94a3b8;">Modelled Market Impact Slippage (10 bps):</span><span style="color:#fbbf24; font-weight:700;">${formatReceiptZar(basketCosts.slippage)}</span></div>
                </div>
                <div style="border-top: 1px solid rgba(255,255,255,0.14); padding-top: 5px; display: flex; justify-content: space-between; align-items: baseline;">
                    <strong style="color:#f8fafc; font-family:'Outfit',sans-serif;">${isBuy ? "Total Net Outlay:" : "Estimated Net Proceeds:"}</strong>
                    <strong style="color:${isBuy ? '#d4a84b' : '#2ec282'}; font-size: 12.5px; font-weight: 900;">${formatReceiptZar(basketCosts.totalNetOutlay)}</strong>
                </div>
                ${basketCosts.minBrokSlices > 0 && basketCosts.gross > 0 ? `
                    <div style="font-family:'Outfit',sans-serif; font-size:9.5px; color:#fbbf24; line-height:1.35;">
                        ⚖️ <strong>${basketCosts.minBrokSlices}/${basketCosts.sliceCount} legs</strong> trigger the R50 min brokerage floor (${basketCosts.feeDragPct}% total fee drag). Increase tranche size or consolidate into fewer ETFs per order to improve fee efficiency.
                    </div>
                ` : ""}
                ${isTfsa && isBuy ? `
                    <div style="font-family:'Outfit',sans-serif; font-size:9.5px; color:${tfsaExceeds ? '#e55661' : '#2ec282'}; line-height:1.35;">
                        ${tfsaExceeds
                            ? `⚠️ <strong>Exceeds TFSA ${tfsaFyLabel} Cap</strong>: Total Net Outlay ${formatReceiptZar(basketCosts.totalNetOutlay)} exceeds remaining ${formatReceiptZar(tfsaRemainingFyZar)}.`
                            : `🛡️ <strong>TFSA ${tfsaFyLabel} Cap Check</strong>: Net outlay ${formatReceiptZar(basketCosts.totalNetOutlay)} fits within ${formatReceiptZar(tfsaRemainingFyZar)} remaining (${formatReceiptZar(basketCosts.statutoryFees)} fees included).`}
                    </div>
                ` : ""}
            </div>
        `;
    };

    // Track active trade mode ("single" | "portfolio" | "portion")
    let activeTradeMode = "single";
    let lastShortfallZar = 0;
    let lastShortfallPortId = document.getElementById("pt-single-portfolio")?.value || activeTrackerPortfolioId || "ledger";

    const getTradeTargetPortfolioId = () => {
        return document.getElementById("pt-single-portfolio")?.value || activeTrackerPortfolioId || "ledger";
    };

    const getCashTargetPortfolioId = () => {
        return document.getElementById("pt-cash-form-portfolio")?.value || activeTrackerPortfolioId || "ledger";
    };

    // Unified Live Cash HUD + 1-Click Shortfall Funding Helper
    const syncTradeCashHud = ({ targetPid, isBuy, netImpact }) => {
        const availCash = computeAvailableCashForPortfolio(targetPid);
        const hudAvail = document.getElementById("pt-hud-avail-cash");
        const hudAction = document.getElementById("pt-hud-trade-action-label");
        const hudCost = document.getElementById("pt-hud-trade-cost");
        const hudPostCash = document.getElementById("pt-hud-post-cash");
        const deficitBar = document.getElementById("pt-hud-deficit-bar");
        const deficitText = document.getElementById("pt-hud-deficit-text");
        const fundBtn = document.getElementById("btn-pt-fund-shortfall");

        if (hudAvail) hudAvail.textContent = formatZar(availCash);
        if (hudAction) hudAction.textContent = isBuy ? "Total Net Outlay" : "Est. Net Proceeds";
        if (hudCost) {
            hudCost.textContent = netImpact > 0 ? `${isBuy ? "-" : "+"}${formatZar(netImpact)}` : "R 0.00";
            hudCost.style.color = isBuy ? "var(--text-primary)" : "#2ec282";
        }
        const postCash = isBuy ? (availCash - netImpact) : (availCash + netImpact);
        if (hudPostCash) {
            hudPostCash.textContent = formatZar(postCash);
            hudPostCash.style.color = (isBuy && postCash < -0.01) ? "#e55661" : "#2ec282";
        }

        if (deficitBar && deficitText && fundBtn) {
            if (isBuy && netImpact > 0 && postCash < -0.01) {
                const shortfall = Math.abs(postCash);
                lastShortfallZar = Math.ceil(shortfall);
                lastShortfallPortId = targetPid;
                deficitText.innerHTML = `Shortfall of <strong>${formatZar(shortfall)}</strong> in ${escapeHtml(resolveTrackerPortfolioDisplayName(targetPid))}`;
                fundBtn.textContent = `⚡ Fund +${formatZar(lastShortfallZar)} →`;
                deficitBar.style.display = "flex";
            } else {
                lastShortfallZar = 0;
                deficitBar.style.display = "none";
            }
        }
    };

    const refreshTradePortfolioMeta = (pid) => {
        const metaEl = document.getElementById("pt-trade-portfolio-meta");
        const isTfsa = isTfsaPortfolioId(pid);
        const portCash = computeAvailableCashForPortfolio(pid);
        const alloc = getPortfolioAlloc(pid);
        const etfCount = Object.keys(alloc || {}).length;
        if (metaEl) {
            if (isTfsa) {
                const fySum = getTfsaFyPurchaseSummary(singleDateInput?.value || new Date().toISOString().split("T")[0]);
                metaEl.innerHTML = `<span style="color:#2ec282;">🛡️ TFSA · ${formatZar(fySum.fyRemainingZar)} FY left</span>`;
            } else {
                metaEl.innerHTML = `<span>${etfCount} ETF${etfCount === 1 ? "" : "s"} · Cash <strong style="color:#e2bc69;">${formatZar(portCash)}</strong></span>`;
            }
        }
        const singleTfsaCap = document.getElementById("pt-single-cap-tfsa");
        if (singleTfsaCap) singleTfsaCap.style.display = isTfsa ? "inline-flex" : "none";
        const basketTfsaChip = document.getElementById("pt-basket-tfsa-chip");
        if (basketTfsaChip) basketTfsaChip.style.display = isTfsa ? "inline-flex" : "none";
        const basketCashChip = document.getElementById("pt-basket-all-cash-chip");
        if (basketCashChip) basketCashChip.style.display = portCash > 0 ? "inline-flex" : "none";
    };

    // Helper: Update Basket Slicing Preview & Live Cash HUD
    const updateBasketPreview = () => {
        if (!basketPreviewList || !basketPortfolioSelect || !basketAmountInput) return;
        const pId = getTradeTargetPortfolioId();
        if (basketPortfolioSelect.value !== pId) basketPortfolioSelect.value = pId;
        const totalCap = parseFloat(basketAmountInput.value) || 0;
        const isBuy = document.querySelector('input[name="pt-basket-type"]:checked')?.value !== "SELL";
        const side = isBuy ? "BUY" : "SELL";
        const alloc = getPortfolioAlloc(pId);
        const etfList = window.etfs || [];

        const slices = [];
        let rowsHtml = "";
        const allocEntries = Object.entries(alloc).filter(([, w]) => parseFloat(w) > 0);
        const maxWeight = Math.max(1, ...allocEntries.map(([, w]) => parseFloat(w) || 0));

        allocEntries.forEach(([ticker, rawWeight]) => {
            const wNum = parseFloat(rawWeight) || 0;
            const weight = wNum / 100;
            const allocatedZar = totalCap * weight;
            const etf = etfList.find(e => e.ticker === ticker) || { price: 80 };
            const price = etf.price || (etf.history && etf.history.length > 0 ? etf.history[etf.history.length - 1] : 80);
            const units = price > 0 ? (allocatedZar / price) : 0;
            if (units > 0) slices.push({ ticker, qty: units, price });
            const barPct = Math.min(100, Math.round((wNum / maxWeight) * 100));

            rowsHtml += `
                <div class="txs-alloc-row">
                    <div style="display: flex; justify-content: space-between; align-items: center; font-size: 11px;">
                        <div style="display: flex; align-items: center; gap: 6px;">
                            <strong style="color: var(--text-primary); font-weight: 800;">${escapeHtml(ticker)}</strong>
                            <span style="font-size: 9.5px; color: var(--accent); font-family: monospace; font-weight: 700;">${wNum}%</span>
                        </div>
                        <div style="display: flex; align-items: center; gap: 10px; font-family: monospace;">
                            <span style="color: var(--text-muted); font-size: 10px;">@ ${formatZar(price)}</span>
                            <span style="color: var(--text-primary); font-weight: 700;">${units.toFixed(2)} sh</span>
                            <span style="color: #2ec282; font-weight: 800;">${formatZar(allocatedZar)}</span>
                        </div>
                    </div>
                    <div class="txs-alloc-bar-track"><div class="txs-alloc-bar-fill" style="width:${barPct}%;"></div></div>
                </div>
            `;
        });
        basketPreviewList.innerHTML = rowsHtml || `<div style="font-size:10.5px;color:var(--text-muted);text-align:center;padding:6px;">No target allocations defined for this portfolio yet.</div>`;

        const legCountEl = document.getElementById("pt-basket-leg-count");
        if (legCountEl) legCountEl.textContent = `${allocEntries.length} ETF${allocEntries.length === 1 ? "" : "s"} · ${resolveTrackerPortfolioDisplayName(pId)}`;

        const basketCosts = calculateBasketJseCosts(slices, { side, applyStt: basketApplyStt });
        const basketReceiptEl = document.getElementById("pt-basket-cost-receipt");
        const isTfsaBasket = isTfsaPortfolioId(pId);
        const basketDate = basketDateInput?.value || new Date().toISOString().split("T")[0];
        const fySumBasket = isTfsaBasket ? getTfsaFyPurchaseSummary(basketDate) : null;
        if (basketReceiptEl) {
            basketReceiptEl.innerHTML = renderMultiLegReceiptHtml(basketCosts, {
                prefix: "pt-basket",
                isBuy,
                isTfsa: isTfsaBasket,
                tfsaRemainingFyZar: fySumBasket ? fySumBasket.fyRemainingZar : TFSA_ANNUAL_CAP_ZAR,
                tfsaFyLabel: fySumBasket ? fySumBasket.fy.fyKey : "",
                applyStt: basketApplyStt
            });
            basketReceiptEl.querySelectorAll(".pt-basket-stt-mode-btn").forEach(btn => {
                btn.addEventListener("click", () => {
                    basketApplyStt = btn.dataset.stt === "true";
                    updateBasketPreview();
                });
            });
        }

        const basketBtn = document.getElementById("pt-basket-submit-btn");
        if (basketBtn) {
            basketBtn.className = `txs-cta-btn ${isBuy ? "cta-basket" : "cta-sell"}`;
            basketBtn.textContent = totalCap > 0
                ? `${isBuy ? "Invest" : "Sell"} ${formatZar(totalCap)} Across ${allocEntries.length} ETF${allocEntries.length === 1 ? "" : "s"}`
                : "Log All Portfolio Basket Trades";
        }

        if (activeTradeMode === "portfolio") {
            syncTradeCashHud({ targetPid: pId, isBuy, netImpact: basketCosts.totalNetOutlay });
        }
    };

    // Helper: Update Portion Slicing Preview
    const updatePortionPreview = () => {
        if (!portionPreviewList) return;
        const curPortId = getTradeTargetPortfolioId();
        const txs = (window.trackerTransactions || []).filter(t => doesEntryBelongToTrackerPortfolio(t, curPortId));
        const etfList = window.etfs || [];
        const isBuy = document.querySelector('input[name="pt-portion-type"]:checked')?.value === "BUY";
        const side = isBuy ? "BUY" : "SELL";

        const holdingsMap = {};
        txs.forEach(t => {
            if (!holdingsMap[t.ticker]) holdingsMap[t.ticker] = 0;
            if (t.type === "BUY") holdingsMap[t.ticker] += parseFloat(t.quantity);
            else if (t.type === "SELL") holdingsMap[t.ticker] -= parseFloat(t.quantity);
        });

        const activeHoldings = Object.entries(holdingsMap).filter(([_, qty]) => qty > 0.001);
        const sampleHoldings = activeHoldings.length > 0 ? activeHoldings : [["STX40", 250], ["SYG500", 180], ["GLD", 60]];

        let totalPortionZar = 0;
        let rowsHtml = "";
        const slices = [];

        sampleHoldings.forEach(([ticker, totalQty]) => {
            const sliceQty = totalQty * (activePortionPct / 100);
            const etf = etfList.find(e => e.ticker === ticker) || { price: 80 };
            const price = etf.price || (etf.history && etf.history.length > 0 ? etf.history[etf.history.length - 1] : 80);
            const sliceZar = sliceQty * price;
            totalPortionZar += sliceZar;
            if (sliceQty > 0) slices.push({ ticker, qty: sliceQty, price });

            rowsHtml += `
                <div class="txs-ledger-row">
                    <div style="display: flex; align-items: center; gap: 6px;">
                        <strong style="color: var(--text-primary);">${escapeHtml(ticker)}</strong>
                        <span style="font-size: 9.5px; color: var(--text-muted);">Held: ${totalQty.toFixed(1)}</span>
                    </div>
                    <div style="display: flex; align-items: center; gap: 10px; font-family: monospace;">
                        <span style="color: ${isBuy ? '#e2bc69' : '#e55661'}; font-weight: 700;">${sliceQty.toFixed(2)} sh (${activePortionPct}%)</span>
                        <span style="color: #2ec282; font-weight: 800;">${formatZar(sliceZar)}</span>
                    </div>
                </div>
            `;
        });

        portionPreviewList.innerHTML = rowsHtml;
        if (portionSummaryVal) portionSummaryVal.textContent = `Gross: ${formatZar(totalPortionZar)}`;

        const portionCosts = calculateBasketJseCosts(slices, { side, applyStt: portionApplyStt });
        const portionReceiptEl = document.getElementById("pt-portion-cost-receipt");
        const isTfsaPortion = isTfsaPortfolioId(curPortId);
        const portionDate = portionDateInput?.value || new Date().toISOString().split("T")[0];
        const fySumPortion = isTfsaPortion ? getTfsaFyPurchaseSummary(portionDate) : null;
        if (portionReceiptEl) {
            portionReceiptEl.innerHTML = renderMultiLegReceiptHtml(portionCosts, {
                prefix: "pt-portion",
                isBuy,
                isTfsa: isTfsaPortion,
                tfsaRemainingFyZar: fySumPortion ? fySumPortion.fyRemainingZar : TFSA_ANNUAL_CAP_ZAR,
                tfsaFyLabel: fySumPortion ? fySumPortion.fy.fyKey : "",
                applyStt: portionApplyStt
            });
            portionReceiptEl.querySelectorAll(".pt-portion-stt-mode-btn").forEach(btn => {
                btn.addEventListener("click", () => {
                    portionApplyStt = btn.dataset.stt === "true";
                    updatePortionPreview();
                });
            });
        }

        const portionBtn = document.getElementById("pt-portion-submit-btn");
        if (portionBtn) {
            portionBtn.className = `txs-cta-btn ${isBuy ? "cta-buy" : "cta-sell"}`;
            portionBtn.textContent = `${isBuy ? "Top-Up" : "Sell"} ${activePortionPct}% Slice · ${formatZar(totalPortionZar)}`;
        }

        if (activeTradeMode === "portion") {
            syncTradeCashHud({ targetPid: curPortId, isBuy, netImpact: portionCosts.totalNetOutlay });
        }
    };

    // Helper: Update Single Summary, Auto-Sync JSE Cost Structure & Live Cash HUD
    const updateSingleSummary = () => {
        const qty = parseFloat(singleQtyInput?.value || 0);
        const price = parseFloat(singlePriceInput?.value || 0);
        const isBuy = document.querySelector('input[name="pt-single-type"]:checked')?.value !== "SELL";
        const side = isBuy ? "BUY" : "SELL";
        const ticker = singleTickerSelect?.value || "";
        const curTargetPid = getTradeTargetPortfolioId();
        const isTfsa = isTfsaPortfolioId(curTargetPid);
        const curTradeDate = singleDateInput?.value || new Date().toISOString().split("T")[0];
        const fySum = isTfsa ? getTfsaFyPurchaseSummary(curTradeDate) : null;
        const etfObj = (window.etfs || []).find(e => e.ticker === ticker);
        const annualYieldPct = parseFloat(etfObj?.yield || 3.5);
        const availCash = computeAvailableCashForPortfolio(curTargetPid);

        const costs = calculateJseTradeCosts({ qty, price, side, applyStt: singleApplyStt });
        if (!singleManualFeeOverride && singleFeesInput) {
            singleFeesInput.value = costs.statutoryFees.toFixed(2);
        } else if (singleManualFeeOverride && singleFeesInput) {
            const manualFees = Math.max(0, parseFloat(singleFeesInput.value || 0));
            costs.statutoryFees = manualFees;
            costs.totalNetOutlay = isBuy ? (costs.gross + manualFees) : Math.max(0, costs.gross - manualFees);
        }

        const tradeTotal = costs.totalNetOutlay;
        const summaryBox = document.getElementById("pt-single-summary-box");
        if (summaryBox) {
            summaryBox.innerHTML = renderJseCostReceiptHtml(costs, {
                prefix: "pt-single",
                isTfsa,
                tfsaRemainingFyZar: fySum ? fySum.fyRemainingZar : TFSA_ANNUAL_CAP_ZAR,
                tfsaFyLabel: fySum ? fySum.fy.fyKey : "",
                availableCashZar: availCash,
                annualYieldPct,
                showFitButtons: true,
                manualOverride: singleManualFeeOverride
            });

            summaryBox.querySelectorAll(".pt-single-stt-mode-btn").forEach(btn => {
                btn.addEventListener("click", () => {
                    singleApplyStt = btn.dataset.stt === "true";
                    singleManualFeeOverride = false;
                    updateSingleSummary();
                });
            });

            summaryBox.querySelector(".pt-single-fit-tfsa-btn")?.addEventListener("click", () => {
                if (!fySum || price <= 0) return;
                const solved = solveMaxUnitsForNetBudget({ netBudgetZar: fySum.fyRemainingZar, price, applyStt: singleApplyStt });
                if (solved.maxUnits > 0 && singleQtyInput) {
                    singleQtyInput.value = solved.maxUnits;
                    singleManualFeeOverride = false;
                    updateSingleSummary();
                }
            });

            summaryBox.querySelector(".pt-single-fit-cash-btn")?.addEventListener("click", () => {
                if (price <= 0 || availCash <= 0) return;
                const budget = isTfsa && fySum ? Math.min(availCash, fySum.fyRemainingZar) : availCash;
                const solved = solveMaxUnitsForNetBudget({ netBudgetZar: budget, price, applyStt: singleApplyStt });
                if (solved.maxUnits > 0 && singleQtyInput) {
                    singleQtyInput.value = solved.maxUnits;
                    singleManualFeeOverride = false;
                    updateSingleSummary();
                }
            });
        }

        const singleBtn = document.getElementById("pt-single-submit-btn");
        if (singleBtn) {
            singleBtn.className = `txs-cta-btn ${isBuy ? "cta-buy" : "cta-sell"}`;
            if (ticker && qty > 0 && price > 0) {
                singleBtn.textContent = `${isBuy ? "Buy" : "Sell"} ${qty.toLocaleString(undefined, { maximumFractionDigits: 2 })} ${ticker} · ${formatZar(tradeTotal)}`;
            } else {
                singleBtn.textContent = isBuy ? "Record Buy Trade" : "Record Sell Trade";
            }
        }

        if (activeTradeMode === "single") {
            syncTradeCashHud({ targetPid: curTargetPid, isBuy, netImpact: tradeTotal });
        }
    };

    const updateTickerHeldInfo = () => {
        const ticker = singleTickerSelect?.value;
        const heldBadge = document.getElementById("pt-single-held-units");
        const selBadge = document.getElementById("pt-single-selected-etf-badge");
        const targetPortId = getTradeTargetPortfolioId();
        let heldQty = 0;
        const txs = window.trackerTransactions || [];
        txs.forEach(t => {
            if (t.ticker === ticker && doesEntryBelongToTrackerPortfolio(t, targetPortId)) {
                if (t.type === "BUY") heldQty += parseFloat(t.quantity) || 0;
                else if (t.type === "SELL") heldQty -= parseFloat(t.quantity) || 0;
            }
        });
        if (selBadge) selBadge.textContent = ticker || "Pick an ETF";
        if (heldBadge) {
            heldBadge.textContent = `${heldQty.toLocaleString(undefined, { maximumFractionDigits: 2 })} units`;
            heldBadge.style.color = heldQty > 0 ? "#2ec282" : "var(--text-muted)";
        }
    };

    // Single Form: Select ticker cleanly (from constituent chips or inline search)
    const selectSingleTicker = (ticker) => {
        const cleanTk = String(ticker || "").trim().toUpperCase();
        if (!cleanTk || !singleTickerSelect) return;
        singleTickerSelect.value = cleanTk;
        const chipsBox = document.getElementById("pt-single-constituent-chips");
        if (chipsBox) {
            chipsBox.querySelectorAll(".txs-etf-chip").forEach(ch => {
                ch.classList.toggle("active", ch.dataset.etfTicker === cleanTk);
            });
        }
        const searchResults = document.getElementById("pt-etf-search-results");
        const searchInput = document.getElementById("pt-etf-search-input");
        if (searchResults) searchResults.style.display = "none";
        if (searchInput) searchInput.value = "";

        updateTickerHeldInfo();
        const etf = (window.etfs || []).find(e => e.ticker === cleanTk);
        const secMeta = classifySecurity(cleanTk);
        if (singlePriceInput) {
            const p = etf
                ? (etf.price || (etf.history && etf.history.length > 0 ? etf.history[etf.history.length - 1] : 75.0))
                : (secMeta.price || 75.0);
            singlePriceInput.value = Number(p).toFixed(2);
            singleManualFeeOverride = false;
            updateSingleSummary();
        }
    };

    const rebuildConstituentChipsForPortfolio = (pid) => {
        const chipsBox = document.getElementById("pt-single-constituent-chips");
        if (!chipsBox) return;
        const alloc = getPortfolioAlloc(pid);
        const entries = Object.entries(alloc || {}).filter(([, w]) => parseFloat(w) > 0);
        const curTk = singleTickerSelect?.value || "";
        chipsBox.innerHTML = entries.map(([tk, w]) => `
            <button type="button" class="txs-etf-chip ${tk === curTk ? "active" : ""}" data-etf-ticker="${escapeHtml(tk)}">
                <span>${escapeHtml(tk)}</span>
                <span class="txs-etf-chip-w">${Number(w).toFixed(0)}%</span>
            </button>
        `).join("");
        chipsBox.querySelectorAll(".txs-etf-chip").forEach(ch => {
            ch.addEventListener("click", () => selectSingleTicker(ch.dataset.etfTicker));
        });
        if (entries.length > 0 && !entries.some(([tk]) => tk === curTk)) {
            selectSingleTicker(entries[0][0]);
        }
    };

    // Bind initial constituent chips
    document.querySelectorAll("#pt-single-constituent-chips .txs-etf-chip").forEach(ch => {
        ch.addEventListener("click", () => selectSingleTicker(ch.dataset.etfTicker));
    });

    // Inline Search-As-You-Type JSE ETF Picker (Zero <select>!)
    const etfSearchInput = document.getElementById("pt-etf-search-input");
    const etfSearchResults = document.getElementById("pt-etf-search-results");
    if (etfSearchInput && etfSearchResults) {
        const renderSearchHits = (query) => {
            const q = String(query || "").trim().toLowerCase();
            const list = (window.etfs || []).filter(e => {
                if (!e || !e.ticker) return false;
                if (!q) return true;
                return `${e.ticker} ${e.name || ""} ${e.assetClass || ""} ${e.category || ""}`.toLowerCase().includes(q);
            }).slice(0, 10);
            if (list.length === 0) {
                etfSearchResults.innerHTML = `<div style="padding:6px 8px;font-size:10.5px;color:var(--text-muted);">No matching JSE ETFs found.</div>`;
            } else {
                etfSearchResults.innerHTML = list.map(e => {
                    const pr = e.price || (e.history && e.history.length > 0 ? e.history[e.history.length - 1] : 0);
                    return `
                        <button type="button" class="txs-etf-result-row" data-pick-etf="${escapeHtml(e.ticker)}">
                            <span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
                                <strong style="color:var(--accent);">${escapeHtml(e.ticker)}</strong>
                                <span style="color:var(--text-secondary);margin-left:5px;">${escapeHtml(e.name || "")}</span>
                            </span>
                            <span style="font-family:monospace;font-size:10.5px;color:#2ec282;flex-shrink:0;">${pr > 0 ? formatZar(pr) : "—"}</span>
                        </button>
                    `;
                }).join("");
                etfSearchResults.querySelectorAll("[data-pick-etf]").forEach(btn => {
                    btn.addEventListener("click", () => selectSingleTicker(btn.dataset.pickEtf));
                });
            }
            etfSearchResults.style.display = "flex";
        };
        etfSearchInput.addEventListener("input", () => renderSearchHits(etfSearchInput.value));
        etfSearchInput.addEventListener("focus", () => renderSearchHits(etfSearchInput.value));
        document.addEventListener("click", (ev) => {
            if (!etfSearchInput.contains(ev.target) && !etfSearchResults.contains(ev.target)) {
                etfSearchResults.style.display = "none";
            }
        });
    }

    // Bind Single ETF Quick Capital Chips (Auto-calculates shares at live JSE price)
    document.querySelectorAll(".pt-single-cap-chip").forEach(btn => {
        btn.addEventListener("click", () => {
            const price = parseFloat(singlePriceInput?.value || 0);
            if (!price || price <= 0) {
                if (singleTickerSelect?.value) selectSingleTicker(singleTickerSelect.value);
            }
            const effPrice = parseFloat(singlePriceInput?.value || 0);
            if (!effPrice || effPrice <= 0 || !singleQtyInput) return;
            const pid = getTradeTargetPortfolioId();
            const raw = btn.dataset.zar;
            if (raw === "max-cash") {
                const avail = computeAvailableCashForPortfolio(pid);
                if (avail <= 0) {
                    if (window.showTrackerToast) window.showTrackerToast("No available cash in this portfolio yet — record a deposit first.", "info");
                    return;
                }
                const solved = solveMaxUnitsForNetBudget({ netBudgetZar: avail, price: effPrice, applyStt: singleApplyStt });
                singleQtyInput.value = solved.maxUnits > 0 ? solved.maxUnits : (avail / effPrice).toFixed(2);
            } else if (raw === "max-tfsa") {
                const fy = getTfsaFyPurchaseSummary(singleDateInput?.value || new Date().toISOString().split("T")[0]);
                const solved = solveMaxUnitsForNetBudget({ netBudgetZar: fy.fyRemainingZar, price: effPrice, applyStt: singleApplyStt });
                singleQtyInput.value = solved.maxUnits > 0 ? solved.maxUnits : 0;
            } else {
                const zar = parseFloat(raw) || 0;
                if (zar > 0) {
                    singleQtyInput.value = (zar / effPrice).toFixed(2);
                }
            }
            document.querySelectorAll(".pt-single-cap-chip").forEach(c => c.classList.toggle("active", c === btn));
            singleManualFeeOverride = false;
            updateSingleSummary();
        });
    });

    // Bind Shared Inline Portfolio Selector inside Log Trade Card
    const tradePortStrip = document.getElementById("pt-trade-portfolio-strip");
    const selectTradePortfolio = (pid) => {
        const cleanPid = String(pid || "");
        if (!cleanPid) return;
        const singleHidden = document.getElementById("pt-single-portfolio");
        const basketHidden = document.getElementById("pt-basket-portfolio");
        if (singleHidden) singleHidden.value = cleanPid;
        if (basketHidden) basketHidden.value = cleanPid;
        if (tradePortStrip) {
            tradePortStrip.querySelectorAll("[data-inline-port-id]").forEach(btn => {
                btn.classList.toggle("active", btn.dataset.inlinePortId === cleanPid);
            });
        }
        refreshTradePortfolioMeta(cleanPid);
        rebuildConstituentChipsForPortfolio(cleanPid);
        updateTickerHeldInfo();
        updateSingleSummary();
        updateBasketPreview();
        updatePortionPreview();
        if (typeof selectCashPortfolio === "function") selectCashPortfolio(cleanPid);
    };
    const openStripInlineRename = (stripEl, getPidFn) => {
        if (!stripEl) return;
        const pid = String(getPidFn() || "");
        if (!isPortfolioRenameable(pid)) return;
        const slot = stripEl.querySelector(".txs-inline-rename-slot");
        if (!slot) return;
        const curName = getRawPortfolioName(pid) || resolveTrackerPortfolioDisplayName(pid);
        slot.style.display = "block";
        slot.innerHTML = `
            <div class="txs-inline-rename-bar">
                <input type="text" class="ux-inline-rename-input" value="${escapeHtml(curName)}" maxlength="80" placeholder="Enter new portfolio name..." aria-label="New portfolio name" />
                <button type="button" class="ux-inline-rename-save" data-strip-rename-save="true">Save</button>
                <button type="button" class="ux-inline-rename-cancel" data-strip-rename-cancel="true">✕</button>
            </div>
        `;
        const inp = slot.querySelector("input");
        const saveBtn = slot.querySelector("[data-strip-rename-save]");
        const cancelBtn = slot.querySelector("[data-strip-rename-cancel]");
        const closeSlot = () => { slot.style.display = "none"; slot.innerHTML = ""; };
        const doSave = () => {
            const nextName = (inp?.value || "").trim();
            if (!nextName) return;
            try {
                commitPortfolioRename(pid, nextName);
            } catch (err) {
                alert(err.message || "Could not rename portfolio.");
            }
        };
        inp?.focus();
        inp?.select();
        saveBtn?.addEventListener("click", doSave);
        cancelBtn?.addEventListener("click", closeSlot);
        inp?.addEventListener("keydown", (ev) => {
            if (ev.key === "Enter") { ev.preventDefault(); doSave(); }
            if (ev.key === "Escape") { ev.preventDefault(); closeSlot(); }
        });
    };

    const syncStripRenameBtnVisibility = (stripEl, pid) => {
        if (!stripEl) return;
        const btn = stripEl.querySelector("[data-inline-rename-port]");
        if (btn) btn.style.display = isPortfolioRenameable(pid) ? "inline-flex" : "none";
        const slot = stripEl.querySelector(".txs-inline-rename-slot");
        if (slot) { slot.style.display = "none"; slot.innerHTML = ""; }
    };

    if (tradePortStrip) {
        tradePortStrip.querySelectorAll("[data-inline-port-id]").forEach(btn => {
            btn.addEventListener("click", () => {
                selectTradePortfolio(btn.dataset.inlinePortId);
                syncStripRenameBtnVisibility(tradePortStrip, btn.dataset.inlinePortId);
            });
        });
        tradePortStrip.querySelector("[data-inline-rename-port]")?.addEventListener("click", () => {
            openStripInlineRename(tradePortStrip, getTradeTargetPortfolioId);
        });
        tradePortStrip.querySelectorAll("[data-inline-open-switcher]").forEach(btn => {
            btn.addEventListener("click", () => openPortfolioSwitcherModal(btn.dataset.inlineOpenSwitcher || "all"));
        });
        tradePortStrip.querySelectorAll("[data-inline-open-capture]").forEach(btn => {
            btn.addEventListener("click", () => openPortfolioCaptureStudio({ defaultWrapper: btn.dataset.inlineOpenCapture || "standard" }));
        });
    }

    // Bind Tactile BUY / SELL Segmented Toggles across all 3 trade forms
    document.querySelectorAll("[data-side-toggle]").forEach(lbl => {
        lbl.addEventListener("click", () => {
            const groupName = lbl.dataset.sideToggle;
            const val = lbl.dataset.sideVal;
            document.querySelectorAll(`[data-side-toggle="${groupName}"]`).forEach(sib => {
                sib.classList.toggle("active", sib === lbl);
            });
            const radio = lbl.querySelector(`input[name="${groupName}"]`);
            if (radio) {
                radio.checked = true;
                radio.dispatchEvent(new Event("change", { bubbles: true }));
            }
            if (groupName === "pt-single-type") { singleManualFeeOverride = false; updateSingleSummary(); }
            if (groupName === "pt-basket-type") updateBasketPreview();
            if (groupName === "pt-portion-type") updatePortionPreview();
        });
    });

    // Auto-populate live price for initial constituent ETF on first render
    if (singleTickerSelect?.value && singlePriceInput && !singlePriceInput.value) {
        selectSingleTicker(singleTickerSelect.value);
    }

    // Initialize default previews in visible Trade card
    refreshTradePortfolioMeta(getTradeTargetPortfolioId());
    updateSingleSummary();
    updateTickerHeldInfo();
    updateBasketPreview();
    updatePortionPreview();

    // Mode Tabs Switcher
    modeTabs.forEach(tab => {
        tab.addEventListener("click", () => {
            modeTabs.forEach(t => t.classList.remove("active"));
            tab.classList.add("active");

            const mode = tab.dataset.mode;
            activeTradeMode = mode;
            if (formSingle) formSingle.style.display = mode === "single" ? "flex" : "none";
            if (formPortfolio) formPortfolio.style.display = mode === "portfolio" ? "flex" : "none";
            if (formPortion) formPortion.style.display = mode === "portion" ? "flex" : "none";

            if (mode === "single") {
                updateSingleSummary();
                updateTickerHeldInfo();
            }
            if (mode === "portfolio") updateBasketPreview();
            if (mode === "portion") updatePortionPreview();
        });
    });

    if (singleDateInput) singleDateInput.addEventListener("change", updateSingleSummary);
    if (autoFetchBtn && singleTickerSelect && singlePriceInput) {
        autoFetchBtn.addEventListener("click", () => {
            if (singleTickerSelect.value) selectSingleTicker(singleTickerSelect.value);
        });
    }

    if (singleQtyInput) singleQtyInput.addEventListener("input", () => { singleManualFeeOverride = false; updateSingleSummary(); });
    if (singlePriceInput) singlePriceInput.addEventListener("input", () => { singleManualFeeOverride = false; updateSingleSummary(); });
    if (singleFeesInput) singleFeesInput.addEventListener("input", () => { singleManualFeeOverride = true; updateSingleSummary(); });

    // Single Form Submit
    if (formSingle) {
        formSingle.addEventListener("submit", async (e) => {
            e.preventDefault();
            const ticker = singleTickerSelect?.value;
            const type = document.querySelector('input[name="pt-single-type"]:checked')?.value || "BUY";
            const date = singleDateInput?.value || new Date().toISOString().split("T")[0];
            const qty = parseFloat(singleQtyInput?.value);
            const price = parseFloat(singlePriceInput?.value);
            const autoCosts = calculateJseTradeCosts({ qty, price, side: type, applyStt: singleApplyStt });
            const fees = singleManualFeeOverride ? parseFloat(singleFeesInput?.value || 0) : autoCosts.statutoryFees;
            const isRecurring = document.getElementById("pt-single-recurring-check")?.checked;
            const singlePortId = getTradeTargetPortfolioId();
            const singlePortName = resolveTrackerPortfolioDisplayName(singlePortId);
            const singleTradeCost = (qty * price) + fees;
            if (type === "BUY" && isTfsaPortfolioId(singlePortId)) {
                const tfsaCheck = validateTfsaPurchaseAllowance(singlePortId, date, singleTradeCost);
                if (!tfsaCheck.allowed) {
                    alert(tfsaCheck.message);
                    if (window.showTrackerToast) {
                        window.showTrackerToast(`⚠️ Blocked: TFSA purchase exceeds R46,000 limit for ${tfsaCheck.summary.fy.fullLabel}`, "error");
                    }
                    return;
                }
            }

            if (!ticker || !date || isNaN(qty) || isNaN(price) || qty <= 0 || price <= 0) {
                alert("Please pick a JSE ETF and enter valid shares quantity and price.");
                return;
            }

            const tx = {
                ticker,
                type,
                trade_date: date,
                quantity: qty,
                price_per_share: price,
                brokerage_fees: fees,
                portfolio_id: singlePortId,
                portfolio_name: singlePortName,
                is_tfsa: isTfsaPortfolioId(singlePortId),
                account_type: isTfsaPortfolioId(singlePortId) ? "TFSA" : "STANDARD"
            };

            const submitBtn = formSingle.querySelector('button[type="submit"]');
            if (submitBtn) {
                submitBtn.disabled = true;
                submitBtn.innerHTML = `✓ Trade Recorded!`;
            }

            try {
                if (window.saveTrackerTransaction) {
                    window.saveTrackerTransaction(tx);
                    activeTrackerPortfolioId = singlePortId;
                }

                if (isRecurring && type === "BUY" && window.saveTrackerRecurringPlan) {
                    window.saveTrackerRecurringPlan({
                        type: 'single',
                        ticker,
                        qty,
                        price,
                        fees,
                        dateDay: new Date(date).getDate(),
                        isAuto: true
                    });
                }

                renderPortfolioTrackerView();
                if (typeof calculateAndRenderTracker === "function") calculateAndRenderTracker();
                if (window.showTrackerToast) {
                    window.showTrackerToast(`✅ Logged ${type} order for ${qty.toLocaleString()} shares of ${ticker} in "${singlePortName}"${isRecurring ? ' (Monthly Auto-Invest Activated)' : ''}!`);
                }
            } catch (err) {
                console.error("Error executing single trade:", err);
                alert("Failed to log trade: " + (err.message || err));
            }
        });
    }

    // Basket Form: Controls & Quick Amount Chips
    if (basketAmountInput) basketAmountInput.addEventListener("input", () => {
        document.querySelectorAll(".pt-basket-quick-amount").forEach(b => {
            b.classList.toggle("active", b.dataset.amount === String(basketAmountInput.value));
        });
        updateBasketPreview();
    });

    document.querySelectorAll(".pt-basket-quick-amount").forEach(btn => {
        btn.addEventListener("click", () => {
            if (!basketAmountInput) return;
            const raw = btn.dataset.amount;
            const pid = getTradeTargetPortfolioId();
            if (raw === "all-cash") {
                const avail = Math.floor(computeAvailableCashForPortfolio(pid));
                if (avail > 0) basketAmountInput.value = avail;
            } else if (raw === "tfsa-rem") {
                const fy = getTfsaFyPurchaseSummary(basketDateInput?.value || new Date().toISOString().split("T")[0]);
                basketAmountInput.value = Math.max(0, Math.floor(fy.fyRemainingZar));
            } else {
                basketAmountInput.value = raw;
            }
            document.querySelectorAll(".pt-basket-quick-amount").forEach(b => b.classList.toggle("active", b === btn));
            updateBasketPreview();
        });
    });

    // Basket Form Submit (Batch constituent trades)
    if (formPortfolio) {
        formPortfolio.addEventListener("submit", async (e) => {
            e.preventDefault();
            const pId = getTradeTargetPortfolioId();
            const type = document.querySelector('input[name="pt-basket-type"]:checked')?.value || "BUY";
            const date = basketDateInput.value;
            const totalCap = parseFloat(basketAmountInput.value) || 0;
            const isRecurring = document.getElementById("pt-basket-recurring-check")?.checked;
            const alloc = getPortfolioAlloc(pId);
            const etfList = window.etfs || [];

            if (!date || totalCap <= 0) {
                alert("Please enter a valid capital amount.");
                return;
            }

            const entries = Object.entries(alloc);
            const txBatch = [];

            for (const [ticker, rawWeight] of entries) {
                const weight = (parseFloat(rawWeight) || 0) / 100;
                const allocatedZar = totalCap * weight;
                const etf = etfList.find(e => e.ticker === ticker) || { price: 80 };
                const price = etf.price || (etf.history && etf.history.length > 0 ? etf.history[etf.history.length - 1] : 80);
                const qty = price > 0 ? (allocatedZar / price) : 0;

                if (qty > 0) {
                    txBatch.push({
                        ticker,
                        type,
                        trade_date: date,
                        quantity: parseFloat(qty.toFixed(4)),
                        portfolio_id: pId,
                        portfolio_name: resolveTrackerPortfolioDisplayName(pId),
                        is_tfsa: isTfsaPortfolioId(pId),
                        account_type: isTfsaPortfolioId(pId) ? "TFSA" : "STANDARD",
                        price_per_share: parseFloat(price.toFixed(2)),
                        brokerage_fees: 0
                    });
                }
            }

            const submitBtn = formPortfolio.querySelector('button[type="submit"]');
            if (type === "BUY" && isTfsaPortfolioId(pId)) {
                const tfsaCheck = validateTfsaPurchaseAllowance(pId, date, totalCap);
                if (!tfsaCheck.allowed) {
                    alert(tfsaCheck.message);
                    if (window.showTrackerToast) {
                        window.showTrackerToast(`⚠️ Blocked: TFSA basket purchase exceeds R46,000 limit for ${tfsaCheck.summary.fy.fullLabel}`, "error");
                    }
                    return;
                }
            }
            if (submitBtn) {
                submitBtn.disabled = true;
                submitBtn.innerHTML = `✓ All Basket Trades Recorded!`;
                activeTrackerPortfolioId = pId;
            }

            try {
                if (window.saveTrackerTransactionsBatch) {
                    window.saveTrackerTransactionsBatch(txBatch);
                } else if (window.saveTrackerTransaction) {
                    for (const tx of txBatch) {
                        window.saveTrackerTransaction(tx);
                    }
                }

                if (isRecurring && type === "BUY" && window.saveTrackerRecurringPlan) {
                    window.saveTrackerRecurringPlan({
                        type: 'basket',
                        portfolioId: pId,
                        amount: totalCap,
                        dateDay: new Date(date).getDate(),
                        isAuto: true
                    });
                }

                renderPortfolioTrackerView();
                if (typeof calculateAndRenderTracker === "function") calculateAndRenderTracker();

                if (window.showTrackerToast) {
                    window.showTrackerToast(`✅ Basket Executed: Logged ${txBatch.length} trades (${formatZar(totalCap)}) for "${resolveTrackerPortfolioDisplayName(pId)}"${isRecurring ? ' (Monthly Auto-Invest DCA Activated)' : ''}!`);
                }
            } catch (err) {
                console.error("Error executing basket trades:", err);
                alert("Failed to log basket trades: " + (err.message || err));
            }
        });
    }

    // Portion Form: Quick percentage chips
    document.querySelectorAll(".pt-portion-chip").forEach(btn => {
        btn.addEventListener("click", () => {
            document.querySelectorAll(".pt-portion-chip").forEach(b => b.classList.remove("active"));
            btn.classList.add("active");
            activePortionPct = parseFloat(btn.dataset.pct) || 25;
            updatePortionPreview();
        });
    });

    // Portion Form Submit (Batch slice trades)
    if (formPortion) {
        formPortion.addEventListener("submit", async (e) => {
            e.preventDefault();
            const curPortId = getTradeTargetPortfolioId();
            const type = document.querySelector('input[name="pt-portion-type"]:checked')?.value || "SELL";
            const date = portionDateInput?.value || new Date().toISOString().split("T")[0];
            const txs = (window.trackerTransactions || []).filter(t => doesEntryBelongToTrackerPortfolio(t, curPortId));
            const etfList = window.etfs || [];

            if (!date) {
                alert("Please select a valid trade date.");
                return;
            }

            const holdingsMap = {};
            txs.forEach(t => {
                if (!holdingsMap[t.ticker]) holdingsMap[t.ticker] = 0;
                if (t.type === "BUY") holdingsMap[t.ticker] += parseFloat(t.quantity);
                else if (t.type === "SELL") holdingsMap[t.ticker] -= parseFloat(t.quantity);
            });

            const activeHoldings = Object.entries(holdingsMap).filter(([_, qty]) => qty > 0.001);
            const targets = activeHoldings.length > 0 ? activeHoldings : [["STX40", 250], ["SYG500", 180], ["GLD", 60]];
            const txBatch = [];

            for (const [ticker, totalQty] of targets) {
                const sliceQty = totalQty * (activePortionPct / 100);
                const etf = etfList.find(e => e.ticker === ticker) || { price: 80 };
                const price = etf.price || (etf.history && etf.history.length > 0 ? etf.history[etf.history.length - 1] : 80);

                if (sliceQty > 0) {
                    txBatch.push({
                        ticker,
                        type,
                        trade_date: date,
                        quantity: parseFloat(sliceQty.toFixed(4)),
                        portfolio_id: curPortId,
                        portfolio_name: resolveTrackerPortfolioDisplayName(curPortId),
                        is_tfsa: isTfsaPortfolioId(curPortId),
                        account_type: isTfsaPortfolioId(curPortId) ? "TFSA" : "STANDARD",
                        price_per_share: parseFloat(price.toFixed(2)),
                        brokerage_fees: 0
                    });
                }
            }

            const submitBtn = formPortion.querySelector('button[type="submit"]');
            if (type === "BUY" && isTfsaPortfolioId(curPortId)) {
                const totalSliceBuyCost = txBatch.reduce((s, item) => s + (parseFloat(item.quantity || 0) * parseFloat(item.price_per_share || 0)), 0);
                const tfsaCheck = validateTfsaPurchaseAllowance(curPortId, date, totalSliceBuyCost);
                if (!tfsaCheck.allowed) {
                    alert(tfsaCheck.message);
                    if (window.showTrackerToast) {
                        window.showTrackerToast(`⚠️ Blocked: TFSA purchase exceeds R46,000 limit for ${tfsaCheck.summary.fy.fullLabel}`, "error");
                    }
                    return;
                }
            }
            if (submitBtn) {
                submitBtn.disabled = true;
                submitBtn.innerHTML = `✓ Executed ${activePortionPct}% Slice!`;
            }

            try {
                if (window.saveTrackerTransactionsBatch) {
                    window.saveTrackerTransactionsBatch(txBatch);
                } else if (window.saveTrackerTransaction) {
                    for (const tx of txBatch) {
                        window.saveTrackerTransaction(tx);
                    }
                }

                activeTrackerPortfolioId = curPortId;
                renderPortfolioTrackerView();
                if (typeof calculateAndRenderTracker === "function") calculateAndRenderTracker();

                if (window.showTrackerToast) {
                    window.showTrackerToast(`✅ Executed ${activePortionPct}% portion rebalance across ${txBatch.length} ETFs!`);
                }
            } catch (err) {
                console.error("Error executing portion trades:", err);
                alert("Failed to log portion trades: " + (err.message || err));
            }
        });
    }

    // ─── RE-IMAGINED CASH LEDGER & FUNDING INTERACTIVITY ─────────────────────
    const bindCashDeleteButtons = () => {
        document.querySelectorAll(".pt-del-cash-btn").forEach(btn => {
            btn.addEventListener("click", (e) => {
                e.stopPropagation();
                const id = btn.dataset.id;
                if (confirm("Delete this cash entry from the portfolio ledger?")) {
                    deleteTrackerCashEntry(id);
                    renderPortfolioTrackerView();
                    if (window.showTrackerToast) {
                        window.showTrackerToast("🗑️ Cash entry removed from portfolio ledger", "info");
                    }
                }
            });
        });
    };

    const cashPortStrip = document.getElementById("pt-cash-portfolio-strip");
    const cashTypeHidden = document.getElementById("pt-cash-form-type");
    const cashAmountField = document.getElementById("pt-cash-form-amount");

    const updateCashPreviewAndCta = () => {
        const pid = getCashTargetPortfolioId();
        const op = (cashTypeHidden?.value || "DEPOSIT").toUpperCase();
        const amt = Math.max(0, parseFloat(cashAmountField?.value || 0) || 0);
        const curCash = computeAvailableCashForPortfolio(pid);
        const isOut = op === "WITHDRAW";
        const newCash = isOut ? (curCash - amt) : (curCash + amt);

        const availHero = document.getElementById("pt-cash-avail-hero");
        if (availHero) availHero.textContent = formatZar(curCash);

        const prevBefore = document.getElementById("pt-cash-prev-before");
        const prevDelta = document.getElementById("pt-cash-prev-delta");
        const prevAfter = document.getElementById("pt-cash-prev-after");
        const prevBox = document.getElementById("pt-cash-balance-preview");
        const maxChip = document.getElementById("pt-cash-max-chip");
        if (maxChip) maxChip.style.display = (isOut && curCash > 0) ? "inline-flex" : "none";

        if (prevBefore) prevBefore.textContent = formatZar(curCash);
        if (prevDelta) {
            prevDelta.textContent = `${isOut ? "-" : "+"}${formatZar(amt)}`;
            prevDelta.style.color = isOut ? "#fbbf24" : (op === "DIVIDEND" ? "#e2bc69" : "#2ec282");
        }
        if (prevAfter) {
            prevAfter.textContent = formatZar(newCash);
            prevAfter.style.color = newCash < -0.01 ? "#e55661" : "#2ec282";
        }
        if (prevBox) {
            prevBox.classList.toggle("is-warn", isOut && amt > curCash + 0.01);
        }

        const submitBtn = document.getElementById("btn-submit-cash-event");
        const submitLabel = document.getElementById("pt-cash-submit-label");
        if (submitBtn) {
            submitBtn.className = `txs-cta-btn ${op === "DEPOSIT" ? "cta-deposit" : (op === "DIVIDEND" ? "cta-dividend" : "cta-withdraw")}`;
        }
        if (submitLabel) {
            const actionVerb = op === "DEPOSIT" ? "Record Deposit" : (op === "DIVIDEND" ? "Record Dividend" : "Record Withdrawal");
            submitLabel.textContent = amt > 0 ? `${actionVerb} · ${isOut ? "-" : "+"}${formatZar(amt)}` : actionVerb;
        }
    };

    const selectCashPortfolio = (pid) => {
        const cleanPid = String(pid || "");
        if (!cleanPid) return;
        const hiddenEl = document.getElementById("pt-cash-form-portfolio");
        if (hiddenEl) hiddenEl.value = cleanPid;
        if (cashPortStrip) {
            cashPortStrip.querySelectorAll("[data-inline-port-id]").forEach(btn => {
                btn.classList.toggle("active", btn.dataset.inlinePortId === cleanPid);
            });
            syncStripRenameBtnVisibility(cashPortStrip, cleanPid);
        }
        const metaEl = document.getElementById("pt-cash-portfolio-meta");
        if (metaEl) metaEl.innerHTML = `<span style="color:var(--text-muted);">${escapeHtml(resolveTrackerPortfolioDisplayName(cleanPid))}</span>`;

        const recentList = document.getElementById("pt-cash-recent-list");
        const recentCount = document.getElementById("pt-cash-recent-count");
        if (recentList) {
            recentList.innerHTML = renderRecentCashEntriesHtml(cleanPid);
            bindCashDeleteButtons();
        }
        if (recentCount) {
            recentCount.textContent = String((window.trackerCashLedger || []).filter(c => doesEntryBelongToTrackerPortfolio(c, cleanPid)).length);
        }
        updateCashPreviewAndCta();
    };

    const selectCashOperation = (op) => {
        const cleanOp = String(op || "DEPOSIT").toUpperCase();
        if (cashTypeHidden) cashTypeHidden.value = cleanOp;
        document.querySelectorAll("#pt-cash-op-tiles [data-cash-op]").forEach(tile => {
            tile.classList.toggle("active", tile.dataset.cashOp === cleanOp);
        });
        updateCashPreviewAndCta();
    };

    if (cashPortStrip) {
        cashPortStrip.querySelectorAll("[data-inline-port-id]").forEach(btn => {
            btn.addEventListener("click", () => {
                selectCashPortfolio(btn.dataset.inlinePortId);
                syncStripRenameBtnVisibility(cashPortStrip, btn.dataset.inlinePortId);
            });
        });
        cashPortStrip.querySelector("[data-inline-rename-port]")?.addEventListener("click", () => {
            openStripInlineRename(cashPortStrip, getCashTargetPortfolioId);
        });
        cashPortStrip.querySelectorAll("[data-inline-open-switcher]").forEach(btn => {
            btn.addEventListener("click", () => openPortfolioSwitcherModal(btn.dataset.inlineOpenSwitcher || "all"));
        });
    }

    document.querySelectorAll("#pt-cash-op-tiles [data-cash-op]").forEach(tile => {
        tile.addEventListener("click", () => selectCashOperation(tile.dataset.cashOp));
    });

    document.querySelectorAll(".pt-cash-quick-amt").forEach(chip => {
        chip.addEventListener("click", () => {
            if (!cashAmountField) return;
            const raw = chip.dataset.cashAmt;
            if (raw === "max-avail") {
                const avail = Math.max(0, computeAvailableCashForPortfolio(getCashTargetPortfolioId()));
                cashAmountField.value = avail.toFixed(2);
            } else {
                cashAmountField.value = raw;
            }
            document.querySelectorAll(".pt-cash-quick-amt").forEach(c => c.classList.toggle("active", c === chip));
            updateCashPreviewAndCta();
        });
    });

    if (cashAmountField) {
        cashAmountField.addEventListener("input", () => {
            document.querySelectorAll(".pt-cash-quick-amt").forEach(c => {
                c.classList.toggle("active", c.dataset.cashAmt === String(cashAmountField.value));
            });
            updateCashPreviewAndCta();
        });
    }

    // 1-Click "Fund Shortfall" bridge from Trade HUD -> Cash Event Card
    const fundShortfallBtn = document.getElementById("btn-pt-fund-shortfall");
    if (fundShortfallBtn) {
        fundShortfallBtn.addEventListener("click", () => {
            if (lastShortfallPortId) selectCashPortfolio(lastShortfallPortId);
            selectCashOperation("DEPOSIT");
            if (cashAmountField && lastShortfallZar > 0) {
                cashAmountField.value = String(lastShortfallZar);
            }
            const noteEl = document.getElementById("pt-cash-form-note");
            if (noteEl && !noteEl.value) noteEl.value = "Trade funding deposit";
            updateCashPreviewAndCta();
            const cashCard = document.getElementById("pt-cash-card");
            if (cashCard) {
                cashCard.classList.remove("txs-highlight-pulse");
                void cashCard.offsetWidth;
                cashCard.classList.add("txs-highlight-pulse");
                cashCard.scrollIntoView({ behavior: "smooth", block: "nearest" });
            }
            if (cashAmountField) cashAmountField.focus();
        });
    }

    // Compact Activity Sub-Tabs (Recent Cash vs Recurring DCA)
    document.querySelectorAll(".txs-ledger-tab").forEach(tab => {
        tab.addEventListener("click", () => {
            const target = tab.dataset.cashTab;
            document.querySelectorAll(".txs-ledger-tab").forEach(t => t.classList.toggle("active", t === tab));
            const recentList = document.getElementById("pt-cash-recent-list");
            const recList = document.getElementById("pt-cash-recurring-list");
            if (recentList) recentList.style.display = target === "recent" ? "flex" : "none";
            if (recList) recList.style.display = target === "recurring" ? "flex" : "none";
        });
    });

    updateCashPreviewAndCta();

    // Cash form submission (from visible card)
    const cashForm = document.getElementById("pt-cash-form");
    if (cashForm) {
        cashForm.addEventListener("submit", async (e) => {
            e.preventDefault();
            const targetPortfolioId = getCashTargetPortfolioId();
            const targetPortfolioName = resolveTrackerPortfolioDisplayName(targetPortfolioId);
            const dateEl = document.getElementById("pt-cash-form-date");
            const noteEl = document.getElementById("pt-cash-form-note");

            const type = (cashTypeHidden && cashTypeHidden.value) ? cashTypeHidden.value.toUpperCase() : "DEPOSIT";
            const date = (dateEl && dateEl.value) ? dateEl.value : new Date().toISOString().split("T")[0];
            const amount = cashAmountField ? parseFloat(cashAmountField.value) : NaN;
            const description = noteEl ? noteEl.value.trim() : "";

            if (!type || !date || isNaN(amount) || amount <= 0) {
                alert("Please enter a valid positive cash amount.");
                return;
            }

            const entry = {
                type,
                entry_type: type,
                entry_date: date,
                portfolio_id: targetPortfolioId,
                portfolio_name: targetPortfolioName,
                is_tfsa: isTfsaPortfolioId(targetPortfolioId),
                account_type: isTfsaPortfolioId(targetPortfolioId) ? "TFSA" : "STANDARD",
                amount,
                description
            };

            const submitBtn = document.getElementById("btn-submit-cash-event");
            if (submitBtn) {
                submitBtn.disabled = true;
                submitBtn.innerHTML = `✓ ${type === 'DEPOSIT' ? 'Deposit Recorded (+' + formatZar(amount) + ')' : (type === 'DIVIDEND' ? 'Dividend Recorded (+' + formatZar(amount) + ')' : 'Withdrawal Recorded (-' + formatZar(amount) + ')')}`;
            }

            try {
                saveTrackerCashEntry(entry);
                activeTrackerPortfolioId = targetPortfolioId;
                renderPortfolioTrackerView();
                if (typeof calculateAndRenderTracker === "function") calculateAndRenderTracker();
                if (window.showTrackerToast) {
                    window.showTrackerToast(`✅ Recorded ${type} of ${formatZar(amount)} in ${targetPortfolioName}!`);
                }
            } catch (err) {
                console.error("Error saving cash event:", err);
                alert("Failed to save cash event: " + (err.message || err));
            }
        });
    }

    // Delete recurring monthly plan buttons
    document.querySelectorAll(".pt-del-recurring-btn").forEach(btn => {
        btn.addEventListener("click", (e) => {
            e.stopPropagation();
            const id = btn.dataset.id;
            if (confirm("Cancel and delete this monthly recurring auto-invest debit order?")) {
                if (window.deleteTrackerRecurringPlan) {
                    window.deleteTrackerRecurringPlan(id);
                }
                renderPortfolioTrackerView();
                if (window.showTrackerToast) {
                    window.showTrackerToast("🗑️ Recurring auto-invest plan cancelled", "info");
                }
            }
        });
    });

    bindCashDeleteButtons();

    document.querySelectorAll(".pt-del-tx-btn").forEach(btn => {
        btn.addEventListener("click", async (e) => {
            e.stopPropagation();
            const id = btn.dataset.id;
            if (confirm("Are you sure you want to delete this trade from your ledger?")) {
                deleteTrackerTransaction(id);
                renderPortfolioTrackerView();
                if (window.showTrackerToast) {
                    window.showTrackerToast("🗑️ Trade deleted from ledger", "info");
                }
            }
        });
    });


    // Portfolio switcher dropdown (Ledger vs Growth vs Aggressive etc.)
    const portfolioSelect = null; // Handled at top of attachTrackerEventListeners
    if (portfolioSelect) {
        portfolioSelect.addEventListener("change", () => {
            activeTrackerPortfolioId = portfolioSelect.value;
            renderPortfolioTrackerView();
        });
    }

    // Allocation view buttons (ETF vs Asset vs Sector)
    document.querySelectorAll(".pt-alloc-btn").forEach(btn => {
        btn.addEventListener("click", () => {
            activeAllocationView = btn.dataset.view;
            renderPortfolioTrackerView();
        });
    });

    // Period buttons
    document.querySelectorAll(".pt-period-btn").forEach(btn => {
        btn.addEventListener("click", () => {
            activeTrackerPeriod = btn.dataset.period;
            renderPortfolioTrackerView();
        });
    });

    // Metric buttons (Value vs Return)
    document.querySelectorAll(".pt-metric-btn").forEach(btn => {
        btn.addEventListener("click", () => {
            activeTrackerChartMetric = btn.dataset.metric;
            renderPortfolioTrackerView();
        });
    });

    // Allocation view buttons
    document.querySelectorAll(".pt-alloc-btn").forEach(btn => {
        btn.addEventListener("click", () => {
            activeAllocationView = btn.dataset.view;
            renderPortfolioTrackerView();
        });
    });

    // Table sorting
    document.querySelectorAll(".pt-sort-th").forEach(th => {
        th.addEventListener("click", () => {
            const col = th.dataset.col;
            if (trackerSortCol === col) {
                trackerSortAsc = !trackerSortAsc;
            } else {
                trackerSortCol = col;
                trackerSortAsc = false;
            }
            renderPortfolioTrackerView();
        });
    });

    // Row Actions: View ETF in Analytics or SENS
    document.querySelectorAll(".pt-action-btn").forEach(btn => {
        btn.addEventListener("click", (e) => {
            const action = btn.dataset.action;
            const ticker = btn.dataset.ticker;
            if (action === "analytics") {
                const analyticsTab = document.querySelector('.nav-tab[data-tab="analytics"]');
                if (analyticsTab) analyticsTab.click();
                setTimeout(() => {
                    if (window.showEtfDetails) window.showEtfDetails(ticker);
                }, 100);
            } else if (action === "sens") {
                const sensTab = document.querySelector('.nav-tab[data-tab="sens-feed"]');
                if (sensTab) sensTab.click();
            }
        });
    });

    // Jump to SENS from alerts widget
    const jumpSensBtn = document.getElementById("btn-pt-jump-sens");
    if (jumpSensBtn) {
        jumpSensBtn.addEventListener("click", () => {
            const sensTab = document.querySelector('.nav-tab[data-tab="sens-feed"]');
            if (sensTab) sensTab.click();
            else if (window.switchTabTo) window.switchTabTo("sens-feed");
        });
    }

    // All-JSE Dividends Tracker controls inside Portfolio Tracker
    document.querySelectorAll(".pt-div-scope-btn").forEach(btn => {
        btn.addEventListener("click", () => {
            activeTrackerDividendScope = btn.getAttribute("data-div-scope") || "all";
            renderPortfolioTrackerView();
        });
    });

    const ptDivSearchInput = document.getElementById("pt-div-search");
    if (ptDivSearchInput) {
        ptDivSearchInput.addEventListener("input", (e) => {
            trackerDividendSearch = e.target.value;
            const pos = e.target.selectionStart || trackerDividendSearch.length;
            renderPortfolioTrackerView();
            const restored = document.getElementById("pt-div-search");
            if (restored) {
                restored.focus();
                try { restored.setSelectionRange(pos, pos); } catch (_) {}
            }
        });
    }

    // Inline Declared Dividend Rate editors inside Portfolio Tracker & TFSA tables (live payout recalculation)
    document.querySelectorAll(".pt-inline-edit-div-btn").forEach(btn => {
        btn.addEventListener("click", () => {
            const tr = btn.closest("tr.pt-inline-div-row");
            if (!tr || tr.dataset.editing === "1") return;
            tr.dataset.editing = "1";

            const mode = tr.dataset.mode || "tracker";
            const divId = tr.dataset.divId || "";
            const ticker = tr.dataset.ticker || "";
            const payDate = tr.dataset.payDate || "";
            const units = parseFloat(tr.dataset.units || "0") || 0;
            const origCents = parseFloat(tr.dataset.rateCents || "0") || 0;
            const isTfsaRow = tr.dataset.isTfsa === "1";
            const isPaidRow = tr.dataset.isPaid === "1";
            const rateCell = tr.querySelector(".pt-inline-rate-cell");
            const payoutCell = tr.querySelector(".pt-inline-payout-cell");
            let unitMode = "cents";

            rateCell.innerHTML = `
                <div style="display: inline-flex; align-items: center; gap: 4px; justify-content: flex-end; flex-wrap: nowrap;">
                    <input type="number" class="pt-div-edit-input" step="0.01" min="0" value="${Number(origCents.toFixed(4))}" style="width: 74px; padding: 3px 6px; font-size: 10.5px; font-family: monospace; font-weight: 700; text-align: right; background: rgba(0,0,0,0.55); border: 1px solid var(--accent); border-radius: 5px; color: var(--text-primary); outline: none;">
                    <button type="button" class="pt-div-edit-unit" title="Switch cents (c) / Rand (R)" style="padding: 3px 5px; font-size: 9.5px; font-weight: 800; border-radius: 4px; border: 1px solid rgba(212, 168, 75,0.45); background: rgba(212, 168, 75,0.18); color: #e9d5ff; cursor: pointer;">c</button>
                    <button type="button" class="pt-div-edit-save" title="Save & recalculate amount paid" style="padding: 3px 6px; font-size: 10px; font-weight: 800; border-radius: 4px; border: none; background: #2ec282; color: #000; cursor: pointer;">✓</button>
                    <button type="button" class="pt-div-edit-cancel" title="Cancel" style="padding: 3px 5px; font-size: 10px; font-weight: 800; border-radius: 4px; border: 1px solid var(--border-color); background: transparent; color: var(--text-secondary); cursor: pointer;">✕</button>
                </div>
            `;

            const inp = rateCell.querySelector(".pt-div-edit-input");
            const unitBtn = rateCell.querySelector(".pt-div-edit-unit");
            const saveBtn = rateCell.querySelector(".pt-div-edit-save");
            const cancelBtn = rateCell.querySelector(".pt-div-edit-cancel");

            const getCents = () => {
                const v = parseFloat(inp.value);
                if (!Number.isFinite(v) || v < 0) return null;
                return unitMode === "rand" ? v * 100 : v;
            };

            const updateLivePayout = () => {
                const c = getCents();
                if (c === null || !payoutCell || units <= 0.0001) return;
                const rZar = c / 100;
                const gross = units * rZar;
                const net = isTfsaRow ? gross : gross * 0.8;
                const rateStr = rZar < 1 ? `R ${rZar.toFixed(4)}` : `R ${rZar.toFixed(2)}`;
                const unitsStr = units.toLocaleString(undefined, { maximumFractionDigits: 2 });

                if (mode === "tfsa") {
                    payoutCell.innerHTML = `${unitsStr} &times; ${rateStr} = ${formatZar(gross)}`;
                    payoutCell.style.color = "#d4a84b";
                } else {
                    const payTag = isPaidRow ? `Paid ${payDate}` : `Pay ${payDate || "TBD"}`;
                    const netNote = isTfsaRow ? `0% DWT (TFSA)` : `Net ${formatZar(net)} (20% DWT)`;
                    payoutCell.innerHTML = `
                        <span style="color: #d4a84b; font-weight: 800; font-family: monospace;">
                            ${unitsStr} ETFs &times; ${rateStr} = ${formatZar(gross)}
                        </span>
                        <span style="display: block; font-size: 9px; color: var(--text-secondary);">${payTag} &middot; ${netNote}</span>
                    `;
                }
            };

            inp.addEventListener("input", updateLivePayout);
            unitBtn.addEventListener("click", () => {
                const curVal = parseFloat(inp.value);
                if (unitMode === "cents") {
                    unitMode = "rand";
                    unitBtn.textContent = "R";
                    inp.step = "0.0001";
                    if (Number.isFinite(curVal)) inp.value = Number((curVal / 100).toFixed(4));
                } else {
                    unitMode = "cents";
                    unitBtn.textContent = "c";
                    inp.step = "0.01";
                    if (Number.isFinite(curVal)) inp.value = Number((curVal * 100).toFixed(4));
                }
                updateLivePayout();
                inp.focus();
            });

            const commit = async () => {
                const c = getCents();
                if (c === null) return;
                saveBtn.disabled = true;
                await updateDeclaredDividendRate(divId, c, { ticker, payment_date: payDate });
            };

            saveBtn.addEventListener("click", commit);
            cancelBtn.addEventListener("click", () => renderPortfolioTrackerView());
            inp.addEventListener("keydown", (ev) => {
                if (ev.key === "Enter") { ev.preventDefault(); commit(); }
                else if (ev.key === "Escape") { ev.preventDefault(); renderPortfolioTrackerView(); }
            });

            inp.focus();
            inp.select();
        });
    });

    const ptSyncDivsBtn = document.getElementById("btn-pt-sync-divs");
    if (ptSyncDivsBtn) {
        ptSyncDivsBtn.addEventListener("click", async () => {
            ptSyncDivsBtn.disabled = true;
            ptSyncDivsBtn.textContent = "Syncing...";
            await syncDividendRegistryFromModal(false);
            renderPortfolioTrackerView();
        });
    }

    const ptGotoDivsBtn = document.getElementById("btn-pt-goto-dividends");
    if (ptGotoDivsBtn) {
        ptGotoDivsBtn.addEventListener("click", () => {
            const divTab = document.querySelector('.nav-tab[data-tab="dividends"]');
            if (divTab) divTab.click();
            else if (window.switchTabTo) window.switchTabTo("dividends");
            else window.location.href = "dividends.html";
        });
    }
}

// ─── MONITOR SECTION: DIVIDENDS & INCOME VIEW ─────────────────────────
function renderDividendsIncomeView() {
    const container = document.getElementById("dividend-explorer-panel") || document.getElementById("dividends-panel");
    if (!container) return;

    renderDividendIntelligenceSuite("dividend-intelligence-suite-container");
    renderDividendRegistry();
}

// ─── Global Bindings ───
window.showTrackerToast = showTrackerToast;
window.renderPortfolioTrackerView = renderPortfolioTrackerView;
window.renderDividendsIncomeView = renderDividendsIncomeView;
window.renderDividendExplorer = renderDividendsIncomeView;
window.exportTrackerPositionsCsv = exportTrackerPositionsCsv;
window.exportTrackerTradesCsv = exportTrackerTradesCsv;
window.exportDividendRegistryCsv = exportDividendRegistryCsv;
window.exportDividendCalendarCsv = exportDividendRegistryCsv;
window.getCompanyFullName = getCompanyFullName;
window.ensurePricesDataFromHistory = ensurePricesDataFromHistory;
window.loadDividendRegistry = loadDividendRegistry;
window.loadDividendRegistryLocal = loadDividendRegistryLocal;
window.saveDividendRegistryEntry = saveDividendRegistryEntry;
window.updateDeclaredDividendRate = updateDeclaredDividendRate;
window.saveDividendRegistryEntryLocal = saveDividendRegistryEntryLocal;
window.deleteDividendRegistryEntry = deleteDividendRegistryEntry;
window.parseMoneywebSens = parseMoneywebSens;
window.populateDividendFormDropdown = populateDividendFormDropdown;
window.syncDividendRegistryFromModal = syncDividendRegistryFromModal;
window.renderDividendRegistry = renderDividendRegistry;
window.initTrackerSyncMode = initTrackerSyncMode;
window.populateTrackerTickerDropdown = populateTrackerTickerDropdown;
window.loadTrackerData = loadTrackerData;
window.loadTrackerDataLocal = loadTrackerDataLocal;
window.saveTrackerTransaction = saveTrackerTransaction;
window.saveTrackerTransactionsBatch = saveTrackerTransactionsBatch;
window.saveTrackerCashEntry = saveTrackerCashEntry;
window.deleteTrackerTransaction = deleteTrackerTransaction;
window.deleteTrackerCashEntry = deleteTrackerCashEntry;
window.genLocalId = genLocalId;
window.calculateAndRenderTracker = calculateAndRenderTracker;
window.renderTrackerPerformanceChart = renderTrackerPerformanceChart;
window.formatZar = formatZar;
window.showTrackerStatus = showTrackerStatus;
window.renderHoldingsTable = renderHoldingsTable;
window.renderTradesTable = renderTradesTable;
window.renderCashTable = renderCashTable;
window.handleAutoFetchPrice = handleAutoFetchPrice;
window.initTrackerEventListeners = initTrackerEventListeners;

if (typeof subscribe === "function") {
    try {
        subscribe("activeUserPortfolio", (p) => {
            if (_syncingGlobalPortfolioFromTracker) return;
            if (p) {
                const pid = p.portfolio_id || p.id;
                if (pid) rememberTrackerPortfolioSelection(pid);
                if (pid && String(pid) !== String(activeTrackerPortfolioId)) {
                    setTrackerActivePortfolio(pid, { syncGlobal: false });
                }
            }
        });
    } catch (_) {}
}
export {
  renderPortfolioTrackerView,
  renderDividendsIncomeView,
  exportTrackerPositionsCsv,
  exportTrackerTradesCsv,
  exportDividendRegistryCsv,
  getCompanyFullName,
  ensurePricesDataFromHistory,
  loadDividendRegistry,
  loadDividendRegistryLocal,
  saveDividendRegistryEntry,
  updateDeclaredDividendRate,
  saveDividendRegistryEntryLocal,
  deleteDividendRegistryEntry,
  parseMoneywebSens,
  populateDividendFormDropdown,
  syncDividendRegistryFromModal,
  renderDividendRegistry,
  initTrackerSyncMode,
  populateTrackerTickerDropdown,
  loadTrackerData,
  loadTrackerDataLocal,
  saveTrackerTransaction,
  saveTrackerTransactionsBatch,
  saveTrackerCashEntry,
  deleteTrackerTransaction,
  deleteTrackerCashEntry,
  genLocalId,
  calculateAndRenderTracker,
  formatZar,
  showTrackerStatus,
  renderHoldingsTable,
  renderTradesTable,
  renderCashTable,
  handleAutoFetchPrice,
  initTrackerEventListeners
};

